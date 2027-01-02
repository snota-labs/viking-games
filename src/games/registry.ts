import type { SeededRng } from '../engine/rng.ts';
import { axeTossGame } from './axe-toss/index.ts';
import { feastGrabGame } from './feast-grab/index.ts';
import { fjordHockeyGame } from './fjord-hockey/index.ts';
import { longboatDrumsGame } from './longboat-drums/index.ts';
import { puffinPopGame } from './puffin-pop/index.ts';
import { runeEchoGame } from './rune-echo/index.ts';
import { runeRunGame } from './rune-run/index.ts';
import { seaSerpentGame } from './sea-serpent/index.ts';
import { shieldBashGame } from './shield-bash/index.ts';
import { sledDashGame } from './sled-dash/index.ts';
import type { AnyMiniGame, GameId } from './types.ts';

/**
 * The 10 core Viking Games mini-games.
 */
export const CORE_GAMES: readonly AnyMiniGame[] = [
  seaSerpentGame,
  fjordHockeyGame,
  shieldBashGame,
  longboatDrumsGame,
  feastGrabGame,
  axeTossGame,
  sledDashGame,
  runeRunGame,
  puffinPopGame,
  runeEchoGame,
] as const;

export const ALL_GAMES: readonly AnyMiniGame[] = CORE_GAMES;

const GAME_MAP = new Map<GameId, AnyMiniGame>(ALL_GAMES.map((g) => [g.id, g]));

export function getGameById(id: GameId): AnyMiniGame | undefined {
  return GAME_MAP.get(id);
}

/**
 * Returns the 10 Viking Games mini-games displayed on the Hub.
 */
export function getHubGames(): readonly AnyMiniGame[] {
  return CORE_GAMES;
}

/**
 * Returns implemented games compatible with the requested number of human players.
 */
export function getCompatiblePlayableGames(humanCount: number): AnyMiniGame[] {
  return CORE_GAMES.filter((g) => g.implemented && humanCount <= g.maxHumanPlayers);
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
