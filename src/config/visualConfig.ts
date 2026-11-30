/**
 * Central configuration for the visual atmosphere: the frosted-glass
 * edge mask, the film grain, the entrance typography and the Memory
 * Wheel.
 *
 * These values are read by the shader, the CSS layer and the GSAP
 * timelines, so they are the single place to tune the look.
 */

/* ------------------------------------------------------------------ *
 * FROSTED GLASS / FILM GRAIN
 * ------------------------------------------------------------------ */

export const atmosphereConfig = {
  /**
   * Edge blur. The centre of the viewport stays comparatively sharp
   * while the edges and corners dissolve into frosted glass.
   *
   * **How the falloff is tuned.** The shader normalises distance from
   * the centre by the *shortest* axis, so on a wide viewport the
   * normalised distance at the top and bottom edge is about 0.71 and at
   * the left and right edge about 1.0. The blur therefore has to finish
   * its ramp before 0.71 for the vertical edges to reach full frost —
   * hence the `end` value below rather than a larger one.
   */
  blur: {
    /**
     * Peak blur radius, in pixels, at the extreme edges.
     *
     * **Why this is large.** The blur has to be wide enough to average
     * across *many* points of the reconstruction, not just a couple of
     * neighbours. The point cloud's median screen spacing is about
     * 3.7 px, so a kernel narrower than ~30 px lands its taps on
     * adjacent points and smears the speckle into streaks instead of
     * dissolving it — the frosted edge then reads as noise rather than
     * as glass.
     *
     * At 42 px the kernel spans roughly eleven points in every
     * direction, which genuinely resolves them into a smooth field.
     * The cost is paid once, at the edges, where the mask is small.
     */
    maxBlur: 20,
    /**
     * 0 = blur starts immediately at the clear radius, 1 = the ramp is
     * compressed towards the very edge so only the corners blur.
     */
    spread: 0.36,
    /** Centre radius (normalised, shortest-axis) that stays clear. */
    clearRadius: 0.42,
    /** Speed of the organic drift of the blur field. */
    driftSpeed: 0.16,
    /** Amplitude of the organic distortion, in normalised units. */
    driftAmount: 0.045,
  },

  /** Fine film grain layered over the canvas. */
  grain: {
    intensity: 0.008,
    /** Movement speed of the noise field. */
    speed: 0.022,
    /** Size of the grain particles, in pixels. */
    size: 1.6,
  },
} as const;

/* ------------------------------------------------------------------ *
 * TYPOGRAPHY ANIMATION
 * ------------------------------------------------------------------ */

export const textAnimationConfig = {
  /** Per-element duration, in seconds. */
  duration: 1.05,
  /** Vertical rise distance, in pixels. */
  offset: 14,
  /** Delay between successive lines, in seconds. */
  stagger: 0.26,
  ease: 'power2.out',
} as const;

/* ------------------------------------------------------------------ *
 * ENTRANCE TRANSITION
 * ------------------------------------------------------------------ */

export const transitionConfig = {
  /** Total duration of the dissolution transition, in seconds. */
  duration: 2.5,
  /**
   * How far the pointer must travel before a move counts as an
   * intentional interaction. Prevents the transition from firing
   * simply because the cursor happens to be over the canvas.
   */
  pointerMoveThreshold: 24,
} as const;

/* ------------------------------------------------------------------ *
 * MEMORY WHEEL
 * ------------------------------------------------------------------ */

