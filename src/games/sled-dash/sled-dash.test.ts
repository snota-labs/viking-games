import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../../art/palette.ts';
import { FIXED_DT } from '../../engine/loop.ts';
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
import { getTrackRowForSeat, sledDashGame } from './index.ts';
import {
  getTrackSurfaceY,
  SLED_DURATION_SEC,
  SLED_MAX_ALTITUDE,
  type SledDashState,
} from './types.ts';

function makeSeats(profiles: readonly BotProfile[]): SeatConfig[] {
  return profiles.map((botProfile, seatIndex) => {
    const spec = getVikingSpec(seatIndex);
    return {
      seatIndex,
      isBot: true,
      botProfile,
      name: spec.name,
      color: spec.color,
      textOnColor: spec.textOnColor,
      emblemSymbol: spec.emblemSymbol,
    };
  });
}

function makeConfig(
  seed: number,
  profiles: readonly BotProfile[] = ['casual', 'casual', 'casual', 'casual'],
  mode: 'quick' | 'cup' = 'cup',
  durationSec = SLED_DURATION_SEC,
): RoundConfig {
  return {
    seats: makeSeats(profiles),
    seed,
    durationSec,
    arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
    mode,
  };
}

function simulateBotMatch(
  seed: number,
  profiles: readonly BotProfile[],
  mode: 'quick' | 'cup' = 'cup',
) {
  const rng = createRng(seed);
  let state = sledDashGame.createInitialState(makeConfig(seed, profiles, mode), rng);
  let finished = false;
  let sawFrenzy = false;
  let sawFinishHorn = false;
  let ticks = 0;

  while (!finished && ticks < 4500) {
    const inputs: SeatInput[] = profiles.map((p, idx) =>
      sledDashGame.computeBotInput(state, idx, p, rng),
    );
    const res = sledDashGame.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
    for (const ev of res.events) {
      if (ev.type === 'frenzy_start') sawFrenzy = true;
      if (ev.type === 'horn' && ev.kind === 'finish') sawFinishHorn = true;
    }
    ticks += 1;
  }

  return {
    finished,
    sawFrenzy,
    sawFinishHorn,
    result: sledDashGame.getResults(state),
    state: state as SledDashState,
  };
}

