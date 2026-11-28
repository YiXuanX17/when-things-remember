import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { cameraConfig } from '../config/cameraConfig';
import { CameraLookInput, type LookDelta } from './cameraInput';
import {
  reportCameraPush,
  resetCameraPush,
  setCameraPushEnabled,
} from './cameraWind';

/** World up, used for yaw and for deriving the camera's right axis. */
const UP = new THREE.Vector3(0, 1, 0);

interface CameraControllerProps {
  /** When true the camera accepts look input and the wheel can zoom. */
  enabled: boolean;
  /** Called every frame with the live camera state. */
  onUpdate?: (state: {
    camera: THREE.PerspectiveCamera;
    target: THREE.Vector3;
  }) => void;
  /** When true, wheel input is ignored (used while the Memory Wheel is open). */
  zoomLocked?: boolean;
  /**
   * The shared look-at target. The entrance transition and this controller
   * read and write the same object, so hand-back cannot disagree about it.
   */
  target?: THREE.Vector3;
  /**
   * While the entrance transition owns the camera, the controller stands
   * down entirely; otherwise its base offset would cancel the animation.
   */
  suspended?: boolean;
}

/**
 * One camera, one active input method.
 *
 * Ordinary pointer movement supplies incremental deltas and is active as soon
 * as the experience is live. It feeds the CameraLookInput accumulator, and
 * this controller owns smoothing, independent ±75° yaw / ±45° pitch clamping
 * and the final transform. Stopping the mouse holds the current orientation —
 * there is no centre seeking and no automatic return to neutral.
 *
 * Scrolling still dollies along the neutral view axis.
 */
