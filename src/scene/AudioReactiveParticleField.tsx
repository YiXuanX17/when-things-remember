import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { useFrame, useThree } from '@react-three/fiber';
import { PARTICLE_LAYER } from './renderLayers';

/**
 * Audio-reactive particle environment shown only while an object is presented.
 *
 * One deterministic BufferGeometry feeds one ShaderMaterial. Particle positions
 * never change on the CPU; audio-driven low/mid/high uniforms move them in the
 * vertex shader. The field is composited by FrostedGlassEffect between the
 * blurred kitchen background and the sharp foreground object.
 */

const PARTICLE_COUNT = 16000;
const RIBBON_COUNT = 6;
const FIELD_DISTANCE = 3.35;
const BACKDROP_LOCAL_Z = -0.55;

function mulberry32(seed: number) {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createFieldGeometry(): THREE.BufferGeometry {
  const random = mulberry32(0x5eed40);
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const brightness = new Float32Array(PARTICLE_COUNT);
  const seeds = new Float32Array(PARTICLE_COUNT);
  const weights = new Float32Array(PARTICLE_COUNT);

  for (let i = 0; i < PARTICLE_COUNT; i += 1) {
    const ribbon = i % RIBBON_COUNT;
    const phase = ribbon * 1.7;
    const t = random();
    let x = (t * 2 - 1) * 3.15 + (random() - 0.5) * 0.1;
    let ridge =
      Math.sin(t * 7.1 + phase) * 0.42 +
      Math.sin(t * 13.3 + phase * 1.6) * 0.17 +
      (ribbon - (RIBBON_COUNT - 1) / 2) * 0.24;
    ridge += (random() + random() + random() - 1.5) * 0.2;
    let y = ridge;
    let z = Math.cos(t * 8.7 + phase * 1.2) * 0.55 + (random() - 0.5) * 0.9;

    // A minority of narrow vertical threads echoes the reference image's
    // dotted columns without becoming a meter or waveform.
    if (i % 9 === 0) {
      const column = Math.floor(random() * 19);
      x = -3.15 + column * 0.35 + (random() - 0.5) * 0.018;
      y = (random() * 2 - 1) * 1.75;
      z = (random() - 0.5) * 0.35;
      sizes[i] = 0.55 + random() * 0.55;
      brightness[i] = 0.2 + random() * 0.28;
    } else {
      sizes[i] = 0.85 + random() * 1.35 + (random() > 0.97 ? 0.7 : 0);
      // Leave quieter negative space where the Kettle silhouette sits.
      const centre = Math.exp(-(x * x * 1.4 + y * y * 2.8));
      brightness[i] = (0.3 + random() * 0.7) * (1 - centre * 0.62);
    }

    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    seeds[i] = random();
    weights[i] = 0.45 + random() * 0.55;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aBrightness', new THREE.BufferAttribute(brightness, 1));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  geometry.setAttribute('aWeight', new THREE.BufferAttribute(weights, 1));
  geometry.computeBoundingSphere();
  return geometry;
}

const vertexShader = /* glsl */ `
  precision highp float;
  attribute float aSize;
  attribute float aBrightness;
  attribute float aSeed;
  attribute float aWeight;

  uniform float uTime;
  uniform float uFlowTime;
  uniform float uLow;
  uniform float uMid;
  uniform float uHigh;
  uniform float uEnergy;
  uniform float uOpacity;
  uniform float uPixelRatio;
  uniform float uPointScale;

  varying float vAlpha;
  varying float vBrightness;

  void main() {
    vec3 base = position;
    float seedShift = aSeed * 0.22;
    float t = uFlowTime;

    // A bounded, spatially coherent curl-like field. Nearby particles share
    // direction, and the field evolves continuously instead of jittering in
    // place. uFlowTime accumulates the mid-band-driven speed on the CPU.
    vec3 q = base * vec3(1.15, 1.35, 1.05);
    vec3 flowA = vec3(
      -cos(q.z * 1.7 - t * 0.92 + seedShift),
      -cos(q.x * 1.3 + t * 0.74 + seedShift),
      -cos(q.y * 1.5 - t * 0.61 + seedShift)
    );
    vec3 flowB = vec3(
       cos(q.y * 2.7 + t * 1.18 - seedShift),
       cos(q.z * 2.2 - t * 0.96 - seedShift),
       cos(q.x * 2.5 + t * 0.83 - seedShift)
    ) * 0.42;
    vec3 flow = normalize(flowA + flowB + vec3(0.0001));
    float flowAmount = (0.085 + uMid * 0.17 + uEnergy * 0.035) * aWeight;
    vec3 p = base + flow * flowAmount;

    // Broad, slow structural breathing: low frequencies deform the silhouette.
    float broad = sin(base.x * 1.15 + uTime * 0.22 + seedShift * 3.0 + uLow * 2.2);
    p.y += broad * (0.042 + uLow * 0.20) * aWeight;
    p.z += cos(base.x * 1.65 - uTime * 0.18 + seedShift * 4.0 + uLow * 2.6)
      * (0.045 + uLow * 0.15);

    // Travelling ridge undulation, kept subordinate to the flow field.
    float ridge = sin(base.x * 2.6 + base.z * 1.4 - uTime * 0.42 + uMid * 3.4);
    p.y += ridge * (0.016 + uMid * 0.07) * aWeight;

    // Fine suspended detail: high frequencies only add local grain.
    float fine = sin(base.y * 8.0 + base.z * 5.0 + uTime * 0.9 + aSeed * 12.0);
    p.x += fine * (0.002 + uHigh * 0.014);
    p.z += cos(base.y * 7.0 - uTime * 0.8 + aSeed * 10.0) * (0.002 + uHigh * 0.012);

    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    gl_PointSize = max(1.0, aSize * uPixelRatio * uPointScale / max(0.5, -mvPosition.z));

    vBrightness = clamp(aBrightness * (0.72 + uHigh * 0.24 + uEnergy * 0.16), 0.0, 1.0);
    vAlpha = uOpacity * (0.42 + aBrightness * 0.35);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vBrightness;

  vec3 linearToSrgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
      step(vec3(0.0031308), c));
  }

  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    float alpha = smoothstep(0.5, 0.12, d) * vAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(linearToSrgb(vec3(vBrightness)), alpha);
  }
`;

// Draw the backdrop as a full-screen clip-space quad. Unlike a world-space
// plane, this cannot reveal side gaps at any aspect ratio or after a resize.
// z = 1 keeps it behind the particle field without disturbing depth state.
const backdropVertexShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy * 2.0, 1.0, 1.0);
  }
