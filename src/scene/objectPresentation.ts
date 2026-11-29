import * as THREE from 'three';
import gsap from 'gsap';
import type {
  ObjectPresentationConfig,
} from '../config/interactions';
import type { ObjectTransformSnapshot } from '../app/experienceState';
import type { AudioPlaybackClock } from '../audio/sharedAudio';
import {
  BACKGROUND_LAYER,
  FOREGROUND_LAYER,
  disableLayerDeep,
  enableLayerDeep,
} from './renderLayers';

const IDENTITY_QUATERNION = new THREE.Quaternion();

export interface ObjectPresentationHandle {
  enter: (config: ObjectPresentationConfig, onComplete?: () => void) => void;
  returnToOriginal: (
    config: ObjectPresentationConfig,
    onComplete?: () => void
  ) => void;
  /** Present only when an original recording is mapped to this object. */
  getAudioElement?: () => HTMLAudioElement | null;
  /** Unified clock for media-element and decoded-buffer playback. */
  getAudioClock?: () => AudioPlaybackClock | null;
  /** Stops that recording through the shared playback architecture. */
  stopAudio?: () => void;
  dispose?: () => void;
}

export interface PresentationGlowLayer {
  mesh: THREE.Mesh | null;
  opacity: number;
}

export interface ObjectPresentationRigOptions {
  groupRef: { current: THREE.Group | null };
  camera: THREE.Camera;
  /** Props normally participate in the blurred background layer while idle. */
  backgroundLayer?: number;
  glowLayers?: readonly PresentationGlowLayer[];
  /** Nested groups that own click feedback, surface orientation and hover yaw. */
  feedbackRef?: { current: THREE.Object3D | null };
  orientationRef?: { current: THREE.Object3D | null };
  hoverRef?: { current: THREE.Object3D | null };
  /** Foreground-only quaternion for this model's important surface. */
  foregroundQuaternion?: THREE.Quaternion;
}

export interface PresentationTarget {
  position: THREE.Vector3;
  rotation: THREE.Euler;
  scale: THREE.Vector3;
}

export function captureObjectTransform(group: THREE.Object3D): ObjectTransformSnapshot {
  return {
    position: group.position.toArray() as [number, number, number],
    rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
    scale: group.scale.toArray() as [number, number, number],
  };
}

/** Calculate the same camera-relative target used by the existing Kettle rig. */
export function computePresentationTarget(
  camera: THREE.Camera,
  config: ObjectPresentationConfig,
  rotationOrder: THREE.EulerOrder = 'XYZ'
): PresentationTarget {
  const forward = new THREE.Vector3();
  camera.getWorldDirection(forward);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();

  const visualCenter = camera.position.clone()
    .addScaledVector(forward, config.distance)
    .addScaledVector(right, config.horizontalOffset)
    .addScaledVector(up, config.verticalOffset);

  const offset = new THREE.Quaternion().setFromEuler(
    new THREE.Euler(
      THREE.MathUtils.degToRad(config.rotationOffsetDeg[0]),
      THREE.MathUtils.degToRad(config.rotationOffsetDeg[1]),
      THREE.MathUtils.degToRad(config.rotationOffsetDeg[2]),
      'YXZ'
    )
  );
  const targetQuaternion = camera.quaternion.clone().multiply(offset);
  const localCenter = new THREE.Vector3(...config.localCenter)
    .multiplyScalar(config.scale)
    .applyQuaternion(targetQuaternion);
  const position = visualCenter.sub(localCenter);
  const rotation = new THREE.Euler().setFromQuaternion(targetQuaternion, rotationOrder);

  return {
    position,
    rotation,
    scale: new THREE.Vector3(config.scale, config.scale, config.scale),
  };
}

/** Add the shared position/rotation/scale tween to a caller-owned timeline. */
export function addPresentationTransformTween(
  timeline: gsap.core.Timeline,
  group: THREE.Object3D,
  target: PresentationTarget,
  durationSeconds: number,
  atSeconds = 0
): void {
  timeline
    .to(group.position, {
      x: target.position.x,
      y: target.position.y,
      z: target.position.z,
      duration: durationSeconds,
      ease: 'power2.inOut',
    }, atSeconds)
    .to(group.rotation, {
      x: target.rotation.x,
      y: target.rotation.y,
      z: target.rotation.z,
      duration: durationSeconds,
      ease: 'power2.inOut',
    }, atSeconds)
    .to(group.scale, {
      x: target.scale.x,
      y: target.scale.y,
      z: target.scale.z,
      duration: durationSeconds,
      ease: 'power2.inOut',
    }, atSeconds);
}

/**
 * A single reusable presentation rig for static kitchen props. The Kettle
 * keeps its audio/hover-specific wrapper but uses these same target and tween
 * helpers. Every rig snapshots its own transform and restores it exactly.
 */
