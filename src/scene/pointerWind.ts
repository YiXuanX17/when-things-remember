/**
 * Shared, allocation-free pointer signal for the kitchen point-cloud
 * displacement field.
 *
 * KitchenPointCloud attaches the only pointer listener. It reports the live
 * canvas-normalised pointer position plus the travel since the previous frame;
 * the component turns that into a clamped local impulse and projects the
 * pointer into the PLY's own coordinate space. The existing GPU shader is the
 * only place any per-particle displacement is computed.
 */

export interface PointerWindInput {
  /** Pointer X in canvas normalized device coordinates (-1..1). */
  ndcX: number;
  /** Pointer Y in canvas normalized device coordinates (-1..1, up positive). */
  ndcY: number;
  /** Travel since the previous read, measured in canvas-height units. */
  travel: number;
}

const input: PointerWindInput = { ndcX: 0, ndcY: 0, travel: 0 };
let enabled = false;
let hasOrigin = false;
let lastClientX = 0;
let lastClientY = 0;

/** Called by KitchenPointCloud while look input and the background are live. */
export function setPointerWindEnabled(next: boolean): void {
  enabled = next;
  if (!enabled) resetPointerWind();
  else hasOrigin = false;
}

/** Records one pointer sample; no React state and no per-particle work. */
export function reportPointerWind(event: PointerEvent, canvas: HTMLElement): void {
  if (!enabled) return;
  const rect = canvas.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const unit = Math.max(rect.height, 1);
  if (hasOrigin) {
    const dx = (event.clientX - lastClientX) / unit;
    const dy = (event.clientY - lastClientY) / unit;
    input.travel += Math.hypot(dx, dy);
  }
  lastClientX = event.clientX;
  lastClientY = event.clientY;
  hasOrigin = true;

  input.ndcX = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
  input.ndcY = Math.max(-1, Math.min(1, 1 - ((event.clientY - rect.top) / rect.height) * 2));
}

/** Copies the latest pointer state into a reused buffer and consumes travel. */
export function readPointerWind(out: PointerWindInput): void {
  out.ndcX = input.ndcX;
  out.ndcY = input.ndcY;
  out.travel = input.travel;
  input.travel = 0;
}

/** Freeze/resume and pointer exit must not create a phantom impulse. */
export function resetPointerWind(): void {
  input.travel = 0;
  hasOrigin = false;
}
