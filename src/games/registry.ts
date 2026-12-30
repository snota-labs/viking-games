import type { SeededRng } from '../engine/rng.ts';
import { axeTossGame } from './axe-toss/index.ts';
import { feastGrabGame } from './feast-grab/index.ts';
import { fjordHockeyGame } from './fjord-hockey/index.ts';
import { longboatDrumsGame } from './longboat-drums/index.ts';
import { seaSerpentGame } from './sea-serpent/index.ts';
import { shieldBashGame } from './shield-bash/index.ts';
import type { AnyMiniGame, GameId } from './types.ts';
import { warmupGame } from './warmup/index.ts';

/**
 * The 6 core Viking Games mini-games. Wave 2 builders implement their own folder
 * and flip `implemented: true` without touching this file.
 */
export const CORE_GAMES: readonly AnyMiniGame[] = [
  seaSerpentGame,
  fjordHockeyGame,
  shieldBashGame,
  longboatDrumsGame,
  feastGrabGame,
  axeTossGame,
] as const;

export const ALL_GAMES: readonly AnyMiniGame[] = [warmupGame, ...CORE_GAMES] as const;

const GAME_MAP = new Map<GameId, AnyMiniGame>(ALL_GAMES.map((g) => [g.id, g]));

export function getGameById(id: GameId): AnyMiniGame | undefined {
  return GAME_MAP.get(id);
}

/**
 * Returns games to display on the Hub. Includes `warmup` only while at least one
 * core game is still unimplemented, so PR 1 is end-to-end playable and PR 5
 * naturally shows only the 6 finished mini-games.
 */
export function getHubGames(): readonly AnyMiniGame[] {
  const allCoreReady = CORE_GAMES.every((g) => g.implemented);
  return allCoreReady ? CORE_GAMES : ALL_GAMES;
}

/**
 * Returns implemented games compatible with the requested number of human players.
 */
export function getCompatiblePlayableGames(humanCount: number): AnyMiniGame[] {
  const corePlayable = CORE_GAMES.filter(
    (g) => g.implemented && humanCount <= g.maxHumanPlayers,
  );
  if (corePlayable.length > 0) {
    return corePlayable;
  }
  return ALL_GAMES.filter((g) => g.implemented && humanCount <= g.maxHumanPlayers);
}

/**
 * Builds a Viking Cup playlist of exact length `roundCount` (3 or 6), cycling and
 * reshuffling the compatible pool whenever `roundCount > compatiblePool.length`
 * so 3P/4P Cups never drop players or truncate rounds.
 */
export function buildCupPlaylist(
  humanCount: number,
  roundCount: 3 | 6,
  rng: SeededRng,
): AnyMiniGame[] {
  const pool = getCompatiblePlayableGames(humanCount);
  if (pool.length === 0) return [];

  const result: AnyMiniGame[] = [];
  let batch = rng.shuffle(pool);
  while (result.length < roundCount) {
    if (batch.length === 0) {
      batch = rng.shuffle(pool);
      // Avoid back-to-back repeat across cycle boundaries when pool has >= 2 games
      if (
        pool.length >= 2 &&
        result.length > 0 &&
        batch[0]?.id === result[result.length - 1]?.id
      ) {
        const first = batch.shift()!;
        batch.push(first);
      }
    }
    const next = batch.shift();
    if (next) result.push(next);
  }
  return result;
}
