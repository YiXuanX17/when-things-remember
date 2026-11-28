/**
 * The explicit experience state model.
 *
 * The previous implementation used a set of loosely related booleans
 * (`entered`, `transitioning`, `wheelOpen`, `controlsEnabled`) which
 * could combine into states that were never intended — for example
 * "entered but controls not yet enabled" or "wheel open during the
 * entrance transition".
 *
 * These two small unions replace them. Each value is mutually
 * exclusive with its siblings, so an impossible combination cannot be
 * represented.
 */

/**
 * The main experience.
 *
 *   loading      — the point cloud is still being fetched and parsed
 *   intro        — the scene is ready; the entrance timeline is running
 *   introReady   — the entrance typography has settled; awaiting input
 *   transitioning — the user triggered the entrance transition
 *   experience   — the main scene is live and interactive
 */
export type ExperiencePhase =
  | 'loading'
  | 'intro'
  | 'introReady'
  | 'transitioning'
  | 'experience';

/**
 * The Memory Wheel.
 *
 *   closed   — hidden
 *   opening  — animating in
 *   open     — fully visible and interactive
 *   closing  — animating out
 */
export type WheelPhase = 'closed' | 'opening' | 'open' | 'closing';

/** Independent tuple copies of Three.js vectors; never live object references. */
export type Vector3Tuple = [number, number, number];

/**
 * Interaction capture for audio and its anchored transparent hold target.
 *
 * `x/y` are viewport pixels. `canvasU` and `canvasV` are captured
 * synchronously from the Canvas rectangle before the audio promise resolves,
 * allowing the target to remain anchored after viewport resizing. Synthetic
 * or keyboard triggers without a Canvas point fall back to `x/y`.
 */
export interface InteractionCapture {
  x: number;
  y: number;
  canvasU?: number;
  canvasV?: number;
  worldPosition?: Vector3Tuple;
  surfaceNormal?: Vector3Tuple;
}

/** Backwards-compatible name for callers that only need screen coordinates. */
export type InteractionPosition = Pick<InteractionCapture, 'x' | 'y'>;

/** Explicit object presentation lifecycle. */
export type ObjectPresentationPhase =
  | 'idle'
  | 'entering'
  | 'active'
  | 'returning';

/** Captured live object transform, copied before any presentation tween. */
export interface ObjectTransformSnapshot {
  position: Vector3Tuple;
  rotation: Vector3Tuple;
  scale: Vector3Tuple;
}

/**
 * A Sound Echo interaction created after an object's audio has started.
 * Its unique id keys the transparent long-press target independently of audio.
 *
 * `objectId`, `audioId` and `memoryId` map the clip to an entry in the object
 * interaction registry and to an existing Memory Wheel fragment.
 */
export interface SoundEchoState extends InteractionCapture {
  id: string;
  objectId: string;
  audioId: string;
  memoryId: string;
  /**
   * True while the associated audio is playing; retained for lifecycle state.
   */
  audioPlaying: boolean;
}

/**
 * Payload emitted by an audio-backed object before App assigns the Sound Echo
 * instance id and records the playback lifecycle state.
 */
export type SoundEchoTrigger = Omit<SoundEchoState, 'id' | 'audioPlaying'>;

/** True when the main scene should respond to camera input. */
export function isSceneInteractive(phase: ExperiencePhase): boolean {
  return phase === 'experience';
}

/** True when the camera should accept zoom input. */
export function isCameraZoomAllowed(
  phase: ExperiencePhase,
  wheel: WheelPhase
): boolean {
  return phase === 'experience' && wheel !== 'open' && wheel !== 'opening';
}
