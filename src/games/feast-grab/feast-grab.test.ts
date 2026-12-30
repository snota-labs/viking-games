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
import { feastGrabGame } from './index.ts';
import {
  FEAST_COOLDOWN_PENALTY_SEC,
  type FeastGrabState,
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

function makeConfig(seed: number, profiles: readonly BotProfile[], durationSec = 42): RoundConfig {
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
  durationSec = 42,
): { scores: readonly number[]; durationSec: number; finished: boolean; steps: number } {
  const rng = createRng(seed);
  const config = makeConfig(seed, profiles, durationSec);
  let state = feastGrabGame.createInitialState(config, rng);
  const dt = 1 / 60;
  let finished = false;
  let steps = 0;

  while (!finished && steps < 60 * 65) {
    const inputs = config.seats.map((s) =>
      feastGrabGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = feastGrabGame.step(state, dt, inputs, rng);
    state = res.state;
    finished = res.finished;
    steps += 1;
  }

  const result = feastGrabGame.getResults(state);
  return { scores: result.scores, durationSec: result.durationSec, finished, steps };
}

describe('Feast Grab mini-game', () => {
  it('exposes valid implemented metadata and card art', () => {
    expect(feastGrabGame.id).toBe('feast-grab');
    expect(feastGrabGame.implemented).toBe(true);
    expect(feastGrabGame.inputMode).toBe('one-button');
    expect(feastGrabGame.seatCount(1)).toBe(4);
    expect(feastGrabGame.seatCount(4)).toBe(4);
    expect(feastGrabGame.defaultDurationSec).toBeGreaterThanOrEqual(40);
    expect(feastGrabGame.defaultDurationSec).toBeLessThanOrEqual(45);
    expect(typeof feastGrabGame.renderCardArt).toBe('function');
  });

  it('is 100% deterministic for identical seed and inputs, finishing cleanly <= 60s', () => {
    const profiles: BotProfile[] = ['expert', 'casual', 'casual', 'clumsy'];
    const runA = simulateBotMatch(20260401, profiles);
    const runB = simulateBotMatch(20260401, profiles);

    expect(runA.finished).toBe(true);
    expect(runA.durationSec).toBeLessThanOrEqual(60);
    expect(runA.scores).toEqual(runB.scores);
    expect(runA.steps).toEqual(runB.steps);
  });

  it('enforces false-start guard while cloche is closed (bonk, cooldown, score clamped >= 0)', () => {
    const rng = createRng(42);
    const config = makeConfig(42, ['casual', 'casual', 'casual', 'casual']);
    let state = feastGrabGame.createInitialState(config, rng) as FeastGrabState;
    expect(state.phase).toBe('anticipation');

    // Seat 0 jumps the gun at score 0 -> clamped at 0, emits bonk, sets 0.9s cooldown
    const res1 = feastGrabGame.step(
      state,
      1 / 60,
      [tapInput(0), createIdleSeatInput(1), createIdleSeatInput(2), createIdleSeatInput(3)],
      rng,
    );
    state = res1.state as FeastGrabState;
    expect(state.seats[0]!.score).toBe(0);
    expect(state.seats[0]!.falseStarts).toBe(1);
    expect(state.seats[0]!.cooldown).toBeCloseTo(FEAST_COOLDOWN_PENALTY_SEC, 2);
    expect(res1.events.some((e) => e.type === 'bonk')).toBe(true);
    expect(res1.events.some((e) => e.type === 'score')).toBe(false);

    // Stale bufferedPress without justPressed should NOT trigger a false start for seat 1
    const res2 = feastGrabGame.step(
      state,
      1 / 60,
      [
        createIdleSeatInput(0),
        { ...createIdleSeatInput(1), bufferedPress: true },
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ],
      rng,
    );
    state = res2.state as FeastGrabState;
    expect(state.seats[1]!.falseStarts).toBe(0);
    expect(state.seats[1]!.cooldown).toBe(0);
  });

  it('awards points for good treats, penalizes traps clamped >= 0, and strictly spawns 4+ zero-alcohol items', () => {
    const allowedKinds = new Set([
      'apple',
      'cheese',
      'fish',
      'honeycake',
      'berryjuice',
      'goldenstar',
      'crab',
      'pepper',
      'fishbone',
      'boot',
    ]);

    const rng = createRng(777);
    const config = makeConfig(777, ['casual', 'casual', 'casual', 'casual'], 42);
    let state = feastGrabGame.createInitialState(config, rng) as FeastGrabState;
    const dt = 1 / 60;

    let grabbedGood = false;
    let grabbedTrapAfterScoring = false;
    let sawFrenzy = false;

    for (let step = 0; step < 60 * 44 && !state.finished; step++) {
      for (const item of state.items) {
        expect(allowedKinds.has(item.kind)).toBe(true);
      }
      if (state.frenzy) sawFrenzy = true;

      const inputs = [
        createIdleSeatInput(0),
        createIdleSeatInput(1),
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];

      if (state.phase === 'reveal' && state.items.length > 0) {
        const isTrap = state.items.some((it) => it.isTrap);
        if (!isTrap && !state.seats[0]!.grabbedThisWave && state.seats[0]!.cooldown <= 0) {
          // Verify stale bufferedPress without justPressed cannot auto-claim in reveal
          inputs[1] = { ...createIdleSeatInput(1), bufferedPress: true };
          inputs[0] = tapInput(0);
        }
        if (
          isTrap &&
          state.seats[0]!.score > 0 &&
          !grabbedTrapAfterScoring &&
          !state.seats[0]!.grabbedThisWave &&
          state.seats[0]!.cooldown <= 0
        ) {
          const scoreBefore = state.seats[0]!.score;
          inputs[0] = tapInput(0);
          const res = feastGrabGame.step(state, dt, inputs, rng);
          state = res.state as FeastGrabState;
          expect(state.seats[0]!.score).toBe(Math.max(0, scoreBefore - 1));
          expect(state.seats[0]!.streak).toBe(0);
          expect(state.seats[0]!.cooldown).toBeCloseTo(FEAST_COOLDOWN_PENALTY_SEC, 2);
          expect(res.events.some((e) => e.type === 'bonk')).toBe(true);
          expect(res.events.some((e) => e.type === 'oops')).toBe(true);
          expect(res.events.some((e) => e.type === 'score')).toBe(false);
          grabbedTrapAfterScoring = true;
          continue;
        }
      }

      const prevScore = state.seats[0]!.score;
      const res = feastGrabGame.step(state, dt, inputs, rng);
      state = res.state as FeastGrabState;
      if (state.seats[0]!.score > prevScore) {
        grabbedGood = true;
      }
    }

    expect(grabbedGood).toBe(true);
    expect(grabbedTrapAfterScoring).toBe(true);
    expect(state.seats[1]!.treatsGrabbed).toBe(0);
    expect(sawFrenzy).toBe(true);
    expect(state.finished).toBe(true);
  });

  it('Monte Carlo bot balance: expert beats clumsy, clumsy still scores, and 4 identical bots are fair', () => {
    const rounds = 60;
    const totals = [0, 0, 0, 0];
    let expertBeatsClumsyCount = 0;

    for (let r = 0; r < rounds; r++) {
      const sim = simulateBotMatch(10000 + r * 37, ['expert', 'casual', 'casual', 'clumsy']);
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
    expect(avgClumsy).toBeGreaterThanOrEqual(4); // Clumsy / 6yo still scores cheerfully!
    expect(expertBeatsClumsyCount / rounds).toBeGreaterThanOrEqual(0.85);

    // 4-seat symmetry test with 4 identical casual bots
    const symRounds = 80;
    const symTotals = [0, 0, 0, 0];
    for (let r = 0; r < symRounds; r++) {
      const sim = simulateBotMatch(50000 + r * 53, ['casual', 'casual', 'casual', 'casual']);
      for (let i = 0; i < 4; i++) {
        symTotals[i]! += sim.scores[i] ?? 0;
      }
    }
    const symMeans = symTotals.map((t) => t / symRounds);
    const overallMean = symMeans.reduce((a, b) => a + b, 0) / 4;
    expect(overallMean).toBeGreaterThan(8);
    for (const m of symMeans) {
      expect(Math.abs(m - overallMean) / overallMean).toBeLessThan(0.18);
    }
  });
});
