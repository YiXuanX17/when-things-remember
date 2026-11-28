import * as THREE from 'three';

let presentationGlowTexture: THREE.CanvasTexture | null = null;

const GLOW_NOISE_GRID = 24;

function smoothNoiseStep(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Deterministic smooth value noise sampled from a small organic grid. */
function glowNoise(x: number, y: number, grid: Float32Array): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = smoothNoiseStep(x - x0);
  const fy = smoothNoiseStep(y - y0);
  const wrap = (v: number) => (v + GLOW_NOISE_GRID) % GLOW_NOISE_GRID;
  const a = grid[wrap(y0) * GLOW_NOISE_GRID + wrap(x0)];
  const b = grid[wrap(y0) * GLOW_NOISE_GRID + wrap(x0 + 1)];
  const c = grid[wrap(y0 + 1) * GLOW_NOISE_GRID + wrap(x0)];
  const d = grid[wrap(y0 + 1) * GLOW_NOISE_GRID + wrap(x0 + 1)];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

/**
 * Soft white presentation cue shared by the Kettle and the four added props.
 * It is cached for the lifetime of the WebGL experience and uses a static,
 * low-contrast noise mask so the alpha edge stays organic without flicker.
 */
export function getPresentationGlowTexture(): THREE.CanvasTexture {
  if (presentationGlowTexture) return presentationGlowTexture;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const gradient = ctx.createRadialGradient(
      size / 2, size / 2, 0,
      size / 2, size / 2, size / 2
    );
    gradient.addColorStop(0, 'rgba(255, 255, 255, 0.90)');
    gradient.addColorStop(0.35, 'rgba(255, 255, 255, 0.46)');
    gradient.addColorStop(0.7, 'rgba(255, 255, 255, 0.12)');
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    const grid = new Float32Array(GLOW_NOISE_GRID * GLOW_NOISE_GRID);
    let seed = 0x9e3779b9;
    for (let i = 0; i < grid.length; i += 1) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      grid[i] = seed / 4294967296;
    }

    const image = ctx.getImageData(0, 0, size, size);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const organic = glowNoise(
          (x / size) * GLOW_NOISE_GRID,
          (y / size) * GLOW_NOISE_GRID,
          grid
        );
        const fine = (Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
        const mask = 0.90 + organic * 0.10 + fine * 0.02;
        const alpha = (y * size + x) * 4 + 3;
        image.data[alpha] = Math.max(0, Math.min(255, Math.round(image.data[alpha] * mask)));
      }
    }
    ctx.putImageData(image, 0, 0);
  }
  presentationGlowTexture = new THREE.CanvasTexture(canvas);
  presentationGlowTexture.colorSpace = THREE.SRGBColorSpace;
  presentationGlowTexture.needsUpdate = true;
  return presentationGlowTexture;
}
