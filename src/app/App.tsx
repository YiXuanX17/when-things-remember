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

/** PRD 3.3: open the Wheel when this much playback time remains. */
const AUTO_WHEEL_OPEN_REMAINING_SECONDS = 5;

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
  const beginPresentationRef = useRef<(objectId: string) => void>(() => {});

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
      const nextObjectId = queuedPresentationRef.current;
      queuedPresentationRef.current = null;
      if (nextObjectId) beginPresentationRef.current(nextObjectId);
    });
  }, [animatePresentationFrost, updatePresentationPhase]);

  useEffect(() => {
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || selected || wheelPhaseRef.current !== 'closed') return;
      const activeId = presentationObjectRef.current;
      if (activeId && activeId !== kettleInteraction.objectId) endPresentation(activeId);
    };
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [endPresentation, selected]);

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
      const audio = objectId === kettleInteraction.objectId
        ? kettlePresentationRef.current?.getAudioElement()
        : presentationObjectsRef.current.get(objectId)?.handle.getAudioElement?.();
      if (audio && !audio.paused) stopPresentationAudio(objectId);
      else endPresentation(objectId);
      return;
    }

    if (!activeId || presentationPhaseRef.current === 'idle') {
      queuedPresentationRef.current = null;
      beginPresentationRef.current(objectId);
      return;
    }

    queuedPresentationRef.current = objectId;
    const audio = activeId === kettleInteraction.objectId
      ? kettlePresentationRef.current?.getAudioElement()
      : presentationObjectsRef.current.get(activeId)?.handle.getAudioElement?.();
    if (audio && !audio.paused) stopPresentationAudio(activeId);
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

    // The playback monitor below watches the real audio element, so pausing
    // freezes the countdown and a new clip replaces this target entirely.
    autoOpenTarget.current = {
      session,
      audioId: echo.audioId,
      memoryId: echo.memoryId,
    };
    autoOpenTriggered.current = false;
  }, [clearAutoOpen, requestPresentation]);

  useEffect(() => {
    const target = autoOpenTarget.current;
    if (!presentationAudio || !target || !soundEcho) return;
    if (target.session !== playbackSession.current) return;
    if (target.audioId !== soundEcho.audioId) return;
    if (manualOverride.current || autoOpenTriggered.current || audioEndedRef.current) return;

    setAutoOpenPending(true);
    const audio = presentationAudio;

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

      const duration = audio.duration;
      if (!audio.paused && Number.isFinite(duration) && duration > 0) {
        const remainingTime = duration - audio.currentTime;
        if (remainingTime <= AUTO_WHEEL_OPEN_REMAINING_SECONDS) {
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
  }, [presentationAudio, soundEcho, phase]);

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
          windEnabled={isInteractive && !backgroundFrozen}
        />

        <AudioReactiveParticleField
          active={presentationActive}
          audioElement={presentationAudio}
        />

        <Kettle
          ref={kettlePresentationRef}
          active={isInteractive && (
            presentationPhase === 'idle' ||
            (presentationPhase === 'active' && presentationObjectId === kettleInteraction.objectId)
          )}
          idleResponseEnabled={presentationPhase === 'idle'}
          isPresented={presentationObjectId === kettleInteraction.objectId}
          hoverEnabled={
            presentationObjectId === kettleInteraction.objectId &&
            presentationPhase === 'active' &&
            !wheelRequiresFreeze
          }
          onObjectSelect={handleObjectSelect}
          onInteract={registerKettle}
          onSoundStart={showSoundEcho}
          onSoundEnd={handleSoundEnd}
          onModelReady={handleModelReady}
          onModelError={handleModelError}
        />
        <KitchenProps
          active={isInteractive}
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
          enabled={isInteractive && !backgroundFrozen}
          zoomLocked={backgroundFrozen}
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
        enabled={phase === 'experience'}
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
    </div>
  );
}

/** Installs the WebGL context-loss listener on the renderer's canvas. */
function WebGLGuard({ onLost }: { onLost: (message: string) => void }) {
  useWebGLHealth(onLost);
  return null;
}
