import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useObjModel } from '../hooks/useObjModel';
import { useObjectAudio } from '../hooks/useObjectAudio';
import { useIdleHoverScale } from '../hooks/useIdleHoverScale';
import { kitchenPropsConfig, type KitchenPropConfig } from '../config/kitchenPropsConfig';
import {
  findInteractionByObjectId,
  kettleInteraction,
  type ObjectPresentationConfig,
} from '../config/interactions';
import type {
  InteractionCapture,
  ObjectPresentationPhase,
  SoundEchoTrigger,
} from '../app/experienceState';
import { getPresentationGlowTexture } from './presentationGlowTexture';
import {
  createObjectPresentationHandle,
  type ObjectPresentationHandle,
} from './objectPresentation';
import { BACKGROUND_LAYER, enableLayerDeep } from './renderLayers';

interface AlignedTransform {
  position: [number, number, number];
  localRotation: [number, number, number];
}

interface PresentationRig {
  handle: ObjectPresentationHandle;
  config: ObjectPresentationConfig;
  localCenter: [number, number, number];
  localRadius: number;
}

interface KitchenPropsProps {
  active: boolean;
  presentationObjectId: string | null;
  presentationPhase: ObjectPresentationPhase;
  /** Hover inspection is suspended while the Wheel or Story Panel is active. */
  inspectionAllowed: boolean;
  onObjectSelect: (objectId: string) => void;
  onRegisterPresentation: (
    objectId: string,
    handle: ObjectPresentationHandle,
    config: ObjectPresentationConfig
  ) => () => void;
  onSoundStart?: (echo: SoundEchoTrigger) => void;
  onSoundEnd?: (audioId?: string) => void;
  onModelReady?: (objectId: string) => void;
  onModelError?: (objectId: string, message: string) => void;
}

const FOREGROUND_TARGET_RADIUS = 0.66;

/**
 * Keep each original photogrammetry model independent and align its real
 * transformed vertex bounds against the specified kitchen surface anchor.
 *
 * v2.12 adds a nested pivot at each model's visual centre. The placement
 * group still owns the captured kitchen transform and the camera-relative
 * foreground target; only the inner groups own the brief press cue, the
 * object-specific foreground orientation and relative hover yaw.
 */
