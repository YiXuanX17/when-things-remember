
import { useEffect, useMemo, useRef } from 'react';
import {
  computeLetterOffsets,
  wrapText,
} from './letterOffsets';
import { globalTextShadow, wheelConfig } from '../config/visualConfig';
import type { MemoryFragment } from '../data/memoryFragments';

interface MemorySectionProps {
  fragment: MemoryFragment;
  index: number;
  active?: boolean;
  maxDescriptionChars: number;
  onSelect?: (index: number) => void;
}

export function MemorySection({
  fragment,
  index,
  maxDescriptionChars,
  onSelect,
}: MemorySectionProps) {
  const scalerRef = useRef<SVGGElement>(null);
  const floatRef = useRef<SVGGElement>(null);
  const groupRef = useRef<SVGGElement>(null);

  const descLines = useMemo(
    () =>
      fragment.description
        .split('\n')
        .flatMap((line) =>
          wrapText(line, maxDescriptionChars).map((text) => ({
            text,
            isAttribution: line.startsWith('-'),
          }))
        ),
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

  const descOffsets = useMemo(
    () =>
      computeLetterOffsets(
        descLines.map((line) => line.text).join(' '),
        `desc-${fragment.id}`,
        {
          amount: wheelConfig.letterDisplacement,
          rotation: wheelConfig.letterRotation,
          baseline: wheelConfig.letterBaseline,
          spacing: wheelConfig.letterSpacing,
        }
      ),
    [fragment.id, descLines]
  );

  const titleChars = useMemo(
    () => Array.from(fragment.title),
    [fragment.title]
  );

  /**
   * Continuous animation.
   *
   * Uses sine waves instead of valueNoise1D to make movement
   * predictable and easy to verify.
   *
   * Letter animation is applied through dy deltas, preserving
   * the original SVG text layout.
   */
  useEffect(() => {
    let frame = 0;
    let running = true;

    const start = performance.now();

    const tick = (now: number) => {
      if (!running) return;

      const time = (now - start) / 1000;

      const group = groupRef.current;
      const scaler = scalerRef.current;
      const floatGroup = floatRef.current;

      if (group && scaler && floatGroup) {
        // ------------------------------------
        // 1. Whole-section floating
        // ------------------------------------

        // Clearly visible continuous movement: approximately ±4px.
        const macroFloat = Math.sin(time * 0.8 + index * 0.7) * 2;

        floatGroup.setAttribute(
          'transform',
          `translate(0 ${macroFloat.toFixed(2)})`
        );

        // ------------------------------------
        // 2. Focus-based scale and opacity
        // ------------------------------------

        const focus = parseFloat(group.dataset.focus ?? '0');

        const scale =
          1 + (wheelConfig.activeScale - 1) * focus;

        const opacity =
          wheelConfig.inactiveOpacity +
          (wheelConfig.activeOpacity - wheelConfig.inactiveOpacity) *
            focus;

        scaler.setAttribute('opacity', opacity.toFixed(3));
        scaler.setAttribute(
          'transform',
          `scale(${scale.toFixed(4)})`
        );

        // ------------------------------------
        // 3. Title letter floating
        // ------------------------------------

        const titleText = scaler.querySelector(
          '.memory-section__title'
        );

        if (titleText) {
          const letters = titleText.querySelectorAll('tspan');

          letters.forEach((tspan, i) => {
            const current = titleOffsets[i];
            if (!current) return;

            // Each character has its own phase and movement.
            const currentFloat =
              Math.sin(time * 1.15 + current.phase + i * 0.35) * 1.3;

            const previous = i > 0 ? titleOffsets[i - 1] : null;

            const previousFloat =
              previous
                ? Math.sin(
                    time * 1.15 +
                      previous.phase +
                      (i - 1) * 0.35
                  ) * 1.8
                : 0;

            // SVG dy is relative, so calculate the difference
            // between this letter and the previous letter.
            const currentPosition =
              current.baseline + currentFloat;

            const previousPosition = previous
              ? previous.baseline + previousFloat
              : 0;

            const delta = currentPosition - previousPosition;

            tspan.setAttribute('dy', delta.toFixed(2));
          });
        }

        // ------------------------------------
        // 4. Description letter floating
        // ------------------------------------

        const descTexts = scaler.querySelectorAll(
          '.memory-section__description'
        );

        descTexts.forEach((descText, lineIndex) => {
          const lineStart = descLines
            .slice(0, lineIndex)
            .reduce(
              (total, line) => total + line.text.length + 1,
              0
            );

          const letters = descText.querySelectorAll('tspan');

          letters.forEach((tspan, charIndex) => {
            const offsetIndex = lineStart + charIndex;
            const current = descOffsets[offsetIndex];

            if (!current) return;

            const currentFloat =
              Math.sin(
                time * 1.25 +
                  current.phase +
                  offsetIndex * 0.28
              ) * 1;

            // Each new SVG text line starts from its own baseline.
            const previous =
              charIndex > 0
                ? descOffsets[offsetIndex - 1]
                : null;

            const previousFloat =
              previous
                ? Math.sin(
                    time * 1.25 +
                      previous.phase +
                      (offsetIndex - 1) * 0.28
                  ) * 1
                : 0;

            const currentPosition =
              current.baseline + current.dy + currentFloat;

            const previousPosition = previous
              ? previous.baseline + previous.dy + previousFloat
              : 0;

            const delta = currentPosition - previousPosition;

            tspan.setAttribute('dy', delta.toFixed(2));
          });
        });
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);

    return () => {
      running = false;
      cancelAnimationFrame(frame);
    };
  }, [index, titleOffsets, descOffsets, descLines]);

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
      {/* Whole-section floating group */}
      <g
        ref={floatRef}
        className="memory-section__float"
      >
        {/* Focus-based scaler */}
        <g
          ref={scalerRef}
          className="memory-section__scaler"
          style={{
            transitionDuration: `${wheelConfig.activeTransitionMs}ms`,
          }}
        >
          {/* Title */}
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
              textShadow: globalTextShadow,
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

          {/* Description */}
          {descLines.map((line, lineIndex) => {
            const y =
              30 +
              lineIndex * wheelConfig.descriptionLineHeight +
              (line.isAttribution
                ? wheelConfig.descriptionLineHeight
                : 0);

            const lineStart = descLines
              .slice(0, lineIndex)
              .reduce(
                (total, l) => total + l.text.length + 1,
                0
              );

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
                  textShadow: globalTextShadow,
                }}
              >
                {Array.from(line.text).map((char, charIndex) => {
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
    </g>
  );
}
