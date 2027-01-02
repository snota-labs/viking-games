import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../../art/index.ts';
import { createRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type BotProfile,
  type RoundConfig,
  type RoundResult,
  type SeatConfig,
  type SeatInput,
} from '../types.ts';
import {
  getFloeEdgeRadius,
  shieldBashGame,
  SPIN_SPEED_MAX,
  SPIN_SPEED_MIN,
  TARGET_WINS,
  type ShieldBashState,
} from './index.ts';

const FIXED_DT = 1 / 60;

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
  durationSec = shieldBashGame.defaultDurationSec,
): RoundConfig {
  return {
    seats: makeSeats(profiles),
    seed,
    durationSec,
    arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
    mode: 'quick',
  };
}

function simulateBotMatch(
  seed: number,
  profiles: readonly BotProfile[],
  durationSec = shieldBashGame.defaultDurationSec,
): { result: RoundResult; state: ShieldBashState; steps: number } {
  const rng = createRng(seed);
  const config = makeConfig(seed, profiles, durationSec);
  let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;
  let steps = 0;
  const maxSteps = Math.ceil((durationSec + 15) / FIXED_DT);

  while (steps < maxSteps) {
    const inputs = config.seats.map((seat) =>
      shieldBashGame.computeBotInput(state, seat.seatIndex, seat.botProfile, rng),
    );
    const res = shieldBashGame.step(state, FIXED_DT, inputs, rng);
    state = res.state as ShieldBashState;
    steps += 1;
    if (res.finished) break;
  }

  return {
    result: shieldBashGame.getResults(state),
    state,
    steps,
  };
}

