import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { MutableRefObject } from 'react';
import { soundEchoConfig } from '../config/visualConfig';

export interface GlobalCursorHandle {
  setHoldScale: (scale: number) => void;
}

interface GlobalCursorProps {
  pointerTarget: MutableRefObject<{ x: number; y: number }>;
}

/** The original two-circle cursor, shown independently from audio lifecycle. */
export const GlobalCursor = forwardRef<GlobalCursorHandle, GlobalCursorProps>(
  function GlobalCursor({ pointerTarget }, ref) {
    const cursorRef = useRef<HTMLDivElement>(null);
    const scaleRef = useRef<HTMLDivElement>(null);
    const position = useRef({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
    const [visible, setVisible] = useState(false);

    useImperativeHandle(ref, () => ({
      setHoldScale: (scale: number) => {
        scaleRef.current?.style.setProperty('--hold-scale', String(Math.max(0.5, scale)));
      },
    }), []);

    useEffect(() => {
      const revealAt = (event: PointerEvent) => {
        if (event.pointerType !== 'mouse') return;
        pointerTarget.current.x = event.clientX;
        pointerTarget.current.y = event.clientY;
        if (!visible) setVisible(true);
      };
      const hide = () => setVisible(false);
      const onPointerOut = (event: PointerEvent) => {
        if (event.relatedTarget === null) hide();
      };

      window.addEventListener('pointermove', revealAt, { passive: true });
      window.addEventListener('pointerenter', revealAt, { passive: true });
      window.addEventListener('pointerout', onPointerOut, true);
      return () => {
        window.removeEventListener('pointermove', revealAt);
        window.removeEventListener('pointerenter', revealAt);
        window.removeEventListener('pointerout', onPointerOut, true);
      };
    }, [pointerTarget, visible]);

    useEffect(() => {
      let frame = 0;
      let last = performance.now();
      const pad = soundEchoConfig.edgePaddingPx;
      const clamp = (value: number, min: number, max: number) =>
        Math.min(Math.max(value, min), Math.max(min, max));

      const tick = (now: number) => {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        const target = pointerTarget.current;
        const cursor = cursorRef.current;
        const rect = cursor?.getBoundingClientRect();
        const halfWidth = (rect?.width ?? 54) / 2;
        const halfHeight = (rect?.height ?? 54) / 2;
        const goalX = clamp(target.x, pad + halfWidth, window.innerWidth - pad - halfWidth);
        const goalY = clamp(target.y, pad + halfHeight, window.innerHeight - pad - halfHeight);
        const alpha = 1 - Math.exp(-3 * dt / (soundEchoConfig.followSmoothingMs / 1000));
        position.current.x += (goalX - position.current.x) * alpha;
        position.current.y += (goalY - position.current.y) * alpha;
        if (cursor) {
          cursor.style.left = `${position.current.x}px`;
          cursor.style.top = `${position.current.y}px`;
        }
        frame = requestAnimationFrame(tick);
      };

      frame = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(frame);
    }, [pointerTarget]);

    return (
      <div
        ref={cursorRef}
        className={`sound-echo__hold-cursor ${visible ? '' : 'sound-echo__hold-cursor--hidden'}`}
        aria-hidden="true"
      >
        <div ref={scaleRef} className="sound-echo__hold-cursor__scale">
          <span className="sound-echo__hold-cursor__halo" />
          <span className="sound-echo__hold-cursor__core" />
        </div>
      </div>
    );
  }
);
