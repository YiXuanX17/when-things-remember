import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { CameraController } from '../scene/CameraController';
import { KitchenPointCloud } from '../scene/KitchenPointCloud';
import { KitchenLights } from '../scene/KitchenLights';
import { Kettle, type KettlePresentationHandle } from '../scene/Kettle';
import { KitchenProps } from '../scene/KitchenProps';
import { AudioReactiveParticleField } from '../scene/AudioReactiveParticleField';
import { FrostedGlassEffect } from '../scene/FrostedGlassEffect';
import { Entrance } from '../interface/Entrance';
import { MemoryWheel, type MemoryWheelHandle } from '../interface/MemoryWheel';
import { SoundEcho } from '../interface/SoundEcho';
import { GlobalCursor, type GlobalCursorHandle } from '../interface/GlobalCursor';
import { StoryPanel } from '../interface/StoryPanel';
import {
  findInteractionByAudioId,
  findInteractionByObjectId,
  kettleInteraction,
  type ObjectPresentationConfig,
} from '../config/interactions';
import type { ObjectPresentationHandle } from '../scene/objectPresentation';
import type { AudioPlaybackClock } from '../audio/sharedAudio';
import { playDissolutionTransition } from '../animation/entranceTimeline';
import { cameraConfig } from '../config/cameraConfig';
import {
  paletteConfig,
  transitionConfig,
} from '../config/visualConfig';
import type {
  ExperiencePhase,
  InteractionCapture,
  ObjectPresentationPhase,
  SoundEchoState,
  SoundEchoTrigger,
  WheelPhase,
} from './experienceState';
import { memoryFragments, type MemoryFragment } from '../data/memoryFragments';
import '../styles/global.css';


/**
 * The post-processing effect instance, kept in a ref so the entrance
 * transition can reach the frost and expand uniforms.
 */
const effectRef = { current: null as FrostedGlassEffect | null };

/** The canvas fades in over 600ms; typography waits for the reveal to settle. */
const BACKGROUND_REVEAL_MS = 720;

/** Briefly retains the transparent long-press target after audio end. */
const SOUND_ECHO_EXIT_MS = 380;

/** PRD 3.9: open the Wheel after this much elapsed playback time. */
const AUTO_WHEEL_OPEN_PLAYBACK_SECONDS = 10;

interface PresentationUniformState {
  /** Existing shader's uFrost: 0 = clear, higher = stronger frosted glass. */
  frost: number;
  /** Existing shader's uExpand: 1 = mask pushed out, lower = frost returns. */
  expand: number;
}

let soundEchoSequence = 0;
function nextSoundEchoId(): string {
  soundEchoSequence += 1;
  return `sound-echo-${soundEchoSequence}`;
}

/**
 * Drives the post-processing pass and keeps the frost/expand uniforms
 * reachable from the entrance transition and the v2.9 presentation state.
 */
function PostProcessing({
  onReady,
  enabled,
  presentationActive,
  presentationUniforms,
}: {
  onReady: (effect: FrostedGlassEffect) => void;
  enabled: boolean;
  presentationActive: boolean;
  presentationUniforms: MutableRefObject<PresentationUniformState>;
}) {
  const { gl, scene, camera, size } = useThree();
  const [effect, setEffect] = useState<FrostedGlassEffect | null>(null);

  useEffect(() => {
    const instance = new FrostedGlassEffect(gl, scene, camera);
    effectRef.current = instance;
    setEffect(instance);
    onReady(instance);

    return () => {
      instance.dispose();
      if (effectRef.current === instance) effectRef.current = null;
    };
  }, [gl, scene, camera, onReady]);

  useEffect(() => {
    if (!effect) return;
    const ratio = gl.getPixelRatio();
    effect.setSize(size.width * ratio, size.height * ratio);
  }, [size, gl, effect]);

  // Positive priority takes ownership: R3F must not overwrite the blur.
  useFrame((_, delta) => {
    if (presentationActive && effect) {
      effect.renderPresentation(
        delta,
        presentationUniforms.current.frost,
        presentationUniforms.current.expand
      );
    } else if (enabled && effect) {
      effect.render(delta);
    } else {
      camera.layers.set(0);
      gl.render(scene, camera);
    }
  }, 1);

  return null;
}

/** Surfaces WebGL context loss as a visible fallback rather than a black screen. */
function useWebGLHealth(onLost: (message: string) => void) {
  const { gl } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;
    const onContextLost = (event: Event) => {
      event.preventDefault();
      onLost(
        'The graphics context was lost. Reload the page to restart the experience.'
      );
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    return () => canvas.removeEventListener('webglcontextlost', onContextLost);
  }, [gl, onLost]);
}

