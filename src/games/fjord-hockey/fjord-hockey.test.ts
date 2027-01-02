import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../../art/index.ts';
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
import { fjordHockeyGame } from './index.ts';
import {
  PADDLE_R,
  PUCK_R,
  RINK_LEFT,
  RINK_RIGHT,
  RINK_TOP,
  TARGET_SCORE,
  type FjordHockeyState,
} from './model.ts';

function makeSeats(profiles: readonly [BotProfile, BotProfile]): SeatConfig[] {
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

function runHeadlessMatch(seed: number, profiles: readonly [BotProfile, BotProfile]) {
  const rng = createRng(seed);
  const seats = makeSeats(profiles);
  let state = fjordHockeyGame.createInitialState(
    {
      seats,
      seed,
      durationSec: fjordHockeyGame.defaultDurationSec,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    },
    rng,
  );

  let finished = false;
  let ticks = 0;
  const maxTicks = 60 * 65;

  while (!finished && ticks < maxTicks) {
    const inputs = seats.map((s) =>
      fjordHockeyGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = fjordHockeyGame.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
    ticks++;
  }

  return {
    finished,
    ticks,
    hud: fjordHockeyGame.getHudState(state),
    result: fjordHockeyGame.getResults(state),
  };
}

describe('Fjord Hockey headless simulation', () => {
  it('is 100% deterministic for the same seed and finishes cleanly within 60s', () => {
    const a = runHeadlessMatch(1337, ['casual', 'casual']);
    const b = runHeadlessMatch(1337, ['casual', 'casual']);

    expect(a.finished).toBe(true);
    expect(a.result.durationSec).toBeLessThanOrEqual(60);
    expect(a.ticks).toBe(b.ticks);
    expect(a.result).toEqual(b.result);
    expect(a.hud.targetScore).toBe(TARGET_SCORE);
  });

  it('clamps paddles to their own halves, strikes the puck cleanly, and scores a goal', () => {
    const rng = createRng(77);
    const seats = makeSeats(['casual', 'casual']);
    let state = fjordHockeyGame.createInitialState(
      {
        seats,
        seed: 77,
        durationSec: 50,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as FjordHockeyState;

    // Place puck cleanly on Seat 0's side lined up with the open right goal
    state.kickoffTimer = 0;
    state.puck.x = 420;
    state.puck.y = ARENA_HEIGHT / 2;
    state.puck.vx = 0;
    state.puck.vy = 0;

    // Move Seat 1 out of the center lane
    const moveP1Away: SeatInput = {
      ...createIdleSeatInput(1),
      pointerActive: true,
      x: 820,
      y: 120,
    };

    // Try dragging Seat 0 all the way across center line — must remain clamped inside left half!
    const dragP0Across: SeatInput = {
      ...createIdleSeatInput(0),
      pointerActive: true,
      x: 900,
      y: ARENA_HEIGHT / 2,
    };

    let sawHit = false;
    let sawGoal = false;

    for (let i = 0; i < 180; i++) {
      const p0Input: SeatInput = dragP0Across;

      const res = fjordHockeyGame.step(state, FIXED_DT, [p0Input, moveP1Away], rng);
      state = res.state as FjordHockeyState;

      // Verify strict half clamping for both paddles
      expect(state.paddles[0].x).toBeLessThanOrEqual(ARENA_WIDTH / 2 - PADDLE_R);
      expect(state.paddles[0].x).toBeGreaterThanOrEqual(RINK_LEFT + PADDLE_R);
      expect(state.paddles[1].x).toBeGreaterThanOrEqual(ARENA_WIDTH / 2 + PADDLE_R);
      expect(state.paddles[1].x).toBeLessThanOrEqual(RINK_RIGHT - PADDLE_R);

      if (res.events.some((e) => e.type === 'hit')) sawHit = true;
      if (res.events.some((e) => e.type === 'horn' && e.kind === 'goal')) {
        sawGoal = true;
        break;
      }
    }

    expect(sawHit).toBe(true);
    expect(sawGoal).toBe(true);
    expect(state.paddles[0].score).toBe(1);
    expect(state.kickoffTimer).toBeGreaterThan(0);
  });

  it('supports relative touch dragging anywhere on a half without jumping and reverses immediately off walls', () => {
    const rng = createRng(88);
    const seats = makeSeats(['casual', 'casual']);
    let state = fjordHockeyGame.createInitialState(
      {
        seats,
        seed: 88,
        durationSec: 50,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as FjordHockeyState;

    const startX = state.paddles[0].x;
    const startY = state.paddles[0].y;

    // Touching down far away (e.g. bottom corner of half) must NOT jump the shield
    const touchDownFar: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      justPressed: true,
      pointerActive: true,
      relativeDrag: true,
      x: 40,
      y: 590,
      originX: 40,
      originY: 590,
      dx: 0,
      dy: 0,
    };
    let res = fjordHockeyGame.step(state, FIXED_DT, [touchDownFar, createIdleSeatInput(1)], rng);
    state = res.state as FjordHockeyState;
    expect(state.paddles[0].x).toBeCloseTo(startX, 3);
    expect(state.paddles[0].y).toBeCloseTo(startY, 3);

    // Relative slide moves shield smoothly in the drag direction
    for (let i = 0; i < 12; i++) {
      const slideInput: SeatInput = {
        ...createIdleSeatInput(0),
        pressed: true,
        pointerActive: true,
        relativeDrag: true,
        x: 40 + (i + 1) * 8,
        y: 590 - (i + 1) * 6,
        dx: 8,
        dy: -6,
      };
      res = fjordHockeyGame.step(state, FIXED_DT, [slideInput, createIdleSeatInput(1)], rng);
      state = res.state as FjordHockeyState;
    }
    expect(state.paddles[0].x).toBeGreaterThan(startX + 70);
    expect(state.paddles[0].y).toBeLessThan(startY - 50);

    // Push past center line wall, then immediately reverse: must move back on the very first tick (zero dead-zone lag)
    for (let i = 0; i < 20; i++) {
      const pushWall: SeatInput = {
        ...createIdleSeatInput(0),
        pressed: true,
        pointerActive: true,
        relativeDrag: true,
        dx: 30,
        dy: 0,
      };
      res = fjordHockeyGame.step(state, FIXED_DT, [pushWall, createIdleSeatInput(1)], rng);
      state = res.state as FjordHockeyState;
    }
    const atWallX = state.paddles[0].x;
    expect(atWallX).toBeLessThanOrEqual(ARENA_WIDTH / 2 - PADDLE_R);

    const pullBack: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      relativeDrag: true,
      dx: -24,
      dy: 0,
    };
    res = fjordHockeyGame.step(state, FIXED_DT, [pullBack, createIdleSeatInput(1)], rng);
    state = res.state as FjordHockeyState;
    expect(state.paddles[0].x).toBeLessThan(atWallX - 5);
  });

  it('nudges a stalled puck cleanly so matches never soft-lock', () => {
    const rng = createRng(555);
    const seats = makeSeats(['casual', 'casual']);
    let state = fjordHockeyGame.createInitialState(
      {
        seats,
        seed: 555,
        durationSec: 50,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as FjordHockeyState;

    // Stall the puck intentionally in a corner with near-zero velocity:
    // anti-stuck nudge must kick it smoothly back toward open ice!
    state.kickoffTimer = 0;
    state.puck.x = RINK_LEFT + 34;
    state.puck.y = 78;
    state.puck.vx = 0;
    state.puck.vy = 0;

    let sawWhoosh = false;
    let moved = false;
    for (let i = 0; i < 120; i++) {
      const res = fjordHockeyGame.step(
        state,
        FIXED_DT,
        [createIdleSeatInput(0), createIdleSeatInput(1)],
        rng,
      );
      state = res.state as FjordHockeyState;
      if (res.events.some((e) => e.type === 'whoosh')) {
        sawWhoosh = true;
      }
      if (Math.hypot(state.puck.vx, state.puck.vy) > 120) {
        moved = true;
      }
    }

    expect(sawWhoosh).toBe(true);
    expect(moved).toBe(true);
  });

  it('launches the puck cleanly on fast shield swipes without embedding or multi-frame jitter', () => {
    const rng = createRng(901);
    const seats = makeSeats(['casual', 'casual']);
    let state = fjordHockeyGame.createInitialState(
      {
        seats,
        seed: 901,
        durationSec: 50,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as FjordHockeyState;

    state.kickoffTimer = 0;
    state.paddles[0].x = 180;
    state.paddles[0].y = ARENA_HEIGHT / 2;
    state.paddles[0].targetX = 180;
    state.paddles[0].targetY = ARENA_HEIGHT / 2;
    state.puck.x = 265;
    state.puck.y = ARENA_HEIGHT / 2 - 14;
    state.puck.vx = -220;
    state.puck.vy = 20;

    // Slam paddle rapidly diagonally across the left half (huge relative drag deltas every tick)
    const fastSwipe: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      relativeDrag: true,
      dx: 42,
      dy: -16,
    };

    let hitCount = 0;
    let firstHitTick = -1;
    let overlapTicksAfterHit = 0;
    const minDist = PADDLE_R + PUCK_R;

    for (let tick = 0; tick < 24; tick++) {
      const res = fjordHockeyGame.step(state, FIXED_DT, [fastSwipe, createIdleSeatInput(1)], rng);
      state = res.state as FjordHockeyState;
      const dist = Math.hypot(
        state.puck.x - state.paddles[0].x,
        state.puck.y - state.paddles[0].y,
      );
      if (res.events.some((e) => e.type === 'hit')) {
        hitCount += 1;
        if (firstHitTick < 0) firstHitTick = tick;
      }
      if (firstHitTick >= 0 && tick > firstHitTick && dist < minDist - 0.5) {
        overlapTicksAfterHit += 1;
      }
    }

    expect(firstHitTick).toBeGreaterThanOrEqual(0);
    // Crisp single launch without multi-frame jitter re-hits
    expect(hitCount).toBe(1);
    expect(overlapTicksAfterHit).toBe(0);
    expect(state.puck.vx).toBeGreaterThan(450);
  });

  it('pops the puck cleanly out when slammed against a rink board without trapping inside the shield', () => {
    const rng = createRng(902);
    const seats = makeSeats(['casual', 'casual']);
    let state = fjordHockeyGame.createInitialState(
      {
        seats,
        seed: 902,
        durationSec: 50,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as FjordHockeyState;

    // Place puck flush against the top board and slam paddle directly upward into it
    state.kickoffTimer = 0;
    state.puck.x = 290;
    state.puck.y = RINK_TOP + PUCK_R + 1;
    state.puck.vx = 0;
    state.puck.vy = 0;
    state.paddles[0].x = 290;
    state.paddles[0].y = RINK_TOP + PUCK_R + PADDLE_R + 12;
    state.paddles[0].targetX = 290;
    state.paddles[0].targetY = state.paddles[0].y;

    const slamUp: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      relativeDrag: true,
      dx: 0,
      dy: -40,
    };

    const minDist = PADDLE_R + PUCK_R;
    let stuckCount = 0;
    for (let tick = 0; tick < 18; tick++) {
      const res = fjordHockeyGame.step(state, FIXED_DT, [slamUp, createIdleSeatInput(1)], rng);
      state = res.state as FjordHockeyState;
      const dist = Math.hypot(
        state.puck.x - state.paddles[0].x,
        state.puck.y - state.paddles[0].y,
      );
      if (dist < minDist - 1) {
        stuckCount += 1;
      }
    }

    expect(stuckCount).toBe(0);
    expect(Math.hypot(state.puck.vx, state.puck.vy)).toBeGreaterThan(260);
    expect(
      Math.hypot(state.puck.x - state.paddles[0].x, state.puck.y - state.paddles[0].y),
    ).toBeGreaterThan(minDist + 4);
  });

  it(
    'Monte Carlo balance: expert beats clumsy, clumsy still scores, and identical bots are symmetric',
    () => {
    const runs = 40;
    let expertWins = 0;
    let expertGoals = 0;
    let clumsyGoals = 0;

    for (let i = 0; i < runs; i++) {
      const run = runHeadlessMatch(3000 + i, ['expert', 'clumsy']);
      expect(run.finished).toBe(true);
      expect(run.result.durationSec).toBeLessThanOrEqual(50.1);
      if (run.result.winnerSeatIndices.length === 1 && run.result.winnerSeatIndices[0] === 0) {
        expertWins++;
      }
      expertGoals += run.result.scores[0] ?? 0;
      clumsyGoals += run.result.scores[1] ?? 0;
    }

    expect(expertWins).toBeGreaterThanOrEqual(Math.floor(runs * 0.6));
    expect(expertGoals).toBeGreaterThan(clumsyGoals * 1.6);
    expect(clumsyGoals / runs).toBeGreaterThan(0.35);

    // Symmetry across identical casual bots (swap sides across 40 matches)
    const symRuns = 40;
    let seat0Total = 0;
    let seat1Total = 0;
    for (let i = 0; i < symRuns; i++) {
      const run = runHeadlessMatch(6000 + i, ['casual', 'casual']);
      expect(run.finished).toBe(true);
      seat0Total += run.result.scores[0] ?? 0;
      seat1Total += run.result.scores[1] ?? 0;
    }
    const total = seat0Total + seat1Total;
    expect(total).toBeGreaterThan(symRuns * 2);
    const share0 = seat0Total / total;
    expect(share0).toBeGreaterThan(0.38);
    expect(share0).toBeLessThan(0.62);
  }, 15_000);
});
