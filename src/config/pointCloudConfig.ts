/**
 * Central configuration for the kitchen point cloud.
 *
 * Every value that controls how the coloured PLY is placed, sized and
 * rendered lives here, so the visual calibration can be tuned without
 * touching component code.
 *
 * All coordinate bounds and point counts in this file were measured
 * directly from the source file — see docs/POINT_CLOUD_NOTES.md.
 */

import { assetUrl } from './assetUrl';

export const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ *
 * SOURCE ASSET
 * ------------------------------------------------------------------ */

export const pointCloudConfig = {
  /**
   * The primary runtime kitchen environment.
   *
   * This is a byte-identical copy of the source file at
   *   ~/Desktop/when things remember/kitchen_pointcloud_colored_500k.ply
   * placed under public/ so the browser can fetch it. The source file is
   * never modified.
   */
  plyUrl: assetUrl('assets/environment/kitchen_pointcloud_colored_500k.ply'),

  /**
   * Verified point count from the PLY header. Used as a sanity check
   * after loading so a truncated or wrong file is caught early.
   */
  expectedPointCount: 500000,

  /**
   * Placement of the point cloud in world space.
   *
   * The PLY was exported already centred on the origin with a bounding
   * box of roughly x ±0.82, y ±1.41, z ±0.98 — i.e. a room-sized volume
   * that is ~2.83 units tall. PRD A lowers the whole group once by
   * 0.03 * H = 0.084822 world units (measured H = 2.827388) from the
   * previous Y of -1.47, giving -1.554822. The PLY itself, its rotation
   * and its scale are untouched.
   */
  position: [-0.02, -1.554822, 0] as [number, number, number],

  /**
   * Orientation of the point cloud in degrees.
   *
   * **The PLY and the original OBJ share an identical coordinate frame** —
   * measured bounds are 1.643 × 2.827 × 1.961 for both, with the same
   * min/max values to three decimal places. The point cloud was
   * therefore exported from that OBJ without any transform, and the
   * `-154.25°` yaw that stood the mesh upright applies directly.
   *
   * That yaw is a Y-axis rotation, so the room stays upright and the
   * camera can stand inside it at eye level. (Applying it to Z instead
   * would tip the reconstruction onto its side.)
   */
  rotationDeg: {
    x: 0,
    y: -154.25,
    z: 0,
  },
  rotation: [0, -154.25 * DEG, 0] as [number, number, number],

  /** Uniform scale applied to the point cloud. */
  scale: 1.0,

  /* ---------------------------------------------------------------- *
   * POINT RENDERING
   * ---------------------------------------------------------------- */

  /**
   * The viewport height the point size is calibrated against.
   *
   * `pointSize` is a *world-space* size, and the shader converts it to
   * pixels with:
   *
   *   pixelSize = pointSize * viewportHeight * (1 / tan(fov/2)) / depth
   *
   * Because `viewportHeight` appears in the numerator, the same world
   * size produces a *smaller* pixel size on a taller screen. Left alone,
   * that means the point field thins out as the window grows: on a
   * 1080 px display the points end up roughly half the size they are on
   * a 540 px display, and the surface stops reading as a surface.
   *
   * The shader therefore divides the real viewport height by this
   * reference height before applying the projection, so the *pixel* size
   * of a point is the same at every resolution. Changing this value
   * changes the on-screen density everywhere at once.
   */
  referenceViewportHeight: 1080,

  /**
   * The size of a point at the median viewing depth, in pixels.
   *
   * **Calibration.** Measured by projecting all 500,000 vertices through
   * the entrance camera (see docs/POINT_CLOUD_NOTES.md):
   *
   *   - 67,657 points (13.5 %) fall inside the 55° frustum
   *   - depth distribution: p1 = 0.59, median = 1.07, p95 = 1.29
   *   - median screen-space spacing between neighbouring points: 3.7 px
   *
   * **Why the size exceeds the spacing.** A point sized exactly at the
   * 3.7 px spacing leaves the reconstruction *open* — a projection
   * grid of the in-frame points shows only ~59 % cell coverage, with
   * runs of empty cells reaching 200 cells long in the sparse regions
   * of the wall. Those holes are not neutral: they show the WebGL
   * clear colour, so the reconstruction reads as a speckled dust
   * suspended over a bright background, and any blur applied to the
   * edge of the frame smears the speckle into noise rather than
   * dissolving it.
   *
   * Overshooting the spacing to 4.4 px makes neighbouring discs
   * overlap, which closes the small gaps and lets the surface read as
   * the continuous photographic surface it is. The larger holes in the
   * sparsest regions remain — no point size fixes those — but they are
   * now a minority of the frame instead of a third of it.
   *
   * At 4.4 px the near points (depth 0.59) reach about 8.0 px and the
   * far ones (depth 1.29) about 3.7 px, which is the correct
   * perspective falloff.
   */
  targetPixelSize: 4.4,

  /**
   * The world-space point size, calibrated against
   * `referenceViewportHeight`.
   *
   * The shader computes
   *
   *   pixelSize = uPointSize * (1 / tan(fov/2) * viewportHeight) / depth
   *
   * and then rescales `uPointSize` by
   * `referenceViewportHeight / liveViewportHeight` so the result is
   * identical at every resolution. That means the value here is
   * calibrated against the reference height and the reference fov:
   *
   *   pointSize = targetPixelSize * medianDepth / (Href * 1/tan(fov/2))
   *
   * With a target of 4.4 px, a median depth of 1.07, a reference height
   * of 1080 and a 55° fov (1/tan(27.5°) = 1.921):
   *
   *   pointSize = 4.4 * 1.07 / (1080 * 1.921) = 0.00227
   */
  pointSize: 0.00227,

  /**
   * The largest point size the GPU is allowed to use.
   *
   * `gl_PointSize` is clamped by the graphics driver; some hardware
   * caps it far lower than others. Clamping here keeps the shader
   * portable instead of assuming an arbitrary maximum.
   *
   * The cap exists to bound the overdraw of the single draw call. At a
   * 3 px median the nearest points reach ~5.5 px, so a cap of 12 px
   * never binds in normal use but still prevents a stray vertex right
   * in front of the lens from filling a quarter of the screen.
   */
  maxPointSize: 12,

  /**
   * The nearest depth at which points are drawn at full size.
   *
   * Below this distance the perspective formula would make points
   * enormous. Rather than letting a handful of stray points near the
   * lens dominate the frame, their size is faded out. This is a
   * standard "near clip for points" treatment and it keeps the
   * composition stable no matter where the viewer stands.
   */
  nearFadeDepth: 0.35,

  /**
   * Colour handling.
   *
   * The PLY stores per-point RGB as unsigned bytes in *sRGB* — they came
   * straight out of the JPG albedo maps. Three.js expects vertex colour
   * attributes in linear space, so the conversion is applied exactly
   * once, at load time, by converting the bytes to linear floats.
   *
   * The material is unlit (no lighting response) so the stored
   * photographic colours are reproduced exactly as captured, with no
   * tinting, grading or colour shift.
   */
  colorSpace: 'srgb' as const,
  vertexColors: true,

  /**
   * Points are drawn as solid circles with a soft edge, and the depth
   * buffer is kept so points in front correctly occlude points behind.
   *
   * The material is **opaque**. A transparent point cloud lets the
   * ivory clear colour show through the gaps between points, which
   * washes the whole scene into a pale haze — the kitchen stops
   * reading as a photograph and starts reading as a ghost. With an
   * opaque draw, every pixel a point covers shows that point's colour
   * at full strength, and the gaps show the clear colour only where the
   * reconstruction genuinely has no data.
   *
   * The near-camera fade is expressed as a `discard` rather than an
   * alpha value, which keeps the single draw call opaque end to end.
   */
  circularPoints: true,
  depthTest: true,
  depthWrite: true,
  transparent: false,
  blending: 'normal' as const,

  /**
   * Camera-path radial displacement field. Forward dolly translation adds a
   * temporary impulse; a local perpendicular radial field opens space around
   * the camera and then recovers exactly to the original base positions.
   * `enabled` restores the original rendering.
   */
  wind: {
    enabled: true,
    /** Measured source bounds, used once for the world box and scale ratios. */
    sourceBoundsSize: [1.643, 2.827388, 1.961] as [number, number, number],
    /** 18% of the PLY diagonal: local influence around the disturbance point. */
    influenceRadiusRatio: 0.18,
    /** Ignore sub-threshold dolly noise, in PLY diagonals per frame. */
    deadZoneDistanceRatio: 0.0008,
    /** Accumulated forward distance -> push strength gain. */
    impulseGain: 9,
    /** Keep the current disturbance briefly before decay begins. */
    holdSeconds: 0.08,
    /** Rise and recovery time constants, in seconds. */
    responseSeconds: 0.1,
    recoverySeconds: 1.05,
    /** 2.5% nominal / 3% hard-limit displacement of the PLY diagonal. */
    displacementRatio: 0.025,
    hardDisplacementRatio: 0.03,
    /** Subtle curved flow around the camera, relative to radial motion. */
    tangentialScale: 0.14,
    /** Keep the inactive branch strictly at the original base positions. */
    activeCutoff: 0.0008,
    /** Slow coherent variation; never random per-frame jitter. */
    pulseSpeed: 1.6,
  },
} as const;
