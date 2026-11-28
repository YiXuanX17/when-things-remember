import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  InteractionCapture,
  SoundEchoTrigger,
} from '../app/experienceState';
import type { ObjectInteractionConfig } from '../config/interactions';

/** Original audio asset wired into the existing single-playback architecture. */
export interface ObjectAudioAsset {
  url: string;
  volume: number;
}

interface ObjectAudioOptions {
  asset: ObjectAudioAsset | null;
  onSoundStart?: (echo: SoundEchoTrigger) => void;
  onSoundEnd?: (audioId?: string) => void;
  /** Object-specific guard, e.g. the Kettle's idle presentation state. */
  canStart?: () => boolean;
  /** Fetch the asset before the first gesture; used by the Kettle's 14 MB clip. */
  preload?: boolean;
  label?: string;
}

export interface ObjectAudioController {
  playing: boolean;
  /** Must be called synchronously from the user gesture. */
  trigger: (capture?: InteractionCapture) => void;
  /** Exposed once to the existing shared analyser/particle environment. */
  getAudioElement: () => HTMLAudioElement | null;
  stopAudio: () => void;
}

/**
 * One playback implementation shared by every audio-backed kitchen object.
 *
 * The Kettle's original semantics are preserved exactly: one lazily created
 * HTMLAudioElement, pending/rejection cleanup, the same ended/pause/error
 * route, and a Sound Echo trigger only after `play()` has resolved. Notebook
 * uses this same controller instead of introducing a second audio system.
 */
export function useObjectAudio(
  interaction: ObjectInteractionConfig | null,
  options: ObjectAudioOptions
): ObjectAudioController {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const interactionRef = useRef(interaction);
  interactionRef.current = interaction;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const listenersRef = useRef<{
    audio: HTMLAudioElement;
    reset: (event: Event) => void;
  } | null>(null);
  const playbackPending = useRef(false);
  const playbackStarted = useRef(false);
  const [playing, setPlaying] = useState(false);

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const asset = optionsRef.current.asset;
    if (!asset) return null;

    const audio = new Audio();
    audio.preload = optionsRef.current.preload ? 'auto' : 'none';
    audio.src = asset.url;
    audio.volume = asset.volume;
    if (optionsRef.current.preload) audio.load();

    const resetPlayback = (event: Event) => {
      playbackPending.current = false;
      setPlaying(false);
      if (
        playbackStarted.current &&
        (event.type === 'ended' || event.type === 'pause' || event.type === 'error')
      ) {
        playbackStarted.current = false;
        optionsRef.current.onSoundEnd?.(interactionRef.current?.audioId);
      }
    };
    audio.addEventListener('ended', resetPlayback);
    audio.addEventListener('pause', resetPlayback);
    audio.addEventListener('error', resetPlayback);

    listenersRef.current = { audio, reset: resetPlayback };
    audioRef.current = audio;
    return audio;
  }, []);

  useEffect(() => {
    if (optionsRef.current.preload) ensureAudio();
  }, [ensureAudio]);

  const trigger = useCallback((capture?: InteractionCapture) => {
    const config = interactionRef.current;
    const audio = ensureAudio();
    if (!config || !audio) return;

    // Guard against duplicate playback and duplicate presentation sessions.
    if (playbackPending.current || !audio.paused || (optionsRef.current.canStart?.() === false)) return;

    playbackPending.current = true;
    playbackStarted.current = true;
    setPlaying(true);
    audio.currentTime = 0;
    void audio.play().then(() => {
      if (audioRef.current !== audio || audio.paused) return;
      playbackPending.current = false;
      optionsRef.current.onSoundStart?.({
        objectId: config.objectId,
        audioId: config.audioId,
        memoryId: config.memoryId,
        x: capture?.x ?? window.innerWidth / 2,
        y: capture?.y ?? window.innerHeight / 2,
        ...(capture?.canvasU !== undefined ? { canvasU: capture.canvasU } : {}),
        ...(capture?.canvasV !== undefined ? { canvasV: capture.canvasV } : {}),
      });
    }).catch((error: unknown) => {
      if (audioRef.current !== audio) return;
      playbackPending.current = false;
      playbackStarted.current = false;
      setPlaying(false);
      console.warn(`[${optionsRef.current.label ?? config.id}] audio playback was blocked:`, error);
    });
    // No scale pulse here: presentation owns the transform after the play
    // promise resolves, so a competing tween would corrupt the capture.
  }, [ensureAudio]);

  const getAudioElement = useCallback(() => audioRef.current, []);
  const stopAudio = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  useEffect(() => () => {
    const entry = listenersRef.current;
    if (entry) {
      entry.audio.removeEventListener('ended', entry.reset);
      entry.audio.removeEventListener('pause', entry.reset);
      entry.audio.removeEventListener('error', entry.reset);
      entry.audio.pause();
    }
    audioRef.current = null;
    listenersRef.current = null;
    playbackPending.current = false;
    playbackStarted.current = false;
  }, []);

  return { playing, trigger, getAudioElement, stopAudio };
}
