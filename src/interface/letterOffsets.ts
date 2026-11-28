/**
 * Deterministic per-letter displacement.
 *
 * The Memory Wheel gives each character a small, irregular offset so the
 * explanatory sentences read as fragmented. The offsets must be *stable* —
 * regenerating them on every React render would make the text shimmer.
 *
 * A seeded hash is used so a given (word index, character index, seed)
 * always produces the same displacement.
 */

/** Small, fast, well-distributed string hash. */
function hash32(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** Maps a hash to a deterministic float in [0, 1). */
function hashToUnit(input: string): number {
  return hash32(input) / 4294967296;
}

/** Maps a hash to a deterministic float in [-1, 1). */
function hashToSigned(input: string): number {
  return hashToUnit(input) * 2 - 1;
}

export interface LetterOffset {
  /** Horizontal displacement, in px. */
  dx: number;
  /** Vertical displacement, in px. */
  dy: number;
  /** Baseline drift, in px. */
  baseline: number;
  /** Rotation, in degrees. */
  rotation: number;
  /** Extra letter spacing, in px. */
  spacing: number;
  /** Phase offset for the organic float animation, in radians. */
  phase: number;
}

export interface LetterDisplacementConfig {
  amount: number;
  rotation: number;
  baseline: number;
  spacing: number;
}

/**
 * Computes the displacement for every character of a string.
 * The result is memoised by the caller (see `useStableLetterOffsets`).
 */
export function computeLetterOffsets(
  text: string,
  seed: string,
  config: LetterDisplacementConfig
): LetterOffset[] {
  const offsets: LetterOffset[] = [];
  const chars = Array.from(text);

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const key = `${seed}:${i}:${ch}`;

    // Whitespace should not be displaced — it would break the word rhythm.
    if (ch === ' ' || ch === '\n') {
      offsets.push({
        dx: 0,
        dy: 0,
        baseline: 0,
        rotation: 0,
        spacing: 0,
        phase: hashToUnit(`${key}:p`) * Math.PI * 2,
      });
      continue;
    }

    offsets.push({
      dx: hashToSigned(`${key}:dx`) * config.amount,
      dy: hashToSigned(`${key}:dy`) * config.amount * 0.55,
      baseline: hashToSigned(`${key}:bl`) * config.baseline,
      rotation: hashToSigned(`${key}:rot`) * config.rotation,
      spacing: hashToSigned(`${key}:sp`) * config.spacing,
      phase: hashToUnit(`${key}:ph`) * Math.PI * 2,
    });
  }

  return offsets;
}

/**
 * Smooth 1-D value noise, used for the slow organic float of each letter.
 * Deterministic in `x`, so it stays consistent across frames.
 */
export function valueNoise1D(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  // Smoothstep for a soft, continuous curve.
  const u = f * f * (3 - 2 * f);
  const a = hashToUnit(`${seed}:${i}`);
  const b = hashToUnit(`${seed}:${i + 1}`);
  return (a * (1 - u) + b * u) * 2 - 1;
}

/**
 * Wraps a sentence into lines of at most `maxChars` characters.
 *
 * The wheel's sections sit on a circular arc, so a long sentence has to
 * be broken into several short lines rather than run off the screen.
 * Words are never split; a word longer than the limit is left intact.
 */
export function wrapText(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
      continue;
    }
    // +1 accounts for the space that joins the two words.
    if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }

  if (current) lines.push(current);
  return lines.length ? lines : [''];
}
