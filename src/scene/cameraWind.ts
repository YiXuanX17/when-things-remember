/**
 * Shared, allocation-free camera forward-translation signal for the kitchen
 * point-cloud displacement field.
 *
 * CameraController is the only writer: it reports the signed world-space
 * forward distance applied in the current frame. KitchenPointCloud is the
 * only reader and turns those distances into a clamped push impulse.
 * This reuses the existing camera/dolly path and never adds a pointer
 * listener, React state update, geometry or second render pipeline.
 */

export interface CameraPushInput {
  /** Positive forward translation in world units this frame; backward is ignored. */
  forwardDistance: number;
}

const input: CameraPushInput = { forwardDistance: 0 };
let enabled = false;

/** Called only by CameraController when camera control is live. */
export function setCameraPushEnabled(next: boolean): void {
  enabled = next;
  if (!enabled) resetCameraPush();
}

/** Called only by CameraController after it has moved the camera. */
export function reportCameraPush(forwardDistance: number): void {
  if (!enabled || !Number.isFinite(forwardDistance)) return;
  input.forwardDistance = Math.max(0, forwardDistance);
}

/** Copy the latest forward distance into a reused read buffer; no allocation. */
export function readCameraPush(out: CameraPushInput): void {
  out.forwardDistance = input.forwardDistance;
}

/** Freeze/resume and scripted transitions must not accumulate a push. */
export function resetCameraPush(): void {
  input.forwardDistance = 0;
}
