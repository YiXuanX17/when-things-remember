import { cameraConfig } from '../config/cameraConfig';

/**
 * Phase 12 unified look-input acquisition.
 *
 * Input sources only report movement; they do not own camera state. The same
 * pending yaw/pitch accumulators are consumed by CameraController, which does
 * the smoothing, independent axis clamping and final camera transform.
 *
 * Sources:
 *  - `pointer`: incremental clientX/clientY deltas. v2.8 removes every
 *    alternative look mode; ordinary pointer tracking is always active.
 *  - `motion`: reserved for a future MediaPipe adapter. It supplies already
 *    signed yaw/pitch radians, so no webcam, permission or tracking code is
 *    introduced here.
 */
export type LookInputSource = 'pointer' | 'motion';

export interface LookDelta {
  /** Camera-signed yaw change in radians (positive looks left). */
  yaw: number;
  /** Camera-signed pitch change in radians (positive looks up). */
  pitch: number;
}

const DEG_TO_RAD = Math.PI / 180;
const YAW_PER_PX = cameraConfig.lookYawDegPerPx * DEG_TO_RAD;
const PITCH_PER_PX = cameraConfig.lookPitchDegPerPx * DEG_TO_RAD;

/** No allocation per frame: this object is reused by the controller. */
const EMPTY_DELTA: LookDelta = { yaw: 0, pitch: 0 };

export class CameraLookInput {
  private readonly pending: LookDelta = { ...EMPTY_DELTA };
  private lastX: number | null = null;
  private lastY: number | null = null;
  private frozen = false;

  /**
   * Feed relative movement into the shared accumulator. Pointer sources send
   * pixels; the future motion source sends camera-signed radians directly.
   */
  addRelativeLook(source: LookInputSource, dx: number, dy: number): void {
    if (this.frozen || !Number.isFinite(dx) || !Number.isFinite(dy)) return;
    if (source === 'motion') {
      this.pending.yaw += dx;
      this.pending.pitch += dy;
      return;
    }
    // Existing camera convention: right/down pointer movement looks right/down.
    this.pending.yaw -= dx * YAW_PER_PX;
    this.pending.pitch -= dy * PITCH_PER_PX;
  }

  /** Copy the accumulated look delta out and clear it. */
  consume(out: LookDelta): void {
    out.yaw = this.pending.yaw;
    out.pitch = this.pending.pitch;
    this.pending.yaw = 0;
    this.pending.pitch = 0;
  }

  /** Drop movement that must not be applied after a freeze. */
  clear(): void {
    this.pending.yaw = 0;
    this.pending.pitch = 0;
  }

  /** Rebase the ordinary-pointer reference so re-entry never jumps. */
  rebasePointer(x: number, y: number): void {
    this.lastX = x;
    this.lastY = y;
  }

  setFrozen(frozen: boolean): void {
    if (this.frozen === frozen) return;
    this.frozen = frozen;
    this.clear();
    this.lastX = null;
    this.lastY = null;
  }

  /** Attach the ordinary pointer source once; returns a detach function. */
  attach(element: HTMLElement): () => void {
    const onPointerMove = (event: PointerEvent) => {
      if (
        this.frozen ||
        event.pointerType === 'touch' ||
        event.buttons !== 0
      ) return;

      if (this.lastX === null || this.lastY === null) {
        this.rebasePointer(event.clientX, event.clientY);
        return;
      }
      const dx = event.clientX - this.lastX;
      const dy = event.clientY - this.lastY;
      this.rebasePointer(event.clientX, event.clientY);
      this.addRelativeLook('pointer', dx, dy);
    };

    const onPointerLeave = () => {
      // Keep the current view and rebase on re-entry rather than resetting it.
      this.lastX = null;
      this.lastY = null;
    };

    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerleave', onPointerLeave);

    return () => {
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerleave', onPointerLeave);
    };
  }
}
