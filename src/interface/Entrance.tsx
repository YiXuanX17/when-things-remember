import { useEffect, useLayoutEffect, useRef } from 'react';
import { createEntranceTextTimeline } from '../animation/entranceTimeline';
import type { ExperiencePhase } from '../app/experienceState';

interface EntranceProps {
  /** The current experience phase. */
  phase: ExperiencePhase;
  /** True once the point-cloud background and frost have finished revealing. */
  backgroundReady: boolean;
  /** Called once the entrance typography has settled. */
  onIntroReady: () => void;
  /** Called when the user requests to enter. */
  onEnter: () => void;
}

/**
 * Fit one supporting sentence to the measured rendered width of a title line.
 * Only font size and letter spacing change; glyphs are never scaled or stretched.
 */
function fitSupportingLine(
  element: HTMLElement,
  titleWidth: number,
  baseTrackingEm: number
) {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context || titleWidth <= 0) return;

  // Read the CSS-defined starting size, not a previous fitted inline size.
  element.style.fontSize = '';
  element.style.letterSpacing = '';
  element.style.textIndent = '';
  const computed = window.getComputedStyle(element);
  const text = (element.textContent ?? '').trim();
  const renderedText = computed.textTransform === 'uppercase'
    ? text.toUpperCase()
    : text;
  const characters = Math.max(1, Array.from(renderedText).length);

  let fontSize = parseFloat(computed.fontSize);
  if (!Number.isFinite(fontSize) || fontSize <= 0) return;

  const setContextFont = () => {
    context.font = `${computed.fontStyle} ${computed.fontWeight} ${fontSize}px ${computed.fontFamily}`;
  };
  setContextFont();
  const minimumSize = 9;
  const naturalWidth = context.measureText(renderedText).width;
  const fittedWidth = naturalWidth + characters * baseTrackingEm * fontSize;
  if (fittedWidth > titleWidth) {
    fontSize = Math.max(minimumSize, fontSize * titleWidth / fittedWidth);
    setContextFont();
  }

  let tracking = Math.max(
    0,
    (titleWidth - context.measureText(renderedText).width) / characters
  );
  element.style.fontSize = `${fontSize}px`;
  element.style.letterSpacing = `${tracking}px`;
  element.style.textIndent = '0px';

  // Correct against the browser's real laid-out width, including the final
  // glyph's side bearings and any trailing letter spacing.
  for (let pass = 0; pass < 3; pass += 1) {
    const actual = element.getBoundingClientRect().width;
    tracking = Math.max(0, tracking + (titleWidth - actual) / characters);
    element.style.letterSpacing = `${tracking}px`;
  }
}

/**
 * The opening typography, floating above the 3D canvas.
 *
 * The whole composition — the small upper sentence, the three-line title
 * and the small lower sentence — is centred in the viewport as a single
 * stacked group. Nothing is positioned against the screen edges.
 *
 * The title repeats the phrase "When Things Remember" on three separate
 * lines, running from pure white at the top to a softer grey at the
 * bottom.
 *
 * The text floats directly over the 3D kitchen — there is no opaque
 * background, card or panel behind it. A soft radial scrim (applied via
 * CSS ::before) only darkens the bright photogrammetry slightly so the
 * type stays legible.
 *
 * **Timing.** The elements are rendered with `opacity: 0` by CSS from
 * the very first paint, before React commits and before GSAP runs. The
 * GSAP timeline then animates them up from that hidden state. Without
 * this the text would be visible for one frame at full opacity and
 * then jump to zero — the "text sometimes appears before its entrance
 * animation" artefact.
 */
