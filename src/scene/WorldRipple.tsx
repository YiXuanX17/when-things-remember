import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import gsap from 'gsap';
import type { SoundEchoState } from '../app/experienceState';
import { findInteractionByAudioId } from '../config/interactions';
import { soundEchoConfig } from '../config/visualConfig';

const RING_COUNT = 3;
const PLANE_NORMAL = new THREE.Vector3(0, 0, 1);

let ringTexture: THREE.CanvasTexture | null = null;

/**
 * A cached white ring with the same soft dark shadow treatment as the original
 * DOM/SVG ripple. Drawing it once avoids allocating a canvas per instance.
 * Ring radius and line weight come from the restored original size values.
 */
function getRingTexture(): THREE.CanvasTexture {
  if (ringTexture) return ringTexture;

  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.shadowColor = 'rgba(30, 30, 28, 0.75)';
    ctx.shadowBlur = 16;
    ctx.shadowOffsetY = 2;
    ctx.strokeStyle = '#ffffff';
    // Restored thin stroke: the original SVG used a non-scaling 1.5px line.
    // This texture weight preserves that delicate appearance at the restored
    // original diameter without changing the ring radius or expansion.
    ctx.lineWidth = soundEchoConfig.worldRippleTextureLineWidth;
    ctx.beginPath();
    ctx.arc(0, 0, size / 2 - 30, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ringTexture = new THREE.CanvasTexture(canvas);
  ringTexture.colorSpace = THREE.SRGBColorSpace;
  ringTexture.needsUpdate = true;
  return ringTexture;
}

interface WorldRipplesProps {
  /** Independent ripple instances, each with its own captured world position. */
  ripples: SoundEchoState[];
  /** Called exactly once by each instance's animation completion callback. */
  onComplete: (id: string) => void;
}

/**
 * Scene-level ripple manager.
 *
 * Ripples are plain children of the R3F scene, never children of Kettle or of
 * another transformed object. Each instance copies its captured world-space
 * position once and owns an independent GSAP timeline. Audio end only flips
 * `audioPlaying`; it never disposes a ripple or cuts its current cycle short.
 */
export function WorldRipples({ ripples, onComplete }: WorldRipplesProps) {
  return (
    <>
      {ripples.map((ripple) => (
        <WorldRipple key={ripple.id} ripple={ripple} onComplete={onComplete} />
      ))}
    </>
  );
}

interface WorldRippleProps {
  ripple: SoundEchoState;
  onComplete: (id: string) => void;
}

function WorldRipple({ ripple, onComplete }: WorldRippleProps) {
  const groupRef = useRef<THREE.Group>(null);
  const ringRefs = useRef<Array<THREE.Mesh | null>>([]);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const audioPlayingRef = useRef(ripple.audioPlaying);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  // Audio end only changes this flag. The current cycle is left untouched.
  useEffect(() => {
    audioPlayingRef.current = ripple.audioPlaying;
  }, [ripple.audioPlaying]);

  const worldPosition = useMemo(
    () => ripple.worldPosition ? new THREE.Vector3(...ripple.worldPosition) : null,
    [ripple.worldPosition]
  );
  const surfaceNormal = useMemo(
    () => ripple.surfaceNormal
      ? new THREE.Vector3(...ripple.surfaceNormal).normalize()
      : new THREE.Vector3(0, 1, 0),
    [ripple.surfaceNormal]
  );

  const interaction = findInteractionByAudioId(ripple.audioId);
  const maxScale =
    soundEchoConfig.rippleBaseMaxScale * (interaction?.ripple?.scale ?? 1);
  const duration =
    (interaction?.ripple?.durationMs ?? soundEchoConfig.rippleDurationMs) / 1000;
  const stagger = soundEchoConfig.ringStaggerMs / 1000;
  const baseSize = soundEchoConfig.worldRippleBaseSize;
  const texture = getRingTexture();

  useEffect(() => {
    const group = groupRef.current;
    if (!group || !worldPosition) return;
    group.position.copy(worldPosition).addScaledVector(
      surfaceNormal,
      soundEchoConfig.worldRippleSurfaceLift
    );
    group.quaternion.setFromUnitVectors(PLANE_NORMAL, surfaceNormal);
  }, [worldPosition, surfaceNormal]);

  useEffect(() => {
    if (!worldPosition) return;

    /*
     * One timeline = one complete expansion cycle. Starting the next cycle
     * from onComplete (instead of using GSAP `repeat`) means the audio-end
     * flag is checked only at a cycle boundary: the in-flight cycle always
     * finishes, and no new cycle is started afterwards. Restarting from an
     * all-faded state avoids a visible jump or flicker.
     */
    const startCycle = () => {
      const timeline = gsap.timeline({
        onComplete: () => {
          if (audioPlayingRef.current) {
            timelineRef.current = null;
            startCycle();
          } else {
            timelineRef.current = null;
            onCompleteRef.current(ripple.id);
          }
        },
      });
      timelineRef.current = timeline;

      ringRefs.current.forEach((mesh, index) => {
        if (!mesh) return;
        const material = mesh.material as THREE.MeshBasicMaterial;
        const at = index * stagger;
        mesh.scale.setScalar(baseSize * 0.75);
        material.opacity = 0;
        timeline.to(mesh.scale, {
          x: baseSize * maxScale,
          y: baseSize * maxScale,
          z: baseSize * maxScale,
          duration,
          ease: 'power2.out',
        }, at);
        timeline.to(material, {
          opacity: soundEchoConfig.worldRippleMaxOpacity,
          duration: 0.18,
          ease: 'power2.out',
        }, at);
        timeline.to(material, {
          opacity: 0,
          duration: Math.max(0.1, duration - 0.3),
          ease: 'power1.in',
        }, at + 0.25);
      });
    };

    startCycle();

    return () => {
      timelineRef.current?.kill();
      timelineRef.current = null;
    };
  }, [ripple.id, worldPosition, duration, stagger, maxScale, baseSize]);

  if (!worldPosition) return null;

  return (
    <group ref={groupRef}>
      {Array.from({ length: RING_COUNT }, (_, index) => (
        <mesh
          key={index}
          ref={(element) => { ringRefs.current[index] = element; }}
          renderOrder={10 + index}
        >
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            map={texture}
            transparent
            opacity={0}
            depthWrite={false}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  );
}
