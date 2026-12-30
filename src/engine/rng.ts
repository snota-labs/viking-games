export interface SeededRng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** Inclusive integer in [min, max]. */
  int(min: number, max: number): number;
  /** Returns true with probability p in [0, 1]. */
  chance(p: number): boolean;
  /** Picks one element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Returns a shuffled copy of the array. */
  shuffle<T>(items: readonly T[]): T[];
  /** Derives an independent deterministic sub-RNG. */
  fork(salt: number): SeededRng;
}

/**
 * Deterministic Mulberry32 PRNG. Zero Math.random() or Date.now() dependency.
 */
export function createRng(seed: number): SeededRng {
  let state = seed >>> 0;
  if (state === 0) state = 0x9e3779b9;

  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const range = (min: number, max: number): number => min + next() * (max - min);

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi <= lo) return lo;
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const chance = (p: number): boolean => next() < p;

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array');
    }
    const idx = Math.floor(next() * items.length);
    return items[idx] as T;
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      const tmp = out[i] as T;
      out[i] = out[j] as T;
      out[j] = tmp;
    }
    return out;
  };

  const fork = (salt: number): SeededRng => {
    const mixed = (Math.imul(state ^ (salt >>> 0), 0x85ebca6b) ^ (state >>> 13)) >>> 0;
    return createRng(mixed);
  };

  return { next, range, int, chance, pick, shuffle, fork };
}
