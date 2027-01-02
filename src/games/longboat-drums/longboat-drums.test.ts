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
  WORLD_FINISH_X,
  boatWorldX,
  computeDrumHudLayout,
  computeOarPose,
  computeRenderCamera,
  expectedHandForBeat,
  laneYForSeat,
  longboatDrumsGame,
  type LongboatDrumsState,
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
  durationSec = longboatDrumsGame.defaultDurationSec,
): RoundConfig {
  return {
    seats: makeSeats(profiles),
    seed,
    durationSec,
    arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
    mode: 'quick',
  };
}

function simulateBotRace(
  seed: number,
  profiles: readonly BotProfile[],
  durationSec = longboatDrumsGame.defaultDurationSec,
): { result: RoundResult; state: LongboatDrumsState; steps: number } {
  const rng = createRng(seed);
  const config = makeConfig(seed, profiles, durationSec);
  let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;
  let steps = 0;
  const maxSteps = Math.ceil((durationSec + 10) / FIXED_DT);

  while (steps < maxSteps) {
    const inputs = config.seats.map((seat) =>
      longboatDrumsGame.computeBotInput(state, seat.seatIndex, seat.botProfile, rng),
    );
    const res = longboatDrumsGame.step(state, FIXED_DT, inputs, rng);
    state = res.state as LongboatDrumsState;
    steps += 1;
    if (res.finished) break;
  }

  return {
    result: longboatDrumsGame.getResults(state),
    state,
    steps,
  };
}

