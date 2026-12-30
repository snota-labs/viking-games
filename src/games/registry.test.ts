import { describe, expect, it } from 'vitest';
import { createRng } from '../engine/rng.ts';
import {
  buildCupPlaylist,
  CORE_GAMES,
  getCompatiblePlayableGames,
  getHubGames,
} from './registry.ts';

describe('Game registry & Viking Cup playlist', () => {
  it('registers all 6 core games with valid metadata', () => {
    expect(CORE_GAMES.map((g) => g.id)).toEqual([
      'sea-serpent',
      'fjord-hockey',
      'shield-bash',
      'longboat-drums',
      'feast-grab',
      'axe-toss',
    ]);
    for (const g of CORE_GAMES) {
      expect(g.minHumanPlayers).toBe(1);
      expect(g.defaultDurationSec).toBeGreaterThanOrEqual(30);
      expect(g.defaultDurationSec).toBeLessThanOrEqual(60);
    }
  });

  it('shows all 6 core cards on Hub once every core game is implemented (hiding warmup)', () => {
    const hub = getHubGames();
    const allCoreImplemented = CORE_GAMES.every((g) => g.implemented);
    if (allCoreImplemented) {
      expect(hub.length).toBe(6);
      expect(hub.map((g) => g.id)).toEqual(CORE_GAMES.map((g) => g.id));
      for (const g of hub) {
        expect(g.implemented).toBe(true);
      }
    } else {
      expect(hub.length).toBe(7);
      expect(hub[0]?.id).toBe('warmup');
      expect(hub[0]?.implemented).toBe(true);
    }
  });

  it('cycles compatible playable games to exact 3-round and 6-round Cup lengths', () => {
    for (const humans of [1, 2, 3, 4]) {
      const compatible = getCompatiblePlayableGames(humans);
      expect(compatible.length).toBeGreaterThan(0);
      for (const g of compatible) {
        expect(g.implemented).toBe(true);
        expect(humans).toBeLessThanOrEqual(g.maxHumanPlayers);
      }

      const cup3 = buildCupPlaylist(humans, 3, createRng(100 + humans));
      const cup6 = buildCupPlaylist(humans, 6, createRng(200 + humans));
      expect(cup3.length).toBe(3);
      expect(cup6.length).toBe(6);
      for (const g of [...cup3, ...cup6]) {
        expect(humans).toBeLessThanOrEqual(g.maxHumanPlayers);
      }
    }
  });
});
