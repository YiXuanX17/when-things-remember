import { kettleConfig } from './kettleConfig';

/**
 * v2.7 object interaction registry.
 *
 * Each interactive object maps one scene object to one audio clip and one
 * Memory Wheel fragment. New objects can be added here without changing the
 * Sound Echo, timer or wheel activation logic. No placeholder objects are
 * registered — only objects that already have real assets.
 */
export interface InteractionRippleConfig {
  /** Multiplier applied to the base ripple expansion. Historical value is 1. */
  scale?: number;
  /** Overrides the shared ripple duration for this object, in milliseconds. */
  durationMs?: number;
}

/**
 * v2.9.1 object-specific presentation settings.
 *
 * The shared presentation controller reads these values only; it contains no
 * Kettle coordinates. Future objects can supply their own target, timing,
 * hover limits, pivot and frost values without editing shared code.
 */
export interface ObjectPresentationConfig {
  /** Camera-forward distance from the camera to the object's visual centre. */
  distance: number;
  /** Camera-right offset of the visual centre, in scene units. */
  horizontalOffset: number;
  /** Camera-up offset of the visual centre, in scene units. */
  verticalOffset: number;
  /** Absolute foreground scale of the model. */
  scale: number;
  /**
   * Local-space visual centre of the model. It is the rotation pivot, so the
   * model turns around itself without changing its screen position.
   */
  localCenter: [number, number, number];
  /** Small rotation applied after aligning the model's +Z with the camera. */
  rotationOffsetDeg: [number, number, number];
  enterDurationMs: number;
  returnDurationMs: number;
  /** Maximum absolute yaw around the fixed frontal orientation. */
  maxHoverYawDeg: number;
  /** Exponential damping time constant for the weighted yaw response. */
  hoverDampingMs: number;
  /** Background-only frost values reached at full presentation. */
  frost: {
    strength: number;
    expand: number;
    durationMs: number;
  };
}

export interface ObjectInteractionConfig {
  /** Stable configuration id. */
  id: string;
  /** Scene object id used for state reporting. */
  objectId: string;
  /** Audio id carried by SoundEchoState. */
  audioId: string;
  /** Memory Wheel fragment id. */
  memoryId: string;
  /** Optional per-object ripple tuning. */
  ripple?: InteractionRippleConfig;
  /** Object-specific presentation settings; absent means no presentation. */
  presentation?: ObjectPresentationConfig;
}

export const kettleInteraction: ObjectInteractionConfig = {
  id: 'kettle',
  objectId: 'kettle',
  audioId: 'kettle',
  memoryId: kettleConfig.memoryId,
  ripple: {
    /** Original scale; the v2.7 1.35 enlargement is not retained. */
    scale: 1,
    durationMs: 1800,
  },
  presentation: kettleConfig.presentation as ObjectPresentationConfig,
};

/**
 * v2.12: the Notebook's original recording uses the same audio route as the
 * Kettle. Its presentation transform is measured in KitchenProps, so no
 * duplicate numeric target is registered here.
 */
export const notebookInteraction: ObjectInteractionConfig = {
  id: 'notebook',
  objectId: 'notebook',
  audioId: 'notebook',
  memoryId: 'persona',
};

/** Visual-only objects still map to their renamed Wheel entry for long-press. */
export const plateInteraction: ObjectInteractionConfig = {
  id: 'plate',
  objectId: 'plate',
  audioId: 'plate',
  memoryId: 'fragment-03',
};

export const panInteraction: ObjectInteractionConfig = {
  id: 'pan',
  objectId: 'pan',
  audioId: 'pan',
  memoryId: 'fragment-04',
};

export const phoneInteraction: ObjectInteractionConfig = {
  id: 'phone',
  objectId: 'phone',
  audioId: 'phone',
  memoryId: 'fragment-05',
};

/** All five interactive objects. Only Kettle and Notebook have audio assets. */
export const objectInteractions: readonly ObjectInteractionConfig[] = [
  notebookInteraction,
  kettleInteraction,
  plateInteraction,
  panInteraction,
  phoneInteraction,
];

export function findInteractionByAudioId(
  audioId: string
): ObjectInteractionConfig | undefined {
  return objectInteractions.find((item) => item.audioId === audioId);
}

export function findInteractionByObjectId(
  objectId: string
): ObjectInteractionConfig | undefined {
  return objectInteractions.find((item) => item.objectId === objectId);
}

export function findInteractionByMemoryId(
  memoryId: string
): ObjectInteractionConfig | undefined {
  return objectInteractions.find((item) => item.memoryId === memoryId);
}