function KitchenProp({
  config,
  active,
  presentationObjectId,
  presentationPhase,
  inspectionAllowed,
  onObjectSelect,
  onRegisterPresentation,
  onSoundStart,
  onSoundEnd,
  onModelReady,
  onModelError,
}: {
  config: KitchenPropConfig;
} & KitchenPropsProps) {
  const placementRef = useRef<THREE.Group>(null);
  const modelRef = useRef<THREE.Group>(null);
  const glowRef = useRef<THREE.Mesh>(null);
  const glowOverlayRef = useRef<THREE.Mesh>(null);
  const hoverRef = useRef<THREE.Group>(null);
  const orientationRef = useRef<THREE.Group>(null);
  const feedbackRef = useRef<THREE.Group>(null);
  const { camera, gl } = useThree();
  const [presentationRig, setPresentationRig] = useState<PresentationRig | null>(null);

  const isPresented = presentationObjectId === config.id;
  const interactionAllowed = active && (
    presentationPhase === 'idle' ||
    (presentationPhase === 'active' && isPresented)
  );
  const hoverEnabled = interactionAllowed && isPresented && inspectionAllowed;

  // Same idle hover cue as the Kettle: a gentle 3% outer-scale response.
  // It is independent of the nested inspection pivot and presentation rig.
  const setHoverFeedback = useIdleHoverScale({
    groupRef: placementRef,
    enabled: active && presentationPhase === 'idle',
  });

  const interaction = useMemo(
    () => findInteractionByObjectId(config.id) ?? null,
    [config.id]
  );
  const audioAsset = useMemo(
    () => config.audioUrl && config.volume !== undefined
      ? { url: config.audioUrl, volume: config.volume }
      : null,
    [config.audioUrl, config.volume]
  );
  const {
    trigger: triggerAudio,
    getAudioElement,
    getAudioClock,
    stopAudio,
  } = useObjectAudio(interaction, {
    asset: audioAsset,
    onSoundStart,
    onSoundEnd,
    preload: config.preloadAudio ?? !!audioAsset,
    label: config.id,
  });

  const onLoaded = useCallback(({ object: loadedObject }: { object: THREE.Object3D; texturedMaterials: string[] }) => {
    const ready = () => onModelReady?.(config.id);
    if (!config.aoUrl) {
      ready();
      return;
    }
    const aoMap = new THREE.TextureLoader().load(
      config.aoUrl,
      ready,
      undefined,
      () => {
        onModelError?.(config.id, `Failed to load AO map: ${config.aoUrl}`);
        ready();
      }
    );
    aoMap.colorSpace = THREE.NoColorSpace;

    loadedObject.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach((material) => {
        const standard = material as THREE.MeshStandardMaterial;
        standard.aoMap = aoMap;
        standard.aoMapIntensity = 1;
        standard.needsUpdate = true;
      });
    });
  }, [config.aoUrl, config.id, onModelError, onModelReady]);

  const handleModelError = useCallback((message: string) => {
    onModelError?.(config.id, message);
    onModelReady?.(config.id);
  }, [config.id, onModelError, onModelReady]);

  const { object } = useObjModel(
    config.objUrl,
    config.mtlUrl,
    onLoaded,
    undefined,
    handleModelError
  );

  useEffect(() => {
    if (object) enableLayerDeep(object, BACKGROUND_LAYER);
  }, [object]);

  const transform = useMemo<AlignedTransform | null>(() => {
    if (!object) return null;

    object.updateMatrixWorld(true);
    const local = new THREE.Euler(...config.localRotation);
    const yaw = new THREE.Euler(0, config.yaw, 0, 'XYZ');
    const vertex = new THREE.Vector3();
    const min = new THREE.Vector3(Infinity, Infinity, Infinity);
    const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);

    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) return;
      const positions = mesh.geometry.getAttribute('position');
      if (!positions) return;

      for (let index = 0; index < positions.count; index += 1) {
        vertex.fromBufferAttribute(positions, index);
        vertex.applyMatrix4(mesh.matrixWorld).applyEuler(local).applyEuler(yaw);
        min.min(vertex);
        max.max(vertex);
      }
    });

    if (!Number.isFinite(min.x) || !Number.isFinite(min.y) || !Number.isFinite(min.z)) {
      return null;
    }

    const center = min.clone().add(max).multiplyScalar(0.5);
    const position: [number, number, number] = [
      config.anchor[0] - center.x * config.scale,
      config.anchor[1] - min.y * config.scale,
      config.anchor[2] - center.z * config.scale,
    ];

    return { position, localRotation: [...config.localRotation] };
  }, [object, config]);

  useEffect(() => {
    const group = placementRef.current;
    const model = modelRef.current;
    if (!object || !transform || !group || !model) return;

    group.updateWorldMatrix(true, true);
    model.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) return;
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const localCenterVec = bounds
      .getCenter(new THREE.Vector3())
      .applyMatrix4(group.matrixWorld.clone().invert());
    const localCenter = localCenterVec.toArray() as [number, number, number];
    const localRadius = Math.max(sphere.radius, 0.0001);
    const basePresentation = kettleInteraction.presentation;
    if (!basePresentation) return;

    // Each model derives its own outer scale from its measured world-space
    // bounds, targeting a shared foreground radius instead of reusing Kettle's
    // numeric scale. v2.13's 1.3 multiplier is applied here to that original
    // measured scale, never to a scale from a previous presentation.
    const presentationConfig: ObjectPresentationConfig = {
      ...basePresentation,
      scale: (FOREGROUND_TARGET_RADIUS / localRadius) *
        (config.foregroundScaleMultiplier ?? 1),
      localCenter,
    };
    const baseHandle = createObjectPresentationHandle({
      groupRef: placementRef,
      camera,
      backgroundLayer: BACKGROUND_LAYER,
      glowLayers: [
        { mesh: glowRef.current, opacity: 0.18 },
        { mesh: glowOverlayRef.current, opacity: 0.06 },
      ],
      feedbackRef,
      orientationRef,
      hoverRef,
      foregroundQuaternion: new THREE.Quaternion(...config.foregroundQuaternion),
    });
    const handle: ObjectPresentationHandle = {
      enter: baseHandle.enter,
      returnToOriginal: baseHandle.returnToOriginal,
      getAudioElement,
      getAudioClock,
      stopAudio,
      dispose: baseHandle.dispose,
    };
    setPresentationRig({
      handle,
      config: presentationConfig,
      localCenter,
      localRadius,
    });
    return () => baseHandle.dispose?.();
  }, [camera, config, getAudioClock, getAudioElement, object, stopAudio, transform]);

  useEffect(() => {
    if (!presentationRig) return;
    return onRegisterPresentation(config.id, presentationRig.handle, presentationRig.config);
  }, [config.id, onRegisterPresentation, presentationRig]);

  const presentationConfigRef = useRef<ObjectPresentationConfig | null>(null);
  useEffect(() => {
    presentationConfigRef.current = presentationRig?.config ?? null;
  }, [presentationRig]);

  const hoverTargetYaw = useRef(0);
  const hoverYaw = useRef(0);
  const hoverActive = useRef(false);
  /** Null outside the stable hit area; rebased on re-entry, never on leave. */
  const previousHoverX = useRef<number | null>(null);

  function writeHoverDataset() {
    document.body.dataset.propId = config.id;
    document.body.dataset.propHoverYaw = hoverYaw.current.toFixed(4);
    document.body.dataset.propHoverTarget = hoverTargetYaw.current.toFixed(4);
    document.body.dataset.propHoverActive = String(hoverActive.current);
  }

  const resetHoverInput = useCallback(() => {
    hoverTargetYaw.current = 0;
    hoverYaw.current = 0;
    previousHoverX.current = null;
    hoverActive.current = false;
    if (hoverRef.current) hoverRef.current.rotation.y = 0;
    writeHoverDataset();
  }, []);

  useEffect(() => {
    if (isPresented && presentationPhase === 'entering') resetHoverInput();
  }, [isPresented, presentationPhase, resetHoverInput]);

  useEffect(() => {
    if (!hoverEnabled) {
      previousHoverX.current = null;
      hoverActive.current = false;
    }
  }, [hoverEnabled]);

  // A presentation disables the idle response; clear the cue so the returned
  // object does not inherit a stale hover scale.
  useEffect(() => {
    if (presentationPhase !== 'idle') setHoverFeedback(false);
  }, [presentationPhase, setHoverFeedback]);

  useEffect(() => () => {
    if (document.body.dataset.interactionObject === config.id) {
      delete document.body.dataset.interactionObject;
    }
    if (document.body.dataset.propId === config.id) {
      delete document.body.dataset.propId;
      delete document.body.dataset.propHoverYaw;
      delete document.body.dataset.propHoverTarget;
      delete document.body.dataset.propHoverActive;
    }
  }, [config.id]);

  const captureInteraction = useCallback((event: ThreeEvent<MouseEvent>): InteractionCapture => {
    const native = event.nativeEvent as MouseEvent | undefined;
    const rect = gl.domElement.getBoundingClientRect();
    const clientX = typeof native?.clientX === 'number' ? native.clientX : window.innerWidth / 2;
    const clientY = typeof native?.clientY === 'number' ? native.clientY : window.innerHeight / 2;
    const canvasU = rect.width > 0
      ? THREE.MathUtils.clamp((clientX - rect.left) / rect.width, 0, 1)
      : undefined;
    const canvasV = rect.height > 0
      ? THREE.MathUtils.clamp((clientY - rect.top) / rect.height, 0, 1)
      : undefined;
    return {
      x: clientX,
      y: clientY,
      ...(canvasU !== undefined ? { canvasU } : {}),
      ...(canvasV !== undefined ? { canvasV } : {}),
    };
  }, [gl]);

  const handlePointerDown = useCallback((event: ThreeEvent<PointerEvent>) => {
    if (!interactionAllowed) return;
    // Only the nearest intersected prop owns this gesture. Without this,
    // overlapping hit volumes can let a farther prop overwrite the recorded
    // target before click, which is now possible near the relocated Phone.
    event.stopPropagation();
    const native = event.nativeEvent as PointerEvent & { wtrNoWheel?: boolean };
    native.wtrNoWheel = true;
    document.body.dataset.interactionObject = config.id;
  }, [config.id, interactionAllowed]);

  const handleClick = useCallback((event: ThreeEvent<MouseEvent>) => {
    if (!interactionAllowed) return;
    event.stopPropagation();

    // R3F may report a different overlapping intersection on pointer-up than
    // on pointer-down for these close-set props. The pointer-down handler has
    // already recorded the actual intended scene target for this gesture.
    const pressedId = event.nativeEvent.detail > 0
      ? document.body.dataset.interactionObject
      : undefined;
    const isKitchenPropId = pressedId && kitchenPropsConfig.some(({ id }) => id === pressedId);
    if (pressedId && !isKitchenPropId) return;
    const selectedId = isKitchenPropId ? pressedId : config.id;

    // The audio request is made in the click gesture itself, before moving
    // or resizing the model. The presentation begins on the next statement.
    if (audioAsset && interaction) triggerAudio(captureInteraction(event));
    onObjectSelect(selectedId);
  }, [audioAsset, captureInteraction, config.id, interaction, interactionAllowed, onObjectSelect, triggerAudio]);

  const hoverCenter = useRef(new THREE.Vector3());
  const hoverRight = useRef(new THREE.Vector3());
  const hoverCenterNdc = useRef(new THREE.Vector3());
  const hoverEdgeNdc = useRef(new THREE.Vector3());

  /**
   * Relative pointer movement accumulates into the target yaw. The projected
   * hit width only sets radians-per-pixel; absolute screen position never
   * defines the angle. Re-entry rebases the X reference so there is no jump.
   */
  const updateHoverYaw = useCallback((event: ThreeEvent<PointerEvent>) => {
    const presentationConfig = presentationConfigRef.current;
    const hover = hoverRef.current;
    const native = event.nativeEvent as PointerEvent | undefined;
    if (!hoverEnabled || !presentationConfig || !hover || !native) return;

    const rect = gl.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    hover.getWorldPosition(hoverCenter.current);
    hoverCenterNdc.current.copy(hoverCenter.current).project(camera);
    if (hoverCenterNdc.current.z > 1) return;

    const radiusWorld = (presentationRig?.localRadius ?? 0.12) * (placementRef.current?.scale.x ?? 1);
    hoverRight.current.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    hoverEdgeNdc.current
      .copy(hoverCenter.current)
      .addScaledVector(hoverRight.current, radiusWorld)
      .project(camera);

    const centerX = rect.left + (hoverCenterNdc.current.x * 0.5 + 0.5) * rect.width;
    const edgeX = rect.left + (hoverEdgeNdc.current.x * 0.5 + 0.5) * rect.width;
    const halfWidth = Math.max(24, Math.abs(edgeX - centerX));
    const maxYaw = THREE.MathUtils.degToRad(presentationConfig.maxHoverYawDeg);
    const radiansPerPx = maxYaw / halfWidth;

    if (previousHoverX.current === null) {
      previousHoverX.current = native.clientX;
      hoverActive.current = true;
      writeHoverDataset();
      return;
    }

    const deltaX = native.clientX - previousHoverX.current;
    previousHoverX.current = native.clientX;
    hoverActive.current = true;
    hoverTargetYaw.current = THREE.MathUtils.clamp(
      hoverTargetYaw.current + deltaX * radiansPerPx,
      -maxYaw,
      maxYaw
    );
    writeHoverDataset();
  }, [camera, gl, hoverEnabled, presentationRig]);

  const handlePointerOver = useCallback((event: ThreeEvent<PointerEvent>) => {
    if (!interactionAllowed) return;
    event.stopPropagation();
    setHoverFeedback(true);
    document.body.dataset.interactionObject = config.id;
    // Entering only records a reference; it never changes the yaw target.
    previousHoverX.current = (event.nativeEvent as PointerEvent | undefined)?.clientX ?? null;
    if (hoverEnabled) hoverActive.current = true;
    writeHoverDataset();
  }, [config.id, hoverEnabled, interactionAllowed, setHoverFeedback]);

  const handlePointerMove = useCallback((event: ThreeEvent<PointerEvent>) => {
    if (!interactionAllowed) return;
    event.stopPropagation();
    updateHoverYaw(event);
  }, [interactionAllowed, updateHoverYaw]);

  const handlePointerOut = useCallback(() => {
    if (!interactionAllowed) return;
    setHoverFeedback(false);
    if (document.body.dataset.interactionObject === config.id) {
      delete document.body.dataset.interactionObject;
    }
    // Leaving stops new input only. The selected angle is retained until the
    // presentation session ends; re-entry is rebased from its own X.
    previousHoverX.current = null;
    hoverActive.current = false;
    writeHoverDataset();
  }, [config.id, interactionAllowed, setHoverFeedback]);

  // Damped horizontal-only inspection. The orientation group keeps each
  // model's own foreground pitch/roll; this loop writes only hover yaw.
  useFrame((_, delta) => {
    if (!hoverEnabled) return;
    const hover = hoverRef.current;
    const presentationConfig = presentationConfigRef.current;
    if (!hover || !presentationConfig) return;
    const tau = Math.max(0.02, presentationConfig.hoverDampingMs / 1000);
    const alpha = 1 - Math.exp(-Math.min(delta, 0.05) / tau);
    hoverYaw.current += (hoverTargetYaw.current - hoverYaw.current) * alpha;
    hover.rotation.y = hoverYaw.current;
    writeHoverDataset();
  });

  if (!object || !transform) return null;

  const center = presentationRig?.localCenter ?? [0, 0, 0];
  const radius = presentationRig?.localRadius ?? 0.12;

  return (
    <group
      ref={placementRef}
      name={`${config.id}-placement`}
      position={transform.position}
      rotation={[0, config.yaw, 0]}
    >
      <mesh
        ref={glowRef}
        position={[center[0], center[1] - radius * 0.22, center[2] - radius * 0.10]}
        renderOrder={-1}
        visible={false}
        frustumCulled={false}
        raycast={() => {}}
      >
        <planeGeometry args={[radius * 3.0, radius * 1.9]} />
        <meshBasicMaterial
          map={getPresentationGlowTexture()}
          transparent
          opacity={0}
          depthTest={false}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh
        ref={glowOverlayRef}
        position={[center[0], center[1] - radius * 0.30, center[2] + radius * 0.10]}
        renderOrder={2}
        visible={false}
        frustumCulled={false}
        raycast={() => {}}
      >
        <planeGeometry args={[radius * 4.8, radius * 2.8]} />
        <meshBasicMaterial
          map={getPresentationGlowTexture()}
          transparent
          opacity={0}
          depthTest={false}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>

      {/* Visual centre: hover yaw rotates here, so the model never drifts. */}
      <group ref={hoverRef} position={center}>
        {presentationRig && (
          <mesh
            onPointerDown={handlePointerDown}
            onClick={interactionAllowed ? handleClick : undefined}
            onDoubleClick={interactionAllowed ? handleClick : undefined}
            onPointerOver={handlePointerOver}
            onPointerMove={handlePointerMove}
            onPointerOut={handlePointerOut}
            visible={false}
          >
            <sphereGeometry args={[presentationRig.localRadius * 1.15, 10, 8]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        )}
        <group ref={orientationRef}>
          <group ref={feedbackRef}>
            <group position={[-center[0], -center[1], -center[2]]}>
              <group
                ref={modelRef}
                name={`${config.id}-model`}
                rotation={transform.localRotation}
                scale={config.scale}
              >
                <primitive
                  object={object}
                  onPointerDown={handlePointerDown}
                  onClick={interactionAllowed ? handleClick : undefined}
                  onDoubleClick={interactionAllowed ? handleClick : undefined}
                  onPointerOver={handlePointerOver}
                  onPointerMove={handlePointerMove}
                  onPointerOut={handlePointerOut}
                />
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}

/** Four static original props using the shared foreground-presentation path. */
export function KitchenProps(props: KitchenPropsProps) {
  return (
    <group name="kitchen-props">
      {kitchenPropsConfig.map((config) => (
        <KitchenProp key={config.id} config={config} {...props} />
      ))}
    </group>
  );
}
