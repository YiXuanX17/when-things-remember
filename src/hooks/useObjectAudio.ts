import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getSharedAudioRuntime,
  loadAudioBuffer,
  type AudioPlaybackClock,
} from '../audio/sharedAudio';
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
  /** Fetch and decode compressed clips or FLAC buffers before use. */
  preload?: boolean;
  label?: string;
}

export interface ObjectAudioController {
  playing: boolean;
  /** Must be called synchronously from the user gesture. */
  trigger: (capture?: InteractionCapture) => void;
  /** Legacy media-element route; null for decoded-buffer playback. */
  getAudioElement: () => HTMLAudioElement | null;
  /** Playback clock used by the Memory Wheel timing monitor. */
  getAudioClock: () => AudioPlaybackClock | null;
  stopAudio: () => void;
}

const FLAC_URL = /\.flac(?:$|[?#])/i;

/**
 * One playback implementation shared by every audio-backed kitchen object.
 *
 * Media-element assets keep their original semantics exactly. FLAC assets use
 * the same AudioContext/analyser through a cached AudioBuffer and a
 * BufferSource, with no per-frame CPU work and no second playback system.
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
  const mountedRef = useRef(true);
  const [playing, setPlaying] = useState(false);

  const bufferRef = useRef<AudioBuffer | null>(null);
  const bufferPromiseRef = useRef<Promise<AudioBuffer> | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const gainRef = useRef<GainNode | null>(null);
  const sourceStartedAt = useRef(0);
  const sourceOffset = useRef(0);
  const sourcePlaying = useRef(false);
  const clockRef = useRef<AudioPlaybackClock | null>(null);

  const ensureAudio = useCallback(() => {
    if (audioRef.current) return audioRef.current;
    const asset = optionsRef.current.asset;
    if (!asset || FLAC_URL.test(asset.url)) return null;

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
    mountedRef.current = true;
    const asset = optionsRef.current.asset;
    if (optionsRef.current.preload && asset && FLAC_URL.test(asset.url)) {
      const pending = loadAudioBuffer(asset.url);
      bufferPromiseRef.current = pending;
      void pending
        ?.then((buffer) => {
          if (mountedRef.current) bufferRef.current = buffer;
        })
        .catch((error: unknown) => {
          bufferPromiseRef.current = null;
          console.warn(
            `[${optionsRef.current.label ?? interactionRef.current?.id ?? 'audio'}] FLAC preload failed:`,
            error
          );
        });
    }
  }, []);

  const trigger = useCallback((capture?: InteractionCapture) => {
    const config = interactionRef.current;
    const asset = optionsRef.current.asset;
    if (!config || !asset) return;
    if (playbackPending.current || (optionsRef.current.canStart?.() === false)) return;

    if (FLAC_URL.test(asset.url)) {
      if (sourcePlaying.current) return;
      playbackPending.current = true;
      playbackStarted.current = true;
      setPlaying(true);

      const fail = (error?: unknown) => {
        playbackPending.current = false;
        playbackStarted.current = false;
        setPlaying(false);
        if (error === undefined) {
          console.warn(`[${optionsRef.current.label ?? config.id}] FLAC playback failed`);
        } else {
          console.warn(`[${optionsRef.current.label ?? config.id}] FLAC playback failed:`, error);
        }
      };

      // Both operations must be initiated inside the click gesture. Deferring
      // resume until decodeAudioData resolves loses user activation and leaves
      // the shared context suspended on the first playback.
      const shared = getSharedAudioRuntime();
      if (!shared) {
        fail();
        return;
      }
      const resumed = shared.context.resume();
      const pending = bufferPromiseRef.current ?? loadAudioBuffer(asset.url);
      bufferPromiseRef.current = pending;
      if (!pending) {
        fail();
        return;
      }

      void Promise.all([pending, resumed]).then(([buffer]) => {
        if (!mountedRef.current) return;
        bufferRef.current = buffer;
        if (shared.context.state !== 'running') {
          fail(new Error(`AudioContext is ${shared.context.state}`));
          return;
        }
        const source = shared.context.createBufferSource();
        const gain = shared.context.createGain();
        source.buffer = buffer;
        gain.gain.value = asset.volume;
        source.connect(gain);
        gain.connect(shared.analyser);
        source.onended = () => {
          if (sourceRef.current !== source) return;
          sourceRef.current = null;
          gainRef.current = null;
          sourcePlaying.current = false;
          playbackPending.current = false;
          playbackStarted.current = false;
          setPlaying(false);
          optionsRef.current.onSoundEnd?.(config.audioId);
        };
        try {
          source.start(0, 0);
        } catch (error: unknown) {
          source.disconnect();
          gain.disconnect();
          fail(error);
          return;
        }
        sourceRef.current = source;
        gainRef.current = gain;
        sourceStartedAt.current = shared.context.currentTime;
        sourceOffset.current = 0;
        sourcePlaying.current = true;
        playbackPending.current = false;
        setPlaying(true);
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
        bufferPromiseRef.current = null;
        fail(error);
      });
      return;
    }

    // Legacy media-element route: Kettle and Notebook are unchanged.
    const audio = ensureAudio();
    if (!audio) return;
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
  }, [ensureAudio]);

  const getAudioElement = useCallback(() => audioRef.current, []);

  const getAudioClock = useCallback((): AudioPlaybackClock | null => {
    const asset = optionsRef.current.asset;
    if (!asset || !FLAC_URL.test(asset.url)) return audioRef.current;
    if (!clockRef.current) {
      clockRef.current = {
        get duration() {
          return bufferRef.current?.duration ?? 0;
        },
        get currentTime() {
          const buffer = bufferRef.current;
          if (!buffer) return 0;
          if (!sourcePlaying.current) return sourceOffset.current;
          const shared = getSharedAudioRuntime();
          if (!shared) return sourceOffset.current;
          return Math.min(
            buffer.duration,
            sourceOffset.current + shared.context.currentTime - sourceStartedAt.current
          );
        },
        get paused() {
          return !sourcePlaying.current;
        },
      };
    }
    return clockRef.current;
  }, []);

  const stopAudio = useCallback(() => {
    const asset = optionsRef.current.asset;
    if (asset && FLAC_URL.test(asset.url)) {
      const source = sourceRef.current;
      sourcePlaying.current = false;
      if (source) {
        source.onended = null;
        try { source.stop(); } catch { /* already stopped */ }
        source.disconnect();
      }
      gainRef.current?.disconnect();
      sourceRef.current = null;
      gainRef.current = null;
      playbackPending.current = false;
      setPlaying(false);
      if (playbackStarted.current) {
        playbackStarted.current = false;
        optionsRef.current.onSoundEnd?.(interactionRef.current?.audioId);
      }
      return;
    }
    audioRef.current?.pause();
  }, []);

  useEffect(() => () => {
    mountedRef.current = false;
    const source = sourceRef.current;
    if (source) {
      source.onended = null;
      try { source.stop(); } catch { /* already stopped */ }
      source.disconnect();
    }
    gainRef.current?.disconnect();
    sourceRef.current = null;
    gainRef.current = null;
    sourcePlaying.current = false;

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

  return { playing, trigger, getAudioElement, getAudioClock, stopAudio };
}
