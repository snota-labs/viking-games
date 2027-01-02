import type { AnyMiniGame, GameId } from '../games/types.ts';

export const SOLO_HIGH_SCORES_STORAGE_KEY = 'viking_games_high_scores_v1';

export interface StoredHighScoreEntry {
  readonly bestScore: number;
  readonly balanceVersion: number;
  readonly updatedAt: string;
}

export interface SoloHighScoreResult {
  readonly bestScore: number;
  readonly previousBest: number | null;
  readonly isNewBest: boolean;
}

type HighScoreStore = Partial<Record<GameId, StoredHighScoreEntry>>;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    // Ignore restricted/private-mode storage access errors.
  }
  return null;
}

function isValidEntry(value: unknown): value is StoredHighScoreEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.bestScore === 'number' &&
    Number.isInteger(rec.bestScore) &&
    rec.bestScore > 0 &&
    typeof rec.balanceVersion === 'number' &&
    Number.isInteger(rec.balanceVersion) &&
    rec.balanceVersion >= 1 &&
    typeof rec.updatedAt === 'string'
  );
}

function readStore(): HighScoreStore {
  const storage = getStorage();
  if (!storage) return {};
  try {
    const raw = storage.getItem(SOLO_HIGH_SCORES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: HighScoreStore = {};
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      if (isValidEntry(val)) {
        out[key as GameId] = val;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStore(store: HighScoreStore): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(SOLO_HIGH_SCORES_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore QuotaExceededError / private browsing restrictions safely.
  }
}

/**
 * Returns the player's solo personal best for `gameId` ONLY if it matches the
 * game's current `balanceVersion` and is strictly greater than 0.
 */
export function getSoloHighScore(gameId: GameId, balanceVersion = 1): number | null {
  const store = readStore();
  const entry = store[gameId];
  if (!entry || entry.balanceVersion !== balanceVersion || entry.bestScore <= 0) {
    return null;
  }
  return entry.bestScore;
}

/**
 * Records a finished 1P Quick Play score under the game's `balanceVersion`.
 * Stale records from older balance versions reset cleanly on the next run.
 */
export function recordSoloScore(
  gameId: GameId,
  score: number,
  balanceVersion = 1,
): SoloHighScoreResult {
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
  const store = readStore();
  const existing = store[gameId];
  const validExisting =
    existing && existing.balanceVersion === balanceVersion && existing.bestScore > 0
      ? existing.bestScore
      : null;

  if (safeScore <= 0) {
    return {
      bestScore: validExisting ?? 0,
      previousBest: validExisting,
      isNewBest: false,
    };
  }

  if (validExisting === null || safeScore > validExisting) {
    store[gameId] = {
      bestScore: safeScore,
      balanceVersion,
      updatedAt: new Date().toISOString(),
    };
    writeStore(store);
    return {
      bestScore: safeScore,
      previousBest: validExisting,
      isNewBest: true,
    };
  }

  return {
    bestScore: validExisting,
    previousBest: validExisting,
    isNewBest: false,
  };
}

/**
 * Reads all valid, version-matched solo high scores for the given games.
 */
export function getAllSoloHighScores(
  games: readonly AnyMiniGame[],
): Partial<Record<GameId, number>> {
  const store = readStore();
  const out: Partial<Record<GameId, number>> = {};
  for (const game of games) {
    if (!game.soloHighScore) continue;
    const version = game.scoreBalanceVersion ?? 1;
    const entry = store[game.id];
    if (entry && entry.balanceVersion === version && entry.bestScore > 0) {
      out[game.id] = entry.bestScore;
    }
  }
  return out;
}

export function clearSoloHighScores(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(SOLO_HIGH_SCORES_STORAGE_KEY);
  } catch {
    // Ignore storage removal errors.
  }
}
