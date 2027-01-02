import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CORE_GAMES } from '../games/registry.ts';
import {
  clearSoloHighScores,
  getAllSoloHighScores,
  getSoloHighScore,
  recordSoloScore,
  SOLO_HIGH_SCORES_STORAGE_KEY,
} from './highScores.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

describe('Versioned solo high scores', () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
      writable: true,
    });
    clearSoloHighScores();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  it('records new personal bests, ignores lower or zero runs, and returns version-matched records', () => {
    expect(getSoloHighScore('sled-dash', 2)).toBeNull();

    // Zero score does not create a personal best
    const zeroRes = recordSoloScore('sled-dash', 0, 2);
    expect(zeroRes).toEqual({ bestScore: 0, previousBest: null, isNewBest: false });
    expect(getSoloHighScore('sled-dash', 2)).toBeNull();

    // First positive score creates a personal best
    const firstRes = recordSoloScore('sled-dash', 34, 2);
    expect(firstRes).toEqual({ bestScore: 34, previousBest: null, isNewBest: true });
    expect(getSoloHighScore('sled-dash', 2)).toBe(34);

    // Lower or equal score preserves existing best
    const lowerRes = recordSoloScore('sled-dash', 28, 2);
    expect(lowerRes).toEqual({ bestScore: 34, previousBest: 34, isNewBest: false });
    const tieRes = recordSoloScore('sled-dash', 34, 2);
    expect(tieRes).toEqual({ bestScore: 34, previousBest: 34, isNewBest: false });

    // Higher score updates personal best
    const higherRes = recordSoloScore('sled-dash', 52, 2);
    expect(higherRes).toEqual({ bestScore: 52, previousBest: 34, isNewBest: true });
    expect(getSoloHighScore('sled-dash', 2)).toBe(52);
  });

  it('invalidates stale records cleanly when scoreBalanceVersion bumps', () => {
    recordSoloScore('sled-dash', 99, 1);
    expect(getSoloHighScore('sled-dash', 1)).toBe(99);
    // Version 2 ignores the stale v1 record
    expect(getSoloHighScore('sled-dash', 2)).toBeNull();

    const fresh = recordSoloScore('sled-dash', 41, 2);
    expect(fresh).toEqual({ bestScore: 41, previousBest: null, isNewBest: true });
    expect(getSoloHighScore('sled-dash', 2)).toBe(41);
  });

  it('tolerates corrupt JSON, ignores floats/prototype keys, and exposes only soloHighScore games', () => {
    globalThis.localStorage.setItem(SOLO_HIGH_SCORES_STORAGE_KEY, '{not valid json');
    expect(getSoloHighScore('axe-toss', 1)).toBeNull();

    // Non-integer scores and prototype pollution keys are rejected cleanly
    globalThis.localStorage.setItem(
      SOLO_HIGH_SCORES_STORAGE_KEY,
      JSON.stringify({
        'axe-toss': { bestScore: 18.75, balanceVersion: 1, updatedAt: '2027-01-01T00:00:00Z' },
        __proto__: { bestScore: 99, balanceVersion: 1, updatedAt: '2027-01-01T00:00:00Z' },
      }),
    );
    expect(getSoloHighScore('axe-toss', 1)).toBeNull();

    recordSoloScore('axe-toss', 18, 1);
    recordSoloScore('shield-bash', 3, 1);
    const sledGame = CORE_GAMES.find((g) => g.id === 'sled-dash')!;
    recordSoloScore('sled-dash', 47, sledGame.scoreBalanceVersion ?? 1);

    const all = getAllSoloHighScores(CORE_GAMES);
    expect(all['axe-toss']).toBe(18);
    expect(all['sled-dash']).toBe(47);
    // Fixed-ceiling games (soloHighScore: false) do not surface Hub badges
    expect(all['shield-bash']).toBeUndefined();
    expect(all['sea-serpent']).toBeUndefined();
  });
});
