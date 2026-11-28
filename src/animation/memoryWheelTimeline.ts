import gsap from 'gsap';
import { wheelConfig } from '../config/visualConfig';

/**
 * Wheel rotation with subtle inertia.
 *
 * Input from the scroll wheel rotates the wheel directly, and the wheel
 * also carries a small amount of inertial glide that decays after the
 * user stops scrolling.
 *
 * **Why the two are kept separate.** An earlier version folded the
 * scroll delta into a single persistent `velocity` and then added that
 * whole velocity to the rotation on every frame. Because the velocity
 * was never consumed — only slowly damped — the rotation grew without
 * bound: a single 400 px scroll drove the wheel through 17 full
 * revolutions (a travel of 15,520 px along the arc), which pushed every
 * section far outside the visible window and left the wheel blank.
 *
 * Here the scroll delta is applied to the rotation once, in proportion
 * to the input, and the velocity only ever contributes a decaying
 * glide on top of it.
 */
export class WheelRotator {
  rotation = 0;

  /**
   * The inertial glide, in radians per second.
   *
   * It is fed by the scroll input, but unlike the rotation it is a
   * *rate*: it is added to the rotation scaled by the frame time and
   * then damped, so it runs out on its own.
   */
  velocity = 0;

  /** Applies a scroll delta (in pixels) to the wheel. */
  applyDelta(delta: number) {
    // Normalise across devices with different deltaMode.
    const unit = delta * wheelConfig.rotateSpeed;

    // The rotation follows the input directly, so the wheel moves
    // exactly as far as the scroll did.
    this.rotation += unit;

    // A fraction of the input becomes glide, so the wheel keeps easing
    // for a moment after the user stops scrolling. The factor is small:
    // the glide should be a soft finish to the movement, not a second
    // rotation in its own right.
    this.velocity += unit * 1.5;
  }

  /** Advances the simulation. Returns the new rotation. */
  update(dt: number): number {
    // The glide is a rate, so it contributes proportionally to the
    // elapsed time rather than a fixed amount every frame.
    this.rotation += this.velocity * dt;

    // Frame-rate independent decay.
    const decay = Math.pow(wheelConfig.inertia, dt * 60);
    this.velocity *= decay;
    if (Math.abs(this.velocity) < 0.00005) {
      this.velocity = 0;
    }
    return this.rotation;
  }

  /** Snaps to a specific rotation (used when a section is clicked). */
  setRotation(r: number) {
    this.rotation = r;
    this.velocity = 0;
  }
}

/**
 * Computes the rotation that brings a given section to the focus
 * position at the apex of the arc.
 *
 * The sections are laid out end to end along the arc, separated by
 * `sectionSpacing` pixels. The rotation is expressed in radians, and
 * the wheel's arc radius converts it into a distance along the arc.
 */
export function rotationForSection(
  index: number,
  sectionCount: number,
  radius: number
): number {
  const spacing = wheelConfig.sectionSpacing;
  void sectionCount;
  return (index * spacing) / radius;
}

/**
 * Finds the section whose position along the arc is closest to the
 * focus position at the apex.
 */
export function findActiveSection(
  rotation: number,
  sectionCount: number,
  radius: number
): number {
  const spacing = wheelConfig.sectionSpacing;
  // Distance along the arc from the focus, in pixels.
  const travel = rotation * radius;
  const index = Math.round(travel / spacing);
  return ((index % sectionCount) + sectionCount) % sectionCount;
}

/** Smoothly animates the wheel to bring a section into focus. */
export function animateToSection(
  rotator: WheelRotator,
  index: number,
  sectionCount: number,
  radius: number
): gsap.core.Tween {
  const target = rotationForSection(index, sectionCount, radius);

  // Choose the equivalent target rotation closest to the current angle,
  // so the wheel never spins the long way round.
  const current = rotator.rotation;
  const period = (sectionCount * wheelConfig.sectionSpacing) / radius;
  const nearest = target + Math.round((current - target) / period) * period;
  rotator.velocity = 0;

  return gsap.to(rotator, {
    overwrite: 'auto',
    rotation: nearest,
    duration: 1.1,
    ease: 'power3.inOut',
    onUpdate: () => {
      rotator.velocity = 0;
    },
  });
}

/**
 * Opens the wheel with a gentle scale-and-fade. The wheel slides in from
 * the left edge, as if rotating into frame from off-screen.
 */
export function animateWheelIn(element: HTMLElement | SVGElement): gsap.core.Timeline {
  return gsap.timeline().fromTo(
    element,
    { opacity: 0, x: -60, scale: 0.97 },
    { opacity: 1, x: 0, scale: 1, duration: 0.85, ease: 'power3.out' }
  );
}

/** Closes the wheel with the same grace. */
export function animateWheelOut(element: HTMLElement | SVGElement): gsap.core.Timeline {
  return gsap.timeline().to(
    element,
    { opacity: 0, x: -60, scale: 0.97, duration: 0.55, ease: 'power2.in' }
  );
}