describe('Shield Bash mini-game', () => {
  it('exposes valid implemented metadata', () => {
    expect(shieldBashGame.id).toBe('shield-bash');
    expect(shieldBashGame.implemented).toBe(true);
    expect(shieldBashGame.inputMode).toBe('one-button');
    expect(shieldBashGame.seatCount(1)).toBe(4);
    expect(shieldBashGame.seatCount(4)).toBe(4);
    expect(typeof shieldBashGame.renderCardArt).toBe('function');
  });

  it('is 100% deterministic for identical seeds and finishes cleanly within 60s', () => {
    const runA = simulateBotMatch(4242, ['expert', 'casual', 'casual', 'clumsy']);
    const runB = simulateBotMatch(4242, ['expert', 'casual', 'casual', 'clumsy']);

    expect(runA.result).toEqual(runB.result);
    expect(runA.steps).toBe(runB.steps);
    expect(runA.result.durationSec).toBeLessThanOrEqual(60);
    expect(runA.state.finished).toBe(true);
  });

  it('starts stationary, spins increasingly faster while holding, and launches forward on release', () => {
    const runChargeTest = (holdTicks: number): {
      launchSpeed: number;
      launchAngle: number;
      velocityAngle: number;
      earlySpinSpeed: number;
      lateSpinSpeed: number;
    } => {
      const rng = createRng(101);
      const config = makeConfig(101);
      let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;
      const initialAngle = state.vikings[0]!.aimAngle;

      // Idle ticks after spawn: Viking must remain stationary (no idle auto-spin)
      for (let t = 0; t < 24; t++) {
        const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
        state = shieldBashGame.step(state, FIXED_DT, idle, rng).state as ShieldBashState;
        expect(state.vikings[0]!.aimAngle).toBeCloseTo(initialAngle, 6);
        expect(state.vikings[0]!.spinSpeed).toBe(0);
      }

      let earlySpinSpeed = 0;
      let lateSpinSpeed = 0;
      let prevAngle = state.vikings[0]!.aimAngle;

      // Press and hold seat 0: aim rotates clockwise and spin velocity accelerates
      for (let t = 0; t < holdTicks; t++) {
        const inputs: SeatInput[] = [0, 1, 2, 3].map((i) =>
          i === 0
            ? {
                ...createIdleSeatInput(0),
                pressed: true,
                justPressed: t === 0,
                bufferedPress: t === 0,
                holdSec: t * FIXED_DT,
              }
            : createIdleSeatInput(i),
        );
        state = shieldBashGame.step(state, FIXED_DT, inputs, rng).state as ShieldBashState;
        const v = state.vikings[0]!;
        expect(v.charging).toBe(true);
        expect(v.spinSpeed).toBeGreaterThanOrEqual(SPIN_SPEED_MIN);
        expect(v.spinSpeed).toBeLessThanOrEqual(SPIN_SPEED_MAX + 1e-6);
        // Aim must advance every hold tick
        expect(v.aimAngle).not.toBeCloseTo(prevAngle, 6);
        prevAngle = v.aimAngle;
        if (t === 0) earlySpinSpeed = v.spinSpeed;
        if (t === holdTicks - 1) lateSpinSpeed = v.spinSpeed;
      }

      const angleAtRelease = state.vikings[0]!.aimAngle;

      // Release to launch forward along current facing angle
      const releaseInputs: SeatInput[] = [0, 1, 2, 3].map((i) =>
        i === 0
          ? { ...createIdleSeatInput(0), pressed: false, justReleased: true }
          : createIdleSeatInput(i),
      );
      const after = shieldBashGame.step(state, FIXED_DT, releaseInputs, rng);
      const launched = (after.state as ShieldBashState).vikings[0]!;
      expect(launched.charging).toBe(false);
      expect(launched.spinSpeed).toBe(0);
      expect(after.events.some((e) => e.type === 'whoosh')).toBe(true);

      return {
        launchSpeed: Math.hypot(launched.vx, launched.vy),
        launchAngle: angleAtRelease,
        velocityAngle: Math.atan2(launched.vy, launched.vx),
        earlySpinSpeed,
        lateSpinSpeed,
      };
    };

    const quick = runChargeTest(4);
    const full = runChargeTest(70);
    expect(quick.launchSpeed).toBeGreaterThan(340);
    expect(full.launchSpeed).toBeGreaterThan(quick.launchSpeed + 220);
    expect(full.lateSpinSpeed).toBeGreaterThan(full.earlySpinSpeed + 3.0);
    expect(full.lateSpinSpeed).toBeCloseTo(SPIN_SPEED_MAX, 4);
    // Launch direction matches exact aimAngle at the moment of release
    const angleDiff = Math.abs(
      Math.atan2(
        Math.sin(full.velocityAngle - full.launchAngle),
        Math.cos(full.velocityAngle - full.launchAngle),
      ),
    );
    expect(angleDiff).toBeLessThan(0.01);
  });

  it('shrinks the glacier over time and awards knockoff splash points + resets bouts', () => {
    const rng = createRng(777);
    const config = makeConfig(777);
    let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;
    const startRadius = state.glacierRadius;

    // Position seat 0 behind seat 1 near the right edge; start aimAngle behind 0 so spinning up sweeps onto seat 1
    state.vikings[0]!.x = 500 + startRadius - 95;
    state.vikings[0]!.y = 306;
    state.vikings[0]!.aimAngle = -1.6;
    state.vikings[0]!.cooldown = 0;
    state.vikings[1]!.x = 500 + startRadius - 32;
    state.vikings[1]!.y = 306;
    // Move seats 2 & 3 off the edge quickly so we also verify bout reset
    state.vikings[2]!.alive = false;
    state.vikings[3]!.alive = false;

    let sawSplash = false;
    let sawKnockoffScore = false;
    let sawBoutReset = false;
    let released = false;
    const initialBout = state.boutNumber;

    // Hold to spin clockwise until seat 0 points right at seat 1 (~0 rad), then release!
    for (let t = 0; t < 240; t++) {
      const aimNow = state.vikings[0]!.aimAngle;
      const shouldRelease = !released && t > 10 && Math.abs(aimNow) < 0.14;
      const inputs = [0, 1, 2, 3].map((i) => {
        if (i !== 0) return createIdleSeatInput(i);
        if (t === 0) {
          return { ...createIdleSeatInput(0), pressed: true, justPressed: true };
        }
        if (shouldRelease) {
          released = true;
          return { ...createIdleSeatInput(0), pressed: false, justReleased: true };
        }
        if (!released) {
          return { ...createIdleSeatInput(0), pressed: true, holdSec: t * FIXED_DT };
        }
        return createIdleSeatInput(0);
      });

      const res = shieldBashGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as ShieldBashState;
      if (res.events.some((e) => e.type === 'splash')) sawSplash = true;
      if (res.events.some((e) => e.type === 'score' && e.seatIndex === 0 && e.delta === 1)) {
        sawKnockoffScore = true;
      }
      if (state.boutNumber > initialBout) {
        sawBoutReset = true;
        break;
      }
    }

    expect(sawSplash).toBe(true);
    expect(sawKnockoffScore).toBe(true);
    expect(sawBoutReset).toBe(true);
    expect(state.vikings[0]!.knockoffs).toBeGreaterThanOrEqual(1);
    expect(state.vikings[0]!.boutWins).toBe(1);
    expect(state.vikings[0]!.score).toBe(1);
    expect(state.vikings.every((v) => v.alive)).toBe(true);

    // Verify glacier shrinks during active bout
    const beforeShrink = state.glacierRadius;
    for (let t = 0; t < 120; t++) {
      const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
      state = shieldBashGame.step(state, FIXED_DT, idle, rng).state as ShieldBashState;
    }
    expect(state.glacierRadius).toBeLessThan(beforeShrink - 10);
  });

  it('keeps glacier radius steady during bout-end celebration and never expands when the round finishes', () => {
    const rng = createRng(909);
    const config = makeConfig(909, ['casual', 'casual', 'casual', 'casual'], 20);
    let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;

    // Shrink glacier well below start radius and leave only seat 0 alive
    state.glacierRadius = 172;
    state.elapsedSec = 19.2;
    state.vikings[0]!.x = 500;
    state.vikings[0]!.y = 306;
    const rightEdge1 = getFloeEdgeRadius(0, state.glacierRadius, state.floeProfile, state.floeRotation);
    state.vikings[1]!.x = 500 + rightEdge1 - 1; // crosses rim immediately on next step
    state.vikings[1]!.y = 306;
    state.vikings[2]!.alive = false;
    state.vikings[3]!.alive = false;

    const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
    const boutEndRes = shieldBashGame.step(state, FIXED_DT, idle, rng);
    state = boutEndRes.state as ShieldBashState;
    expect(state.boutResetTimer).toBeGreaterThan(0);
    const radiusAtBoutEnd = state.glacierRadius;
    expect(radiusAtBoutEnd).toBeLessThan(175);

    // Step until the 20s match finishes during the bout celebration window:
    // glacierRadius must NEVER expand outward while celebrating or when finishing!
    for (let t = 0; t < 120; t++) {
      const res = shieldBashGame.step(state, FIXED_DT, idle, rng);
      state = res.state as ShieldBashState;
      expect(state.glacierRadius).toBe(radiusAtBoutEnd);
      if (res.finished) break;
    }
    expect(state.finished).toBe(true);
    expect(state.glacierRadius).toBe(radiusAtBoutEnd);

    // Now test a mid-match bout end with plenty of clock left: radius stays steady during
    // celebration, and only resets cleanly when the next bout actually starts.
    const rng2 = createRng(910);
    let midState = shieldBashGame.createInitialState(makeConfig(910), rng2) as ShieldBashState;
    midState.glacierRadius = 168;
    midState.vikings[0]!.x = 500;
    midState.vikings[0]!.y = 306;
    const rightEdge2 = getFloeEdgeRadius(0, midState.glacierRadius, midState.floeProfile, midState.floeRotation);
    midState.vikings[1]!.x = 500 + rightEdge2 - 1;
    midState.vikings[1]!.y = 306;
    midState.vikings[2]!.alive = false;
    midState.vikings[3]!.alive = false;

    midState = shieldBashGame.step(midState, FIXED_DT, idle, rng2).state as ShieldBashState;
    const midEndRadius = midState.glacierRadius;
    expect(midState.boutResetTimer).toBeGreaterThan(0);

    let resetObserved = false;
    for (let t = 0; t < 180; t++) {
      midState = shieldBashGame.step(midState, FIXED_DT, idle, rng2).state as ShieldBashState;
      if (midState.boutNumber === 1) {
        expect(midState.glacierRadius).toBe(midEndRadius);
      } else {
        expect(midState.glacierRadius).toBe(244);
        expect(midState.vikings.every((v) => v.alive)).toBe(true);
        resetObserved = true;
        break;
      }
    }
    expect(resetObserved).toBe(true);
  });

  it('ends the match immediately once a Viking reaches 3 bout wins (first to 3 wins)', () => {
    const rng = createRng(515);
    const config = makeConfig(515);
    let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;

    // Seat 0 already has 2 wins; set up the 3rd bout win
    state.vikings[0]!.boutWins = TARGET_WINS - 1;
    state.vikings[0]!.score = TARGET_WINS - 1;
    state.vikings[0]!.x = 500;
    state.vikings[0]!.y = 306;
    const edgeR = getFloeEdgeRadius(0, state.glacierRadius, state.floeProfile, state.floeRotation);
    state.vikings[1]!.x = 500 + edgeR - 1;
    state.vikings[1]!.y = 306;
    state.vikings[2]!.alive = false;
    state.vikings[3]!.alive = false;

    const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
    let finishSeen = false;
    for (let t = 0; t < 120; t++) {
      const res = shieldBashGame.step(state, FIXED_DT, idle, rng);
      state = res.state as ShieldBashState;
      if (res.finished) {
        finishSeen = true;
        break;
      }
    }

    expect(finishSeen).toBe(true);
    expect(state.finished).toBe(true);
    expect(state.matchWinnerSeat).toBe(0);
    expect(state.vikings[0]!.boutWins).toBe(TARGET_WINS);
    const hud = shieldBashGame.getHudState(state);
    expect(hud.targetScore).toBe(TARGET_WINS);
    expect(hud.frenzy).toBe(false);
    expect(hud.scores[0]).toBe(TARGET_WINS);
    const result = shieldBashGame.getResults(state);
    expect(result.winnerSeatIndices).toEqual([0]);
    expect(result.durationSec).toBeLessThan(5);
  });

  it('splashes Vikings cleanly at the visual faceted glacier rim and prevents parking on the outer bevel', () => {
    const rng = createRng(321);
    const config = makeConfig(321);
    let state = shieldBashGame.createInitialState(config, rng) as ShieldBashState;

    // Verify organic faceted floe profile is deterministic, non-circular, and balanced
    expect(state.floeProfile.length).toBe(12);
    const minMult = Math.min(...state.floeProfile);
    const maxMult = Math.max(...state.floeProfile);
    expect(maxMult - minMult).toBeGreaterThan(0.02);
    expect(minMult).toBeGreaterThan(0.92);
    expect(maxMult).toBeLessThan(1.12);

    const rightEdgeR = getFloeEdgeRadius(0, state.glacierRadius, state.floeProfile, state.floeRotation);
    const bottomEdgeR = getFloeEdgeRadius(
      Math.PI / 2,
      state.glacierRadius,
      state.floeProfile,
      state.floeRotation,
    );

    // Place seat 0 right at the local faceted rim (dist == rightEdgeR - 2) -> immediate splash
    state.vikings[0]!.x = 500 + rightEdgeR - 2;
    state.vikings[0]!.y = 306;
    // Place seat 1 stationary on the outer bevel lip (dist == bottomEdgeR - 6) -> slips off smoothly
    state.vikings[1]!.x = 500;
    state.vikings[1]!.y = 306 + bottomEdgeR - 6;
    state.vikings[1]!.vx = 0;
    state.vikings[1]!.vy = 0;

    const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
    const firstTick = shieldBashGame.step(state, FIXED_DT, idle, rng);
    state = firstTick.state as ShieldBashState;
    expect(state.vikings[0]!.alive).toBe(false);
    expect(firstTick.events.some((e) => e.type === 'splash')).toBe(true);

    // Seat 1 on the outer icy bevel should slide off within 0.6s instead of hovering half-off
    for (let t = 0; t < 36; t++) {
      state = shieldBashGame.step(state, FIXED_DT, idle, rng).state as ShieldBashState;
      if (!state.vikings[1]!.alive) break;
    }
    expect(state.vikings[1]!.alive).toBe(false);
  });

  it(
    'Monte Carlo skill hierarchy: expert beats casual & clumsy, clumsy still scores',
    () => {
      let expertScoreSum = 0;
      let casualScoreSum = 0;
      let clumsyScoreSum = 0;
      let expertWins = 0;
      let clumsyNonZeroMatches = 0;
      let reachedTargetWins = 0;
      const skillTrials = 40;

      for (let i = 0; i < skillTrials; i++) {
        // Rotate seat positions so skill comparison is seat-invariant
        const shift = i % 4;
        const baseProfiles: BotProfile[] = ['expert', 'casual', 'casual', 'clumsy'];
        const profiles = baseProfiles.map((_, idx) => baseProfiles[(idx + shift) % 4]!);
        const expertSeat = profiles.indexOf('expert');
        const clumsySeat = profiles.indexOf('clumsy');

        const { result } = simulateBotMatch(1000 + i * 17, profiles);
        expertScoreSum += result.scores[expertSeat] ?? 0;
        clumsyScoreSum += result.scores[clumsySeat] ?? 0;
        for (let s = 0; s < 4; s++) {
          if (profiles[s] === 'casual') casualScoreSum += (result.scores[s] ?? 0) / 2;
        }
        if (result.winnerSeatIndices.includes(expertSeat)) expertWins += 1;
        if ((result.scores[clumsySeat] ?? 0) > 0) clumsyNonZeroMatches += 1;
        if (Math.max(...result.scores) >= TARGET_WINS) reachedTargetWins += 1;
      }

      const avgExpert = expertScoreSum / skillTrials;
      const avgCasual = casualScoreSum / skillTrials;
      const avgClumsy = clumsyScoreSum / skillTrials;

      expect(avgExpert).toBeGreaterThan(avgCasual);
      expect(avgCasual).toBeGreaterThan(avgClumsy);
      expect(expertWins / skillTrials).toBeGreaterThan(0.4);
      // Even against 1 expert + 2 casuals, a clumsy 6yo bot still steals bouts in first-to-3 matches!
      expect(clumsyNonZeroMatches / skillTrials).toBeGreaterThanOrEqual(0.15);
      // Most active matches finish decisively by someone hitting 3 wins before the 60s safety clock
      expect(reachedTargetWins / skillTrials).toBeGreaterThan(0.7);
    },
    15_000,
  );

  it(
    'Monte Carlo 4-seat symmetry across identical bots',
    () => {
      const seatWins = [0, 0, 0, 0];
      const seatTotals = [0, 0, 0, 0];
      const symTrials = 48;
      for (let i = 0; i < symTrials; i++) {
        const { result } = simulateBotMatch(5000 + i * 31, [
          'casual',
          'casual',
          'casual',
          'casual',
        ]);
        for (let s = 0; s < 4; s++) {
          seatTotals[s]! += result.scores[s] ?? 0;
          if (result.winnerSeatIndices.includes(s)) {
            seatWins[s]! += 1 / result.winnerSeatIndices.length;
          }
        }
      }

      const meanTotal = seatTotals.reduce((a, b) => a + b, 0) / 4;
      for (let s = 0; s < 4; s++) {
        expect(seatTotals[s]!).toBeGreaterThan(meanTotal * 0.72);
        expect(seatTotals[s]!).toBeLessThan(meanTotal * 1.28);
        expect(seatWins[s]! / symTrials).toBeGreaterThan(0.1);
        expect(seatWins[s]! / symTrials).toBeLessThan(0.42);
      }
    },
    15_000,
  );
});