`;

const backdropFragmentShader = /* glsl */ `
  precision highp float;
  varying vec2 vUv;
  uniform float uOpacity;
  uniform float uEnergy;
  uniform float uLow;
  uniform float uTime;

  void main() {
    vec2 p = (vUv - 0.5) * vec2(1.25, 1.0);
    float vignette = 1.0 - smoothstep(0.22, 0.78, length(p));
    float horizon = smoothstep(0.0, 0.42, vUv.y)
      * (1.0 - smoothstep(0.62, 1.0, vUv.y));
    float breath = 0.97 + 0.03 * sin(uTime * 0.35) + uLow * 0.03;
    float alpha = uOpacity * breath
      * (0.72 + 0.18 * horizon + 0.10 * vignette + uEnergy * 0.02) * 0.85;
    gl_FragColor = vec4(0.0, 0.0, 0.0, clamp(alpha, 0.0, 1.0));
  }
`;

type FrequencyBands = {
  low: [number, number];
  mid: [number, number];
  high: [number, number];
};

interface AudioReactiveParticleFieldProps {
  /** True from presentation entry until the return animation completes. */
  active: boolean;
  /** The existing Kettle audio element; no second playback is created. */
  audioElement: HTMLAudioElement | null;
}

function smooth(current: number, target: number, rate: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function AudioReactiveParticleField({
  active,
  audioElement,
}: AudioReactiveParticleFieldProps) {
  const { camera, gl } = useThree();
  const groupRef = useRef<THREE.Group>(null);
  const backdropRef = useRef<THREE.Mesh>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const forward = useRef(new THREE.Vector3());

  const analyserRef = useRef<AnalyserNode | null>(null);
  const dataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const bandsRef = useRef<FrequencyBands | null>(null);
  const audioRuntimeRef = useRef<{
    context: AudioContext;
    analyser: AnalyserNode;
    sources: WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>;
    connected: HTMLAudioElement | null;
  } | null>(null);

  const lowRef = useRef(0);
  const midRef = useRef(0);
  const highRef = useRef(0);
  const energyRef = useRef(0);
  const opacityRef = useRef(0);
  /** Integrated flow phase; mid frequencies change its rate, never its value. */
  const flowPhaseRef = useRef(0);

  const geometry = useMemo(createFieldGeometry, []);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uFlowTime: { value: 0 },
      uLow: { value: 0 },
      uMid: { value: 0 },
      uHigh: { value: 0 },
      uEnergy: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: 1 },
      uPointScale: { value: 7.5 },
    }),
    []
  );
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        toneMapped: false,
      }),
    [uniforms]
  );
  // NDC quad vertices; the backdrop vertex shader writes clip space directly.
  const backdropGeometry = useMemo(() => new THREE.PlaneGeometry(1, 1), []);
  const backdropMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        vertexShader: backdropVertexShader,
        fragmentShader: backdropFragmentShader,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        toneMapped: false,
      }),
    [uniforms]
  );

  useEffect(() => {
    const backdrop = backdropRef.current;
    const points = pointsRef.current;
    if (backdrop) {
      backdrop.layers.enable(PARTICLE_LAYER);
      backdrop.raycast = () => {};
      backdrop.renderOrder = 0;
    }
    if (!points) return;
    points.layers.enable(PARTICLE_LAYER);
    points.raycast = () => {};
    points.renderOrder = 1;
  }, []);

  useEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
      backdropGeometry.dispose();
      backdropMaterial.dispose();
    },
    [geometry, material, backdropGeometry, backdropMaterial]
  );

  // One analyser and one AudioContext for the whole component lifetime.
  // A MediaElementAudioSourceNode can only be created once per audio element,
  // so keep it per element and reconnect it across presentations.
  useEffect(() => {
    if (!audioElement) {
      const runtime = audioRuntimeRef.current;
      if (runtime?.connected) {
        runtime.sources.get(runtime.connected)?.disconnect();
        runtime.connected = null;
      }
      analyserRef.current = null;
      return;
    }

    const AudioContextCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioContextCtor) return;

    let runtime = audioRuntimeRef.current;
    if (!runtime) {
      const context = new AudioContextCtor();
      const analyser = context.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      analyser.connect(context.destination);
      runtime = { context, analyser, sources: new WeakMap(), connected: null };
      audioRuntimeRef.current = runtime;
    }

    const { context, analyser } = runtime;
    if (runtime.connected && runtime.connected !== audioElement) {
      runtime.sources.get(runtime.connected)?.disconnect();
      runtime.connected = null;
    }
    if (runtime.connected !== audioElement) {
      let source = runtime.sources.get(audioElement);
      if (!source) {
        try {
          source = context.createMediaElementSource(audioElement);
          runtime.sources.set(audioElement, source);
        } catch {
          analyserRef.current = null;
          return;
        }
      }
      source.connect(analyser);
      runtime.connected = audioElement;
    }

    const binCount = analyser.frequencyBinCount;
    const binHz = context.sampleRate / analyser.fftSize;
    const band = (fromHz: number, toHz: number): [number, number] => [
      Math.max(1, Math.floor(fromHz / binHz)),
      Math.min(binCount - 1, Math.ceil(toHz / binHz)),
    ];
    analyserRef.current = analyser;
    dataRef.current = new Uint8Array(new ArrayBuffer(binCount));
    bandsRef.current = {
      low: band(20, 180),
      mid: band(180, 2000),
      high: band(2000, 8000),
    };
    void context.resume().catch(() => {});
  }, [audioElement]);

  useEffect(() => () => {
    const runtime = audioRuntimeRef.current;
    if (!runtime) return;
    if (runtime.connected) runtime.sources.get(runtime.connected)?.disconnect();
    runtime.analyser.disconnect();
    void runtime.context.close();
    audioRuntimeRef.current = null;
    analyserRef.current = null;
    dataRef.current = null;
    bandsRef.current = null;
  }, []);

  useFrame((_, delta) => {
    const points = pointsRef.current;
    const backdrop = backdropRef.current;
    const group = groupRef.current;
    if (!points || !backdrop || !group) return;

    const dt = Math.min(delta, 0.05);
    const targetOpacity = active ? 1 : 0;
    if (!active && opacityRef.current < 0.001) {
      if (points.visible) points.visible = false;
      if (backdrop.visible) backdrop.visible = false;
      return;
    }
    points.visible = true;
    backdrop.visible = true;

    // Keep the particle layer anchored to the live camera. The backdrop itself
    // is in clip space, so viewport size and camera projection cannot expose
    // uncovered edges.
    camera.getWorldDirection(forward.current);
    group.position
      .copy(camera.position)
      .addScaledVector(forward.current, FIELD_DISTANCE);
    group.quaternion.copy(camera.quaternion);

    opacityRef.current = smooth(opacityRef.current, targetOpacity, 3.5, dt);
    if (!active && opacityRef.current < 0.001) opacityRef.current = 0;

    const analyser = analyserRef.current;
    const data = dataRef.current;
    const bands = bandsRef.current;
    let targetLow = 0;
    let targetMid = 0;
    let targetHigh = 0;
    let rawLow = 0;
    let rawMid = 0;
    let rawHigh = 0;

    if (active && analyser && data && bands) {
      analyser.getByteFrequencyData(data);
      const average = ([start, end]: [number, number]) => {
        let sum = 0;
        for (let i = start; i <= end; i += 1) sum += data[i];
        return sum / ((end - start + 1) * 255);
      };
      rawLow = average(bands.low);
      rawMid = average(bands.mid);
      rawHigh = average(bands.high);
      // The recording has a dense low/mid floor. Subtracting measured band
      // floors keeps all three controls in a responsive range instead of
      // pinning them near 1.0, while the different gains preserve their
      // distinct spatial roles in the shader.
      const shaped = (value: number, floor: number, gain: number) =>
        Math.min(1, Math.max(0, (value - floor) * gain));
      targetLow = shaped(rawLow, 0.6, 4.0);
      targetMid = shaped(rawMid, 0.52, 4.2);
      targetHigh = shaped(rawHigh, 0.26, 3.5);
    }

    lowRef.current = smooth(lowRef.current, targetLow, 5, dt);
    midRef.current = smooth(midRef.current, targetMid, 6, dt);
    highRef.current = smooth(highRef.current, targetHigh, 7, dt);
    energyRef.current = smooth(
      energyRef.current,
      (lowRef.current + midRef.current + highRef.current) / 3,
      4,
      dt
    );

    uniforms.uTime.value += dt;
    flowPhaseRef.current += dt * (0.18 + midRef.current * 1.25 + energyRef.current * 0.12);
    uniforms.uFlowTime.value = flowPhaseRef.current;
    uniforms.uLow.value = lowRef.current;
    uniforms.uMid.value = midRef.current;
    uniforms.uHigh.value = highRef.current;
    uniforms.uEnergy.value = energyRef.current;
    uniforms.uOpacity.value = opacityRef.current;
    uniforms.uPixelRatio.value = gl.getPixelRatio();

    document.body.dataset.particleFieldOpacity = opacityRef.current.toFixed(3);
    document.body.dataset.particleFieldLow = lowRef.current.toFixed(3);
    document.body.dataset.particleFieldMid = midRef.current.toFixed(3);
    document.body.dataset.particleFieldHigh = highRef.current.toFixed(3);
    document.body.dataset.particleFieldRawLow = rawLow.toFixed(3);
    document.body.dataset.particleFieldRawMid = rawMid.toFixed(3);
    document.body.dataset.particleFieldRawHigh = rawHigh.toFixed(3);
  });

  return (
    <group ref={groupRef}>
      <mesh
        ref={backdropRef}
        geometry={backdropGeometry}
        material={backdropMaterial}
        position={[0, 0, BACKDROP_LOCAL_Z]}
        visible={false}
        frustumCulled={false}
      />
      <points
        ref={pointsRef}
        geometry={geometry}
        material={material}
        visible={false}
        frustumCulled={false}
      />
    </group>
  );
}
