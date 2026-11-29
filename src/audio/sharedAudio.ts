/**
 * Single Web Audio runtime shared by media-element playback and decoded-buffer
 * playback. FLAC assets are fetched and decoded once into cached AudioBuffers;
 * all playback remains routed through the same analyser used by the particles.
 */

export interface AudioPlaybackClock {
  readonly duration: number;
  readonly currentTime: number;
  readonly paused: boolean;
}

interface SharedAudioRuntime {
  context: AudioContext;
  analyser: AnalyserNode;
  mediaSources: WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>;
  connectedMedia: HTMLAudioElement | null;
}

let runtime: SharedAudioRuntime | null = null;
const decodedBuffers = new Map<string, Promise<AudioBuffer>>();

export function getSharedAudioRuntime(): SharedAudioRuntime | null {
  if (typeof window === 'undefined') return null;
  if (runtime) return runtime;

  const AudioContextCtor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioContextCtor) return null;

  const context = new AudioContextCtor();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  analyser.smoothingTimeConstant = 0.72;
  analyser.connect(context.destination);
  runtime = {
    context,
    analyser,
    mediaSources: new WeakMap(),
    connectedMedia: null,
  };
  return runtime;
}

/** Connect one legacy HTMLAudioElement to the shared analyser. */
export function connectMediaElement(audio: HTMLAudioElement): boolean {
  const shared = getSharedAudioRuntime();
  if (!shared) return false;
  if (shared.connectedMedia === audio) return true;

  if (shared.connectedMedia) {
    shared.mediaSources.get(shared.connectedMedia)?.disconnect();
    shared.connectedMedia = null;
  }

  let source = shared.mediaSources.get(audio);
  if (!source) {
    try {
      source = shared.context.createMediaElementSource(audio);
    } catch {
      return false;
    }
    shared.mediaSources.set(audio, source);
  }
  source.connect(shared.analyser);
  shared.connectedMedia = audio;
  return true;
}

/** Disconnect the active legacy media element when it is no longer presented. */
export function disconnectMediaElement(audio?: HTMLAudioElement): void {
  if (!runtime || !runtime.connectedMedia) return;
  if (audio && runtime.connectedMedia !== audio) return;
  runtime.mediaSources.get(runtime.connectedMedia)?.disconnect();
  runtime.connectedMedia = null;
}

/**
 * Fetch and decode asynchronously. The promise is cached per URL, so each
 * AudioBuffer is created once and reused for every later playback.
 */
export function loadAudioBuffer(url: string): Promise<AudioBuffer> | null {
  const shared = getSharedAudioRuntime();
  if (!shared) return null;

  let pending = decodedBuffers.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => shared.context.decodeAudioData(data))
      .catch((error: unknown) => {
        decodedBuffers.delete(url);
        throw error;
      });
    decodedBuffers.set(url, pending);
  }
  return pending;
}