export function CameraController({
  enabled,
  onUpdate,
  zoomLocked = false,
  suspended = false,
  target: sharedTarget,
}: CameraControllerProps) {
  const { camera, gl } = useThree();

  const localTarget = useRef(new THREE.Vector3(...cameraConfig.target));
  /** Shared target object, also written by the entrance transition. */
  const target = sharedTarget ?? localTarget.current;

  /** Accumulated, smoothed yaw/pitch offsets from the Phase 11 neutral view. */
  const yaw = useRef(0);
  const pitch = useRef(0);
  const targetYaw = useRef(0);
  const targetPitch = useRef(0);
  /** Last world position, for actual forward dolly movement; no new input path. */
  const previousCameraPosition = useRef(
    new THREE.Vector3(...cameraConfig.initialPosition)
  );
  /** Reused displacement vector: no per-frame allocation. */
  const cameraDisplacement = useRef(new THREE.Vector3());
  /** Previous applied view direction, for signed forward-distance projection. */
  const previousCameraForward = useRef(
    new THREE.Vector3(...cameraConfig.target)
      .sub(new THREE.Vector3(...cameraConfig.initialPosition))
      .normalize()
  );

  /** Reused output object: no per-frame allocation for look deltas. */
  const input = useRef(new CameraLookInput());
  const lookDelta = useRef<LookDelta>({ yaw: 0, pitch: 0 });

  /** Zoom factor, 1 = the entrance distance. */
  const zoom = useRef(1);
  const targetZoom = useRef(1);

  /** Offset from target to camera, re-anchored only after the entrance. */
  const baseOffset = useRef(
    new THREE.Vector3(
      cameraConfig.initialPosition[0] - cameraConfig.target[0],
      cameraConfig.initialPosition[1] - cameraConfig.target[1],
      cameraConfig.initialPosition[2] - cameraConfig.target[2]
    )
  );

  const maxYaw = THREE.MathUtils.degToRad(cameraConfig.maxYawDeg);
  const maxPitch = THREE.MathUtils.degToRad(cameraConfig.maxPitchDeg);

  /* ---------------------------------------------------------------- *
   * Input acquisition and wheel zoom
   * ---------------------------------------------------------------- */

  useEffect(() => input.current.attach(gl.domElement), [gl]);

  useEffect(() => {
    input.current.setFrozen(!enabled);
    setCameraPushEnabled(enabled && !suspended);
    if (!enabled) {
      // Freeze exactly where the camera is; do not apply hidden movement.
      targetYaw.current = yaw.current;
      targetPitch.current = pitch.current;
      targetZoom.current = zoom.current;
      previousCameraPosition.current.copy(camera.position);
      previousCameraForward.current.copy(target).sub(camera.position).normalize();
    }
  }, [camera, enabled, suspended, target]);

  useEffect(() => {
    const element = gl.domElement;

    const onWheel = (event: WheelEvent) => {
      if (!enabled || zoomLocked) return;
      event.preventDefault();
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      targetZoom.current = THREE.MathUtils.clamp(
        targetZoom.current + delta * cameraConfig.zoomSpeed,
        cameraConfig.minZoomFactor,
        cameraConfig.maxZoomFactor
      );
    };

    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, [gl, enabled, zoomLocked]);

  /* ---------------------------------------------------------------- *
   * Per-frame integration
   * ---------------------------------------------------------------- */

  useFrame((_, delta) => {
    // Drop input during the entrance and wheel/story freezes.
    if (suspended || !enabled) {
      input.current.clear();
      previousCameraPosition.current.copy(camera.position);
      previousCameraForward.current.copy(target).sub(camera.position).normalize();
      return;
    }

    const dt = Math.min(delta, 0.05);

    const look = lookDelta.current;
    input.current.consume(look);
    if (look.yaw !== 0 || look.pitch !== 0) {
      targetYaw.current = THREE.MathUtils.clamp(
        targetYaw.current + look.yaw,
        -maxYaw,
        maxYaw
      );
      targetPitch.current = THREE.MathUtils.clamp(
        targetPitch.current + look.pitch,
        -maxPitch,
        maxPitch
      );
    }

    // Damped, frame-rate-independent response to the accumulated look target.
    const alpha = 1 - Math.exp(-cameraConfig.lookDampingPerSecond * dt);
    yaw.current = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(yaw.current, targetYaw.current, alpha),
      -maxYaw,
      maxYaw
    );
    pitch.current = THREE.MathUtils.clamp(
      THREE.MathUtils.lerp(pitch.current, targetPitch.current, alpha),
      -maxPitch,
      maxPitch
    );

    zoom.current = THREE.MathUtils.lerp(
      zoom.current,
      targetZoom.current,
      cameraConfig.damping * (dt * 60)
    );

    const offset = baseOffset.current.clone().multiplyScalar(zoom.current);
    camera.position.copy(target).add(offset);

    const viewDir = baseOffset.current.clone().normalize().negate();
    viewDir.applyAxisAngle(UP, yaw.current);

    // Right axis stays perpendicular to the view and world up: no roll.
    const right = new THREE.Vector3().crossVectors(viewDir, UP).normalize();
    viewDir.applyAxisAngle(right, pitch.current);

    camera.lookAt(camera.position.clone().add(viewDir));

    // Only real dolly/forward movement reaches here: yaw and pitch rotate the
    // view without moving the camera position. Dotting the world-position
    // delta with the previously applied view direction gives signed forward
    // distance; the point-cloud field turns accumulated distance into a push.
    cameraDisplacement.current.copy(camera.position).sub(previousCameraPosition.current);
    reportCameraPush(cameraDisplacement.current.dot(previousCameraForward.current));
    previousCameraForward.current.copy(viewDir);
    previousCameraPosition.current.copy(camera.position);

    onUpdate?.({ camera: camera as THREE.PerspectiveCamera, target });
  });

  /*
   * Re-anchor only when the entrance hands the camera back. This preserves
   * the Phase 11 pose as neutral; mode switches and freezes never reset it.
   */
  useEffect(() => {
    if (suspended) return;

    baseOffset.current.copy(camera.position).sub(target);
    yaw.current = 0;
    pitch.current = 0;
    targetYaw.current = 0;
    targetPitch.current = 0;
    zoom.current = 1;
    targetZoom.current = 1;
    input.current.clear();
    resetCameraPush();
    previousCameraPosition.current.copy(camera.position);
    previousCameraForward.current.copy(target).sub(camera.position).normalize();
  }, [suspended, camera, target]);

  return null;
}
