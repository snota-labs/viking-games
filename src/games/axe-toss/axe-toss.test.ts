import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../../art/index.ts';
import { createRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type BotProfile,
  type RoundConfig,
  type SeatConfig,
  type SeatInput,
} from '../types.ts';
import { axeTossGame } from './index.ts';
import {
  AXE_PIER_Y,
  AXE_THROW_COOLDOWN_SEC,
  type AxeTossState,
} from './types.ts';

function makeSeats(profiles: readonly BotProfile[]): SeatConfig[] {
  return profiles.map((botProfile, idx) => {
    const spec = getVikingSpec(idx);
    return {
      seatIndex: idx,
      isBot: true,
      botProfile,
      name: spec.name,
      color: spec.color,
      textOnColor: spec.textOnColor,
      emblemSymbol: spec.emblemSymbol,
    };
  });
}

function makeConfig(seed: number, profiles: readonly BotProfile[], durationSec = 45): RoundConfig {
  return {
    seats: makeSeats(profiles),
    seed,
    durationSec,
    arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
    mode: 'quick',
  };
}

function tapInput(seatIndex: number): SeatInput {
  return {
    ...createIdleSeatInput(seatIndex),
    pressed: true,
    justPressed: true,
    bufferedPress: true,
  };
}

function simulateBotMatch(
  seed: number,
  profiles: readonly BotProfile[],
  durationSec = 45,
): { scores: readonly number[]; durationSec: number; finished: boolean; steps: number } {
  const rng = createRng(seed);
  const config = makeConfig(seed, profiles, durationSec);
  let state = axeTossGame.createInitialState(config, rng);
  const dt = 1 / 60;
  let finished = false;
  let steps = 0;

  while (!finished && steps < 60 * 65) {
    const inputs = config.seats.map((s) =>
      axeTossGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = axeTossGame.step(state, dt, inputs, rng);
    state = res.state;
    finished = res.finished;
    steps += 1;
  }

  const result = axeTossGame.getResults(state);
  return { scores: result.scores, durationSec: result.durationSec, finished, steps };
}

describe('Axe Toss mini-game', () => {
  it('exposes valid implemented metadata and card art', () => {
    expect(axeTossGame.id).toBe('axe-toss');
    expect(axeTossGame.implemented).toBe(true);
    expect(axeTossGame.inputMode).toBe('one-button');
    expect(axeTossGame.seatCount(1)).toBe(4);
    expect(axeTossGame.seatCount(4)).toBe(4);
    expect(axeTossGame.defaultDurationSec).toBe(45);
    expect(typeof axeTossGame.renderCardArt).toBe('function');
  });

  it('is 100% deterministic for identical seed and inputs, finishing cleanly <= 60s', () => {
    const profiles: BotProfile[] = ['expert', 'casual', 'casual', 'clumsy'];
    const runA = simulateBotMatch(20260402, profiles);
    const runB = simulateBotMatch(20260402, profiles);

    expect(runA.finished).toBe(true);
    expect(runA.durationSec).toBeLessThanOrEqual(60);
    expect(runA.scores).toEqual(runB.scores);
    expect(runA.steps).toEqual(runB.steps);
  });

  it('oscillates aim smoothly and throws axes strictly upward toward wooden targets (zero PvP)', () => {
    const rng = createRng(101);
    const config = makeConfig(101, ['casual', 'casual', 'casual', 'casual']);
    let state = axeTossGame.createInitialState(config, rng) as AxeTossState;
    const dt = 1 / 60;

    // Verify oscillating aim angle changes across frames and stays strictly upward
    let minAngle = Infinity;
    let maxAngle = -Infinity;
    for (let i = 0; i < 180; i++) {
      const res = axeTossGame.step(
        state,
        dt,
        [
          createIdleSeatInput(0),
          createIdleSeatInput(1),
          createIdleSeatInput(2),
          createIdleSeatInput(3),
        ],
        rng,
      );
      state = res.state as AxeTossState;
      const a = state.seats[0]!.aimAngle;
      minAngle = Math.min(minAngle, a);
      maxAngle = Math.max(maxAngle, a);
      // Must point strictly upward into the water target bay
      expect(Math.sin(a)).toBeLessThan(-0.5);
    }
    expect(maxAngle - minAngle).toBeGreaterThan(0.7);

    // Tap seat 0 to throw an axe
    const throwRes = axeTossGame.step(
      state,
      dt,
      [tapInput(0), createIdleSeatInput(1), createIdleSeatInput(2), createIdleSeatInput(3)],
      rng,
    );
    state = throwRes.state as AxeTossState;
    expect(state.axes.length).toBe(1);
    expect(state.axes[0]!.vy).toBeLessThan(-300);
    expect(state.axes[0]!.y).toBeLessThan(AXE_PIER_Y - 20);
    expect(state.seats[0]!.cooldown).toBeCloseTo(AXE_THROW_COOLDOWN_SEC, 2);
    expect(throwRes.events.some((e) => e.type === 'whoosh')).toBe(true);
  });

  it('scores hits on wooden targets with streaks and splashes cleanly on misses', () => {
    const rng = createRng(999);
    const config = makeConfig(999, ['expert', 'casual', 'casual', 'clumsy'], 45);
    let state = axeTossGame.createInitialState(config, rng) as AxeTossState;
    const dt = 1 / 60;

    let hitCount = 0;
    let splashCount = 0;
    let maxStreakSeen = 0;
    let sawSecondGoldenInFrenzy = false;

    for (let step = 0; step < 60 * 46 && !state.finished; step++) {
      const inputs = config.seats.map((s) =>
        axeTossGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
      );
      const res = axeTossGame.step(state, dt, inputs, rng);
      state = res.state as AxeTossState;

      for (const ev of res.events) {
        if (ev.type === 'hit') hitCount += 1;
        if (ev.type === 'splash') splashCount += 1;
      }
      for (const s of state.seats) {
        if (s.streak > maxStreakSeen) maxStreakSeen = s.streak;
      }
      for (const axe of state.axes) {
        // Strict zero-PvP invariant: axes always travel upward away from pier Vikings
        expect(axe.vy).toBeLessThan(0);
      }
      if (state.frenzy) {
        const goldenCount = state.targets.filter((t) => t.kind === 'golden').length;
        if (goldenCount >= 2) sawSecondGoldenInFrenzy = true;
      }
    }

    expect(hitCount).toBeGreaterThan(20);
    expect(splashCount).toBeGreaterThan(0);
    expect(maxStreakSeen).toBeGreaterThanOrEqual(3);
    expect(sawSecondGoldenInFrenzy).toBe(true);
    expect(state.finished).toBe(true);
  });

  it(
    'Monte Carlo bot balance: expert beats clumsy, clumsy still scores, and 4 identical bots are fair',
    () => {
      const rounds = 40;
      const totals = [0, 0, 0, 0];
      let expertBeatsClumsyCount = 0;

      for (let r = 0; r < rounds; r++) {
        const sim = simulateBotMatch(20000 + r * 41, ['expert', 'casual', 'casual', 'clumsy']);
        for (let i = 0; i < 4; i++) {
          totals[i]! += sim.scores[i] ?? 0;
        }
        if ((sim.scores[0] ?? 0) > (sim.scores[3] ?? 0)) {
          expertBeatsClumsyCount += 1;
        }
      }

      const avgExpert = totals[0]! / rounds;
      const avgCasual = (totals[1]! + totals[2]!) / (rounds * 2);
      const avgClumsy = totals[3]! / rounds;

      expect(avgExpert).toBeGreaterThan(avgCasual);
      expect(avgCasual).toBeGreaterThan(avgClumsy);
      expect(avgClumsy).toBeGreaterThanOrEqual(8); // Clumsy / 6yo still hits wooden shields cheerfully!
      expect(expertBeatsClumsyCount / rounds).toBeGreaterThanOrEqual(0.85);

      // 4-seat symmetry test with 4 identical casual bots
      const symRounds = 48;
      const symTotals = [0, 0, 0, 0];
      for (let r = 0; r < symRounds; r++) {
        const sim = simulateBotMatch(60000 + r * 59, ['casual', 'casual', 'casual', 'casual']);
        for (let i = 0; i < 4; i++) {
          symTotals[i]! += sim.scores[i] ?? 0;
        }
      }
      const symMeans = symTotals.map((t) => t / symRounds);
      const overallMean = symMeans.reduce((a, b) => a + b, 0) / 4;
      expect(overallMean).toBeGreaterThan(15);
      for (const m of symMeans) {
        expect(Math.abs(m - overallMean) / overallMean).toBeLessThan(0.18);
      }
    },
    15000,
  );
});
