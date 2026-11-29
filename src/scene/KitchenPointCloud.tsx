import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { pointCloudConfig } from '../config/pointCloudConfig';
import { cameraConfig } from '../config/cameraConfig';
import { usePointCloud } from './usePointCloud';
import {
  readPointerWind,
  reportPointerWind,
  resetPointerWind,
  setPointerWindEnabled,
  type PointerWindInput,
} from './pointerWind';
import { BACKGROUND_LAYER, enableLayer } from './renderLayers';

interface KitchenPointCloudProps {
  onReady?: (info: { pointCount: number; loadTimeMs: number }) => void;
  /** Fires after the loaded geometry has actually been drawn once. */
  onFirstFrame?: () => void;
  onError?: (message: string) => void;
  /** False while the camera is frozen; an existing push may still recover. */
  windEnabled?: boolean;
}

const pushConfig = pointCloudConfig.wind;
const PUSH_BOUNDS_DIAGONAL = Math.hypot(
  pushConfig.sourceBoundsSize[0],
  pushConfig.sourceBoundsSize[1],
  pushConfig.sourceBoundsSize[2]
);
const PUSH_INFLUENCE_RADIUS = PUSH_BOUNDS_DIAGONAL * pushConfig.influenceRadiusRatio;
const PUSH_DISPLACEMENT = PUSH_BOUNDS_DIAGONAL * pushConfig.displacementRatio;
const PUSH_HARD_LIMIT = PUSH_BOUNDS_DIAGONAL * pushConfig.hardDisplacementRatio;
const PUSH_DEAD_ZONE = PUSH_BOUNDS_DIAGONAL * pushConfig.deadZoneDistanceRatio;

/**
 * The pointer lives in screen space. Projecting its ray onto the camera's
 * calibrated look-at plane gives a world point on the visible kitchen surface,
 * which is then converted into the PLY's own local space before the GPU reads
 * it as the disturbance centre.
 */
const FOCUS_POINT = new THREE.Vector3(...cameraConfig.target);
const FOCUS_PROBE_DISTANCE = new THREE.Vector3(...cameraConfig.initialPosition)
  .distanceTo(FOCUS_POINT);

/** Existing 500K PLY, one static geometry and one draw call.
 * r169 PLYLoader supplies linear RGB. Preserve it without tint, outlier grade,
 * resampling or source edits. Size/depth behaviour is retained from v2.1.
 *
 * The pointer displacement is evaluated only in this vertex shader, from
 * the original base position every frame; there is no cumulative drift.
 */
