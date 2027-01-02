import { describe, expect, it } from 'vitest';
import { buildMatchSeats } from '../../app/seats.ts';
import { FIXED_DT } from '../../engine/loop.ts';
import { createRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type BotProfile,
  type SeatConfig,
  type SeatInput,
} from '../types.ts';
import { runeRunGame } from './index.ts';
import { RUNE_DURATION_SEC, type RuneRunState } from './types.ts';

function makeSeats(profiles: readonly BotProfile[]): SeatConfig[] {
  const base = buildMatchSeats(profiles.length, 0);
  return base.map((seat, idx) => ({
    ...seat,
    isBot: true,
    botProfile: profiles[idx] ?? 'casual',
  }));
}

function simulateRun(
  profiles: readonly BotProfile[],
  seed: number,
  mode: 'quick' | 'cup' = profiles.length === 1 ? 'quick' : 'cup',
): { scores: readonly number[]; durationSec: number; finished: boolean; state: RuneRunState } {
  const rng = createRng(seed);
  const seats = makeSeats(profiles);
  let state = runeRunGame.createInitialState(
    {
      seats,
      seed,
      durationSec: RUNE_DURATION_SEC,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode,
    },
    rng,
  ) as RuneRunState;

  let finished = false;
  const maxTicks = Math.ceil((RUNE_DURATION_SEC + 5) / FIXED_DT);
  for (let t = 0; t < maxTicks && !finished; t++) {
    const inputs: SeatInput[] = seats.map((s) =>
      runeRunGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = runeRunGame.step(state, FIXED_DT, inputs, rng);
    state = res.state as RuneRunState;
    finished = res.finished;
  }

  const results = runeRunGame.getResults(state);
  return {
    scores: results.scores,
    durationSec: results.durationSec,
    finished,
    state,
  };
}

describe('Rune Run (1P 3-Lane Coastal Vertical Runner)', () => {
  it('configures 1P Solo Quick Play (1 seat) + 4-seat Viking Cup + soloHighScore metadata', () => {
    expect(runeRunGame.id).toBe('rune-run');
    expect(runeRunGame.minHumanPlayers).toBe(1);
    expect(runeRunGame.maxHumanPlayers).toBe(1);
    expect(runeRunGame.inputMode).toBe('swipe-lanes');
    expect(runeRunGame.soloHighScore).toBe(true);
    expect(runeRunGame.seatCount(1, 'quick')).toBe(1);
    expect(runeRunGame.seatCount(1, 'cup')).toBe(4);
  });

  it('produces identical deterministic runs for identical seeds', () => {
    const a = simulateRun(['casual'], 12345, 'quick');
    const b = simulateRun(['casual'], 12345, 'quick');
    expect(a.finished).toBe(true);
    expect(a.scores).toEqual(b.scores);
    expect(a.state.runners[0]?.worldZ).toBeCloseTo(b.state.runners[0]?.worldZ ?? 0, 6);
  });

  it('never spawns an unavoidable 3-lane wall of tall blockers at the same depth', () => {
    for (let seed = 100; seed < 120; seed++) {
      const rng = createRng(seed);
      const state = runeRunGame.createInitialState(
        {
          seats: buildMatchSeats(1, 1),
          seed,
          durationSec: RUNE_DURATION_SEC,
          arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
          mode: 'quick',
        },
        rng,
      ) as RuneRunState;

      // Verify strictly monotonic worldZ ordering for early-exit scans
      for (let i = 1; i < state.obstacles.length; i++) {
        expect(state.obstacles[i]!.worldZ).toBeGreaterThanOrEqual(state.obstacles[i - 1]!.worldZ);
      }
      for (let i = 1; i < state.runes.length; i++) {
        expect(state.runes[i]!.worldZ).toBeGreaterThanOrEqual(state.runes[i - 1]!.worldZ);
      }
      for (let i = 1; i < state.arches.length; i++) {
        expect(state.arches[i]!.worldZ).toBeGreaterThanOrEqual(state.arches[i - 1]!.worldZ);
      }

      // For every tall obstacle, check whether all 3 lanes have tall blockers within 90u
      const tall = state.obstacles.filter((o) => o.clearAltitude >= 900);
      for (const obs of tall) {
        const lanesBlocked = new Set<number>();
        for (const other of tall) {
          if (Math.abs(other.worldZ - obs.worldZ) <= 90) {
            lanesBlocked.add(other.lane);
          }
        }
        expect(lanesBlocked.size, `seed ${seed} z=${obs.worldZ}`).toBeLessThan(3);
      }
    }
  });

  it('switches lanes cleanly within [0, 2], jumps smoothly over low sheep/fences, and awards opening runes', () => {
    const rng = createRng(4242);
    const seats = buildMatchSeats(1, 1);
    let state = runeRunGame.createInitialState(
      {
        seats,
        seed: 4242,
        durationSec: RUNE_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneRunState;

    // Shift left twice: 1 -> 0 -> clamped at 0
    state = runeRunGame.step(
      state,
      FIXED_DT,
      [{ ...createIdleSeatInput(0), laneDelta: -1 }],
      rng,
    ).state as RuneRunState;
    expect(state.runners[0]!.targetLane).toBe(0);

    state = runeRunGame.step(
      state,
      FIXED_DT,
      [{ ...createIdleSeatInput(0), laneDelta: -1 }],
      rng,
    ).state as RuneRunState;
    expect(state.runners[0]!.targetLane).toBe(0);

    // Shift right back to center and jump
    state = runeRunGame.step(
      state,
      FIXED_DT,
      [{ ...createIdleSeatInput(0), laneDelta: 1, justPressed: true, bufferedPress: true }],
      rng,
    ).state as RuneRunState;
    expect(state.runners[0]!.targetLane).toBe(1);
    expect(state.runners[0]!.grounded).toBe(false);
    expect(state.runners[0]!.altitude).toBeGreaterThan(0);

    // Step 120 ticks to collect welcoming opening center-lane runes and land cleanly
    for (let t = 0; t < 120; t++) {
      state = runeRunGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng).state as RuneRunState;
    }
    expect(state.runners[0]!.grounded).toBe(true);
    expect(state.runners[0]!.score).toBeGreaterThanOrEqual(3);

    // Sky runes (altitude >= 42) must NOT be vacuumed from ground, and MUST be collectible at jump apex (~96)
    const skyRune = state.runes.find((ru) => (ru.collectedByMask & 1) === 0 && ru.altitude >= 66)!;
    expect(skyRune).toBeDefined();
    const r = state.runners[0]!;
    const scoreBeforeSky = r.score;
    r.targetLane = skyRune.lane;
    r.lanePos = skyRune.lane;
    r.worldZ = skyRune.worldZ - 4;
    r.altitude = 0;
    r.grounded = true;
    r.invulnTimer = 2;
    state = runeRunGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng).state as RuneRunState;
    expect(skyRune.collectedByMask & 1).toBe(0);
    expect(state.runners[0]!.score).toBe(scoreBeforeSky);

    // At peak jump altitude (~95), runner cleanly collects the peak sky rune
    r.worldZ = skyRune.worldZ - 4;
    r.altitude = 95;
    r.grounded = false;
    r.vy = 0;
    state = runeRunGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng).state as RuneRunState;
    expect(skyRune.collectedByMask & 1).toBe(1);
    expect(state.runners[0]!.score).toBeGreaterThan(scoreBeforeSky);
  });

  it('handles tall blocker bumps forgivingly (stumble grace, zero negative score) and awards 2x runes in Fjord Frenzy', () => {
    const rng = createRng(777);
    const seats = buildMatchSeats(1, 1);
    let state = runeRunGame.createInitialState(
      {
        seats,
        seed: 777,
        durationSec: RUNE_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneRunState;

    // Place runner right before first tall blocker in its lane
    const firstTall = state.obstacles.find((o) => o.clearAltitude >= 900)!;
    expect(firstTall).toBeDefined();
    const r = state.runners[0]!;
    r.targetLane = firstTall.lane;
    r.lanePos = firstTall.lane;
    r.worldZ = firstTall.worldZ - 10;
    r.score = 0;

    let sawBonk = false;
    for (let t = 0; t < 12; t++) {
      const res = runeRunGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
      state = res.state as RuneRunState;
      if (res.events.some((e) => e.type === 'bonk')) {
        sawBonk = true;
      }
    }
    expect(sawBonk).toBe(true);
    expect(state.runners[0]!.bumps).toBe(1);
    expect(state.runners[0]!.score).toBeGreaterThanOrEqual(0);
    expect(state.runners[0]!.invulnTimer).toBeGreaterThan(0);

    // Jump into final-10s Fjord Frenzy and collect an uncollected ground rune -> +2 pts
    state.elapsedSec = RUNE_DURATION_SEC - 5;
    const groundRune = state.runes.find(
      (ru) => (ru.collectedByMask & 1) === 0 && ru.altitude <= 20 && ru.worldZ > r.worldZ + 40,
    )!;
    expect(groundRune).toBeDefined();
    const beforeScore = r.score;
    r.targetLane = groundRune.lane;
    r.lanePos = groundRune.lane;
    r.worldZ = groundRune.worldZ - 8;
    r.altitude = 0;
    r.grounded = true;
    r.invulnTimer = 2;

    const res = runeRunGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
    state = res.state as RuneRunState;
    expect(state.runners[0]!.score - beforeScore).toBeGreaterThanOrEqual(2);
    expect(runeRunGame.getHudState(state).frenzy).toBe(true);
  });

  it('maintains clear skill hierarchy (expert > casual > clumsy) and fair 4-casual Cup symmetry', () => {
    const trials = 16;
    let expertSum = 0;
    let casualSum = 0;
    let clumsySum = 0;

    for (let i = 0; i < trials; i++) {
      const res = simulateRun(['expert', 'casual', 'clumsy', 'casual'], 3000 + i * 29, 'cup');
      expect(res.finished).toBe(true);
      expertSum += res.scores[0] ?? 0;
      casualSum += ((res.scores[1] ?? 0) + (res.scores[3] ?? 0)) / 2;
      clumsySum += res.scores[2] ?? 0;
    }

    const avgExpert = expertSum / trials;
    const avgCasual = casualSum / trials;
    const avgClumsy = clumsySum / trials;

    expect(avgClumsy).toBeGreaterThan(15);
    expect(avgCasual).toBeGreaterThan(avgClumsy * 1.15);
    expect(avgExpert).toBeGreaterThan(avgCasual * 1.15);

    // 4-casual seat symmetry check
    const symSums = [0, 0, 0, 0];
    for (let i = 0; i < 12; i++) {
      const sym = simulateRun(['casual', 'casual', 'casual', 'casual'], 4000 + i * 19, 'cup');
      for (let s = 0; s < 4; s++) {
        symSums[s]! += sym.scores[s] ?? 0;
      }
    }
    const minSym = Math.min(...symSums);
    const maxSym = Math.max(...symSums);
    expect(maxSym / Math.max(1, minSym)).toBeLessThan(1.3);
  }, 20_000);
});
