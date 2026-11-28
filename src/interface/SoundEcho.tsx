import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react';
import type { SoundEchoState } from '../app/experienceState';
import { soundEchoConfig, wheelConfig } from '../config/visualConfig';

/** Visual-only progress state; retained for the existing press lifecycle. */
const HOLD_CURSOR_MIN_SCALE = 0.5;
const HOLD_CURSOR_RESTORE_MS = 220;

type HoldCursorScaleState = 'idle' | 'pressing' | 'hold' | 'restoring';

interface SoundEchoProps {
  echo: SoundEchoState;
  /** Disable the transparent hold target while it is being dismissed. */
  leaving?: boolean;
  /** Called once after a completed hold. */
  onLongPress: () => void;
  /** Mirrors hold progress onto the always-visible global cursor. */
  onHoldScaleChange?: (scale: number) => void;
}

/** Resolve the transparent hold target from the captured Canvas-relative point. */
function readAnchor(echo: SoundEchoState): { x: number; y: number } {
  const canvas = document.querySelector<HTMLElement>('.app__canvas');
  const rect = canvas?.getBoundingClientRect();
  if (
    rect &&
    typeof echo.canvasU === 'number' &&
    typeof echo.canvasV === 'number' &&
    Number.isFinite(echo.canvasU) &&
    Number.isFinite(echo.canvasV)
  ) {
    return {
      x: rect.left + echo.canvasU * rect.width,
      y: rect.top + echo.canvasV * rect.height,
    };
  }
  return { x: echo.x, y: echo.y };
}

/**
 * Sound Echo contains the transparent interaction target only. The shared
 * two-circle cursor is rendered globally; water-ripple artwork remains removed.
 * Primary pointer, movement-cancellation and Memory Wheel hold behavior stay
 * attached to this transparent target.
 */