export const wheelConfig = {
  /** Hold duration, in milliseconds, that opens the wheel. */
  longPressDuration: 500,
  /** Pointer travel (px) that cancels a pending long press. */
  longPressCancelDistance: 12,

  /**
   * Where the active section rides, as a fraction of the viewport.
   *
   * The wheel's centre is placed off the left edge of the screen, so
   * only the arc that curves back towards the viewer is ever visible.
   * `focusX` is where that arc's apex lands horizontally, `focusY` where
   * it lands vertically — the arc's apex is the active section.
   */
  focusX: 0.24,
  focusY: 0.52,

  /**
   * v2.8 shifts the entire wheel group left by 5% of the measured canvas
   * width: the former 15% offset moved right by 10% of the canvas. The
   * container keeps its existing viewport-sized dimensions.
   */
  horizontalShiftFactor: 0.05,
  /**
   * Right-side breathing room after the v2.8 shift. Keeping this at 5%
   * preserves the previous responsive text budget instead of wrapping the
   * descriptions more tightly merely because the whole wheel moved right.
   */
  descriptionRightGapFactor: 0.05,

  /**
   * Radius of the wheel's circle, in px, relative to the viewport height.
   *
   * A large radius relative to the screen makes the visible portion of
   * the circle a shallow, gentle bow — the arc that curves in from the
   * top left and out towards the bottom left. The centre of the circle
   * itself sits far off-screen to the left.
   */
  radiusFactor: 1.56,

  /**
   * Minimum radius, in px. Keeps the arc readable on short viewports.
   */
  minRadius: 620,

  /**
   * Gap between a section's point on the arc and the start of its text,
   * in px. The text hangs off the arc rather than sitting on it.
   */
  sectionNudge: 16,

  /**
   * Radians of rotation per pixel of wheel input.
   *
   * **Calibration.** One section occupies `sectionSpacing` (230 px) of
   * the arc, and the arc's radius is `viewportHeight * 1.56` — about
   * 900 px on a 577 px-tall viewport. So one section spans
   * `230 / 900 = 0.256` radians.
   *
   * A conventional mouse notch delivers roughly 100–120 px, and a
   * trackpad flick a few hundred. v2.6 reduces the previous 0.0011 rate
   * to 75% for finer section control while preserving immediate response,
   * wrap behaviour and the existing inertia model. Camera zoom speed is
   * deliberately not changed by this wheel-only calibration.
   */
  rotateSpeed: 0.000825,
  /** Inertia decay per frame, 0-1. */
  inertia: 0.93,

  /**
   * How many sections are visible at once, and how far apart they sit
   * along the arc, in px of screen height.
   *
   * The visible sections are spread evenly through the arc rather than
   * at equal angles around the full circle, so they read as one
   * continuous ribbon of text down the left of the screen.
   */
  visibleCount: 3,
  /** Vertical distance between neighbouring visible sections, in px. */
  sectionSpacing: 230,

  /**
   * Scale multiplier applied to the section nearest the vertical centre.
   * v2.6 raises the active-state effect by ~15% relative to the previous
   * 1.34 while keeping the six section anchors and their spacing unchanged.
   */
  activeScale: 1.39,
  /** Opacity of the active section vs. its neighbours. */
  activeOpacity: 1,
  /** Slightly lower inactive opacity makes the focus transition clearer. */
  inactiveOpacity: 0.58,
  /**
   * Smooth focus-transition duration applied to scale and opacity. Kept in
   * central config so the active-section emphasis can be tuned in one place.
   */
  activeTransitionMs: 380,

  /** Maximum number of sections visible at once. */
  maxVisible: 3,

  /** Per-letter displacement, in px. */
  letterDisplacement: 2.4,
  /** Per-letter rotation, in degrees. */
  letterRotation: 4,
  /** Per-letter baseline drift, in px. */
  letterBaseline: 2.8,
  /** Per-letter spacing jitter, in px. */
  letterSpacing: 0.6,

  /*
   * Secondary description text now sizes its wrap limit from the measured
   * viewport instead of a fixed 36 characters. The advance estimate below is
   * for JetBrains Mono at `descriptionFontSize` with `descriptionTrackingEm`
   * added; the final line still breaks only at word boundaries.
   */
  /* v2.12: both visible Wheel text sizes are exactly 2 px smaller than v2.11. */
  titleFontSize: 19,
  descriptionFontSize: 14,
  descriptionTrackingEm: 0.02,
  monospaceAdvanceFactor: 0.62,
  descriptionMinChars: 24,
  descriptionMaxChars: 84,
  /** Vertical distance between wrapped description lines, in px. */
  descriptionLineHeight: 15,
  /** Speed of the organic per-letter float, in Hz. */
  letterFloatSpeed: 0.28,
  /** Amplitude of the organic per-letter float, in px. */
  letterFloatAmplitude: 1.5,
} as const;

/* ------------------------------------------------------------------ *
 * SOUND ECHO
 * ------------------------------------------------------------------ */