export function createObjectPresentationHandle(
  options: ObjectPresentationRigOptions
): ObjectPresentationHandle {
  let captured: ObjectTransformSnapshot | null = null;
  let timeline: gsap.core.Timeline | null = null;
  let active = false;
  const backgroundLayer = options.backgroundLayer ?? BACKGROUND_LAYER;

  const setLayers = (group: THREE.Group, presented: boolean) => {
    if (presented) {
      if (backgroundLayer >= 0) disableLayerDeep(group, backgroundLayer);
      enableLayerDeep(group, FOREGROUND_LAYER);
    } else {
      disableLayerDeep(group, FOREGROUND_LAYER);
      if (backgroundLayer >= 0) enableLayerDeep(group, backgroundLayer);
    }
  };

  const setGlow = (visible: boolean, opacity: number) => {
    options.glowLayers?.forEach(({ mesh }) => {
      if (!mesh) return;
      mesh.visible = visible;
      (mesh.material as THREE.MeshBasicMaterial).opacity = opacity;
    });
  };

  const resetNested = () => {
    const feedback = options.feedbackRef?.current;
    const orientation = options.orientationRef?.current;
    const hover = options.hoverRef?.current;
    if (feedback) {
      feedback.scale.setScalar(1);
      feedback.position.set(0, 0, 0);
    }
    orientation?.quaternion.identity();
    if (hover) hover.rotation.y = 0;
  };

  return {
    enter(config, onComplete) {
      const group = options.groupRef.current;
      if (!group || active) {
        onComplete?.();
        return;
      }

      captured = captureObjectTransform(group);
      active = true;
      resetNested();
      setLayers(group, true);
      setGlow(true, 0);

      const duration = config.enterDurationMs / 1000;
      const feedback = options.feedbackRef?.current;
      // Stage 1 is a small, immediate press cue. Stage 2 waits only until
      // that cue has begun; the foreground move itself is the existing
      // eased transform tween, not a teleport.
      const feedbackDelay = feedback ? 0.12 : 0;
      const target = computePresentationTarget(options.camera, config, group.rotation.order);
      timeline?.kill();
      timeline = gsap.timeline({
        onComplete: () => {
          timeline = null;
          onComplete?.();
        },
      });
      if (feedback) {
        timeline
          .to(feedback.scale, {
            x: 1.04, y: 1.04, z: 1.04, duration: 0.1, ease: 'power2.out',
          }, 0)
          .to(feedback.scale, {
            x: 1, y: 1, z: 1, duration: 0.18, ease: 'power2.inOut',
          }, 0.1)
          .to(feedback.position, {
            y: -0.012, duration: 0.1, ease: 'power2.out',
          }, 0)
          .to(feedback.position, {
            y: 0, duration: 0.18, ease: 'power2.inOut',
          }, 0.1);
      }
      addPresentationTransformTween(
        timeline,
        group,
        target,
        duration,
        feedbackDelay
      );
      const orientation = options.orientationRef?.current;
      const foreground = options.foregroundQuaternion;
      if (orientation && foreground) {
        const proxy = { t: 0 };
        timeline.to(proxy, {
          t: 1,
          duration,
          ease: 'power2.inOut',
          onUpdate: () => {
            orientation.quaternion.slerpQuaternions(IDENTITY_QUATERNION, foreground, proxy.t);
          },
        }, feedbackDelay);
      }
      options.glowLayers?.forEach(({ mesh, opacity }) => {
        if (!mesh) return;
        timeline?.to(
          mesh.material as THREE.MeshBasicMaterial,
          { opacity, duration, ease: 'power2.inOut' },
          feedbackDelay
        );
      });
    },

    returnToOriginal(config, onComplete) {
      const group = options.groupRef.current;
      if (!group || !captured || !active) {
        onComplete?.();
        return;
      }

      const snapshot = captured;
      const duration = config.returnDurationMs / 1000;
      const orientation = options.orientationRef?.current;
      const hover = options.hoverRef?.current;
      timeline?.kill();
      timeline = gsap.timeline({
        onComplete: () => {
          timeline = null;
          active = false;
          captured = null;
          resetNested();
          setLayers(group, false);
          setGlow(false, 0);
          onComplete?.();
        },
      });
      addPresentationTransformTween(timeline, group, {
        position: new THREE.Vector3(...snapshot.position),
        rotation: new THREE.Euler(...snapshot.rotation, group.rotation.order),
        scale: new THREE.Vector3(...snapshot.scale),
      }, duration);
      if (orientation) {
        const start = orientation.quaternion.clone();
        const proxy = { t: 0 };
        timeline.to(proxy, {
          t: 1,
          duration,
          ease: 'power2.inOut',
          onUpdate: () => {
            orientation.quaternion.slerpQuaternions(start, IDENTITY_QUATERNION, proxy.t);
          },
        }, 0);
      }
      if (hover) {
        timeline.to(hover.rotation, { y: 0, duration, ease: 'power2.inOut' }, 0);
      }
      options.glowLayers?.forEach(({ mesh }) => {
        if (!mesh) return;
        timeline?.to(
          mesh.material as THREE.MeshBasicMaterial,
          { opacity: 0, duration, ease: 'power2.inOut' },
          0
        );
      });
    },

    dispose() {
      timeline?.kill();
      timeline = null;
    },
  };
}