export function Entrance({ phase, backgroundReady, onIntroReady, onEnter }: EntranceProps) {
  const eyebrowRef = useRef<HTMLParagraphElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleLineRef = useRef<HTMLSpanElement>(null);
  const subtitleRef = useRef<HTMLParagraphElement>(null);
  const entranceTl = useRef<gsap.core.Timeline | null>(null);

  /**
   * The pointer position at the moment the entrance became ready. A
   * pointer move only counts as an intentional interaction once the
   * cursor has travelled a meaningful distance from that point, so the
   * transition does not fire just because the cursor happens to be
   * resting over the canvas.
   */
  const pointerOrigin = useRef<{ x: number; y: number } | null>(null);
  const pointerOriginSet = useRef(false);

  /* ---------------------------------------------------------------- *
   * Entrance timeline
   * ---------------------------------------------------------------- */

  /**
   * The "typography has settled" callback is held in a ref rather than
   * being used as an effect dependency.
   *
   * The parent passes an inline arrow function, which is a *new*
   * function identity on every render. If it were a dependency, every
   * phase change would tear down and rebuild the GSAP timeline — which
   * would restart the entrance animation and, worse, re-fire
   * `onComplete` and push the phase back to `introReady` in the middle
   * of the transition.
   *
   * Reading the callback through a ref means the timeline is created
   * exactly once, on mount, and the entrance plays exactly once.
   */
  const onIntroReadyRef = useRef(onIntroReady);
  onIntroReadyRef.current = onIntroReady;

  /**
   * Guards against the completion callback firing more than once.
   *
   * GSAP's `onComplete` can fire again if the timeline is somehow
   * resumed; the flag makes the transition to `introReady` idempotent.
   */
  const hasSignalledReady = useRef(false);

  useLayoutEffect(() => {
    const titleLines = Array.from(
      titleRef.current?.querySelectorAll('.entrance__title-line') ?? []
    ) as HTMLElement[];

    const tl = createEntranceTextTimeline([
      eyebrowRef.current,
      ...titleLines,
      subtitleRef.current,
    ]);

    /*
     * The timeline is built once but held at zero until the background
     * has fully revealed. CSS already keeps every line transparent, so
     * there is no flash of type during loading.
     */
    tl.pause(0);
    entranceTl.current = tl;

    tl.eventCallback('onComplete', () => {
      if (hasSignalledReady.current) return;
      hasSignalledReady.current = true;
      onIntroReadyRef.current();
    });

    return () => {
      tl.kill();
      entranceTl.current = null;
    };
  }, []);

  useEffect(() => {
    if (!backgroundReady) return;
    entranceTl.current?.play(0);
  }, [backgroundReady]);

  /*
   * Match each supporting sentence to the real rendered title width. This
   * uses the browser's laid-out glyph widths, not a shared CSS container
   * width, and refits after web fonts load or the viewport changes.
   */
  useLayoutEffect(() => {
    let active = true;
    const fit = () => {
      if (!active) return;
      const titleLine = titleLineRef.current;
      const eyebrow = eyebrowRef.current;
      const subtitle = subtitleRef.current;
      if (!titleLine || !eyebrow || !subtitle) return;
      const titleWidth = titleLine.getBoundingClientRect().width;
      fitSupportingLine(eyebrow, titleWidth, 0.02);
      fitSupportingLine(subtitle, titleWidth, 0.28);
    };

    fit();
    document.fonts?.ready.then(fit).catch(() => undefined);

    const observer = new ResizeObserver(fit);
    if (titleLineRef.current) observer.observe(titleLineRef.current);
    window.addEventListener('resize', fit);

    return () => {
      active = false;
      observer.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, []);

  /* ---------------------------------------------------------------- *
   * Interaction
   * ---------------------------------------------------------------- */

  /**
   * The transition fires once, on the first intentional interaction
   * after the typography has settled.
   *
   * The phase is read at event time rather than captured in a closure,
   * so a stale handler can never start a second transition.
   */
  const handleIntent = () => {
    if (phase !== 'introReady') return;
    onEnter();
  };

  const handlePointerMove = (event: React.PointerEvent) => {
    if (phase !== 'introReady') return;

    if (!pointerOriginSet.current) {
      pointerOrigin.current = { x: event.clientX, y: event.clientY };
      pointerOriginSet.current = true;
      return;
    }

    const origin = pointerOrigin.current;
    if (!origin) return;

    const distance = Math.hypot(
      event.clientX - origin.x,
      event.clientY - origin.y
    );

    // A deliberate movement of the cursor counts as intent.
    if (distance > 24) handleIntent();
  };

  const isVisible = phase === 'intro' || phase === 'introReady';

  return (
    <div
      className={`entrance ${isVisible ? '' : 'entrance--hidden'}`}
      style={{ pointerEvents: phase === 'introReady' ? 'auto' : 'none' }}
      onPointerMove={handlePointerMove}
      onClick={handleIntent}
      onDoubleClick={handleIntent}
      onWheel={handleIntent}
      onTouchStart={handleIntent}
    >
      <div className="entrance__inner">
        <p className="entrance__eyebrow" ref={eyebrowRef}>
          Some memories remain in the things we leave behind.
        </p>

        <h1 className="entrance__title" ref={titleRef}>
          <span className="entrance__title-line" ref={titleLineRef}>When Things Remember</span>
          <span className="entrance__title-line">When Things Remember</span>
          <span className="entrance__title-line">When Things Remember</span>
        </h1>

        <p className="entrance__subtitle" ref={subtitleRef}>
          Entering A Space of Cognitive Impairment
        </p>
      </div>
    </div>
  );
}
