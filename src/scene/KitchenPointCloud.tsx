import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { pointCloudConfig } from '../config/pointCloudConfig';
import { usePointCloud } from './usePointCloud';
import { BACKGROUND_LAYER, enableLayer } from './renderLayers';

interface KitchenPointCloudProps {
  onReady?: (info: { pointCount: number; loadTimeMs: number }) => void;
  /** Fires after the loaded geometry has actually been drawn once. */
  onFirstFrame?: () => void;
  onError?: (message: string) => void;
}

const ambientConfig = pointCloudConfig.ambient;

/** Existing 500K PLY, one static geometry and one draw call.
 * r169 PLYLoader supplies linear RGB. Preserve it without tint, outlier grade,
 * resampling or source edits. Size/depth behaviour is retained from v2.1.
 *
 * The gentle ambient undulation is evaluated only in this vertex shader, from
 * the original base position every frame; there is no cumulative drift and no
 * CPU work per point.
 */
export function KitchenPointCloud({
  onReady,
  onFirstFrame,
  onError,
}: KitchenPointCloudProps) {
  const { pointCloud, error } = usePointCloud();
  const pointsRef = useRef<THREE.Points>(null);
  const firstFrameReported = useRef(false);
  const onFirstFrameRef = useRef(onFirstFrame);
  onFirstFrameRef.current = onFirstFrame;

  const material = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uPointSize: { value: pointCloudConfig.pointSize },
      uMaxPointSize: { value: pointCloudConfig.maxPointSize },
      uNearFadeDepth: { value: pointCloudConfig.nearFadeDepth },
      uProjectionScale: { value: 1 },
      uEncodeOutput: { value: true },
      uAmbientTime: { value: 0 },
      uAmbientAmplitude: { value: ambientConfig.amplitude },
    },
    vertexShader: /* glsl */ `
      uniform float uPointSize, uMaxPointSize, uNearFadeDepth, uProjectionScale;
      uniform float uAmbientTime, uAmbientAmplitude;
      attribute vec3 color;
      varying vec3 vColor;
      varying float vFade;

      void main() {
        vColor = color;

        // Three slow spatial waves give every region its own phase. The shared
        // breathing factor keeps the room coherent without moving it as one
        // rigid block. Displacement stays far below the point spacing.
        float phaseA = dot(position, vec3(1.7, 1.1, 1.4));
        float phaseB = dot(position, vec3(-0.9, 1.6, 2.0));
        float phaseC = dot(position, vec3(2.2, -0.7, 1.1));
        float waveA = sin(phaseA + uAmbientTime * 0.45);
        float waveB = sin(phaseB - uAmbientTime * 0.33);
        float waveC = cos(phaseC + uAmbientTime * 0.27);
        float breath = 0.85 + 0.15 * sin(uAmbientTime * 0.18);
        vec3 ambientOffset = vec3(
          waveA * 0.55 + waveB * 0.25,
          waveB * 0.60 + waveC * 0.20,
          waveC * 0.55 - waveA * 0.20
        ) * uAmbientAmplitude * breath;

        vec4 viewPosition = modelViewMatrix * vec4(position + ambientOffset, 1.0);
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

  useFrame((state) => {
    const projection = state.camera.projectionMatrix.elements[5];
    const height = state.size.height * state.viewport.dpr;
    material.uniforms.uProjectionScale.value = projection * height;
    material.uniforms.uPointSize.value = pointCloudConfig.pointSize * pointCloudConfig.referenceViewportHeight / height;
    material.uniforms.uAmbientTime.value = state.clock.elapsedTime;
    if (import.meta.env.DEV) {
      (window as unknown as { __wtrPointMaterial?: THREE.ShaderMaterial }).__wtrPointMaterial = material;
    }
  });

  useEffect(() => { if (error) onError?.(error); }, [error, onError]);
  useEffect(() => {
    if (!pointCloud) return;
    firstFrameReported.current = false;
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
