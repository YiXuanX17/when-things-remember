/**
 * Central configuration for the kettle — its placement in the kitchen
 * and the feedback it gives when the sound is triggered.
 */

import { assetUrl } from './assetUrl';

export const kettleConfig = {
  /**
   * The kettle asset and its material sidecar.
   *
   * Both are byte-identical copies of the source files at
   *   ~/Desktop/when things remember/kettle/
   */
  objUrl: assetUrl('assets/kettle/Tea%20kettle.obj.gz'),
  mtlUrl: assetUrl('assets/kettle/Tea_kettle.mtl'),

  /**
   * Grounded on the measured forward island-countertop contact near
   * [0.35852, -2.03545, -0.50029]. The lowest OBJ vertices are centred there
   * after the existing -0.9 yaw and 0.676 base scale, retaining the requested
   * 130% base scale and separate absolute foreground scale target.
   */
  position: [0.55731, -2.07090, -0.60704] as [number, number, number],
  rotation: [0, -0.9, 0] as [number, number, number],
  scale: 0.676,

  /** Subtle feedback when the sound is triggered. */
  pulseScale: 1.07,
  pulseDuration: 0.55,

  /** Playback volume for the kettle recording. */
  volume: 0.85,

  /**
   * The prepared kettle recording.
   *
   * A byte-identical copy of the source file at
   *   ~/Desktop/when things remember/kettle_sound.wav
   * — 16-bit PCM, 48 kHz, stereo, 75.8 s.
   */
  audioUrl: assetUrl('assets/audio/kettle_sound.m4a'),

  /**
   * Existing Memory Wheel fragment associated with this recording. The
   * Sound Echo long-press uses this id rather than a duplicated index.
   */
  memoryId: 'kettle',

  /**
   * v2.9.1 foreground presentation. Measured from the unmodified OBJ bounds:
   * local centre [-0.19286, 0.15712, 0.22467], radius about 0.27. The target
   * puts that visual centre in front of the frozen camera; the group position
   * is derived from this centre, never hardcoded into the rig.
   *
   * The presentation scale is exactly 3.0x the original v2.9 target (1.0),
   * per the v2.9.1 override. Distance is increased so the enlarged model
   * still fits the viewport with margin; the scale itself is not reduced.
   */
  presentation: {
    distance: 2.0,
    horizontalOffset: -0.03,
    verticalOffset: -0.02,
    scale: 3.0,
    localCenter: [-0.1928565, 0.157122, 0.224665] as [number, number, number],
    rotationOffsetDeg: [0, 0, 0] as [number, number, number],
    enterDurationMs: 1100,
    returnDurationMs: 900,
    /**
     * Relative pointer-delta hover inspection around the visual centre.
     * Sensitivity is derived from the projected hit-area width, so a full
     * traverse still spans ±35°. Pointer leave keeps the last selected angle.
     */
    maxHoverYawDeg: 35,
    hoverDampingMs: 220,
    frost: {
      strength: 0.85,
      expand: 0.2,
      durationMs: 900,
    },
  },
} as const;