export default function App() {
  /* ---------------------------------------------------------------- *
   * Experience state
   * ---------------------------------------------------------------- */

  const [phase, setPhase] = useState<ExperiencePhase>('intro');
  const [wheelPhase, setWheelPhase] = useState<WheelPhase>('closed');
  const [selected, setSelected] = useState<MemoryFragment | null>(null);
  const [kettleTrigger, setKettleTrigger] = useState<
    ((capture?: InteractionCapture) => void) | null
  >(null);
  const [soundEcho, setSoundEcho] = useState<SoundEchoState | null>(null);
  const [soundEchoLeaving, setSoundEchoLeaving] = useState(false);
  const [activeObjectId, setActiveObjectId] = useState<string | null>(null);
  const [activeMemoryId, setActiveMemoryId] = useState<string | null>(null);
  const [autoOpenPending, setAutoOpenPending] = useState(false);
  const [presentationPhase, setPresentationPhase] =
    useState<ObjectPresentationPhase>('idle');
  const [presentationObjectId, setPresentationObjectId] = useState<string | null>(null);
  /** Existing Kettle playback element, observed by the particle field only. */
  const [presentationAudio, setPresentationAudio] =
    useState<HTMLAudioElement | null>(null);
  /** Unified playback clock for media-element and cached FLAC buffer playback. */
  const [presentationClock, setPresentationClock] =
    useState<AudioPlaybackClock | null>(null);
  const [fatalError, setFatalError] = useState<string | null>(null);

  /** Live pointer target in viewport pixels for the always-mounted cursor. */
  const pointerTargetRef = useRef({
    x: window.innerWidth / 2,
    y: window.innerHeight / 2,
  });

  const dissolutionRef = useRef<ReturnType<typeof playDissolutionTransition> | null>(null);
  useEffect(() => () => {
    dissolutionRef.current?.kill();
    dissolutionRef.current = null;
  }, []);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const targetRef = useRef(new THREE.Vector3(...cameraConfig.target));
  const kettlePresentationRef = useRef<KettlePresentationHandle>(null);
  const globalCursorRef = useRef<GlobalCursorHandle>(null);
  const presentationObjectRef = useRef<string | null>(null);
  const queuedPresentationRef = useRef<string | null>(null);
  const presentationObjectsRef = useRef(new Map<string, {
    handle: ObjectPresentationHandle;
    config: ObjectPresentationConfig;
  }>());
  const beginPresentationRef = useRef<(objectId: string) => void>(() => { });

  const phaseRef = useRef<ExperiencePhase>('intro');
  const wheelPhaseRef = useRef<WheelPhase>('closed');
  const wheelRef = useRef<MemoryWheelHandle>(null);
  const soundEchoRef = useRef<SoundEchoState | null>(null);
  const soundEchoTimer = useRef<number | null>(null);
  const audioEndedRef = useRef(false);
  const autoOpenFrame = useRef<number | null>(null);
  const autoOpenTriggered = useRef(false);
  const autoOpenTarget = useRef<{
    session: number;
    audioId: string;
    memoryId: string;
  } | null>(null);
  const playbackSession = useRef(0);
  const manualOverride = useRef(false);

  const presentationPhaseRef = useRef<ObjectPresentationPhase>('idle');
  const presentationSession = useRef(0);
  const presentationUniforms = useRef<PresentationUniformState>({
    frost: 0,
    expand: 1,
  });
  const frostTween = useRef<gsap.core.Tween | null>(null);

  const updatePhase = useCallback((next: ExperiencePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const updatePresentationPhase = useCallback((next: ObjectPresentationPhase) => {
    presentationPhaseRef.current = next;
    setPresentationPhase(next);
  }, []);

  const clearAutoOpen = useCallback(() => {
    if (autoOpenFrame.current !== null) {
      cancelAnimationFrame(autoOpenFrame.current);
      autoOpenFrame.current = null;
    }
    autoOpenTarget.current = null;
    autoOpenTriggered.current = false;
    setAutoOpenPending(false);
  }, []);

  const markManualInteraction = useCallback(() => {
    playbackSession.current += 1;
    manualOverride.current = true;
    clearAutoOpen();
  }, [clearAutoOpen]);

  /**
   * ストップ
   * 暂停暂停
   */
  const [isPaused, setIsPaused] = useState(false);

  /* ---------------------------------------------------------------- *
   * Scene readiness
   * ---------------------------------------------------------------- */

  const [sceneReady, setSceneReady] = useState(false);
  const [backgroundReady, setBackgroundReady] = useState(false);
  const [modelsReady, setModelsReady] = useState(false);
  const [modelReadyCount, setModelReadyCount] = useState(0);
  const [pointCloudLoaded, setPointCloudLoaded] = useState(false);
  const [firstFrameDrawn, setFirstFrameDrawn] = useState(false);
  const sceneReadyRef = useRef(false);
  const pointCloudLoadedRef = useRef(false);
  const firstFrameDrawnRef = useRef(false);
  const modelReadyRef = useRef<Set<string>>(new Set());
  const queuedEntrance = useRef(false);
  const readinessFrames = useRef<number[]>([]);

  const finishSceneReadiness = useCallback(() => {
    if (!pointCloudLoadedRef.current || !firstFrameDrawnRef.current) return;
    if (!modelsReady) return;
    if (sceneReadyRef.current) return;

    readinessFrames.current.push(requestAnimationFrame(() => {
      readinessFrames.current.push(requestAnimationFrame(() => {
        sceneReadyRef.current = true;
        setSceneReady(true);
      }));
    }));
  }, [modelsReady]);

  const handlePointCloudReady = useCallback(() => {
    pointCloudLoadedRef.current = true;
    setPointCloudLoaded(true);
    finishSceneReadiness();
  }, [finishSceneReadiness]);

  const handleFirstPointCloudFrame = useCallback(() => {
    firstFrameDrawnRef.current = true;
    setFirstFrameDrawn(true);
    finishSceneReadiness();
  }, [finishSceneReadiness]);

  useEffect(() => () => {
    readinessFrames.current.forEach(cancelAnimationFrame);
  }, []);

  useEffect(() => {
    if (!sceneReady) return;
    const timer = window.setTimeout(() => setBackgroundReady(true), BACKGROUND_REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [sceneReady]);

  const handleFatalError = useCallback((message: string) => {
    setFatalError(message);
  }, []);

  const handleModelReady = useCallback((objectId: string) => {
    if (modelReadyRef.current.has(objectId)) return;
    modelReadyRef.current.add(objectId);
    setModelReadyCount(modelReadyRef.current.size);
    if (modelReadyRef.current.size >= 5) setModelsReady(true);
  }, []);

  const handleModelError = useCallback((objectId: string, message: string) => {
    handleFatalError(`${objectId}: ${message}`);
    handleModelReady(objectId);
  }, [handleFatalError, handleModelReady]);

  const handleEffectReady = useCallback((effect: FrostedGlassEffect) => {
    effectRef.current = effect;
  }, []);

  /* ---------------------------------------------------------------- *
   * Entrance transition
   * ---------------------------------------------------------------- */

  const triggerEntrance = useCallback((fromUserGesture = false) => {
    const current = phaseRef.current;
    if (current !== 'introReady') return;
    void fromUserGesture;
    if (!sceneReadyRef.current) {
      queuedEntrance.current = true;
      return;
    }
    queuedEntrance.current = false;

    const camera = cameraRef.current;
    const entranceEl = document.querySelector<HTMLElement>('.entrance__inner');
    if (!camera || !entranceEl) return;

    updatePhase('transitioning');

    dissolutionRef.current = playDissolutionTransition({
      camera,
      target: targetRef.current,
      fromPosition: cameraConfig.initialPosition,
      toPosition: cameraConfig.enterPosition,
      fromTarget: cameraConfig.target,
      toTarget: cameraConfig.enterTarget,
      entranceContainer: entranceEl,
      frostUniform: effectRef.current?.frostUniform ?? { value: 1 },
      expandUniform: effectRef.current?.expandUniform ?? { value: 0 },
      duration: transitionConfig.duration,
      onComplete: () => {
        dissolutionRef.current = null;
        updatePhase('experience');
      },
    });
  }, [updatePhase]);

  useEffect(() => {
    if (sceneReady && queuedEntrance.current) triggerEntrance(false);
  }, [sceneReady, triggerEntrance]);

  const registerKettle = useCallback(
    (handler: (capture?: InteractionCapture) => void) => {
      setKettleTrigger(() => handler);
    },
    []
  );

  const registerPresentationObject = useCallback((
    objectId: string,
    handle: ObjectPresentationHandle,
    config: ObjectPresentationConfig
  ) => {
    presentationObjectsRef.current.set(objectId, { handle, config });
    return () => {
      const registered = presentationObjectsRef.current.get(objectId);
      if (registered?.handle === handle) presentationObjectsRef.current.delete(objectId);
    };
  }, []);

  /* ---------------------------------------------------------------- *
   * v2.9 object presentation and background frost
   * ---------------------------------------------------------------- */

  const animatePresentationFrost = useCallback(
    (target: PresentationUniformState, durationMs: number) => {
      frostTween.current?.kill();
      frostTween.current = gsap.to(presentationUniforms.current, {
        frost: target.frost,
        expand: target.expand,
        duration: durationMs / 1000,
        ease: 'power2.inOut',
      });
    },
    []
  );

  const beginPresentation = useCallback((objectId: string) => {
    if (presentationPhaseRef.current !== 'idle') return;
    const entry = objectId === kettleInteraction.objectId
      ? kettlePresentationRef.current && kettleInteraction.presentation
        ? { handle: kettlePresentationRef.current, config: kettleInteraction.presentation }
        : null
      : presentationObjectsRef.current.get(objectId) ?? null;
    if (!entry?.handle || !entry.config) return;

    const session = presentationSession.current + 1;
    presentationSession.current = session;
    presentationObjectRef.current = objectId;
    // The particle environment observes whichever object owns the active
    // presentation; only Notebook and Kettle expose a real audio element.
    setPresentationAudio(entry.handle.getAudioElement?.() ?? null);
    setPresentationClock(
      entry.handle.getAudioClock?.() ?? entry.handle.getAudioElement?.() ?? null
    );
    updatePresentationPhase('entering');
    setPresentationObjectId(objectId);
    animatePresentationFrost(
      { frost: entry.config.frost.strength, expand: entry.config.frost.expand },
      entry.config.frost.durationMs
    );
    entry.handle.enter(entry.config, () => {
      if (session !== presentationSession.current) return;
      updatePresentationPhase('active');
    });
  }, [animatePresentationFrost, updatePresentationPhase]);
  beginPresentationRef.current = beginPresentation;

  const endPresentation = useCallback((objectId: string | null) => {
    const activeId = presentationObjectRef.current;
    if (!activeId || (objectId && objectId !== activeId)) return;
    if (presentationPhaseRef.current === 'idle' || presentationPhaseRef.current === 'returning') return;

    const entry = activeId === kettleInteraction.objectId
      ? kettlePresentationRef.current && kettleInteraction.presentation
        ? { handle: kettlePresentationRef.current, config: kettleInteraction.presentation }
        : null
      : presentationObjectsRef.current.get(activeId) ?? null;
    if (!entry?.handle || !entry.config) return;

    const session = presentationSession.current + 1;
    presentationSession.current = session;
    updatePresentationPhase('returning');
    animatePresentationFrost({ frost: 0, expand: 1 }, entry.config.frost.durationMs);
    entry.handle.returnToOriginal(entry.config, () => {
      if (session !== presentationSession.current) return;
      presentationObjectRef.current = null;
      updatePresentationPhase('idle');
      setPresentationObjectId(null);
      setPresentationAudio(null);
      setPresentationClock(null);
      const nextObjectId = queuedPresentationRef.current;
      queuedPresentationRef.current = null;
      if (nextObjectId) beginPresentationRef.current(nextObjectId);
    });
  }, [animatePresentationFrost, updatePresentationPhase]);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isPaused) return;
      if (event.key !== 'Escape' || selected || wheelPhaseRef.current !== 'closed') return;
      const activeId = presentationObjectRef.current;
      if (activeId && activeId !== kettleInteraction.objectId) endPresentation(activeId);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [endPresentation, selected, isPaused]);

  const stopPresentationAudio = useCallback((objectId: string) => {
    if (objectId === kettleInteraction.objectId) {
      kettlePresentationRef.current?.stopAudio();
      return;
    }
    presentationObjectsRef.current.get(objectId)?.handle.stopAudio?.();
  }, []);

  const requestPresentation = useCallback((objectId: string, userInitiated = true) => {
    if (userInitiated && phaseRef.current !== 'experience') return;
    if (userInitiated) {
      markManualInteraction();
      setActiveObjectId(objectId);
      if (objectId !== kettleInteraction.objectId) setActiveMemoryId(null);
    }

    const activeId = presentationObjectRef.current;
    if (activeId === objectId) {
      queuedPresentationRef.current = null;
      // A successful audio.play() arriving after the click that already
      // started this presentation must not toggle it straight back out.
      if (!userInitiated) return;
      const clock = objectId === kettleInteraction.objectId
        ? kettlePresentationRef.current?.getAudioElement()
        : presentationObjectsRef.current.get(objectId)?.handle.getAudioClock?.();
      if (clock && !clock.paused) stopPresentationAudio(objectId);
      else endPresentation(objectId);
      return;
    }

    if (!activeId || presentationPhaseRef.current === 'idle') {
      queuedPresentationRef.current = null;
      beginPresentationRef.current(objectId);
      return;
    }

    queuedPresentationRef.current = objectId;
    const clock = activeId === kettleInteraction.objectId
      ? kettlePresentationRef.current?.getAudioElement()
      : presentationObjectsRef.current.get(activeId)?.handle.getAudioClock?.();
    if (clock && !clock.paused) stopPresentationAudio(activeId);
    else endPresentation(activeId);
  }, [endPresentation, markManualInteraction, stopPresentationAudio]);

  useEffect(() => () => {
    frostTween.current?.kill();
    frostTween.current = null;
  }, []);

  /* ---------------------------------------------------------------- *
   * Sound Echo
   * ---------------------------------------------------------------- */

  const showSoundEcho = useCallback((trigger: SoundEchoTrigger) => {
    if (soundEchoTimer.current !== null) {
      window.clearTimeout(soundEchoTimer.current);
      soundEchoTimer.current = null;
    }
    clearAutoOpen();

    const echo: SoundEchoState = {
      ...trigger,
      id: nextSoundEchoId(),
      audioPlaying: true,
    };
    const interaction = findInteractionByAudioId(echo.audioId);
    playbackSession.current += 1;
    const session = playbackSession.current;
    manualOverride.current = false;
    audioEndedRef.current = false;
    soundEchoRef.current = echo;

    setActiveObjectId(echo.objectId);
    setActiveMemoryId(echo.memoryId);
    setSoundEcho(echo);
    setSoundEchoLeaving(false);

    requestPresentation(echo.objectId, false);
    if (!interaction) return;

    // The playback monitor below watches the unified playback clock, so pausing
    // freezes elapsed time and a new clip replaces this target entirely.
    autoOpenTarget.current = {
      session,
      audioId: echo.audioId,
      memoryId: echo.memoryId,
    };
    autoOpenTriggered.current = false;
  }, [clearAutoOpen, requestPresentation]);

  useEffect(() => {
    const target = autoOpenTarget.current;
    if (!presentationClock || !target || !soundEcho) return;
    if (target.session !== playbackSession.current) return;
    if (target.audioId !== soundEcho.audioId) return;
    if (manualOverride.current || autoOpenTriggered.current || audioEndedRef.current) return;

    setAutoOpenPending(true);
    const clock = presentationClock;

    const tick = () => {
      const currentTarget = autoOpenTarget.current;
      if (
        !currentTarget ||
        currentTarget.session !== playbackSession.current ||
        manualOverride.current ||
        audioEndedRef.current ||
        phaseRef.current !== 'experience'
      ) {
        autoOpenFrame.current = null;
        setAutoOpenPending(false);
        return;
      }

      const duration = clock.duration;
      if (!clock.paused && Number.isFinite(duration) && duration > 0) {
        if (clock.currentTime >= AUTO_WHEEL_OPEN_PLAYBACK_SECONDS) {
          autoOpenTriggered.current = true;
          autoOpenFrame.current = null;
          setAutoOpenPending(false);
          if (
            wheelPhaseRef.current === 'closed' &&
            soundEchoRef.current?.audioId === currentTarget.audioId
          ) {
            const index = memoryFragments.findIndex(
              (fragment) => fragment.id === currentTarget.memoryId
            );
            if (index >= 0) wheelRef.current?.openToSection(index);
          }
          return;
        }
      }
      autoOpenFrame.current = requestAnimationFrame(tick);
    };

    if (autoOpenFrame.current !== null) cancelAnimationFrame(autoOpenFrame.current);
    autoOpenFrame.current = requestAnimationFrame(tick);
    return () => {
      if (autoOpenFrame.current !== null) cancelAnimationFrame(autoOpenFrame.current);
      autoOpenFrame.current = null;
    };
  }, [presentationClock, soundEcho, phase]);

  const hideSoundEcho = useCallback(() => {
    if (!soundEchoRef.current || soundEchoTimer.current !== null) return;
    setSoundEchoLeaving(true);
    soundEchoTimer.current = window.setTimeout(() => {
      soundEchoTimer.current = null;
      // Keep the transparent long-press target for the same short exit window.
      setSoundEcho(null);
      setSoundEchoLeaving(false);
    }, SOUND_ECHO_EXIT_MS);
  }, []);

  /** Keep audio/echo state, independent of the removed ripple visuals. */
  const stopSoundEcho = useCallback((audioId: string) => {
    setSoundEcho((current) =>
      current?.audioId === audioId ? { ...current, audioPlaying: false } : current
    );
    if (soundEchoRef.current?.audioId === audioId) {
      soundEchoRef.current = { ...soundEchoRef.current, audioPlaying: false };
    }
  }, []);

  const handleSoundEnd = useCallback((audioId?: string) => {
    audioEndedRef.current = true;
    clearAutoOpen();

    const endedAudioId = audioId ?? soundEchoRef.current?.audioId;
    if (endedAudioId) {
      stopSoundEcho(endedAudioId);
      // PRD 3.12: retract with the return animation started by endPresentation below.
      // Wheel.close() ignores repeated calls while already closing or closed.
      if (wheelPhaseRef.current === 'open' || wheelPhaseRef.current === 'opening') {
        wheelRef.current?.close();
      }
      endPresentation(findInteractionByAudioId(endedAudioId)?.objectId ?? null);
    }

    if (wheelPhaseRef.current === 'closed') hideSoundEcho();
  }, [clearAutoOpen, endPresentation, hideSoundEcho, stopSoundEcho]);

  useEffect(() => () => {
    if (soundEchoTimer.current !== null) window.clearTimeout(soundEchoTimer.current);
    if (autoOpenFrame.current !== null) cancelAnimationFrame(autoOpenFrame.current);
  }, []);

  /* ---------------------------------------------------------------- *
   * Wheel / story
   * ---------------------------------------------------------------- */

  const handleSelect = useCallback((index: number, fragment: MemoryFragment) => {
    markManualInteraction();
    setSelected(fragment);
    void index;
  }, [markManualInteraction]);

  const handleWheelPhaseChange = useCallback((next: WheelPhase) => {
    wheelPhaseRef.current = next;
    setWheelPhase(next);
    if (next === 'closed' && audioEndedRef.current) hideSoundEcho();
  }, [hideSoundEcho]);

  const handleManualWheelAction = useCallback(() => {
    markManualInteraction();
  }, [markManualInteraction]);

  const toggleWheelForMemory = useCallback((memoryId: string) => {
    if (phaseRef.current !== 'experience') return;
    markManualInteraction();

    const isOpen =
      wheelPhaseRef.current === 'open' || wheelPhaseRef.current === 'opening';
    if (isOpen) {
      wheelRef.current?.close();
      return;
    }

    const index = memoryFragments.findIndex(
      (fragment) => fragment.id === memoryId
    );
    if (index >= 0) wheelRef.current?.openToSection(index);
  }, [markManualInteraction]);

  const handleObjectLongPress = useCallback((objectId: string) => {
    const interaction = findInteractionByObjectId(objectId);
    if (!interaction) return;
    toggleWheelForMemory(interaction.memoryId);
  }, [toggleWheelForMemory]);

  const handleObjectSelect = useCallback((objectId: string) => {
    requestPresentation(objectId, true);
  }, [requestPresentation]);

  const setGlobalCursorScale = useCallback((scale: number) => {
    globalCursorRef.current?.setHoldScale(scale);
  }, []);

  const handleEchoLongPress = useCallback((echo: SoundEchoState) => {
    toggleWheelForMemory(echo.memoryId);
  }, [toggleWheelForMemory]);

  /* ---------------------------------------------------------------- *
   * Render
   * ---------------------------------------------------------------- */

  const isInteractive = phase === 'experience';
  const postProcessingEnabled = phase !== 'experience';
  const presentationActive = presentationPhase !== 'idle';
  const wheelRequiresFreeze = wheelPhase !== 'closed' || !!selected;
  const backgroundFrozen = presentationActive || wheelRequiresFreeze;
  const loadProgress = Math.min(100, Math.round(
    ((modelReadyCount + (pointCloudLoaded ? 1 : 0) + (firstFrameDrawn ? 1 : 0)) / 7) * 100
  ));

  const handleIntroReady = useCallback(() => {
    updatePhase('introReady');
  }, [updatePhase]);

  return (
    <div
      className="app"
      data-phase={phase}
      data-scene-ready={sceneReady}
      data-background-ready={backgroundReady}
      data-presentation-phase={presentationPhase}
      data-presentation-object={presentationObjectId ?? ''}
      data-presentation-frost={presentationUniforms.current.frost.toFixed(4)}
      data-presentation-expand={presentationUniforms.current.expand.toFixed(4)}
      data-camera-frozen={backgroundFrozen}
      data-active-object={activeObjectId ?? ''}
      data-active-memory={activeMemoryId ?? ''}
      data-auto-open-pending={autoOpenPending}
      data-paused={isPaused}
    >
      <Canvas
        className="app__canvas"
        dpr={[1, 1.75]}
        gl={{
          antialias: true,
          powerPreference: 'high-performance',
          alpha: false,
        }}
        camera={{
          fov: cameraConfig.fov,
          near: cameraConfig.near,
          far: cameraConfig.far,
          position: cameraConfig.initialPosition,
        }}
        onCreated={({ camera, gl }) => {
          cameraRef.current = camera as THREE.PerspectiveCamera;
          camera.layers.enable(0);
          gl.setClearColor(paletteConfig.clearColor);
          camera.lookAt(...cameraConfig.target);
          if (import.meta.env.DEV) {
            (window as unknown as { __wtrCamera?: THREE.Camera }).__wtrCamera =
              camera;
          }
        }}
      >
        <KitchenLights />

        <KitchenPointCloud
          onReady={handlePointCloudReady}
          onFirstFrame={handleFirstPointCloudFrame}
          onError={handleFatalError}
        />

        <AudioReactiveParticleField
          active={presentationActive}
          audioElement={presentationAudio}
        />

        <Kettle
          ref={kettlePresentationRef}
          active={!isPaused && isInteractive && (
            presentationPhase === 'idle' ||
            (presentationPhase === 'active' && presentationObjectId === kettleInteraction.objectId)
          )}
          idleResponseEnabled={presentationPhase === 'idle' && !isPaused}
          isPresented={presentationObjectId === kettleInteraction.objectId}
          hoverEnabled={
            presentationObjectId === kettleInteraction.objectId &&
            presentationPhase === 'active' &&
            !wheelRequiresFreeze &&
            !isPaused
          }
          onObjectSelect={handleObjectSelect}
          onInteract={registerKettle}
          onSoundStart={showSoundEcho}
          onSoundEnd={handleSoundEnd}
          onModelReady={handleModelReady}
          onModelError={handleModelError}
        />
        <KitchenProps
          active={isInteractive && !isPaused}
          presentationObjectId={presentationObjectId}
          presentationPhase={presentationPhase}
          inspectionAllowed={!wheelRequiresFreeze}
          onObjectSelect={handleObjectSelect}
          onRegisterPresentation={registerPresentationObject}
          onSoundStart={showSoundEcho}
          onSoundEnd={handleSoundEnd}
          onModelReady={handleModelReady}
          onModelError={handleModelError}
        />

        <CameraController
          enabled={isInteractive && !backgroundFrozen && !isPaused}
          zoomLocked={backgroundFrozen || isPaused}
          target={targetRef.current}
          suspended={phase === 'transitioning'}
          onUpdate={({ target }: { target: THREE.Vector3 }) => {
            targetRef.current.copy(target);
          }}
        />

        <PostProcessing
          onReady={handleEffectReady}
          enabled={postProcessingEnabled}
          presentationActive={presentationActive}
          presentationUniforms={presentationUniforms}
        />

        <WebGLGuard onLost={handleFatalError} />
      </Canvas>

      {!sceneReady && (
        <div className="loading-state" role="status" aria-live="polite">
          <p className="loading-state__label">Loading your memories {loadProgress}%</p>
          <span className="loading-state__rule" />
        </div>
      )}

      <Entrance
        phase={phase}
        backgroundReady={backgroundReady}
        onIntroReady={handleIntroReady}
        onEnter={() => triggerEntrance(true)}
      />

      <MemoryWheel
        ref={wheelRef}
        enabled={phase === 'experience' && !isPaused}
        onSelect={handleSelect}
        suppressLongPress={!!selected}
        onPhaseChange={handleWheelPhaseChange}
        onManualAction={handleManualWheelAction}
        onObjectLongPress={handleObjectLongPress}
      />

      <StoryPanel fragment={selected} onClose={() => setSelected(null)} />

      {soundEcho && (
        <SoundEcho
          key={soundEcho.id}
          echo={soundEcho}
          leaving={soundEchoLeaving}
          onLongPress={() => handleEchoLongPress(soundEcho)}
          onHoldScaleChange={setGlobalCursorScale}
        />
      )}

      {fatalError && (
        <div className="error-state" role="alert">
          <p className="error-state__title">Unable to start the experience</p>
          <p className="error-state__body">{fatalError}</p>
          <button
            className="error-state__retry"
            onClick={() => window.location.reload()}
          >
            Reload
          </button>
        </div>
      )}

      {/* An accessible, keyboard-reachable way into the experience. */}
      <button
        className="app__enter-button"
        onClick={() => triggerEntrance(true)}
        aria-label="Enter the experience"
      >
        <span className="visually-hidden">Enter</span>
      </button>

      {kettleTrigger && (
        <button
          className="app__kettle-button"
          onClick={() => {
            if (isInteractive) kettleTrigger();
          }}
          aria-label="Play the kettle sound"
        >
          <span className="visually-hidden">Kettle</span>
        </button>
      )}

      <GlobalCursor ref={globalCursorRef} pointerTarget={pointerTargetRef} />

      <PauseMenu isPaused={isPaused} onPauseChange={setIsPaused} />
    </div>
  );
}

/** Installs the WebGL context-loss listener on the renderer's canvas. */
function WebGLGuard({ onLost }: { onLost: (message: string) => void }) {
  useWebGLHealth(onLost);
  return null;
}

/* -------------------------------------------------------------------------- */
/* Pause menu                                                                  */
/* -------------------------------------------------------------------------- */

type PauseMenuProps = {
  isPaused: boolean;
  onPauseChange: (paused: boolean) => void;
};

type PauseMenuItem = {
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
};

type PauseParticle = {
  tx: number;
  ty: number;
  itemIndex: number;
  r: number;
  delay: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  phase: number;
};

const PAUSE_MENU_LABELS = ['RETURN', 'ABOUT'];

function PauseMenu({ isPaused, onPauseChange }: PauseMenuProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const itemsRef = useRef<PauseMenuItem[]>([]);
  const particlesRef = useRef<PauseParticle[]>([]);
  const pointerRef = useRef({ x: 0, y: 0, active: false });
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const [showAbout, setShowAbout] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const closePause = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }

    setShowAbout(false);
    setIsClosing(true);
    setIsVisible(false);
    closingRef.current = true;

    // Keep the overlay mounted while the particles travel upward.
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      closingRef.current = false;
      onPauseChange(false);
    }, 900);
  }, [onPauseChange]);

  const openPause = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    closingRef.current = false;
    setIsClosing(false);
    setIsVisible(false);
    setShowAbout(false);
    onPauseChange(true);
  }, [onPauseChange]);

  // add randomly shit
  useEffect(() => {
    if (!isPaused) return;

    setIsClosing(false);
    setIsVisible(false);

    let firstFrame = 0;
    let secondFrame = 0;

    firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        setIsVisible(true);
      });
    });

    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [isPaused]);


  useEffect(() => () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
    }
  }, []);

  // Capture ESC before App's existing presentation Escape handler.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.repeat) return;

      event.preventDefault();
      event.stopImmediatePropagation();

      if (!isPaused) openPause();
      else if (showAbout) setShowAbout(false);
      else closePause();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isPaused, showAbout, openPause, closePause]);

  // Create and animate the particles for both the pause menu and About view.
  useEffect(() => {
    if (!isPaused) return;

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    let frame = 0;
    let width = 0;
    let height = 0;
    let startedAt = performance.now();
    let lastTime = startedAt;

    const buildParticles = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;

      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const offscreen = document.createElement('canvas');
      offscreen.width = width;
      offscreen.height = height;
      const textCtx = offscreen.getContext('2d', { willReadFrequently: true });
      if (!textCtx) return;

      const fontSize = Math.max(27, Math.min(56, width * 0.052));
      const gap = Math.min(92, height * 0.13);
      const left = Math.max(40, width * 0.14);
      const firstY = height / 2 - gap * 0.5;
      const textPoints: Array<{ x: number; y: number; itemIndex: number }> = [];
      const menuItems: PauseMenuItem[] = [];

      // Decorative title: it is sampled into particles but is not a menu item.
      const titleFontSize = Math.max(20, Math.min(30, width * 0.026));
      textCtx.clearRect(0, 0, width, height);
      textCtx.font = `500 ${titleFontSize}px Georgia, "Times New Roman", serif`;
      textCtx.textBaseline = 'middle';
      textCtx.fillStyle = '#fff';
      const titleY = firstY - gap * 1.12;
      const title = 'When Things Remember';
      textCtx.fillText(title, left, titleY);
      const titleMetrics = textCtx.measureText(title);
      const titleBounds = {
        x: Math.max(0, left - 12),
        y: Math.max(0, titleY - titleFontSize * 0.9),
        width: Math.min(width - left, titleMetrics.width + 24),
        height: titleFontSize * 1.8,
      };
      const titleImage = textCtx.getImageData(
        titleBounds.x,
        titleBounds.y,
        Math.max(1, Math.min(width - titleBounds.x, Math.ceil(titleBounds.width))),
        Math.max(1, Math.min(height - titleBounds.y, Math.ceil(titleBounds.height))),
      );
      for (let py = 0; py < titleImage.height; py += 3) {
        for (let px = 0; px < titleImage.width; px += 3) {
          if (titleImage.data[(py * titleImage.width + px) * 4 + 3] > 100) {
            textPoints.push({
              x: titleBounds.x + px,
              y: titleBounds.y + py,
              itemIndex: -1,
            });
          }
        }
      }

      PAUSE_MENU_LABELS.forEach((label, itemIndex) => {
        textCtx.clearRect(0, 0, width, height);
        textCtx.font = `500 ${fontSize}px Georgia, "Times New Roman", serif`;
        textCtx.textBaseline = 'middle';
        textCtx.fillStyle = '#fff';

        const y = firstY + itemIndex * gap;
        textCtx.fillText(label, left, y);
        const metrics = textCtx.measureText(label);
        const bounds = {
          x: left - 18,
          y: y - fontSize * 0.9,
          width: metrics.width + 36,
          height: fontSize * 1.8,
        };
        menuItems.push({ label, ...bounds });

        const image = textCtx.getImageData(
          Math.max(0, bounds.x),
          Math.max(0, bounds.y),
          Math.min(width, Math.ceil(bounds.width)),
          Math.min(height, Math.ceil(bounds.height)),
        );

        for (let py = 0; py < image.height; py += 4) {
          for (let px = 0; px < image.width; px += 4) {
            if (image.data[(py * image.width + px) * 4 + 3] > 100) {
              textPoints.push({
                x: Math.max(0, bounds.x) + px,
                y: Math.max(0, bounds.y) + py,
                itemIndex,
              });
            }
          }
        }
      });

      itemsRef.current = menuItems;
      const particles: PauseParticle[] = [];
      const backgroundCount = Math.max(
        2500,
        Math.min(4200, Math.floor((width * height) / 330)),
      );

      for (let i = 0; i < backgroundCount; i += 1) {
        const x = Math.random() * width;
        const band = i % 5;
        const y =
          height * (0.12 + band * 0.18) +
          Math.sin(x * 0.006 + band * 1.7) * (22 + band * 5) +
          (Math.random() - 0.5) * 50;

        particles.push({
          tx: x,
          ty: y,
          itemIndex: -1,
          r: 0.7 + Math.random() * 1.8,
          delay: Math.random() * 1.1,
          x: Math.random() * width,
          y: -Math.random() * height * 1.5,
          vx: (Math.random() - 0.5) * 18,
          vy: Math.random() * 35,
          alpha: 0.45 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
        });
      }

      textPoints.forEach((point) => {
        particles.push({
          tx: point.x,
          ty: point.y,
          itemIndex: point.itemIndex,
          r: 0.75 + Math.random() * 1.5,
          delay: Math.random() * 0.75,
          x: Math.random() * width,
          y: -Math.random() * height * 1.5,
          vx: (Math.random() - 0.5) * 18,
          vy: Math.random() * 35,
          alpha: 0.45 + Math.random() * 0.55,
          phase: Math.random() * Math.PI * 2,
        });
      });

      particlesRef.current = particles;
      startedAt = performance.now();
      lastTime = startedAt;
    };

    const animate = (now: number) => {
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - startedAt) / 1000;
      const pointer = pointerRef.current;

      const isExiting = closingRef.current;
      const hoverIndex = isExiting ? -1 : itemsRef.current.findIndex((item) =>
        pointer.active &&
        pointer.x >= item.x && pointer.x <= item.x + item.width &&
        pointer.y >= item.y && pointer.y <= item.y + item.height
      );

      // Transparent canvas: the kitchen stays visible through the blur layer.
      ctx.clearRect(0, 0, width, height);

      for (const p of particlesRef.current) {
        const age = elapsed - p.delay;
        const turbulence =
          Math.sin(elapsed * 2.2 + p.phase + p.tx * 0.008) *
          Math.max(0, 1.5 - age) * 80;
        const tx = p.tx + (p.itemIndex < 0 ? turbulence : 0);
        const ty = p.ty + (
          p.itemIndex < 0 ? Math.sin(elapsed * 1.6 + p.phase) * 8 : 0
        );

        const exitTy = -height * (0.65 + ((p.phase % 1) * 0.75));
        let ax = (tx - p.x) * 15 - p.vx * 5.2;
        let ay = (ty - p.y) * 15 - p.vy * 5.2;

        if (isExiting) {
          // Reverse the entrance's downward pull and send every particle above the viewport.
          ay = (exitTy - p.y) * 9 - p.vy * 4.5 - 520;
        } else if (age < 1.25) {
          ay += 560 * (1 - Math.max(0, age) / 1.25);
        }

        if (pointer.active && !isExiting) {
          const dx = p.x - pointer.x;
          const dy = p.y - pointer.y;
          const dist2 = dx * dx + dy * dy;

          if (dist2 < 185 * 185 && dist2 > 1) {
            const dist = Math.sqrt(dist2);
            const force = (1 - dist / 185) *
              (p.itemIndex === hoverIndex ? 1050 : 720);
            ax += (dx / dist) * force - (dy / dist) * force * 0.22;
            ay += (dy / dist) * force + (dx / dist) * force * 0.22;
          }
        }

        if (!isExiting && p.itemIndex === hoverIndex) {
          ax += Math.sin(now * 0.008 + p.phase) * 45;
          ay += Math.cos(now * 0.008 + p.phase) * 45;
        }

        p.vx += ax * dt;
        p.vy += ay * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        const speed = Math.hypot(p.vx, p.vy);
        const exitFade = isExiting ? Math.max(0, Math.min(1, (height * 1.8 + p.y) / (height * 1.8))) : 1;
        ctx.globalAlpha = Math.min(1, p.alpha * (0.62 + speed / 800)) * exitFade;
        ctx.fillStyle =
          p.itemIndex === hoverIndex || (isExiting && speed > 170)
            ? '#D8C49A'
            : '#EAEAEA';
        ctx.fillRect(p.x, p.y, p.r * (speed > 190 ? 1.18 : 1), p.r * (speed > 190 ? 1.18 : 1));
      }

      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(animate);
    };

    const handlePointerMove = (event: PointerEvent) => {
      pointerRef.current = {
        x: event.clientX,
        y: event.clientY,
        active: true,
      };
      const hovering = itemsRef.current.some((item) =>
        event.clientX >= item.x && event.clientX <= item.x + item.width &&
        event.clientY >= item.y && event.clientY <= item.y + item.height
      );
      canvas.style.cursor = hovering ? 'pointer' : 'default';
    };

    const handlePointerLeave = () => {
      pointerRef.current.active = false;
    };

    const handleClick = (event: MouseEvent) => {
      const itemIndex = itemsRef.current.findIndex((item) =>
        event.clientX >= item.x && event.clientX <= item.x + item.width &&
        event.clientY >= item.y && event.clientY <= item.y + item.height
      );
      if (itemIndex === 0) closePause();
      if (itemIndex === 1) setShowAbout(true);
    };

    buildParticles();
    frame = requestAnimationFrame(animate);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('click', handleClick);
    window.addEventListener('resize', buildParticles);

    return () => {
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('click', handleClick);
      window.removeEventListener('resize', buildParticles);
    };
  }, [isPaused, closePause]);

  return (
    <>
      <style>{`
        .pause-menu-toggle {
          position: fixed; top: 25px; right: 30px; z-index: 10002;
          width: 42px; height: 42px; padding: 8px;
          display: flex; flex-direction: column; justify-content: center;
          gap: 6px; border: 0; background: transparent; cursor: pointer;
        }
        .pause-menu-toggle span {
          display: block; width: 25px; height: 2px; background: #fff;
          box-shadow: 1px 1px 3px rgba(0,0,0,.9);
          transition: transform .25s, opacity .25s;
        }
        .pause-menu-toggle:hover span { transform: translateX(-3px); }
        .pause-menu-overlay {
  position: fixed;
  inset: 0;
  z-index: 10000;
  overflow: hidden;
  cursor: default;

  background: rgba(9, 9, 11, .42);
  -webkit-backdrop-filter: blur(7px) brightness(.55);
  backdrop-filter: blur(7px) brightness(.55);

  /* 初始透明 */
  opacity: 0;

  /* 统一控制进入和退出 */
  transition: opacity 900ms ease;
}

/* 进入：淡入 */
.pause-menu-overlay.is-visible {
  opacity: 1;
}

/* 退出：淡出 */
.pause-menu-overlay.is-closing {
  opacity: 0;
}

/* 进入暂停菜单：淡入 */
@keyframes pauseFadeIn {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}

/* 退出暂停菜单：淡出 */
.pause-menu-overlay.is-closing {
  animation: none;
  opacity: 0;
}
        .pause-menu-canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
        .pause-instructions {
          position: absolute; left: max(40px, 14vw); bottom: 12%; z-index: 2;
          color: rgba(255,255,255,.72); font-family: "DM Mono", monospace;
          font-size: 12px; line-height: 2; letter-spacing: .04em;
          pointer-events: none; text-shadow: 0 1px 5px rgba(0,0,0,.6);
        }
        .pause-instructions p { margin: 0; }
        .pause-about {
          position: absolute; inset: 0; z-index: 3; display: flex;
          flex-direction: column; justify-content: center; padding: 10vw 14vw;
          color: #EAEAEA; background: transparent;
          font-family: Georgia, "Times New Roman", serif;
          cursor: auto !important;
        }
        .pause-about, .pause-about * {
          cursor: auto !important;
        }
        .pause-about h2 {
          margin: 0 0 28px; color: #D8C49A;
          font-family: Georgia, "Times New Roman", serif;
          font-size: clamp(24px, 4vw, 42px); font-weight: 500;
        }
        .pause-about p {
          max-width: 600px; font-size: 13px; line-height: 2;
          color: rgba(255,255,255,.76);
        }
        .pause-about button {
          align-self: flex-start; margin-top: 30px; padding: 8px 0;
          border: 0; background: transparent; color: white;
          font: inherit; font-size: 13px; cursor: pointer;
        }
        .pause-about button:hover { color: #D8C49A; }
        @media (max-width: 600px) {
          .pause-menu-toggle { top: 16px; right: 16px; }
          .pause-instructions { bottom: 8%; font-size: 10px; }
        }
      `}</style>

      <button
        className="pause-menu-toggle"
        type="button"
        aria-label={isPaused ? 'Resume experience' : 'Open pause menu'}
        aria-expanded={isPaused}
        onClick={() => isPaused ? closePause() : openPause()}
      >
        <span /><span /><span />
      </button>

      {isPaused && (
        <div
          className={`pause-menu-overlay ${isClosing ? 'is-closing' : isVisible ? 'is-visible' : ''
            }`}
          onWheel={(event) => {
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <canvas
            ref={canvasRef}
            className="pause-menu-canvas"
            aria-label="Pause menu particle animation"
            style={{ pointerEvents: showAbout ? 'none' : 'auto' }}
          />
          {!showAbout ? (
            <div className="pause-instructions">
              <p>[ MOUSE WHEEL ] — ZOOM IN / OUT</p>
              <p>[ HOLD LEFT CLICK ] — OPEN MEMORY WHEEL</p>
              <p>[ ESC ] — RESUME / BACK</p>
            </div>
          ) : (
                      <section className="pause-about">
              <h2>ABOUT</h2>
              <p>
                When Things Remember begins in a traditional Hong Kong-style kitchen—a familiar domestic space shaped by everyday chores, household objects, and memories.
                <br></br><br></br>
                Rather than representing a specific home, this kitchen serves as a shared setting. The project draws inspiration from the often-overlooked role of the "homemaker"—those who shoulder the bulk of the daily labor required to keep a household running. Through five common household items, the project explores five distinct challenges posed by cognitive impairment and examines how these challenges affect daily life.
                <br></br><br></br>
                Language plays a pivotal role in this experience. The written materials, oral monologues, and true stories featured in the project emerge from diverse linguistic and cultural backgrounds. Rather than being confined to a single region or culture, these voices converge to reveal a shared human experience that transcends linguistic and cultural boundaries.
                <br></br><br></br>
                Although these stories are rooted in a Hong Kong kitchen, their resonance is universal: they explore the nature of memory, the rhythms of daily life, and the profound connections between the people who hold a family together.

              </p>
              <button type="button" onClick={() => setShowAbout(false)}>
                ← BACK
              </button>
            </section>
          )}
        </div>
      )}
    </>
  );
}

