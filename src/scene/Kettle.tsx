import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { useObjModel } from '../hooks/useObjModel';
import { useObjectAudio } from '../hooks/useObjectAudio';
import { kettleConfig } from '../config/kettleConfig';
import { kettleInteraction, type ObjectPresentationConfig } from '../config/interactions';
import type {
  InteractionCapture,
  ObjectPresentationPhase,
  ObjectTransformSnapshot,
  SoundEchoTrigger,
  Vector3Tuple,
} from '../app/experienceState';
import {
  BACKGROUND_LAYER,
  FOREGROUND_LAYER,
  disableLayerDeep,
  enableLayerDeep,
} from './renderLayers';
import { getPresentationGlowTexture } from './presentationGlowTexture';
import {
  addPresentationTransformTween,
  computePresentationTarget,
  type ObjectPresentationHandle,
} from './objectPresentation';

interface KettleProps {
  /** Register a callback so the entrance handler can ignore kettle clicks. */
  onInteract?: (handler: (capture?: InteractionCapture) => void) => void;
  /** Fires only after audio.play() has successfully started. */
  onSoundStart?: (echo: SoundEchoTrigger) => void;
  /** Fires when the recording ends, errors or is stopped. */
  onSoundEnd?: (audioId?: string) => void;
  /** True once the entrance transition has completed. */
  active: boolean;
  /** True only in PRESENTATION_ACTIVE with no competing wheel interaction. */
  hoverEnabled?: boolean;
  /** Pause all idle hover-scale response while another object is presented. */
  idleResponseEnabled?: boolean;
  /** Route clicks on a foreground Kettle through the shared selection manager. */
  onObjectSelect?: (objectId: string) => void;
  /** Disable invisible-target pointer-down while the Kettle is foregrounded. */
  isPresented?: boolean;
  /** Fires once the OBJ, MTL and every dependent texture are ready. */
  onModelReady?: (objectId: string) => void;
  onModelError?: (objectId: string, message: string) => void;
}


/** Imperative presentation control owned by App's explicit state machine. */
export interface KettlePresentationHandle extends ObjectPresentationHandle {
  /** Exposes the existing playback element for one shared analyser connection. */
  getAudioElement: () => HTMLAudioElement | null;
  /** Stops the existing audio pipeline when switching to another object. */
  stopAudio: () => void;
}

/**
 * The kettle — a separate OBJ/MTL group inside the kitchen.
 *
 * It is never part of the 500K PLY. Before presentation its live transform is
 * copied into a plain snapshot; the presentation system then owns position,
 * rotation and scale. Idle breathing and hover/pulse tweens are suspended for
 * the whole entering → active → returning lifecycle and resume only after the
 * object has been returned to that snapshot.
 *
 * Hover yaw accumulates relative horizontal pointer movement, clamped to a
 * ±35° range around the frontal orientation, with gentle damping. Pointer
 * leave keeps the last selected angle; re-entry is rebased so it never snaps.
 * The model sits inside a pivot at its own visual centre, so yaw never
 * translates it.
 */