describe('Sled Dash mini-game', () => {
  it('uses 1 heroic solo seat in 1P Quick Play and 4 seats in Cup / multiplayer', () => {
    expect(sledDashGame.seatCount(1, 'quick')).toBe(1);
    expect(sledDashGame.seatCount(1, 'cup')).toBe(4);
    expect(sledDashGame.seatCount(1)).toBe(4);
    expect(sledDashGame.seatCount(2, 'quick')).toBe(4);
    expect(sledDashGame.seatCount(4, 'quick')).toBe(4);
    expect(sledDashGame.scoreBalanceVersion).toBe(2);
  });

  it('tilts tracks diagonally downhill from left to right in both solo and party modes', () => {
    expect(getTrackSurfaceY(0, 800, false)).toBeGreaterThan(getTrackSurfaceY(0, 200, false) + 80);
    expect(getTrackSurfaceY(3, 800, false)).toBeGreaterThan(getTrackSurfaceY(3, 200, false) + 80);
    expect(getTrackSurfaceY(0, 800, true)).toBeGreaterThan(getTrackSurfaceY(0, 200, true) + 100);
  });

  it('is 100% deterministic for the same seed and bot lineup', () => {
    const profiles: BotProfile[] = ['expert', 'casual', 'clumsy', 'casual'];
    const a = simulateBotMatch(9042, profiles);
    const b = simulateBotMatch(9042, profiles);

    expect(a.finished).toBe(true);
    expect(a.sawFrenzy).toBe(true);
    expect(a.sawFinishHorn).toBe(true);
    expect(a.result.scores).toEqual(b.result.scores);
    expect(a.result.rankings).toEqual(b.result.rankings);
    expect(a.result.durationSec).toBeCloseTo(SLED_DURATION_SEC, 1);
  });

  it('awards score strictly from Golden Cloudberries (+1 normal, +2 Frenzy) with zero phantom obstacle points', () => {
    const rng = createRng(707);
    let state = sledDashGame.createInitialState(makeConfig(707, ['expert']), rng) as SledDashState;
    let totalScoreDeltaFromEvents = 0;

    for (let t = 0; t < 2100; t++) {
      const inp = sledDashGame.computeBotInput(state, 0, 'expert', rng);
      const res = sledDashGame.step(state, FIXED_DT, [inp], rng);
      state = res.state as SledDashState;
      for (const ev of res.events) {
        if (ev.type === 'score') {
          expect(ev.delta).toBe(state.frenzy ? 2 : 1);
          totalScoreDeltaFromEvents += ev.delta;
        }
      }
      if (res.finished) break;
    }

    const racer = state.racers[0]!;
    expect(racer.score).toBe(totalScoreDeltaFromEvents);
    expect(racer.collectedBerries.size).toBeGreaterThan(0);
    // Every normal berry is +1, Frenzy berries are +2, so total score lies in [berries, 2*berries]
    expect(racer.score).toBeGreaterThanOrEqual(racer.collectedBerries.size);
    expect(racer.score).toBeLessThanOrEqual(racer.collectedBerries.size * 2);
  });

  it('produces distinct variable jump heights for short taps vs full holds within lane ceiling', () => {
    const rng = createRng(101);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']);
    let state = sledDashGame.createInitialState(makeConfig(101), rng) as SledDashState;

    let shortPeak = 0;
    let holdPeak = 0;

    // Seat 0: short 3-tick tap (~50ms); Seat 1: full 22-tick hold (~367ms)
    for (let t = 0; t < 48; t++) {
      const inputs: SeatInput[] = seats.map((s) => {
        if (s.seatIndex === 0) {
          const pressed = t >= 1 && t <= 3;
          return {
            ...createIdleSeatInput(0),
            pressed,
            justPressed: t === 1,
            justReleased: t === 4,
            bufferedPress: t === 1,
            holdSec: pressed ? (t - 1) * FIXED_DT : 0,
          };
        }
        if (s.seatIndex === 1) {
          const pressed = t >= 1 && t <= 22;
          return {
            ...createIdleSeatInput(1),
            pressed,
            justPressed: t === 1,
            justReleased: t === 23,
            bufferedPress: t === 1,
            holdSec: pressed ? (t - 1) * FIXED_DT : 0,
          };
        }
        return createIdleSeatInput(s.seatIndex);
      });

      const res = sledDashGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SledDashState;
      shortPeak = Math.max(shortPeak, state.racers[0]!.z);
      holdPeak = Math.max(holdPeak, state.racers[1]!.z);
    }

    expect(shortPeak).toBeGreaterThanOrEqual(32);
    expect(shortPeak).toBeLessThanOrEqual(54);
    expect(holdPeak).toBeGreaterThanOrEqual(60);
    expect(holdPeak).toBeLessThanOrEqual(SLED_MAX_ALTITUDE);
    expect(holdPeak - shortPeak).toBeGreaterThanOrEqual(15);
  });

  it('launches trick flips through the 4-berry sky arc while passive ramp rides still launch safely', () => {
    const rng = createRng(5150);
    let state = sledDashGame.createInitialState(makeConfig(5150), rng) as SledDashState;

    const firstRamp = state.obstacles.find((o) => o.kind === 'ramp');
    expect(firstRamp).toBeDefined();
    const rampX = firstRamp!.worldX;

    // Position Seat 0 (trick jump + hold) and Seat 1 (passive auto-launch) just before the ramp
    state.racers[0]!.distance = rampX - 24;
    state.racers[1]!.distance = rampX - 24;

    let seat0SawFlip = false;
    let seat1Launched = false;

    for (let t = 0; t < 60; t++) {
      const inputs: SeatInput[] = [
        {
          ...createIdleSeatInput(0),
          pressed: t >= 1 && t <= 24,
          justPressed: t === 1,
          bufferedPress: t === 1,
        },
        createIdleSeatInput(1),
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];
      const res = sledDashGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SledDashState;
      if (state.racers[0]!.flipTimer > 0) seat0SawFlip = true;
      if (state.racers[1]!.z > 24) seat1Launched = true;
    }

    expect(seat0SawFlip).toBe(true);
    expect(seat1Launched).toBe(true);
    expect(state.racers[0]!.score).toBeGreaterThanOrEqual(3);
    expect(state.racers[0]!.score).toBeGreaterThan(state.racers[1]!.score);
  });

  it('catches normal human early ramp jump-holds and quick 60ms ramp taps without double-whoosh', () => {
    const rng = createRng(5150);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s, idx) =>
      idx <= 1 ? { ...s, isBot: false } : s,
    );
    let state = sledDashGame.createInitialState(
      {
        seats,
        seed: 5150,
        durationSec: SLED_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'cup',
      },
      rng,
    ) as SledDashState;

    const firstRamp = state.obstacles.find((o) => o.kind === 'ramp');
    expect(firstRamp).toBeDefined();
    const rampX = firstRamp!.worldX;

    // Seat 0: presses & holds ~65px BEFORE ramp (normal human reaction timing)
    state.racers[0]!.distance = rampX - 65;
    // Seat 1: quick 4-tick (~67ms) tap right as runners hit the ramp toe
    state.racers[1]!.distance = rampX - 30;

    let seat0Flip = false;
    let seat1Flip = false;
    let seat0PeakZ = 0;
    let totalWhooshes = 0;

    for (let t = 0; t < 65; t++) {
      const inputs: SeatInput[] = [
        {
          ...createIdleSeatInput(0),
          pressed: t >= 1 && t <= 30,
          justPressed: t === 1,
          justReleased: t === 31,
          bufferedPress: t >= 1 && t <= 7,
        },
        {
          ...createIdleSeatInput(1),
          pressed: t >= 1 && t <= 4,
          justPressed: t === 1,
          justReleased: t === 5,
          bufferedPress: t >= 1 && t <= 7,
        },
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];
      const res = sledDashGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SledDashState;
      if (state.racers[0]!.flipTimer > 0) seat0Flip = true;
      if (state.racers[1]!.flipTimer > 0) seat1Flip = true;
      seat0PeakZ = Math.max(seat0PeakZ, state.racers[0]!.z);
      for (const ev of res.events) {
        if (ev.type === 'whoosh') totalWhooshes += 1;
      }
    }

    expect(seat0Flip).toBe(true);
    expect(seat1Flip).toBe(true);
    // Smooth parabolic ramp crest strictly below hard SLED_MAX_ALTITUDE ceiling (no ceiling slam!)
    expect(seat0PeakZ).toBeLessThan(SLED_MAX_ALTITUDE);
    // At most 1 whoosh per human seat launch (zero double-whoosh!)
    expect(totalWhooshes).toBeLessThanOrEqual(2);
    expect(state.racers[0]!.score).toBeGreaterThanOrEqual(3);
    expect(state.racers[1]!.score).toBeGreaterThanOrEqual(2);
  });

  it('handles sheep & crevasse bumps gently without subtracting points or double-stumbling', () => {
    const rng = createRng(333);
    let state = sledDashGame.createInitialState(
      makeConfig(333, ['casual'], 'quick'),
      rng,
    ) as SledDashState;
    const firstSheep = state.obstacles.find((o) => o.kind === 'sheep');
    expect(firstSheep).toBeDefined();

    state.racers[0]!.score = 10;
    state.racers[0]!.streak = 4;
    state.racers[0]!.distance = firstSheep!.worldX - 24;

    let snowCount = 0;
    for (let t = 0; t < 30; t++) {
      const res = sledDashGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
      state = res.state as SledDashState;
      for (const ev of res.events) {
        if (ev.type === 'snow') snowCount += 1;
      }
    }

    expect(state.racers[0]!.score).toBeGreaterThanOrEqual(10);
    expect(state.racers[0]!.streak).toBe(0);
    expect(state.racers[0]!.resolvedObstacles.has(firstSheep!.id)).toBe(true);
    expect(snowCount).toBe(1);

    // Crevasse recessed-trench fidelity: late tap 8px BEFORE painted lip must jump cleanly without stumbling
    const firstCrevasse = state.obstacles.find((o) => o.kind === 'crevasse');
    expect(firstCrevasse).toBeDefined();
    state.racers[0]!.stumbleTimer = 0;
    state.racers[0]!.graceTimer = 0;
    state.racers[0]!.z = 0;
    state.racers[0]!.vz = 0;
    state.racers[0]!.distance = firstCrevasse!.worldX - firstCrevasse!.halfWidth - 8;
    const jumpRes = sledDashGame.step(
      state,
      FIXED_DT,
      [{ ...createIdleSeatInput(0), pressed: true, justPressed: true, bufferedPress: true }],
      rng,
    );
    state = jumpRes.state as SledDashState;
    expect(state.racers[0]!.stumbleTimer).toBe(0);
    expect(state.racers[0]!.vz).toBeGreaterThan(300);
  });

  it('escalates downhill speed progressively in 1P Solo Quick Play and separates skill cleanly', () => {
    const rng = createRng(9901);
    let state = sledDashGame.createInitialState(
      makeConfig(9901, ['expert'], 'quick'),
      rng,
    ) as SledDashState;
    expect(state.isSolo).toBe(true);
    expect(state.obstacles.some((o) => o.kind === 'crevasse')).toBe(true);
    expect(state.obstacles.some((o) => o.kind === 'pine')).toBe(true);

    let earlySpeedSum = 0;
    let earlySamples = 0;
    let lateSpeedSum = 0;
    let lateSamples = 0;

    for (let t = 0; t < 3200; t++) {
      const inp = sledDashGame.computeBotInput(state, 0, 'expert', rng);
      const res = sledDashGame.step(state, FIXED_DT, [inp], rng);
      state = res.state as SledDashState;
      if (state.elapsedSec >= 3 && state.elapsedSec <= 8) {
        earlySpeedSum += state.racers[0]!.speed;
        earlySamples += 1;
      } else if (state.elapsedSec >= 32 && state.elapsedSec <= 38) {
        lateSpeedSum += state.racers[0]!.speed;
        lateSamples += 1;
      }
      if (res.finished) break;
    }

    expect(lateSpeedSum / lateSamples).toBeGreaterThan(earlySpeedSum / earlySamples + 45);

    // Skill hierarchy across solo runs
    let expertSum = 0;
    let casualSum = 0;
    let clumsySum = 0;
    for (let i = 0; i < 14; i++) {
      const seed = 6100 + i * 23;
      expertSum += simulateBotMatch(seed, ['expert'], 'quick').result.scores[0] ?? 0;
      casualSum += simulateBotMatch(seed, ['casual'], 'quick').result.scores[0] ?? 0;
      clumsySum += simulateBotMatch(seed, ['clumsy'], 'quick').result.scores[0] ?? 0;
    }
    expect(clumsySum / 14).toBeGreaterThanOrEqual(14);
    expect(casualSum / 14).toBeGreaterThan((clumsySum / 14) * 1.15);
    expect(expertSum / 14).toBeGreaterThan((casualSum / 14) * 1.15);
  });

  it('maps human seats to control-adjacent track rows across 1P-4P', () => {
    // 1P / 2P: P1 on bottom track (3), P2 on top track (0)
    expect(getTrackRowForSeat(0, 1)).toBe(3);
    expect(getTrackRowForSeat(1, 2)).toBe(0);
    expect(getTrackRowForSeat(0, 2)).toBe(3);
    // 3P / 4P: P1 & P2 on bottom rows (3, 2), P3 & P4 on top rows (0, 1)
    expect(getTrackRowForSeat(0, 4)).toBe(3);
    expect(getTrackRowForSeat(1, 4)).toBe(2);
    expect(getTrackRowForSeat(2, 4)).toBe(0);
    expect(getTrackRowForSeat(3, 4)).toBe(1);
  });

  it('Monte Carlo 4-seat party balance: expert > casual > clumsy, clumsy scores warmly, and 4 identical seats are fair', () => {
    const trials = 24;
    let expertSum = 0;
    let casualSum = 0;
    let clumsySum = 0;

    for (let i = 0; i < trials; i++) {
      const sim = simulateBotMatch(7000 + i * 29, ['expert', 'casual', 'clumsy', 'casual'], 'cup');
      expect(sim.finished).toBe(true);
      expertSum += sim.result.scores[0] ?? 0;
      casualSum += ((sim.result.scores[1] ?? 0) + (sim.result.scores[3] ?? 0)) / 2;
      clumsySum += sim.result.scores[2] ?? 0;
    }

    const avgExpert = expertSum / trials;
    const avgCasual = casualSum / trials;
    const avgClumsy = clumsySum / trials;

    expect(avgClumsy).toBeGreaterThanOrEqual(15);
    expect(avgCasual).toBeGreaterThan(avgClumsy * 1.15);
    expect(avgExpert).toBeGreaterThan(avgCasual * 1.15);

    // 4-seat symmetry check
    const seatSums = [0, 0, 0, 0];
    for (let i = 0; i < 20; i++) {
      const sim = simulateBotMatch(8500 + i * 41, ['casual', 'casual', 'casual', 'casual'], 'cup');
      for (let s = 0; s < 4; s++) {
        seatSums[s]! += sim.result.scores[s] ?? 0;
      }
    }
    const means = seatSums.map((sum) => sum / 20);
    const minMean = Math.min(...means);
    const maxMean = Math.max(...means);
    expect(maxMean - minMean).toBeLessThan(minMean * 0.2);
  }, 15_000);
});
