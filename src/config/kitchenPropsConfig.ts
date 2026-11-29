import type { Vector3Tuple } from '../app/experienceState';
import { assetUrl } from './assetUrl';

/** Surface-aligned kitchen props, measured against the existing kitchen OBJ frame. */
export interface KitchenPropConfig {
  id: 'pan' | 'phone' | 'plate' | 'notebook';
  objUrl: string;
  mtlUrl: string;
  /** Original MTL ambient-occlusion map; MTLLoader does not parse `map_ao`. */
  aoUrl?: string;
  /** World-space X/Z for the model's projected footprint centre; Y is its lowest-point height. */
  anchor: Vector3Tuple;
  /** Scale of the original OBJ. */
  scale: number;
  /** Rotation around world-up, applied after the model's local resting tilt. */
  yaw: number;
  /** Local pitch/roll used to orient the source OBJ onto or above the surface. */
  localRotation: Vector3Tuple;
  /**
   * v2.12 foreground-only orientation, stored as a quaternion so each model
   * can turn its own important surface toward camera +Z without changing its
   * kitchen transform or forcing one shared Euler rotation onto every prop.
   */
  foregroundQuaternion: [number, number, number, number];
  /**
   * One-time multiplier applied to the object's original measured foreground
   * presentation scale. Kitchen scale and repeated selection are unaffected.
   * v2.16 keeps Pan at 1.4 and raises Notebook to 1.75 (= 1.4 x 1.25).
   */
  foregroundScaleMultiplier?: number;
  /** Original audio asset, when this object has a real recording. */
  audioUrl?: string;
  volume?: number;
  /** Fetch and decode the recording before the first gesture. */
  preloadAudio?: boolean;
  memoryId?: string;
}

/**
 * Contact anchors were taken from the reference markers and the existing
 * reconstructed counter/sink surfaces. `anchor[1]` is the desired world Y of
 * the lowest transformed model vertex; the Pan remains at the same recessed
 * basin anchor and is rescaled around that contact point.
 */
export const kitchenPropsConfig: readonly KitchenPropConfig[] = [
  {
    id: 'pan',
    objUrl: assetUrl('assets/props/pan/17_11_2026.obj.gz'),
    mtlUrl: assetUrl('assets/props/pan/17_11_2026.mtl'),
    aoUrl: assetUrl('assets/props/pan/textures/ef8b70dfbb4f0ece01cf55fa1857ae4d.jpg'),
    anchor: [-0.02, -2.19, -0.56],
    scale: 0.9,
    yaw: 0.1,
    // Preserve the sink-entry tilt while reducing the model to half size.
    localRotation: [0.42, 0, 0.7853981634],
    // The basin interior normal is local +Y. Rx(45deg) turns it 45deg away
    // from a direct camera-facing view while keeping the interior visible.
    foregroundQuaternion: [0.38268343, 0, 0, 0.92387953],
    // v2.15: replace v2.13's 1.3; still applied to the original measured scale.
    foregroundScaleMultiplier: 1.4,
    // PRD 3.6: lossless FLAC copy of the original Pan recording. It is
    // decoded asynchronously into a single cached AudioBuffer.
    audioUrl: assetUrl('assets/audio/pan.flac'),
    volume: 0.85,
    preloadAudio: true,
  },
  {
    id: 'phone',
    objUrl: assetUrl('assets/props/phone/Old%20Motorola%F0%9F%A4%98.obj.gz'),
    mtlUrl: assetUrl('assets/props/phone/Old_Motorola%F0%9F%A4%98.mtl'),
    // v2.16: current P0 = [0.298880, -2.0505, -0.452165]; Plate anchor is
    // [-0.2172, -2.0338, -0.2055]. The current world-space bounding box after
    // localRotation, scale 0.11 and yaw -1.1708 is 0.05960697 wide on X.
    // Move exactly 2 widths (0.11921394) toward Plate on the horizontal plane:
    // P0 + normalize(Plate.xz - P0.xz) * 0.11921394.
    // Y is unchanged apart from the existing surface-contact seating.
    anchor: [0.191320, -2.0505, -0.400756],
    scale: 0.11,
    yaw: -1.1707963268,
    // OBJ/UV analysis of the keypad-bearing faces gives an averaged outward
    // normal near local [+0.906, +0.422, 0]. This Z rotation maps that face
    // normal to world-up; the subsequent world-Y yaw leaves world-up unchanged.
    localRotation: [0, 0, Math.atan2(0.906, 0.422)],
    // From the sampled keypad patch normal [0.864, 0.285, -0.027] and the
    // face's projected long axis. It maps that pair to camera +Z / +Y after
    // the resting localRotation, so the keypad faces the viewer upright.
    foregroundQuaternion: [0.47412614, -0.53855031, -0.46535756, 0.51827629],
    // PRD 3.6: lossless FLAC copy of the original Mobile Phone recording.
    audioUrl: assetUrl('assets/audio/phone.flac'),
    volume: 0.85,
    preloadAudio: true,
  },
  {
    id: 'plate',
    objUrl: assetUrl('assets/props/plate/16_11_2026.obj.gz'),
    mtlUrl: assetUrl('assets/props/plate/16_11_2026.mtl'),
    aoUrl: assetUrl('assets/props/plate/textures/970c3777b805bee5e5c0e426746e7d0e.jpg'),
    anchor: [-0.2172, -2.0338, -0.2055],
    scale: 1,
    yaw: 0.18,
    localRotation: [0, 0, 0],
    // 71% of the mesh area faces local +Y; Rx(90deg) brings that inside face
    // squarely toward the camera while keeping the rim level.
    foregroundQuaternion: [0.70710678, 0, 0, 0.70710678],
    foregroundScaleMultiplier: 1.3,
    // PRD 3.6: lossless FLAC copy of the original Plate recording.
    audioUrl: assetUrl('assets/audio/plate.flac'),
    volume: 0.85,
    preloadAudio: true,
  },
  {
    id: 'notebook',
    objUrl: assetUrl('assets/props/notebook/notebook.obj.gz'),
    mtlUrl: assetUrl('assets/props/notebook/notebook.mtl'),
    aoUrl: assetUrl('assets/props/notebook/textures/59a778deceadb96931f8cb653d42d975.jpg'),
    // Moved toward the Kettle along the island corner; this point is on the
    // measured edge, retaining a partial unsupported overhang after rotation.
    anchor: [0.31, -2.039, 0],
    scale: 0.6,
    yaw: -0.1735987756,
    localRotation: [0, 0, 0],
    // The cover normal is local +Y (80% of mesh area). Rx(90deg) faces the
    // written cover toward the camera and keeps the long edge horizontal.
    foregroundQuaternion: [0.70710678, 0, 0, 0.70710678],
    // v2.16: pre-change baseline was 1.4; 1.4 x 1.25 = 1.75 applied to the
    // original measured presentation scale, so repeated selection cannot compound.
    foregroundScaleMultiplier: 1.75,
    // Exact current copy of ~/Desktop/when things remember/notebook.wav.
    audioUrl: assetUrl('assets/audio/notebook.m4a'),
    volume: 0.85,
    memoryId: 'persona',
  },
];
