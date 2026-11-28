import gsap from 'gsap';
import * as THREE from 'three';
import { textAnimationConfig } from '../config/visualConfig';

/**
 * The opening typography emerges from just below its own final position.
 *
 * Each line starts 8-16px low with zero opacity, rises gently while
 * fading in, and settles into place. Nothing travels across the screen
 * and nothing rises from the bottom of the canvas.
 */
export function createEntranceTextTimeline(
  elements: Array<HTMLElement | null>
): gsap.core.Timeline {
  const tl = gsap.timeline({
    defaults: {
      duration: textAnimationConfig.duration,
      ease: textAnimationConfig.ease,
    },
  });

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  elements.forEach((el, index) => {
    if (!el) return;
    tl.fromTo(
      el,
      {
        opacity: 0,
        y: textAnimationConfig.offset,
      },
      {
        opacity: 1,
        y: 0,
        duration: reduced ? 0.01 : textAnimationConfig.duration,
        ease: textAnimationConfig.ease,
      },
      reduced ? 0 : index * textAnimationConfig.stagger
    );
  });

  return tl;
}

/* ------------------------------------------------------------------ *
 * PARTICLE DISSOLUTION TRANSITION
 * ------------------------------------------------------------------ */

/**
 * A single text fragment that scatters during the dissolution.
 */
interface Particle {
  el: HTMLElement;
  startX: number;
  startY: number;
  vx: number;
  vy: number;
  rot: number;
  delay: number;
}

/**
 * Collects all the text-bearing elements from the entrance overlay and
 * breaks each into small fragment spans — one per word or per few
 * characters — so they can scatter independently.
 *
 * Returns the created particle elements plus a cleanup function that
 * removes them from the DOM.
 */
function createTextParticles(container: HTMLElement): {
  particles: Particle[];
  cleanup: () => void;
} {
  const particles: Particle[] = [];
  const createdEls: HTMLElement[] = [];

  // Gather all text-bearing elements.
  const textEls = Array.from(
    container.querySelectorAll<HTMLElement>(
      '.entrance__eyebrow, .entrance__title-line, .entrance__subtitle'
    )
  );

  textEls.forEach((textEl) => {
    const text = textEl.textContent ?? '';
    if (!text.trim()) return;

    const rect = textEl.getBoundingClientRect();
    const computed = window.getComputedStyle(textEl);

    // Split into small fragments — words for short text, pairs for long.
    const words = text.trim().split(/\s+/);
    const fragments: string[] = words.length > 6
      ? words
      : words;

    // Get the centre of the text element relative to viewport.
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    fragments.forEach((frag, i) => {
      const p = document.createElement('span');
      p.className = 'entrance-particle';
      p.textContent = frag;
      p.style.position = 'fixed';
      p.style.left = '0';
      p.style.top = '0';
      p.style.whiteSpace = 'nowrap';
      p.style.fontFamily = computed.fontFamily;
      p.style.fontSize = computed.fontSize;
      p.style.fontWeight = computed.fontWeight;
      p.style.lineHeight = computed.lineHeight;
      p.style.letterSpacing = computed.letterSpacing;
      p.style.color = computed.color;
      p.style.textShadow = computed.textShadow;
      p.style.pointerEvents = 'none';
      p.style.zIndex = '15';
      p.style.willChange = 'transform, opacity';

      // Position: spread fragments roughly along the original text line.
      // Estimate horizontal position by fragment index.
      const charLen = frag.length;
      const avgCharW = parseFloat(computed.fontSize) * 0.55;
      const fragW = charLen * avgCharW;
      const totalChars = fragments.reduce((s, w) => s + w.length, 0);
      const totalW = totalChars * avgCharW;
      const startX = cx - totalW / 2 + fragments.slice(0, i).reduce((s, w) => s + w.length * avgCharW, 0) + fragW / 2;
      const startY = cy;

      p.style.transform = `translate(${startX - fragW / 2}px, ${startY - parseFloat(computed.fontSize) / 2}px)`;

      document.body.appendChild(p);
      createdEls.push(p);

      // Scatter direction: outward from centre of viewport, with randomness.
      const viewportCx = window.innerWidth / 2;
      const viewportCy = window.innerHeight / 2;
      const dx = startX - viewportCx;
      const dy = startY - viewportCy;
      const baseAngle = Math.atan2(dy, dx);

      // Add organic randomness to the angle.
      const angle = baseAngle + (Math.random() - 0.5) * 0.8;
      const speed = 80 + Math.random() * 140;

      particles.push({
        el: p,
        startX: startX - fragW / 2,
        startY: startY - parseFloat(computed.fontSize) / 2,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 20 - Math.random() * 30, // slight upward bias
        rot: (Math.random() - 0.5) * 25,
        delay: Math.random() * 0.25,
      });
    });
  });

  return {
    particles,
    cleanup: () => {
      createdEls.forEach((el) => {
        if (el.parentNode) el.parentNode.removeChild(el);
      });
    },
  };
}