export function KitchenPointCloud({
  onReady,
  onFirstFrame,
  onError,
  windEnabled = true,
}: KitchenPointCloudProps) {
  const { pointCloud, error } = usePointCloud();
  const { gl } = useThree();
  const pointsRef = useRef<THREE.Points>(null);
  const firstFrameReported = useRef(false);
  const onFirstFrameRef = useRef(onFirstFrame);
  onFirstFrameRef.current = onFirstFrame;
  const windEnabledRef = useRef(windEnabled && pushConfig.enabled);
  windEnabledRef.current = windEnabled && pushConfig.enabled;

  /** Reused pointer buffers: no per-frame vectors, arrays or React state. */
  const pushInputRef = useRef<PointerWindInput>({ ndcX: 0, ndcY: 0, travel: 0 });
  const raycasterRef = useRef(new THREE.Raycaster());
  const pointerNdcRef = useRef(new THREE.Vector2());
  const focusPlaneRef = useRef(new THREE.Plane());
  const pointerWorldRef = useRef(new THREE.Vector3());
  const accumulatedStrengthRef = useRef(0);
  const displayStrengthRef = useRef(0);
  const sinceImpulseRef = useRef(0);
  const pushTimeRef = useRef(0);

  const localBoundsRef = useRef(new THREE.Box3(
    new THREE.Vector3(
      -pushConfig.sourceBoundsSize[0] / 2,
      -pushConfig.sourceBoundsSize[1] / 2,
      -pushConfig.sourceBoundsSize[2] / 2
    ),
    new THREE.Vector3(
      pushConfig.sourceBoundsSize[0] / 2,
      pushConfig.sourceBoundsSize[1] / 2,
      pushConfig.sourceBoundsSize[2] / 2
    )
  ));
  const coreBoundsRef = useRef(new THREE.Box3());
  const inverseMatrixRef = useRef(new THREE.Matrix4());
  const cameraForwardWorldRef = useRef(new THREE.Vector3());
  const cameraForwardLocalRef = useRef(new THREE.Vector3());
  const focusProbeRef = useRef(new THREE.Vector3());
  const disturbanceLocalRef = useRef(new THREE.Vector3());

  useEffect(() => {
    const canvas = gl.domElement;
    const onPointerMove = (event: PointerEvent) => reportPointerWind(event, canvas);
    const onPointerLeave = () => resetPointerWind();
    canvas.addEventListener('pointermove', onPointerMove, { passive: true });
    canvas.addEventListener('pointerleave', onPointerLeave);
    return () => {
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      resetPointerWind();
    };
  }, [gl]);

  useEffect(() => {
    setPointerWindEnabled(windEnabled && pushConfig.enabled);
  }, [windEnabled]);

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uPointSize: { value: pointCloudConfig.pointSize },
      uMaxPointSize: { value: pointCloudConfig.maxPointSize },
      uNearFadeDepth: { value: pointCloudConfig.nearFadeDepth },
      uProjectionScale: { value: 1 },
      uEncodeOutput: { value: true },
      uDisturbanceCenter: { value: new THREE.Vector3() },
      uPlaneNormal: { value: new THREE.Vector3(0, 0, -1) },
      uPushStrength: { value: 0 },
      uPushTime: { value: 0 },
      uInfluenceRadius: { value: PUSH_INFLUENCE_RADIUS },
      uMaxDisplacement: { value: PUSH_DISPLACEMENT },
      uHardDisplacement: { value: PUSH_HARD_LIMIT },
      uTangentialScale: { value: pushConfig.tangentialScale },
      uPushActive: { value: false },
    },
    vertexShader: /* glsl */ `
      uniform float uPointSize, uMaxPointSize, uNearFadeDepth, uProjectionScale;
      uniform vec3 uDisturbanceCenter, uPlaneNormal;
      uniform float uPushStrength, uPushTime, uInfluenceRadius;
      uniform float uMaxDisplacement, uHardDisplacement, uTangentialScale;
      uniform bool uPushActive;
      attribute vec3 color;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vColor = color;
        vec3 finalPosition = position;
        if (uPushActive) {
          vec3 relative = position - uDisturbanceCenter;
          float dist = length(relative);
          float influence = 1.0 - smoothstep(uInfluenceRadius * 0.12, uInfluenceRadius, dist);
          if (influence > 0.0) {
            // Radial motion lives in the plane facing the viewer, so particles
            // open a local gap around the pointer instead of moving in depth.
            float depthOffset = dot(relative, uPlaneNormal);
            vec3 radial = relative - uPlaneNormal * depthOffset;
            float radialLen = length(radial);
            vec3 radialDirection;
            if (radialLen < 0.0001) {
              vec3 helper = abs(uPlaneNormal.y) < 0.9
                ? vec3(0.0, 1.0, 0.0)
                : vec3(1.0, 0.0, 0.0);
              radialDirection = normalize(cross(uPlaneNormal, helper));
            } else {
              radialDirection = radial / radialLen;
            }
            vec3 tangentDirection = normalize(cross(uPlaneNormal, radialDirection));

            float flow = 0.92 + 0.08 * sin(uPushTime * 1.7 + radialLen * 7.0);
            float depthVariation = 0.86 + 0.14 * cos(depthOffset * 5.0 + uPushTime * 1.1);
            float tangentialFlow = 0.85 + 0.15 * sin(uPushTime * 2.2 + depthOffset * 4.0);
            float amount = uPushStrength * influence * uMaxDisplacement;
            vec3 displacement = radialDirection * amount * flow * depthVariation
              + tangentDirection * amount * uTangentialScale * tangentialFlow;
            float len = length(displacement);
            if (len > uHardDisplacement) {
              displacement *= uHardDisplacement / len;
            }
            finalPosition += displacement;
          }
        }
        vec4 viewPosition = modelViewMatrix * vec4(finalPosition, 1.0);
        gl_Position = projectionMatrix * viewPosition;
        float depth = max(-viewPosition.z, 0.0001);
        gl_PointSize = clamp(uPointSize * uProjectionScale / depth, 0.35, uMaxPointSize);
        vFade = smoothstep(uNearFadeDepth * 0.35, uNearFadeDepth, depth);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform bool uEncodeOutput;
      varying vec3 vColor;
      varying float vFade;
      vec3 linearToSrgb(vec3 c) {
        return mix(c*12.92, 1.055*pow(max(c,vec3(0.0)),vec3(1.0/2.4))-0.055,
          step(vec3(0.0031308),c));
      }
      void main() {
        if (length(gl_PointCoord - vec2(0.5)) > 0.5 || vFade < 0.01) discard;
        // Linear into composer; one encode only for direct screen rendering.
        gl_FragColor = vec4(uEncodeOutput ? linearToSrgb(vColor) : vColor, 1.0);
      }
    `,
    transparent: false,
    depthTest: pointCloudConfig.depthTest,
    depthWrite: pointCloudConfig.depthWrite,
    blending: THREE.NormalBlending,
  }), []);

  useFrame((state, delta) => {
    const projection = state.camera.projectionMatrix.elements[5];
    const height = state.size.height * state.viewport.dpr;
    material.uniforms.uProjectionScale.value = projection * height;
    material.uniforms.uPointSize.value = pointCloudConfig.pointSize * pointCloudConfig.referenceViewportHeight / height;
    material.uniforms.uInfluenceRadius.value = PUSH_INFLUENCE_RADIUS;
    material.uniforms.uMaxDisplacement.value = PUSH_DISPLACEMENT;
    material.uniforms.uHardDisplacement.value = PUSH_HARD_LIMIT;

    const frameDelta = Math.min(delta, 0.05);
    const points = pointsRef.current;
    state.camera.getWorldDirection(cameraForwardWorldRef.current);
    if (points) points.updateWorldMatrix(true, false);

    readPointerWind(pushInputRef.current);
    // Screen travel is converted through the calibrated view distance so the
    // existing world-space impulse tuning stays unchanged.
    const pointerTravel = windEnabledRef.current ? pushInputRef.current.travel : 0;
    const worldEquivalentTravel = pointerTravel * FOCUS_PROBE_DISTANCE;
    const normalizedImpulse = Math.max(0, worldEquivalentTravel - PUSH_DEAD_ZONE) / PUSH_BOUNDS_DIAGONAL;
    if (normalizedImpulse > 0) {
      accumulatedStrengthRef.current = Math.min(
        1,
        accumulatedStrengthRef.current + normalizedImpulse * pushConfig.impulseGain
      );
      sinceImpulseRef.current = 0;
    } else {
      sinceImpulseRef.current += frameDelta;
      if (sinceImpulseRef.current >= pushConfig.holdSeconds) {
        accumulatedStrengthRef.current *= Math.exp(-frameDelta / pushConfig.recoverySeconds);
      }
    }

    if (accumulatedStrengthRef.current > displayStrengthRef.current) {
      const alpha = 1 - Math.exp(-frameDelta / Math.max(pushConfig.responseSeconds, 0.001));
      displayStrengthRef.current += (accumulatedStrengthRef.current - displayStrengthRef.current) * alpha;
    } else {
      displayStrengthRef.current = accumulatedStrengthRef.current;
    }

    const active = pushConfig.enabled && displayStrengthRef.current > pushConfig.activeCutoff;
    material.uniforms.uPushActive.value = active;
    material.uniforms.uPushStrength.value = active ? displayStrengthRef.current : 0;

    if (!active) {
      accumulatedStrengthRef.current = 0;
      displayStrengthRef.current = 0;
    } else {
      if (points) {
        focusProbeRef.current
          .copy(state.camera.position)
          .addScaledVector(cameraForwardWorldRef.current, FOCUS_PROBE_DISTANCE);
        focusPlaneRef.current.setFromNormalAndCoplanarPoint(
          cameraForwardWorldRef.current,
          focusProbeRef.current
        );
        pointerNdcRef.current.set(pushInputRef.current.ndcX, pushInputRef.current.ndcY);
        raycasterRef.current.setFromCamera(pointerNdcRef.current, state.camera);
        if (raycasterRef.current.ray.intersectPlane(
          focusPlaneRef.current,
          pointerWorldRef.current
        )) {
          points.worldToLocal(pointerWorldRef.current);
          // Clamp in PLY-local space: the world AABB of a rotated box is larger
          // than the box itself and can place the centre outside the cloud.
          coreBoundsRef.current.clampPoint(pointerWorldRef.current, disturbanceLocalRef.current);
        } else {
          points.worldToLocal(focusProbeRef.current);
          coreBoundsRef.current.clampPoint(focusProbeRef.current, disturbanceLocalRef.current);
        }
        inverseMatrixRef.current.copy(points.matrixWorld).invert();
        cameraForwardLocalRef.current
          .copy(cameraForwardWorldRef.current)
          .transformDirection(inverseMatrixRef.current);
      } else {
        disturbanceLocalRef.current.copy(state.camera.position);
        cameraForwardLocalRef.current.copy(cameraForwardWorldRef.current);
      }
    }

    if (active) {
      pushTimeRef.current += frameDelta * pushConfig.pulseSpeed;
      material.uniforms.uDisturbanceCenter.value.copy(disturbanceLocalRef.current);
      material.uniforms.uPlaneNormal.value.copy(cameraForwardLocalRef.current);
      material.uniforms.uPushTime.value = pushTimeRef.current;
    }

    if (import.meta.env.DEV) {
      (window as unknown as { __wtrPointMaterial?: THREE.ShaderMaterial }).__wtrPointMaterial = material;
    }
  });
  useEffect(() => { if (error) onError?.(error); }, [error, onError]);
  useEffect(() => {
    if (!pointCloud) return;
    firstFrameReported.current = false;
    const geometry = pointCloud.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
      localBoundsRef.current.copy(geometry.boundingBox);
    }
    coreBoundsRef.current
      .copy(localBoundsRef.current)
      .expandByScalar(-PUSH_INFLUENCE_RADIUS * 0.35);
    if (pointCloud.pointCount !== pointCloudConfig.expectedPointCount) {
      console.warn(`[KitchenPointCloud] expected 500000 points; loaded ${pointCloud.pointCount}`);
    }
    onReady?.({ pointCount: pointCloud.pointCount, loadTimeMs: pointCloud.loadTimeMs });
  }, [pointCloud, onReady]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => {
    if (pointsRef.current) enableLayer(pointsRef.current, BACKGROUND_LAYER);
  }, [pointCloud]);
  if (!pointCloud) return null;
  return (
    <points
      ref={pointsRef}
      geometry={pointCloud.geometry}
      material={material}
      position={pointCloudConfig.position}
      rotation={pointCloudConfig.rotation}
      scale={pointCloudConfig.scale}
      frustumCulled={false}
      raycast={() => {}}
      onBeforeRender={renderer => {
        material.uniforms.uEncodeOutput.value = renderer.getRenderTarget() === null;
      }}
      onAfterRender={() => {
        if (firstFrameReported.current) return;
        firstFrameReported.current = true;
        onFirstFrameRef.current?.();
      }}
    />
  );
}
