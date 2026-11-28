/**
 * Interior framing calibrated in PRD A. The measured pre-edit distance was
 * D0_current = 1.977980 world units; both poses now sit at D0_new =
 * 0.90 * D0_current = 1.780182. The eye is raised by 0.02 * H (+0.056548)
 * and the view is tilted 5 degrees further down than the old neutral view;
 * each look-at target is recomputed so the camera-to-target distance stays
 * exactly D0_new. The entrance still translates position AND target equally.
 *
 * Zoom factors multiply the same target->eye offset. v1.1 extends the
 * forward range to 0.64 D0 and shortens the backward range to 1.08375 D0;
 * the neutral pose itself is untouched.
 */
function readOverride(key: string): [number, number, number] | null {
  if (!import.meta.env.DEV) return null;
  const raw = new URLSearchParams(window.location.search).get(key);
  if (!raw) return null;
  const values = raw.split(',').map(Number);
  return values.length === 3 && values.every(Number.isFinite)
    ? values as [number, number, number] : null;
}
export const cameraConfig = {
  fov: 55, near: 0.01, far: 100,
  initialPosition: readOverride('cam') ?? [0.1681, -1.719452, 0.94985] as [number, number, number],
  target: readOverride('target') ?? [-0.019616, -1.838711, -0.816385] as [number, number, number],
  enterPosition: [0.15964, -1.719452, 0.8703] as [number, number, number],
  enterTarget: [-0.028076, -1.838711, -0.895935] as [number, number, number],
  /*
   * Ordinary look limits: independent per axis, no radial cap.
   * v1.1 expanded horizontal travel from ±45° to ±75°; vertical travel stays
   * at ±45°. v2.8 keeps these bounds for the only remaining input mode.
   */
  maxYawDeg: 75,
  maxPitchDeg: 45,
  /**
   * Relative look gain, in degrees per pixel of mouse movement. Incremental
   * input replaces the old centre-referenced mapping: stopping the mouse now
   * holds the current orientation instead of easing back to neutral.
   */
  lookYawDegPerPx: 0.06,
  lookPitchDegPerPx: 0.05,
  /**
   * Frame-rate-independent exponential response for accumulated look deltas.
   * 3.5/s gives a ~286ms time constant and roughly 0.65s to reach 90% of a
   * new target, with no overshoot. This changes response smoothness only.
   */
  lookDampingPerSecond: 3.5,
  /*
   * v1.1 zoom limits, measured against the unchanged Phase 11 D0 = 1.780181:
   * min = 0.64 D0 = 1.139316 (20% more forward travel than the old 0.80 D0);
   * max = 1.08375 D0 = 1.929272 (15% less backward travel than the old
   * 1.275 D0). The neutral distance and initial pose remain D0.
   */
  minZoomFactor: 0.64, maxZoomFactor: 1.08375,
  damping: 0.08, zoomSpeed: 0.0011,
} as const;
