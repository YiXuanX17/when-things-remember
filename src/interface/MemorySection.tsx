import { useEffect, useMemo, useRef } from 'react';
import {
  computeLetterOffsets,
  valueNoise1D,
  wrapText,
} from './letterOffsets';
import { wheelConfig } from '../config/visualConfig';
import type { MemoryFragment } from '../data/memoryFragments';

/**
 * v2.9.1: Memory Wheel text shadow only. The v2.9 34.5% opacity is raised
 * by 25% to 43.125%; offset and blur are unchanged. Other text shadows keep
 * their own values, each raised by the same relative 25%.
 */
const MEMORY_TEXT_SHADOW = '0 1.3px 9.1px rgba(30, 30, 28, 0.43125)';

interface MemorySectionProps {
  fragment: MemoryFragment;
  /** Index of this section around the wheel. */
  index: number;
  /** True while the wheel is opening/open/closing. */
  active?: boolean;
  /** Responsive wrap limit computed from the canvas and right-side gap. */
  maxDescriptionChars: number;
  onSelect?: (index: number) => void;
}

/**
 * A single wheel section: a title and a fragmented explanatory sentence.
 *
 * The sentence is rendered character by character. Each character carries a
 * small, *stable* displacement — baseline drift, rotation, spacing — so the
 * line reads as broken but still legible. A very slow value-noise float
 * keeps the letters alive without turning them into a shimmering mess.
 *
 * The section's scale and opacity follow the wheel's focus value, which
 * the wheel writes to this group's `data-focus` attribute on every frame.
 * The section reads that attribute in its own animation loop rather than
 * taking focus as a React prop, so rotating the wheel does not re-render
 * any React component.
 */