describe('Longboat Drums mini-game', () => {
  it('exposes valid implemented metadata', () => {
    expect(longboatDrumsGame.id).toBe('longboat-drums');
    expect(longboatDrumsGame.implemented).toBe(true);
    expect(longboatDrumsGame.inputMode).toBe('one-button');
    expect(longboatDrumsGame.seatCount(1)).toBe(4);
    expect(longboatDrumsGame.seatCount(4)).toBe(4);
    expect(typeof longboatDrumsGame.renderCardArt).toBe('function');
  });

  it('is 100% deterministic for identical seeds and finishes cleanly within 60s', () => {
    const runA = simulateBotRace(9090, ['expert', 'casual', 'casual', 'clumsy']);
    const runB = simulateBotRace(9090, ['expert', 'casual', 'casual', 'clumsy']);

    expect(runA.result).toEqual(runB.result);
    expect(runA.steps).toBe(runB.steps);
    expect(runA.result.durationSec).toBeLessThanOrEqual(60);
    expect(runA.state.finished).toBe(true);
  });

  it('maps press = left drumstick and release = right drumstick with speedup on rhythm and slowdown on mistime', () => {
    const rng = createRng(202);
    const config = makeConfig(202);
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;

    expect(expectedHandForBeat(1)).toBe('left');
    expect(expectedHandForBeat(2)).toBe('right');

    // Seat 0: executes clean alternating PRESS on odd beats, RELEASE on even beats
    // Seat 1: mistimes off-beat presses repeatedly
    // Seat 2: idle
    let seat0Pressed = false;
    let sawRightPerfect = false;
    let sawLeftPerfect = false;
    let sawMistimeSplash = false;

    for (let t = 0; t < 240; t++) {
      const b0 = state.boats[0]!;
      const nextK = Math.max(1, b0.lastHitBeatIndex + 1);
      const timeToNext = (nextK - b0.beatCursor) * b0.beatIntervalSec;

      let inp0: SeatInput = { ...createIdleSeatInput(0), pressed: seat0Pressed };
      if (!seat0Pressed && nextK % 2 === 1 && Math.abs(timeToNext) <= 0.025) {
        seat0Pressed = true;
        inp0 = { ...createIdleSeatInput(0), pressed: true, justPressed: true };
      } else if (seat0Pressed && nextK % 2 === 0 && Math.abs(timeToNext) <= 0.025) {
        seat0Pressed = false;
        inp0 = { ...createIdleSeatInput(0), pressed: false, justReleased: true };
      }

      // Seat 1 deliberately presses halfway between beats (wrong timing!)
      const b1 = state.boats[1]!;
      const frac1 = b1.beatCursor - Math.floor(b1.beatCursor);
      const inp1: SeatInput =
        t > 10 && Math.abs(frac1 - 0.5) < 0.025 && !b1.pressed
          ? { ...createIdleSeatInput(1), pressed: true, justPressed: true }
          : createIdleSeatInput(1);

      const inputs: SeatInput[] = [
        inp0,
        inp1,
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];

      const res = longboatDrumsGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as LongboatDrumsState;

      for (const ev of res.events) {
        if (ev.type === 'drum' && ev.seatIndex === 0 && ev.hand === 'right' && ev.quality === 'perfect') {
          sawRightPerfect = true;
        }
        if (ev.type === 'drum' && ev.seatIndex === 0 && ev.hand === 'left' && ev.quality === 'perfect') {
          sawLeftPerfect = true;
        }
        if (ev.type === 'splash' && state.boats[1]!.wobbleTimer > 0) {
          sawMistimeSplash = true;
        }
      }
    }

    const b0 = state.boats[0]!;
    const b1 = state.boats[1]!;
    expect(sawRightPerfect).toBe(true);
    expect(sawLeftPerfect).toBe(true);
    expect(sawMistimeSplash).toBe(true);
    expect(b0.rightHits).toBeGreaterThanOrEqual(3);
    expect(b0.leftHits).toBeGreaterThanOrEqual(3);
    expect(b0.speed).toBeGreaterThan(b1.speed + 10);
    expect(b0.distance).toBeGreaterThan(b1.distance + 40);
    // Mistiming never stalls speed at zero!
    expect(b1.speed).toBeGreaterThan(0);
    expect(b1.distance).toBeGreaterThan(20);
  });

  it('handles sub-tick taps (justPressed && justReleased in same tick) without double-penalizing', () => {
    const rng = createRng(303);
    const config = makeConfig(303);
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;

    // Advance until right on beat 1 (LEFT beat)
    for (let t = 0; t < 60; t++) {
      const b0 = state.boats[0]!;
      const distToBeat1 = Math.abs(1 - b0.beatCursor) * b0.beatIntervalSec;
      const inputs: SeatInput[] = [0, 1, 2, 3].map((i) =>
        i === 0 && distToBeat1 <= 0.025
          ? {
              ...createIdleSeatInput(0),
              pressed: false,
              justPressed: true,
              justReleased: true,
            }
          : createIdleSeatInput(i),
      );
      const res = longboatDrumsGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as LongboatDrumsState;
      if (state.boats[0]!.lastHitBeatIndex >= 1) break;
    }

    expect(state.boats[0]!.leftHits).toBe(1);
    expect(state.boats[0]!.misses).toBe(0);
    expect(state.boats[0]!.streak).toBe(1);
  });

  it('treats real multi-frame touchscreen quick-taps (~83ms hold) as neutral lift without penalizing', () => {
    const rng = createRng(304);
    const config = makeConfig(304);
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;

    let pressedAtTick = -1;
    for (let t = 0; t < 80; t++) {
      const b0 = state.boats[0]!;
      const distToBeat1 = Math.abs(1 - b0.beatCursor) * b0.beatIntervalSec;
      let inp0 = createIdleSeatInput(0);

      if (pressedAtTick === -1 && distToBeat1 <= 0.025) {
        pressedAtTick = t;
        inp0 = { ...inp0, pressed: true, justPressed: true };
      } else if (pressedAtTick !== -1 && t - pressedAtTick < 5) {
        inp0 = { ...inp0, pressed: true, holdSec: (t - pressedAtTick) * FIXED_DT };
      } else if (pressedAtTick !== -1 && t - pressedAtTick === 5) {
        // Release 5 ticks (~83ms) later: must NOT trigger a premature right-hand miss!
        inp0 = { ...inp0, pressed: false, justReleased: true };
      }

      const inputs: SeatInput[] = [
        inp0,
        createIdleSeatInput(1),
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];
      state = longboatDrumsGame.step(state, FIXED_DT, inputs, rng).state as LongboatDrumsState;
      if (pressedAtTick !== -1 && t - pressedAtTick >= 6) break;
    }

    expect(pressedAtTick).toBeGreaterThanOrEqual(0);
    expect(state.boats[0]!.leftHits).toBe(1);
    expect(state.boats[0]!.rightHits).toBe(0);
    expect(state.boats[0]!.misses).toBe(0);
    expect(state.boats[0]!.streak).toBe(1);
    expect(state.boats[0]!.wobbleTimer).toBe(0);
  });

  it('forgiving floor: tapping rhythmically on even beats scores Good hits without penalties', () => {
    const rng = createRng(305);
    const config = makeConfig(305);
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;

    // Seat 0 taps cleanly on beat 1 (odd) and taps again cleanly on beat 2 (even) with 4-tick (~67ms) quick lifts
    let holdRemaining = 0;
    for (let t = 0; t < 120; t++) {
      const b0 = state.boats[0]!;
      const nextK = Math.max(1, b0.lastHitBeatIndex + 1);
      const distSec = Math.abs(nextK - b0.beatCursor) * b0.beatIntervalSec;
      let inp0 = createIdleSeatInput(0);

      if (holdRemaining === 0 && nextK <= 2 && distSec <= 0.025) {
        holdRemaining = 4;
        inp0 = { ...inp0, pressed: true, justPressed: true };
      } else if (holdRemaining > 1) {
        holdRemaining -= 1;
        inp0 = { ...inp0, pressed: true, holdSec: (5 - holdRemaining) * FIXED_DT };
      } else if (holdRemaining === 1) {
        holdRemaining = 0;
        inp0 = { ...inp0, pressed: false, justReleased: true };
      }

      const res = longboatDrumsGame.step(
        state,
        FIXED_DT,
        [inp0, createIdleSeatInput(1), createIdleSeatInput(2), createIdleSeatInput(3)],
        rng,
      );
      state = res.state as LongboatDrumsState;
      if (state.boats[0]!.lastHitBeatIndex >= 2 && holdRemaining === 0) break;
    }

    expect(state.boats[0]!.rightHits).toBe(1);
    expect(state.boats[0]!.leftHits).toBe(1);
    expect(state.boats[0]!.misses).toBe(0);
    expect(state.boats[0]!.streak).toBe(2);
  });

  it('tracks the player boat with smooth camera pan, auto zoom-out on pack spread, and deterministic passing icebergs', () => {
    const rng = createRng(555);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s, idx) => ({
      ...s,
      isBot: idx !== 0,
    }));
    const config: RoundConfig = {
      seats,
      seed: 555,
      durationSec: 42,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    };
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;
    expect(state.icebergs.length).toBeGreaterThanOrEqual(20);
    const initialCamX = state.camX;
    const initialSpan = state.camSpan;

    // Advance seat 0 and spread rivals ahead & behind within frame range -> camera follows & auto zooms out
    state.boats[0]!.distance = 320;
    state.boats[1]!.distance = 485;
    state.boats[2]!.distance = 185;
    const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
    for (let t = 0; t < 45; t++) {
      state = longboatDrumsGame.step(state, FIXED_DT, idle, rng).state as LongboatDrumsState;
    }

    expect(state.camX).toBeGreaterThan(initialCamX + 350);
    expect(state.camSpan).toBeGreaterThan(initialSpan + 90);
  });

  it('glides renderZoom continuously across rival-range and finish-line approach without sudden snaps', () => {
    const rng = createRng(556);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s, idx) => ({
      ...s,
      isBot: idx !== 0,
    }));
    const config: RoundConfig = {
      seats,
      seed: 556,
      durationSec: 42,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    };
    let state = longboatDrumsGame.createInitialState(config, rng) as LongboatDrumsState;
    let prevZoom = computeRenderCamera(state, true).renderZoom;
    let maxZoomStep = 0;

    for (let t = 0; t < 1800; t++) {
      const inputs = config.seats.map((seat, idx) =>
        longboatDrumsGame.computeBotInput(state, seat.seatIndex, idx === 0 ? 'expert' : seat.botProfile, rng),
      );
      const res = longboatDrumsGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as LongboatDrumsState;
      const zoom = computeRenderCamera(state, true).renderZoom;
      maxZoomStep = Math.max(maxZoomStep, Math.abs(zoom - prevZoom));
      prevZoom = zoom;
      if (res.finished) break;
    }

    // Per-60Hz-frame zoom delta stays silky smooth (< 0.025 per tick) across the whole race
    expect(maxZoomStep).toBeLessThan(0.025);
  });

  it('never clips the finish line or leading/trailing human boats when one player pulls far ahead (1P–4P, portrait & landscape)', () => {
    const rng = createRng(666);
    const makeHumanState = (humanCount: number, distances: readonly [number, number, number, number]): LongboatDrumsState => {
      const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s, idx) => ({
        ...s,
        isBot: idx >= humanCount,
      }));
      const state = longboatDrumsGame.createInitialState(
        {
          seats,
          seed: 666,
          durationSec: 42,
          arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
          mode: 'quick',
        },
        rng,
      ) as LongboatDrumsState;
      for (let i = 0; i < 4; i++) {
        state.boats[i]!.distance = distances[i]!;
      }
      return state;
    };

    // 2P extreme lead: P1 at finish (1000) while P2 trails far back (220)
    const state2P = makeHumanState(2, [1000, 220, 780, 960]);
    for (const isPortrait of [true, false]) {
      const cam = computeRenderCamera(state2P, isPortrait);
      const p1X = boatWorldX(state2P.boats[0]!.distance);
      const p2X = boatWorldX(state2P.boats[1]!.distance);
      expect(cam.visibleMinX).toBeLessThanOrEqual(p2X - 60);
      expect(cam.visibleMaxX).toBeGreaterThanOrEqual(p1X + 60);
      // Finish banner + fluttering gold flags (WORLD_FINISH_X..WORLD_FINISH_X+48) must remain on-screen!
      expect(cam.visibleMaxX).toBeGreaterThanOrEqual(WORLD_FINISH_X + 55);
    }

    // 1P finish sprint: hero at finish while bots lag behind
    const state1P = makeHumanState(1, [995, 420, 510, 380]);
    for (const isPortrait of [true, false]) {
      const cam = computeRenderCamera(state1P, isPortrait);
      const heroX = boatWorldX(state1P.boats[0]!.distance);
      expect(cam.visibleMinX).toBeLessThanOrEqual(heroX - 60);
      expect(cam.visibleMaxX).toBeGreaterThanOrEqual(WORLD_FINISH_X + 55);
    }

    // 4P full-course spread: leader at finish, trailer near start
    const state4P = makeHumanState(4, [990, 620, 410, 120]);
    for (const isPortrait of [true, false]) {
      const cam = computeRenderCamera(state4P, isPortrait);
      expect(cam.visibleMinX).toBeLessThanOrEqual(boatWorldX(120) - 60);
      expect(cam.visibleMaxX).toBeGreaterThanOrEqual(WORLD_FINISH_X + 55);
    }
  });

  it('places control-adjacent rhythm bars next to each human player control across 1P–4P and portrait/landscape', () => {
    const portraitBounds = { left: 0, right: ARENA_WIDTH, top: -320, bottom: 940 };
    const landscapeBounds = { left: 0, right: ARENA_WIDTH, top: 0, bottom: ARENA_HEIGHT };

    // 1P portrait: single upright bar anchored near bottom control
    const p1Portrait = computeDrumHudLayout([{ seatIndex: 0 }], true, portraitBounds);
    expect(p1Portrait.bars).toHaveLength(1);
    expect(p1Portrait.bars[0]!.rotated180).toBe(false);
    expect(p1Portrait.bars[0]!.centerY).toBeGreaterThan(portraitBounds.bottom - 90);

    // 2P portrait: P1 bottom upright, P2 top rotated 180° right beside P2's rotated drum, lanes centered symmetrically
    const p2Portrait = computeDrumHudLayout([{ seatIndex: 0 }, { seatIndex: 1 }], true, portraitBounds);
    expect(p2Portrait.bars).toHaveLength(2);
    expect(p2Portrait.bars[0]!.rotated180).toBe(false);
    expect(p2Portrait.bars[0]!.centerY).toBeGreaterThan(portraitBounds.bottom - 90);
    expect(p2Portrait.bars[1]!.rotated180).toBe(true);
    expect(p2Portrait.bars[1]!.centerY).toBeLessThan(portraitBounds.top + 90);
    const expectedMidY = (p2Portrait.bars[0]!.centerY + p2Portrait.bars[1]!.centerY) * 0.5;
    expect(Math.abs(p2Portrait.screenFocusY - expectedMidY)).toBeLessThan(1);

    // 2P landscape: side-by-side non-overlapping bottom-left & bottom-right bars
    const p2Landscape = computeDrumHudLayout([{ seatIndex: 0 }, { seatIndex: 1 }], false, landscapeBounds);
    expect(p2Landscape.bars).toHaveLength(2);
    const leftBarRight = p2Landscape.bars[0]!.centerX + p2Landscape.bars[0]!.barW / 2;
    const rightBarLeft = p2Landscape.bars[1]!.centerX - p2Landscape.bars[1]!.barW / 2;
    expect(leftBarRight).toBeLessThan(rightBarLeft - 20);

    // 4P portrait & landscape: 4 distinct non-overlapping bars
    const p4Portrait = computeDrumHudLayout(
      [{ seatIndex: 0 }, { seatIndex: 1 }, { seatIndex: 2 }, { seatIndex: 3 }],
      true,
      portraitBounds,
    );
    expect(p4Portrait.bars).toHaveLength(4);
    const p4Landscape = computeDrumHudLayout(
      [{ seatIndex: 0 }, { seatIndex: 1 }, { seatIndex: 2 }, { seatIndex: 3 }],
      false,
      landscapeBounds,
    );
    expect(p4Landscape.bars).toHaveLength(4);
  });

  it('orders boat lanes closest to each player drum (Red bottom, Blue top in 1P–2P; P1/P2 lower, P3/P4 upper in 3P–4P)', () => {
    // 1P and 2P: P1 (Red) at bottom lane, P2 (Blue) at top lane, Amber & Teal in middle lanes
    for (const humans of [1, 2]) {
      const yRed = laneYForSeat(0, humans);
      const yBlue = laneYForSeat(1, humans);
      const yAmber = laneYForSeat(2, humans);
      const yTeal = laneYForSeat(3, humans);
      expect(yRed).toBeGreaterThan(yAmber);
      expect(yAmber).toBeGreaterThan(yTeal);
      expect(yTeal).toBeGreaterThan(yBlue);
    }

    // 3P and 4P: P1/P2 (bottom drums) in lower two lanes, P3/P4 (top drums) in upper two lanes
    for (const humans of [3, 4]) {
      const y0 = laneYForSeat(0, humans);
      const y1 = laneYForSeat(1, humans);
      const y2 = laneYForSeat(2, humans);
      const y3 = laneYForSeat(3, humans);
      expect(y0).toBeGreaterThan(y1);
      expect(y1).toBeGreaterThan(y2);
      expect(y2).toBeGreaterThan(y3);
    }
  });

  it('rows oars forward-propelling: submerged drive pulls backward (-X), aerial recovery swings forward (+X)', () => {
    // Catch: forward reach (+X), entering water
    const catchPose = computeOarPose(0);
    expect(catchPose.sweepNorm).toBeCloseTo(1, 5);
    expect(catchPose.submerged).toBeCloseTo(0, 5);

    // Mid-drive (0 < phase < PI): deeply submerged and sweeping backward (-X) to push water astern
    let prevSweep = catchPose.sweepNorm;
    for (let step = 1; step < 16; step++) {
      const phase = (step / 16) * Math.PI;
      const pose = computeOarPose(phase);
      expect(pose.submerged).toBeGreaterThan(0);
      expect(pose.lift).toBe(0);
      expect(pose.sweepVelocity).toBeLessThan(0);
      expect(pose.sweepNorm).toBeLessThan(prevSweep);
      prevSweep = pose.sweepNorm;
    }

    // Finish / extraction: rear reach (-X), exiting water
    const finishPose = computeOarPose(Math.PI);
    expect(finishPose.sweepNorm).toBeCloseTo(-1, 5);
    expect(finishPose.submerged).toBeCloseTo(0, 5);

    // Recovery (PI < phase < 2*PI): lifted clearly out of water and swinging forward (+X)
    prevSweep = finishPose.sweepNorm;
    for (let step = 1; step < 16; step++) {
      const phase = Math.PI + (step / 16) * Math.PI;
      const pose = computeOarPose(phase);
      expect(pose.submerged).toBe(0);
      expect(pose.lift).toBeGreaterThan(0);
      expect(pose.sweepVelocity).toBeGreaterThan(0);
      expect(pose.sweepNorm).toBeGreaterThan(prevSweep);
      prevSweep = pose.sweepNorm;
    }
  });

  it(
    'Monte Carlo balance: expert beats casual & clumsy, clumsy progresses well, and 4 identical seats are fair',
    () => {
    let expertScoreSum = 0;
    let casualScoreSum = 0;
    let clumsyScoreSum = 0;
    let expertWins = 0;
    let minClumsyScore = Infinity;
    const skillTrials = 48;

    for (let i = 0; i < skillTrials; i++) {
      const shift = i % 4;
      const baseProfiles: BotProfile[] = ['expert', 'casual', 'casual', 'clumsy'];
      const profiles = baseProfiles.map((_, idx) => baseProfiles[(idx + shift) % 4]!);
      const expertSeat = profiles.indexOf('expert');
      const clumsySeat = profiles.indexOf('clumsy');

      const { result } = simulateBotRace(2000 + i * 19, profiles);
      expertScoreSum += result.scores[expertSeat] ?? 0;
      const cScore = result.scores[clumsySeat] ?? 0;
      clumsyScoreSum += cScore;
      minClumsyScore = Math.min(minClumsyScore, cScore);
      for (let s = 0; s < 4; s++) {
        if (profiles[s] === 'casual') casualScoreSum += (result.scores[s] ?? 0) / 2;
      }
      if (result.winnerSeatIndices.includes(expertSeat)) expertWins += 1;
    }

    const avgExpert = expertScoreSum / skillTrials;
    const avgCasual = casualScoreSum / skillTrials;
    const avgClumsy = clumsyScoreSum / skillTrials;

    expect(avgExpert).toBeGreaterThan(avgCasual + 8);
    expect(avgCasual).toBeGreaterThan(avgClumsy + 8);
    expect(expertWins / skillTrials).toBeGreaterThan(0.8);
    // Clumsy bots still make meaningful joyful progress across the fjord!
    expect(minClumsyScore).toBeGreaterThan(30);

    // 4-seat symmetry across 60 identical casual bot races
    const seatWins = [0, 0, 0, 0];
    const seatTotals = [0, 0, 0, 0];
    const symTrials = 60;
    for (let i = 0; i < symTrials; i++) {
      const { result } = simulateBotRace(7000 + i * 29, [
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
      expect(seatTotals[s]!).toBeGreaterThan(meanTotal * 0.9);
      expect(seatTotals[s]!).toBeLessThan(meanTotal * 1.1);
      expect(seatWins[s]! / symTrials).toBeGreaterThan(0.12);
      expect(seatWins[s]! / symTrials).toBeLessThan(0.4);
    }
  }, 15_000);
});
