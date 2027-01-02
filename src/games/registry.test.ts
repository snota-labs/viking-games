import { describe, expect, it } from 'vitest';
import { getCardArtUrl } from '../art/cardArt.ts';
import { createRng } from '../engine/rng.ts';
import {
  buildCupPlaylist,
  CORE_GAMES,
  getCompatiblePlayableGames,
  getHubGames,
} from './registry.ts';

describe('Game registry & Viking Cup playlist', () => {
  it('registers all 10 core games with valid metadata and implemented: true', () => {
    expect(CORE_GAMES.map((g) => g.id)).toEqual([
      'sea-serpent',
      'fjord-hockey',
      'shield-bash',
      'longboat-drums',
      'feast-grab',
      'axe-toss',
      'sled-dash',
      'rune-run',
      'puffin-pop',
      'rune-echo',
    ]);
    for (const g of CORE_GAMES) {
      expect(g.implemented).toBe(true);
      expect(g.minHumanPlayers).toBe(1);
      expect(g.defaultDurationSec).toBeGreaterThanOrEqual(30);
      expect(g.defaultDurationSec).toBeLessThanOrEqual(60);
      expect(getCardArtUrl(g.id).length).toBeGreaterThan(0);
    }
  });

  it('shows exactly the 10 playable core cards on Hub', () => {
    const hub = getHubGames();
    expect(hub.length).toBe(10);
    expect(hub.map((g) => g.id)).toEqual(CORE_GAMES.map((g) => g.id));
    for (const g of hub) {
      expect(g.implemented).toBe(true);
    }
  });

  it('cycles compatible playable games to exact 3-round and 6-round Cup lengths with zero repeats in 6-round 3P/4P Cups', () => {
    const expectedCompatibleCounts: Record<number, number> = {
      1: 10,
      2: 9,
      3: 6,
      4: 6,
    };
    for (const humans of [1, 2, 3, 4]) {
      const compatible = getCompatiblePlayableGames(humans);
      expect(compatible.length).toBe(expectedCompatibleCounts[humans]);
      for (const g of compatible) {
        expect(g.implemented).toBe(true);
        expect(humans).toBeLessThanOrEqual(g.maxHumanPlayers);
      }

      const cup3 = buildCupPlaylist(humans, 3, createRng(100 + humans));
      const cup6 = buildCupPlaylist(humans, 6, createRng(200 + humans));
      expect(cup3.length).toBe(3);
      expect(cup6.length).toBe(6);
      expect(new Set(cup6.map((g) => g.id)).size).toBe(6);
      for (const g of [...cup3, ...cup6]) {
        expect(humans).toBeLessThanOrEqual(g.maxHumanPlayers);
      }
    }
  });
});