export function MemorySection({
  fragment,
  index,
  active = false,
  maxDescriptionChars,
  onSelect,
}: MemorySectionProps) {
  const scalerRef = useRef<SVGGElement>(null);
  const groupRef = useRef<SVGGElement>(null);

  /**
   * The sentence is wrapped into short lines so it stays inside the arc
   * instead of running off the side of the screen.
   */
  const descLines = useMemo(
    () =>
      fragment.description
        .split('\n')
        .flatMap((line) => wrapText(line, maxDescriptionChars)),
    [fragment.description, maxDescriptionChars]
  );

  const titleOffsets = useMemo(
    () =>
      computeLetterOffsets(fragment.title, `title-${fragment.id}`, {
        amount: wheelConfig.letterDisplacement * 0.55,
        rotation: wheelConfig.letterRotation * 0.5,
        baseline: wheelConfig.letterBaseline * 0.6,
        spacing: wheelConfig.letterSpacing * 0.8,
      }),
    [fragment.id, fragment.title]
  );

  /**
   * The offsets for the whole sentence, computed once across all of its
   * lines so the displacement stays continuous from line to line.
   */
  const descOffsets = useMemo(
    () =>
      computeLetterOffsets(descLines.join(' '), `desc-${fragment.id}`, {
        amount: wheelConfig.letterDisplacement,
        rotation: wheelConfig.letterRotation,
        baseline: wheelConfig.letterBaseline,
        spacing: wheelConfig.letterSpacing,
      }),
    [fragment.id, descLines]
  );

  const titleChars = useMemo(
    () => Array.from(fragment.title),
    [fragment.title]
  );

  /**
   * The letter float and the focus-driven scale are animated
   * imperatively.
   *
   * Each letter's `dy` is a *delta* against the letter before it, so the
   * drift stays local instead of letting the line sink. Values are written
   * straight to the SVG attributes, bypassing React entirely.
   */
  useEffect(() => {
    if (!active) return;

    let frame = 0;
    const start = performance.now();

    const tick = (now: number) => {
      const time = (now - start) / 1000;

      const group = groupRef.current;
      const scaler = scalerRef.current;

      if (group && scaler) {
        // Scale and opacity follow the wheel's focus value.
        const focus = parseFloat(group.dataset.focus ?? '0');
        const scale = 1 + (wheelConfig.activeScale - 1) * focus;
        const opacity =
          wheelConfig.inactiveOpacity +
          (wheelConfig.activeOpacity - wheelConfig.inactiveOpacity) * focus;

        scaler.setAttribute('opacity', opacity.toFixed(3));
        scaler.setAttribute('transform', `scale(${scale.toFixed(4)})`);

        // Title float.
        const titleText = scaler.querySelector('text');
        if (titleText) {
          const tspans = titleText.querySelectorAll('tspan');
          tspans.forEach((tspan, i) => {
            const o = titleOffsets[i];
            const float =
              valueNoise1D(time * wheelConfig.letterFloatSpeed + o.phase, i) *
              wheelConfig.letterFloatAmplitude *
              0.6;
            const previous = i > 0 ? titleOffsets[i - 1] : null;
            const previousFloat = previous
              ? valueNoise1D(
                  time * wheelConfig.letterFloatSpeed + previous.phase,
                  i - 1
                ) *
                wheelConfig.letterFloatAmplitude *
                0.6
              : 0;
            const delta =
              o.baseline +
              float -
              (previous ? previous.baseline + previousFloat : 0);
            tspan.setAttribute('dy', delta.toFixed(2));
          });
        }

        // Description float.
        const descTexts = scaler.querySelectorAll('text');
        // The first text element is the title; the rest are description
        // lines.
        Array.from(descTexts).forEach((descText, lineIndex) => {
          if (lineIndex === 0) return;

          const lineStart = descLines
            .slice(0, lineIndex - 1)
            .reduce((total, l) => total + l.length + 1, 0);

          const tspans = descText.querySelectorAll('tspan');
          tspans.forEach((tspan, charIndex) => {
            const offsetIndex = lineStart + charIndex;
            const o = descOffsets[offsetIndex];
            const float =
              valueNoise1D(
                time * wheelConfig.letterFloatSpeed + o.phase,
                offsetIndex + 100
              ) * wheelConfig.letterFloatAmplitude;

            const previous = charIndex > 0 ? descOffsets[offsetIndex - 1] : null;
            const previousFloat = previous
              ? valueNoise1D(
                  time * wheelConfig.letterFloatSpeed + previous.phase,
                  offsetIndex - 1 + 100
                ) * wheelConfig.letterFloatAmplitude
              : 0;
            const delta =
              o.baseline +
              o.dy +
              float -
              (previous ? previous.baseline + previous.dy + previousFloat : 0);
            tspan.setAttribute('dy', delta.toFixed(2));
          });
        });
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, titleOffsets, descOffsets, descLines]);

  return (
    <g
      className="memory-section"
      ref={groupRef}
      onClick={(e) => {
        e.stopPropagation();
        onSelect?.(index);
      }}
      style={{ cursor: 'pointer' }}
    >
      {/*
        The scale lives on an inner group so the outer group's origin
        stays exactly on the wheel's circle — the section grows out of
        its own position instead of drifting away from the arc.
      */}
      <g
        ref={scalerRef}
        className="memory-section__scaler"
        style={{ transitionDuration: `${wheelConfig.activeTransitionMs}ms` }}
      >
        {/* Title — monospace, editorial weight. */}
        <text
          x="0"
          y="0"
          textAnchor="start"
          className="memory-section__title"
          fill="#f0f0ed"
          style={{
            fontFamily: '"JetBrains Mono", ui-monospace, monospace',
            fontSize: wheelConfig.titleFontSize,
            fontWeight: 700,
            letterSpacing: '0.13em',
            textShadow: MEMORY_TEXT_SHADOW,
          }}
        >
          {titleChars.map((char, i) => {
            const o = titleOffsets[i];
            return (
              <tspan
                key={`${fragment.id}-t-${i}`}
                x={i === 0 ? 0 : undefined}
                dx={i === 0 ? 0 : o.dx}
                dy={o.baseline}
                rotate={o.rotation}
              >
                {char === ' ' ? ' ' : char}
              </tspan>
            );
          })}
        </text>

        {/* Description — fragmented letterforms. */}
        {descLines.map((line, lineIndex) => {
          const y =
            30 +
            lineIndex * wheelConfig.descriptionLineHeight +
            (fragment.id === 'persona' && lineIndex > 0
              ? wheelConfig.descriptionLineHeight
              : 0);
          // The offset index of this line's first character within the
          // whole sentence.
          const lineStart = descLines
            .slice(0, lineIndex)
            .reduce((total, l) => total + l.length + 1, 0);

          return (
            <text
              key={`${fragment.id}-l-${lineIndex}`}
              x="0"
              y={y}
              textAnchor="start"
              className="memory-section__description"
              fill="rgba(240, 240, 237, 0.96)"
              style={{
                fontFamily: '"JetBrains Mono", ui-monospace, monospace',
                fontSize: wheelConfig.descriptionFontSize,
                fontWeight: 400,
                letterSpacing: `${wheelConfig.descriptionTrackingEm}em`,
                textShadow: MEMORY_TEXT_SHADOW,
              }}
            >
              {Array.from(line).map((char, charIndex) => {
                const offsetIndex = lineStart + charIndex;
                const o = descOffsets[offsetIndex];

                return (
                  <tspan
                    key={`${fragment.id}-d-${lineIndex}-${charIndex}`}
                    x={charIndex === 0 ? 0 : undefined}
                    dx={charIndex === 0 ? 0 : o.dx}
                    dy={o.baseline + o.dy}
                    rotate={o.rotation}
                  >
                    {char === ' ' ? ' ' : char}
                  </tspan>
                );
              })}
            </text>
          );
        })}
      </g>
    </g>
  );
}