export function SoundEcho({
  echo,
  leaving = false,
  onLongPress,
  onHoldScaleChange,
}: SoundEchoProps) {
  const pressTargetRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const pointerId = useRef<number | null>(null);
  const pressStart = useRef({ x: 0, y: 0 });
  const pressStartedAt = useRef(0);
  const scaleFrame = useRef<number | null>(null);
  const holdScale = useRef(1);
  const holdScaleState = useRef<HoldCursorScaleState>('idle');
  const activated = useRef(false);
  const onLongPressRef = useRef(onLongPress);
  const onHoldScaleChangeRef = useRef(onHoldScaleChange);
  onLongPressRef.current = onLongPress;
  onHoldScaleChangeRef.current = onHoldScaleChange;

  const [anchor, setAnchor] = useState(() => readAnchor(echo));

  const writeHoldState = useCallback((state: HoldCursorScaleState) => {
    holdScaleState.current = state;
    if (pressTargetRef.current) {
      pressTargetRef.current.dataset.holdState = state;
    }
  }, []);

  const setHoldScale = useCallback((value: number) => {
    const next = Math.max(HOLD_CURSOR_MIN_SCALE, value);
    holdScale.current = next;
    const target = pressTargetRef.current;
    if (target) {
      const formatted = next.toFixed(4);
      target.style.setProperty('--hold-scale', formatted);
      target.dataset.holdScale = formatted;
    }
    onHoldScaleChangeRef.current?.(next);
  }, []);

  const stopScaleFrame = useCallback(() => {
    if (scaleFrame.current !== null) {
      cancelAnimationFrame(scaleFrame.current);
      scaleFrame.current = null;
    }
  }, []);

  const resetHoldScale = useCallback(() => {
    stopScaleFrame();
    writeHoldState('idle');
    setHoldScale(1);
  }, [setHoldScale, stopScaleFrame, writeHoldState]);

  const restoreHoldScale = useCallback(() => {
    stopScaleFrame();
    const from = holdScale.current;
    writeHoldState('restoring');
    if (from >= 1) {
      writeHoldState('idle');
      setHoldScale(1);
      return;
    }

    const started = performance.now();
    const tick = (now: number) => {
      const progress = Math.min((now - started) / HOLD_CURSOR_RESTORE_MS, 1);
      const c1 = 0.35;
      const c3 = c1 + 1;
      const eased = 1 + c3 * Math.pow(progress - 1, 3) + c1 * Math.pow(progress - 1, 2);
      setHoldScale(from + (1 - from) * eased);
      if (progress < 1) {
        scaleFrame.current = requestAnimationFrame(tick);
      } else {
        scaleFrame.current = null;
        writeHoldState('idle');
        setHoldScale(1);
      }
    };
    scaleFrame.current = requestAnimationFrame(tick);
  }, [setHoldScale, stopScaleFrame, writeHoldState]);

  const startHoldShrink = useCallback(() => {
    stopScaleFrame();
    writeHoldState('pressing');
    setHoldScale(1);
    const duration = Math.max(1, wheelConfig.longPressDuration);
    const tick = (now: number) => {
      if (holdScaleState.current !== 'pressing') return;
      const progress = Math.min((now - pressStartedAt.current) / duration, 1);
      setHoldScale(1 + (HOLD_CURSOR_MIN_SCALE - 1) * progress);
      if (progress < 1) {
        scaleFrame.current = requestAnimationFrame(tick);
      } else {
        scaleFrame.current = null;
        writeHoldState('hold');
        setHoldScale(HOLD_CURSOR_MIN_SCALE);
      }
    };
    scaleFrame.current = requestAnimationFrame(tick);
  }, [setHoldScale, stopScaleFrame, writeHoldState]);

  const cancelPress = useCallback((restoreVisual = true) => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (restoreVisual) restoreHoldScale();
  }, [restoreHoldScale]);

  useEffect(() => () => {
    cancelPress(false);
    resetHoldScale();
  }, [cancelPress, resetHoldScale]);

  useEffect(() => {
    if (leaving) {
      cancelPress(false);
      resetHoldScale();
    }
  }, [cancelPress, leaving, resetHoldScale]);

  useEffect(() => {
    const cancelActivePress = () => {
      if (pointerId.current !== null) cancelPress();
    };
    const onSecondaryPointerDown = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0) cancelActivePress();
    };
    window.addEventListener('wheel', cancelActivePress, { passive: true });
    window.addEventListener('blur', cancelActivePress);
    window.addEventListener('pointerdown', onSecondaryPointerDown, true);
    return () => {
      window.removeEventListener('wheel', cancelActivePress);
      window.removeEventListener('blur', cancelActivePress);
      window.removeEventListener('pointerdown', onSecondaryPointerDown, true);
    };
  }, [cancelPress]);

  useEffect(() => {
    const update = () => setAnchor(readAnchor(echo));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [echo.canvasU, echo.canvasV, echo.x, echo.y]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (leaving || !event.isPrimary || event.button !== 0 || pointerId.current !== null) return;

    (event.nativeEvent as PointerEvent & { wtrNoWheel?: boolean }).wtrNoWheel = true;
    event.stopPropagation();

    pointerId.current = event.pointerId;
    activated.current = false;
    pressStart.current = { x: event.clientX, y: event.clientY };
    pressStartedAt.current = performance.now();
    event.currentTarget.setPointerCapture?.(event.pointerId);
    startHoldShrink();

    timer.current = window.setTimeout(() => {
      timer.current = null;
      if (activated.current) return;
      activated.current = true;
      stopScaleFrame();
      writeHoldState('hold');
      setHoldScale(HOLD_CURSOR_MIN_SCALE);
      onLongPressRef.current();
    }, wheelConfig.longPressDuration);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointerId.current || timer.current === null) return;
    const distance = Math.hypot(
      event.clientX - pressStart.current.x,
      event.clientY - pressStart.current.y
    );
    if (distance > wheelConfig.longPressCancelDistance) cancelPress();
  };

  const handlePointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pointerId.current) return;
    cancelPress();
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    pointerId.current = null;
    activated.current = false;
  };

  const pressStyle = {
    left: anchor.x,
    top: anchor.y,
    '--sound-echo-hit-size': `${soundEchoConfig.rippleHitAreaPx}px`,
  } as CSSProperties;

  return (
    <div
      ref={pressTargetRef}
      className={`sound-echo__press-target ${leaving ? 'sound-echo__press-target--leaving' : ''}`}
      style={pressStyle}
      data-no-wheel
      data-sound-echo={echo.audioId}
      data-object-id={echo.objectId}
      role="button"
      aria-label={`Toggle the ${echo.memoryId} memory`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={handlePointerEnd}
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.preventDefault()}
    />
  );
}