export const soundEchoConfig = {
  /** Default full ripple pulse cycle. Prompt breathing uses the same value. */
  rippleDurationMs: 1800,
  /** Delay between successive ripple rings. */
  ringStaggerMs: 280,
  /**
   * Earliest recovered flat DOM/SVG ripple values (pre-v2.7 enlargement):
   * 160×160 layer, viewBox -80..80, r=14 rings, 0.75 → 4.8 expansion,
   * 1.5px non-scaling stroke, 1.8s duration, 0/0.28/0.56s stagger.
   * The v2.7 enlargement to 240 / r=16 / 6.48 final scale is not retained.
   */
  rippleSizePx: 160,
  rippleBaseRadius: 14,
  rippleBaseMinScale: 0.75,
  /** Original expansion used before the object-specific scale (now 1). */
  rippleBaseMaxScale: 4.8,
  /** Original non-scaling SVG stroke. */
  rippleLineWidthPx: 1.5,
  /**
   * Independent transparent long-press area. It is deliberately 240px so the
   * existing gesture target is unchanged, but it never drives ripple size.
   */
  rippleHitAreaPx: 240,
  /**
   * World-space plane size in scene units. Recovered from the earlier v2.8
   * enlarged calibration (0.08 base, 4.8 × 1.35 effective expansion) by the
   * exact original-to-enlarged coverage ratio: 0.08 × (14 / 16) = 0.07. The
   * unchanged 4.8 base scale cancels, as does the restored 1.35 registry
   * scale, so final coverage is 67.2 / 103.68 of the enlarged ripple — the
   * original 14 × 4.8 = 67.2 px radius.
   */
  worldRippleBaseSize: 0.07,
  worldRippleSurfaceLift: 0.006,
  worldRippleMaxOpacity: 0.82,
  /**
   * Original thin line weight. The earliest DOM/SVG implementation used a
   * non-scaling 1.5px stroke; the 2px texture value restores that delicate
   * appearance and is deliberately unchanged by this size correction.
   */
  worldRippleTextureLineWidth: 2,
  /** Exponential settle time while the prompt follows the pointer. */
  followSmoothingMs: 90,
  /** Vertical lift of the prompt above the cursor, in px. */
  labelLiftPx: 24,
  /** Keep the cursor-following prompt this far inside the viewport edge. */
  edgePaddingPx: 12,
} as const;

/* ------------------------------------------------------------------ *
 * GLOBAL TEXT SHADOW
 * ------------------------------------------------------------------ */

const textShadowAlpha = 0.6;

export const textShadowConfig = {
  color: `rgba(25, 23, 21, ${textShadowAlpha})`,
  blur: 7,
  offsetY: 1.4,
  offsetX: 0,
} as const;

/** Builds the CSS `text-shadow` value used across the site. */
export const globalTextShadow = `0 ${textShadowConfig.offsetY}px ${textShadowConfig.blur}px ${textShadowConfig.color}`;

/** PRD 3.12: another 30% (0.78 × 1.3 = 1.014), capped at CSS alpha maximum 1, with the same direction, offset and blur. */
const wheelShadowAlpha = Math.min(1, Number((textShadowAlpha * 1.3 * 1.3).toFixed(3)));
export const wheelTextShadow = `0 ${textShadowConfig.offsetY}px ${textShadowConfig.blur}px rgba(25, 23, 21, ${wheelShadowAlpha})`;

/* ------------------------------------------------------------------ *
 * COLOUR PALETTE
 * ------------------------------------------------------------------ */

export const paletteConfig = {
  /**
   * The application's base colour.
   *
   * The canvas is transparent over this background until the point
   * cloud draws, so the page never flashes black while loading.
   */
  background: '#f0f0ed',
  /**
   * The colour the WebGL renderer clears with.
   *
   * **Why this is a mid-tone rather than the ivory background.** The
   * reconstruction is genuinely open — about 40 % of the projected grid
   * is empty, and the sparsest regions have holes 200 cells long. Those
   * holes show the clear colour, so whatever it is decides how the
   * gaps read.
   *
   * With a near-white clear they read as *holes punched in the image*:
   * bright specks of background scattered over a darker room, which is
   * exactly the dusty, noisy quality that a blur then smears further.
   *
   * A warm mid-tone instead reads as the room's own shadow — the
   * reconstruction's unlit interior. The holes then look like depth
   * rather than damage, and the frosted edges blur over a coherent
   * field instead of a field peppered with bright flecks.
   */
  clearColor: '#949492',
  /** Warm ivory used for primary type. */
  ivory: '#f0f0ed',
  /** Deeper warm grey for secondary type. */
  charcoal: '#282827',
} as const;