export const Kettle = forwardRef<KettlePresentationHandle, KettleProps>(
  function Kettle(
    {
      onInteract,
      onSoundStart,
      onSoundEnd,
      active,
      hoverEnabled = false,
      idleResponseEnabled = true,
      onObjectSelect,
      isPresented = false,
      onModelReady,
      onModelError,
    },
    ref
  ) {
    const groupRef = useRef<THREE.Group>(null);
    const pivotRef = useRef<THREE.Group>(null);
    const glowRef = useRef<THREE.Mesh>(null);
    const glowOverlayRef = useRef<THREE.Mesh>(null);
    const [hovered, setHovered] = useState(false);
    const targetScale = useMemo(() => new THREE.Vector3(), []);

    const { camera, gl } = useThree();
    const presentationMode = useRef<ObjectPresentationPhase>('idle');
    const { playing, trigger, getAudioElement, stopAudio } = useObjectAudio(
      kettleInteraction,
      {
        asset: { url: kettleConfig.audioUrl, volume: kettleConfig.volume },
        onSoundStart,
        onSoundEnd,
        canStart: () => presentationMode.current === 'idle',
        preload: true,
        label: 'Kettle',
      }
    );
    const presentationTween = useRef<gsap.core.Timeline | null>(null);
    const capturedTransform = useRef<ObjectTransformSnapshot | null>(null);
    const presentationConfig = useRef<ObjectPresentationConfig | null>(null);
    const hoverEnabledRef = useRef(hoverEnabled);
    hoverEnabledRef.current = hoverEnabled;
    const hoverTargetYaw = useRef(0);
    const hoverYaw = useRef(0);
    const hoverActive = useRef(false);
    /** Null outside the stable hit area; rebased on re-entry, never on leave. */
    const previousHoverX = useRef<number | null>(null);
    /** Reused projection scratch: no per-pointer allocation. */
    const hoverCenter = useRef(new THREE.Vector3());
    const pivotWorld = useRef(new THREE.Vector3());
    const hoverRight = useRef(new THREE.Vector3());
    const hoverCenterNdc = useRef(new THREE.Vector3());
    const hoverEdgeNdc = useRef(new THREE.Vector3());
    const datasetFrame = useRef(0);

    /** Session reset only: unmount, presentation entry and audio-end return. */
    const resetHoverInput = useCallback(() => {
      hoverTargetYaw.current = 0;
      hoverActive.current = false;
      previousHoverX.current = null;
    }, []);

    const writeTransformDataset = useCallback(() => {
      const group = groupRef.current;
      if (!group) return;
      const fmt = (v: number) => v.toFixed(4);
      document.body.dataset.kettlePosition = [
        fmt(group.position.x),
        fmt(group.position.y),
        fmt(group.position.z),
      ].join(',');
      document.body.dataset.kettleRotation = [
        fmt(group.rotation.x),
        fmt(group.rotation.y),
        fmt(group.rotation.z),
      ].join(',');
      document.body.dataset.kettleScale = fmt(group.scale.x);
      document.body.dataset.kettlePresentation = presentationMode.current;
      const pivot = pivotRef.current;
      document.body.dataset.kettleHoverYaw = fmt(pivot?.rotation.y ?? 0);
      document.body.dataset.kettleHoverTarget = fmt(hoverTargetYaw.current);
      document.body.dataset.kettleHoverActive = String(hoverActive.current);
      if (pivot) {
        pivot.getWorldPosition(pivotWorld.current);
        document.body.dataset.kettlePivot = pivotWorld.current
          .toArray()
          .map(fmt)
          .join(',');
      }
    }, []);

    const handleLoaded = useCallback(() => {
      // The model's own transform is applied by the parent group.
    }, []);

    const handleReady = useCallback(() => {
      onModelReady?.(kettleInteraction.objectId);
    }, [onModelReady]);

    const handleError = useCallback((message: string) => {
      onModelError?.(kettleInteraction.objectId, message);
    }, [onModelError]);

    /**
     * Capture the original interaction synchronously, before audio.play().
     * Canvas-normalized coordinates keep the transparent long-press target
     * anchored to the same scene point after viewport resizes.
     */
    const captureInteraction = useCallback(
      (event: ThreeEvent<MouseEvent>): InteractionCapture => {
        const native = event.nativeEvent as MouseEvent | undefined;
        const rect = gl.domElement.getBoundingClientRect();
        const clientX =
          typeof native?.clientX === 'number' ? native.clientX : window.innerWidth / 2;
        const clientY =
          typeof native?.clientY === 'number' ? native.clientY : window.innerHeight / 2;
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
      },
      [gl]
    );

    const { object } = useObjModel(
      kettleConfig.objUrl,
      kettleConfig.mtlUrl,
      handleLoaded,
      handleReady,
      handleError
    );

    const boundingSphere = useMemo(() => {
      if (!object) return null;
      const box = new THREE.Box3().setFromObject(object);
      const sphere = new THREE.Sphere();
      box.getBoundingSphere(sphere);
      return sphere;
    }, [object]);

    // At rest the Kettle belongs in the blurred kitchen background, not the
    // sharp foreground pass. Presentation moves it between those layers.
    useEffect(() => {
      const group = groupRef.current;
      if (!group) return;
      enableLayerDeep(group, BACKGROUND_LAYER);
      disableLayerDeep(group, FOREGROUND_LAYER);
    }, [object, boundingSphere]);

    useEffect(() => () => {
      presentationTween.current?.kill();
      resetHoverInput();
      hoverYaw.current = 0;
      delete document.body.dataset.kettleHover;
      delete document.body.dataset.kettleHoverYaw;
      delete document.body.dataset.kettleHoverTarget;
      delete document.body.dataset.kettleHoverActive;
      delete document.body.dataset.kettlePivot;
      delete document.body.dataset.interactionObject;
      delete document.body.dataset.kettlePresentation;
    }, [resetHoverInput]);

    useEffect(() => {
      onInteract?.(trigger);
    }, [onInteract, trigger]);

    useEffect(() => {
      if (!import.meta.env.DEV) return;
      const w = window as unknown as { __wtrKettle?: unknown };
      w.__wtrKettle = object;
    }, [object]);

    useImperativeHandle(ref, () => ({
      getAudioElement,
      stopAudio,
      enter(config, onComplete) {
        const group = groupRef.current;
        if (!group || presentationMode.current !== 'idle') {
          onComplete?.();
          return;
        }

        capturedTransform.current = {
          position: group.position.toArray() as Vector3Tuple,
          rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
          scale: group.scale.toArray() as Vector3Tuple,
        };
        presentationConfig.current = config;
        presentationMode.current = 'entering';
        resetHoverInput();
        hoverYaw.current = 0;
        if (pivotRef.current) pivotRef.current.rotation.y = 0;
        disableLayerDeep(group, BACKGROUND_LAYER);
        enableLayerDeep(group, FOREGROUND_LAYER);
        writeTransformDataset();

        const target = computePresentationTarget(camera, config, group.rotation.order);
        const duration = config.enterDurationMs / 1000;
        presentationTween.current?.kill();
        presentationTween.current = gsap.timeline({
          onComplete: () => {
            presentationTween.current = null;
            presentationMode.current = 'active';
            writeTransformDataset();
            onComplete?.();
          },
        });
        addPresentationTransformTween(presentationTween.current, group, target, duration);

        const glowLayers = [
          { mesh: glowRef.current, opacity: 0.18 },
          { mesh: glowOverlayRef.current, opacity: 0.06 },
        ];
        glowLayers.forEach(({ mesh, opacity }) => {
          if (!mesh) return;
          const material = mesh.material as THREE.MeshBasicMaterial;
          mesh.visible = true;
          material.opacity = 0;
          presentationTween.current?.to(
            material,
            { opacity, duration, ease: 'power2.inOut' },
            0
          );
        });
      },

      returnToOriginal(config, onComplete) {
        const group = groupRef.current;
        const captured = capturedTransform.current;
        if (!group || !captured || presentationMode.current === 'idle') {
          onComplete?.();
          return;
        }

        presentationConfig.current = config;
        presentationMode.current = 'returning';
        resetHoverInput();
        writeTransformDataset();

        const duration = config.returnDurationMs / 1000;
        presentationTween.current?.kill();
        presentationTween.current = gsap.timeline({
          onComplete: () => {
            presentationTween.current = null;
            presentationMode.current = 'idle';
            capturedTransform.current = null;
            presentationConfig.current = null;
            if (glowRef.current) glowRef.current.visible = false;
            if (glowOverlayRef.current) glowOverlayRef.current.visible = false;
            disableLayerDeep(group, FOREGROUND_LAYER);
            enableLayerDeep(group, BACKGROUND_LAYER);
            writeTransformDataset();
            onComplete?.();
          },
        });
        const target = {
          position: new THREE.Vector3(...captured.position),
          rotation: new THREE.Euler(...captured.rotation, group.rotation.order),
          scale: new THREE.Vector3(...captured.scale),
        };
        addPresentationTransformTween(presentationTween.current, group, target, duration);

        [glowRef.current, glowOverlayRef.current].forEach((mesh) => {
          if (!mesh) return;
          presentationTween.current?.to(
            mesh.material as THREE.MeshBasicMaterial,
            { opacity: 0, duration, ease: 'power2.inOut' },
            0
          );
        });

        if (pivotRef.current) {
          presentationTween.current.to(
            pivotRef.current.rotation,
            { y: 0, duration, ease: 'power2.inOut' },
            0
          );
        }
      },
    }), [camera, getAudioElement, resetHoverInput, stopAudio, writeTransformDataset]);

    // Hover is pointer-delta based, never a drag. Suspending it (wheel or
    // story) only stops new input; the selected angle stays until session end.
    useEffect(() => {
      hoverEnabledRef.current = hoverEnabled;
      if (!hoverEnabled) {
        hoverActive.current = false;
        previousHoverX.current = null;
      }
    }, [hoverEnabled]);

    /**
     * Accumulate relative horizontal pointer movement into the target yaw.
     * The projected hit width only sets radians-per-pixel; the pointer's
     * absolute screen position never defines the angle. Re-entry rebases the
     * X reference, so entering the model cannot produce a jump.
     */
    const updateHoverYaw = useCallback(
      (event: ThreeEvent<PointerEvent>) => {
        const config = presentationConfig.current;
        const pivot = pivotRef.current;
        const group = groupRef.current;
        const native = event.nativeEvent as PointerEvent | undefined;
        if (!config || !pivot || !group || !native) return;
        if (presentationMode.current !== 'active' || !hoverEnabledRef.current) return;

        const rect = gl.domElement.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        const center = pivot.getWorldPosition(hoverCenter.current);
        hoverCenterNdc.current.copy(center).project(camera);
        if (hoverCenterNdc.current.z > 1) return;

        const radiusWorld = (boundingSphere?.radius ?? 0.27) * group.scale.x;
        hoverRight.current.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
        hoverEdgeNdc.current
          .copy(center)
          .addScaledVector(hoverRight.current, radiusWorld)
          .project(camera);

        const centerX =
          rect.left + (hoverCenterNdc.current.x * 0.5 + 0.5) * rect.width;
        const edgeX =
          rect.left + (hoverEdgeNdc.current.x * 0.5 + 0.5) * rect.width;
        const halfWidth = Math.max(24, Math.abs(edgeX - centerX));
        const maxYaw = THREE.MathUtils.degToRad(config.maxHoverYawDeg);
        const radiansPerPx = maxYaw / halfWidth;

        if (previousHoverX.current === null) {
          previousHoverX.current = native.clientX;
          hoverActive.current = true;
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
      },
      [boundingSphere, camera, gl]
    );

    // Idle breathing resumes only after the rig has handed the transform back.
    // During ACTIVE this loop writes only the pivot's yaw; GSAP exclusively
    // owns the rig's position/rotation/scale for entering and returning.
    useFrame((_, delta) => {
      const group = groupRef.current;
      if (!group) return;

      if (presentationMode.current !== 'idle') {
        if (presentationMode.current === 'active') {
          const pivot = pivotRef.current;
          const config = presentationConfig.current;
          if (pivot && config) {
            // Keep damping toward the retained target even after pointer
            // leave or inactivity; only a session reset clears it.
            const tau = Math.max(0.02, config.hoverDampingMs / 1000);
            const alpha = 1 - Math.exp(-Math.min(delta, 0.05) / tau);
            hoverYaw.current +=
              (hoverTargetYaw.current - hoverYaw.current) * alpha;
            pivot.rotation.y = hoverYaw.current;
          }
        }
        datasetFrame.current += 1;
        if (datasetFrame.current % 6 === 0) writeTransformDataset();
        return;
      }

      if (!idleResponseEnabled) return;

      // No idle bob or yaw drift: the base transform stays on the counter.
      // Hover-scale response remains a separate, intentional inspection cue.
      if (hovered && !playing) {
        targetScale.set(
          kettleConfig.scale * 1.03,
          kettleConfig.scale * 1.03,
          kettleConfig.scale * 1.03
        );
        group.scale.lerp(targetScale, 0.12);
      } else if (!playing) {
        targetScale.set(
          kettleConfig.scale,
          kettleConfig.scale,
          kettleConfig.scale
        );
        group.scale.lerp(targetScale, 0.1);
      }
    });

    const handlePointerDown = (event: ThreeEvent<PointerEvent>) => {
      // While another object is presented the Kettle is background scenery.
      if (!active) return;
      const native = event.nativeEvent as PointerEvent | undefined;
      // A press on the kettle is never a wheel long-press, and there is no
      // drag controller left to start a camera or object rotation.
      if (native) {
        (native as PointerEvent & { wtrNoWheel?: boolean }).wtrNoWheel = true;
      }
      document.body.dataset.interactionObject = kettleInteraction.objectId;
    };

    const handlePointerMove = (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation();
      updateHoverYaw(event);
    };

    const handleClick = (event: ThreeEvent<MouseEvent>) => {
      const pressedId = event.nativeEvent.detail > 0
        ? document.body.dataset.interactionObject
        : undefined;
      if (pressedId && pressedId !== kettleInteraction.objectId) return;
      event.stopPropagation();
      if (!active) return;
      if (presentationMode.current === 'idle') {
        trigger(captureInteraction(event));
      } else {
        onObjectSelect?.(kettleInteraction.objectId);
      }
    };

    const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
      if (!active) return;
      event.stopPropagation();
      setHovered(true);
      // Entering only records a reference; it never changes the yaw target.
      const native = event.nativeEvent as PointerEvent | undefined;
      previousHoverX.current = native?.clientX ?? null;
      hoverActive.current = true;
      document.body.dataset.kettleHover = 'true';
      document.body.dataset.interactionObject = kettleInteraction.objectId;
    };

    const handlePointerOut = () => {
      setHovered(false);
      delete document.body.dataset.kettleHover;
      delete document.body.dataset.interactionObject;
      // Leaving only stops new input. The selected angle is retained until
      // the presentation session ends; re-entry is rebased from its own X.
      previousHoverX.current = null;
      hoverActive.current = false;
      writeTransformDataset();
    };

    const localCenter = kettleConfig.presentation.localCenter;
    const modelOffset: [number, number, number] = [
      -localCenter[0],
      -localCenter[1],
      -localCenter[2],
    ];

    return (
      <group
        ref={groupRef}
        position={kettleConfig.position}
        rotation={kettleConfig.rotation}
        scale={kettleConfig.scale}
      >
        {/*
         * v2.10: a soft white presentation glow replaces the former dark
         * shadow cue. It lives in the foreground layer and is only visible
         * for the entering → active → returning lifecycle.
         */}
        <mesh
          ref={glowRef}
          position={[localCenter[0], localCenter[1] - 0.06, localCenter[2] - 0.05]}
          renderOrder={-1}
          visible={false}
          frustumCulled={false}
        >
          <planeGeometry args={[0.82, 0.52]} />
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
        {/*
         * A wider, much weaker outer glow. It fades gradually into the dark
         * particle environment without forming a visible halo or outline.
         */}
        <mesh
          ref={glowOverlayRef}
          position={[localCenter[0], localCenter[1] - 0.10, localCenter[2] + 0.06]}
          renderOrder={2}
          visible={false}
          frustumCulled={false}
        >
          <planeGeometry args={[1.32, 0.76]} />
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
        {/*
         * ObjectPresentationRig → RotationPivot → KettleModel.
         * The pivot is at the measured visual centre, so yaw cannot move the
         * model on screen. The inner group cancels that offset at rest.
         */}
        <group ref={pivotRef} position={localCenter}>
          <group position={modelOffset}>
            {object && (
              <primitive
                object={object}
                onPointerDown={handlePointerDown}
                onClick={handleClick}
                onDoubleClick={handleClick}
              />
            )}

            {/* Invisible primary-hit sphere: the OBJ's spout and handle are
                thin. It is the single stable source of hover enter/move/leave,
                so model rotation cannot create enter/leave flicker. */}
            {boundingSphere && (
              <mesh
                position={[
                  boundingSphere.center.x,
                  boundingSphere.center.y,
                  boundingSphere.center.z,
                ]}
                onPointerDown={isPresented ? undefined : handlePointerDown}
                onPointerMove={handlePointerMove}
                onClick={handleClick}
                onDoubleClick={handleClick}
                onPointerOver={handlePointerOver}
                onPointerOut={handlePointerOut}
                visible={false}
              >
                <sphereGeometry args={[boundingSphere.radius * 1.15, 8, 8]} />
                <meshBasicMaterial transparent opacity={0} depthWrite={false} />
              </mesh>
            )}
          </group>
        </group>
      </group>
    );
  }
);
