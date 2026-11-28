import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import type { MemoryFragment } from '../data/memoryFragments';

interface StoryPanelProps {
  fragment: MemoryFragment | null;
  onClose: () => void;
}

/**
 * The panel that opens when a memory section is selected.
 *
 * It floats over the kitchen rather than replacing it — the space stays
 * visible behind a soft, warm veil.
 */
export function StoryPanel({ fragment, onClose }: StoryPanelProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !fragment) return;

    const tl = gsap.timeline();
    tl.fromTo(
      panel,
      { opacity: 0, x: -26 },
      { opacity: 1, x: 0, duration: 0.7, ease: 'power3.out' }
    );
    tl.fromTo(
      titleRef.current,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.75, ease: 'power2.out' },
      0.12
    );
    tl.fromTo(
      bodyRef.current,
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, duration: 0.85, ease: 'power2.out' },
      0.24
    );

    return () => {
      tl.kill();
    };
  }, [fragment]);

  useEffect(() => {
    if (!fragment) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fragment, onClose]);

  if (!fragment) return null;
  const story = fragment.story;

  return (
    <div
      className={`story-panel${story ? ' story-panel--reading' : ''}`}
      role="dialog"
      aria-modal="false"
      data-no-wheel
    >
      <div className="story-panel__veil" onClick={onClose} data-no-wheel />
      <div className="story-panel__content" ref={panelRef}>
        <span className="story-panel__index">
          {String(
            ['persona', 'kettle', 'fragment-03', 'fragment-04', 'fragment-05', 'fragment-06'].indexOf(
              fragment.id
            ) + 1
          ).padStart(2, '0')}
        </span>
        <h2 className="story-panel__title" ref={titleRef}>
          {story?.heading ?? fragment.title}
        </h2>
        {story ? (
          <div
            className="story-panel__scroll"
            data-no-wheel
            ref={(node) => {
              bodyRef.current = node;
            }}
          >
            {story.lead && (
              <p
                className={`story-panel__body story-panel__lead${
                  story.leadEmphasis ? ' story-panel__lead--statement' : ''
                }`}
              >
                {story.lead}
              </p>
            )}
            {story.emphasis && (
              <div className="story-panel__stat">
                <strong className="story-panel__stat-number">{story.emphasis}</strong>
                <span className="story-panel__stat-label">{story.emphasisLabel}</span>
              </div>
            )}
            {story.paragraphs.map((paragraph) => (
              <p className="story-panel__body story-panel__paragraph" key={paragraph.slice(0, 32)}>
                {paragraph}
              </p>
            ))}
            <p className="story-panel__reference">
              <strong>Reference:</strong>{' '}
              {story.referenceLink ? (
                <>
                  {story.referenceLink.prefix}
                  <a
                    href={story.referenceLink.href}
                    target="_blank"
                    rel="noreferrer"
                    data-no-wheel
                  >
                    {story.referenceLink.label}
                  </a>
                </>
              ) : (
                story.reference
              )}
            </p>
          </div>
        ) : (
          <p
            className="story-panel__body"
            ref={(node) => {
              bodyRef.current = node;
            }}
          >
            {fragment.description}
          </p>
        )}
        <button className="story-panel__close" onClick={onClose} data-no-wheel>
          close
        </button>
      </div>
    </div>
  );
}