/**
 * The entrance transition: typography breaks into particles, frosted
 * glass expands outward, and the camera pushes gently forward.
 *
 * All three events happen simultaneously over ~2.5 seconds.
 */
export interface DissolutionTransitionOptions {
  /** Camera object driven by the scene. */
  camera: THREE.Camera;
  /** Current look-at target, mutated in place. */
  target: { x: number; y: number; z: number };
  fromPosition: [number, number, number];
  toPosition: [number, number, number];
  fromTarget: [number, number, number];
  toTarget: [number, number, number];
  /** The entrance overlay container (used to create particles). */
  entranceContainer: HTMLElement;
  /** Uniform controlling frost strength, 1 = fully frosted. */
  frostUniform: { value: number };
  /** Uniform controlling blur expansion, 0 = normal, 1 = fully clear. */
  expandUniform: { value: number };
  /** Called when the transition finishes. */
  onComplete?: () => void;
  /** Total duration of the transition, in seconds. */
  duration?: number;
}

export function playDissolutionTransition(
  opts: DissolutionTransitionOptions
): gsap.core.Timeline {
  const {
    camera,
    target,
    fromPosition,
    toPosition,
    fromTarget,
    toTarget,
    entranceContainer,
    frostUniform,
    expandUniform,
    onComplete,
    duration = 2.5,
  } = opts;

  // --- Create particles from the text ---
  const { particles, cleanup } = createTextParticles(entranceContainer);

  // Hide the original text immediately.
  entranceContainer.style.opacity = '0';

  const proxy = {
    px: fromPosition[0],
    py: fromPosition[1],
    pz: fromPosition[2],
    tx: fromTarget[0],
    ty: fromTarget[1],
    tz: fromTarget[2],
    frost: 1,
    expand: 0,
  };

  const tl = gsap.timeline({
    onUpdate: () => {
      camera.position.set(proxy.px, proxy.py, proxy.pz);
      target.x = proxy.tx;
      target.y = proxy.ty;
      target.z = proxy.tz;
      camera.lookAt(proxy.tx, proxy.ty, proxy.tz);
      frostUniform.value = proxy.frost;
      expandUniform.value = proxy.expand;
    },
    onInterrupt: cleanup,
    onComplete: () => {
      frostUniform.value = 0;
      expandUniform.value = 1;
      cleanup();
      onComplete?.();
    },
  });

  // --- A. Particle scatter ---
  particles.forEach((p) => {
    tl.to(
      p.el,
      {
        x: p.startX + p.vx,
        y: p.startY + p.vy,
        rotation: p.rot,
        opacity: 0,
        duration: duration * 0.7,
        ease: 'power1.out',
      },
      p.delay
    );
    // Set initial transform from startX/startY.
    gsap.set(p.el, {
      x: p.startX,
      y: p.startY,
      opacity: 1,
      rotation: 0,
    });
  });

  // --- B. Frosted glass expands outward ---
  tl.to(
    proxy,
    {
      expand: 1,
      duration: duration * 0.85,
      ease: 'power2.inOut',
    },
    0
  );

  // Also fade the frost uniform down.
  tl.to(
    proxy,
    {
      frost: 0,
      duration: duration * 0.7,
      ease: 'power2.in',
    },
    0.1
  );

  // --- C. Camera pushes gently forward ---
  tl.to(
    proxy,
    {
      px: toPosition[0],
      py: toPosition[1],
      pz: toPosition[2],
      tx: toTarget[0],
      ty: toTarget[1],
      tz: toTarget[2],
      duration,
      ease: 'power2.inOut',
    },
    0
  );

  return tl;
}
