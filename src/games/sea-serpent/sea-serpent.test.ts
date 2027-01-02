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
import { seaSerpentGame } from './index.ts';
import type { SeaSerpentState } from './model.ts';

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

function runHeadlessMatch(seed: number, profiles: readonly BotProfile[]) {
  const rng = createRng(seed);
  const seats = makeSeats(profiles);
  let state = seaSerpentGame.createInitialState(
    {
      seats,
      seed,
      durationSec: seaSerpentGame.defaultDurationSec,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    },
    rng,
  );

  let finished = false;
  let ticks = 0;
  let frenzySeen = false;
  const maxTicks = 60 * 65;

  while (!finished && ticks < maxTicks) {
    const inputs = seats.map((s) =>
      seaSerpentGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = seaSerpentGame.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
    if (res.events.some((e) => e.type === 'frenzy_start')) {
      frenzySeen = true;
    }
    ticks++;
  }

  return {
    finished,
    ticks,
    frenzySeen,
    hud: seaSerpentGame.getHudState(state),
    result: seaSerpentGame.getResults(state),
  };
}

describe('Sea Serpent headless simulation', () => {
  it('spawns only sea-themed collectibles (both shell variants, fish, golden fish, pearls)', () => {
    const rng = createRng(1337);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']);
    let state = seaSerpentGame.createInitialState(
      {
        seats,
        seed: 1337,
        durationSec: 45,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as SeaSerpentState;

    const allowedKinds = new Set(['shell', 'fish', 'golden-fish', 'pearl']);
    const seenKinds = new Set<string>();
    const seenShellVariants = new Set<number>();

    const recordItems = (s: SeaSerpentState) => {
      for (const item of s.collectibles) {
        expect(allowedKinds.has(item.kind), `unexpected collectible kind: ${item.kind}`).toBe(true);
        seenKinds.add(item.kind);
        if (item.kind === 'shell') {
          seenShellVariants.add(item.variant);
        }
      }
    };

    recordItems(state);
    expect(seenKinds.has('shell')).toBe(true);
    expect(seenKinds.has('fish')).toBe(true);

    for (let tick = 0; tick < 60 * 46; tick++) {
      const inputs = seats.map((seat) =>
        seaSerpentGame.computeBotInput(state, seat.seatIndex, seat.botProfile, rng),
      );
      const res = seaSerpentGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SeaSerpentState;
      if (tick % 30 === 0) recordItems(state);
      if (res.finished) break;
    }

    expect(seenKinds.has('shell')).toBe(true);
    expect(seenKinds.has('fish')).toBe(true);
    expect(seenKinds.has('golden-fish')).toBe(true);
    expect(seenShellVariants.has(0)).toBe(true);
    expect(seenShellVariants.has(1)).toBe(true);
  });

  it('is 100% deterministic for the same seed and finishes cleanly within 60s', () => {
    const a = runHeadlessMatch(4242, ['casual', 'casual', 'casual', 'casual']);
    const b = runHeadlessMatch(4242, ['casual', 'casual', 'casual', 'casual']);

    expect(a.finished).toBe(true);
    expect(a.frenzySeen).toBe(true);
    expect(a.result.durationSec).toBeLessThanOrEqual(60);
    expect(a.ticks).toBe(b.ticks);
    expect(a.result).toEqual(b.result);
  });

  it('responds smoothly to 1-finger relative drag steering and non-violent bumps drop pearls', () => {
    const rng = createRng(99);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']);
    let state = seaSerpentGame.createInitialState(
      {
        seats,
        seed: 99,
        durationSec: 45,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as SeaSerpentState;

    const initialAngle = state.serpents[0]!.angle;
    const initialX = state.serpents[0]!.x;
    const initialY = state.serpents[0]!.y;

    // Steer Seat 0 straight down (+PI/2) via relative drag far from head
    const dragDown: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      originX: 700,
      originY: 400,
      x: 700,
      y: 470,
    };

    for (let i = 0; i < 30; i++) {
      const inputs = [
        dragDown,
        createIdleSeatInput(1),
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];
      const res = seaSerpentGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SeaSerpentState;
    }

    const s0 = state.serpents[0]!;
    expect(s0.angle).not.toBe(initialAngle);
    expect(Math.abs(s0.angle - Math.PI / 2)).toBeLessThan(0.15);
    expect(s0.y).toBeGreaterThan(initialY + 40);
    expect(Number.isFinite(s0.x - initialX)).toBe(true);

    // Keep steering straight up into the top shoreline after invulnerability expires to verify
    // non-violent bump poof, pearl drops, and clean respawn without losing score
    const dragUp: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      originX: 700,
      originY: 400,
      x: 700,
      y: 320,
    };

    let sawCrashHit = false;
    let sawSplash = false;
    let sawPearlsAfterBump = false;
    let sawRespawned = false;
    for (let i = 0; i < 360; i++) {
      const inputs = [
        dragUp,
        createIdleSeatInput(1),
        createIdleSeatInput(2),
        createIdleSeatInput(3),
      ];
      const res = seaSerpentGame.step(state, FIXED_DT, inputs, rng);
      state = res.state as SeaSerpentState;
      if (res.events.some((e) => e.type === 'hit')) {
        sawCrashHit = true;
        if (res.events.some((e) => e.type === 'splash')) {
          sawSplash = true;
        }
        if (state.collectibles.some((c) => c.kind === 'pearl')) {
          sawPearlsAfterBump = true;
        }
      }
      if (sawCrashHit && state.serpents[0]!.respawnTimer === 0 && state.serpents[0]!.invulnTimer > 0) {
        sawRespawned = true;
        break;
      }
    }

    expect(sawCrashHit).toBe(true);
    expect(sawSplash).toBe(true);
    expect(sawPearlsAfterBump).toBe(true);
    expect(sawRespawned).toBe(true);
    expect(state.serpents[0]!.score).toBeGreaterThanOrEqual(0);
  });

  it('coalesces simultaneous head-on serpent collisions into one boosted crash event', () => {
    const rng = createRng(515);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s, idx) => ({
      ...s,
      isBot: idx !== 0,
    }));
    let state = seaSerpentGame.createInitialState(
      {
        seats,
        seed: 515,
        durationSec: 45,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as SeaSerpentState;

    // Place seat 0 and seat 1 directly face-to-face in open water with invuln expired
    state.serpents[0]!.x = 485;
    state.serpents[0]!.y = 310;
    state.serpents[0]!.angle = 0;
    state.serpents[0]!.invulnTimer = 0;

    state.serpents[1]!.x = 515;
    state.serpents[1]!.y = 310;
    state.serpents[1]!.angle = Math.PI;
    state.serpents[1]!.invulnTimer = 0;

    const idle = [0, 1, 2, 3].map((i) => createIdleSeatInput(i));
    const res = seaSerpentGame.step(state, FIXED_DT, idle, rng);
    state = res.state as SeaSerpentState;

    const hitEvents = res.events.filter((e) => e.type === 'hit');
    const splashEvents = res.events.filter((e) => e.type === 'splash');
    expect(hitEvents).toHaveLength(1);
    expect(splashEvents).toHaveLength(1);
    expect(hitEvents[0]!.intensity).toBeGreaterThanOrEqual(1.1);
    expect(state.serpents[0]!.respawnTimer).toBeGreaterThan(0);
    expect(state.serpents[1]!.respawnTimer).toBeGreaterThan(0);
  });

  it('supports simultaneous 4P human steering on seats 0 through 3', () => {
    const rng = createRng(777);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']).map((s) => ({
      ...s,
      isBot: false,
    }));
    let state = seaSerpentGame.createInitialState(
      {
        seats,
        seed: 777,
        durationSec: 45,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as SeaSerpentState;

    expect(seaSerpentGame.maxHumanPlayers).toBe(4);
    for (let i = 0; i < 4; i++) {
      expect(state.serpents[i]?.isHuman).toBe(true);
    }

    // All 4 human seats steer simultaneously from external corner joystick pads
    const p1Right: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      pointerActive: true,
      originX: -80,
      originY: 310,
      x: -44,
      y: 310,
    };
    const p2Down: SeatInput = {
      ...createIdleSeatInput(1),
      pressed: true,
      pointerActive: true,
      originX: 1080,
      originY: 310,
      x: 1080,
      y: 346,
    };
    const p3Up: SeatInput = {
      ...createIdleSeatInput(2),
      pressed: true,
      pointerActive: true,
      originX: -80,
      originY: 120,
      x: -80,
      y: 84,
    };
    const p4Left: SeatInput = {
      ...createIdleSeatInput(3),
      pressed: true,
      pointerActive: true,
      originX: 1080,
      originY: 120,
      x: 1044,
      y: 120,
    };

    for (let i = 0; i < 36; i++) {
      const res = seaSerpentGame.step(
        state,
        FIXED_DT,
        [p1Right, p2Down, p3Up, p4Left],
        rng,
      );
      state = res.state as SeaSerpentState;
    }

    expect(Math.abs(state.serpents[0]!.angle)).toBeLessThan(0.15);
    expect(Math.abs(state.serpents[1]!.angle - Math.PI / 2)).toBeLessThan(0.15);
    expect(Math.abs(state.serpents[2]!.angle + Math.PI / 2)).toBeLessThan(0.15);
    expect(Math.abs(Math.abs(state.serpents[3]!.angle) - Math.PI)).toBeLessThan(0.15);
    // External DOM pad origins suppress duplicate canvas floating ring
    for (let i = 0; i < 4; i++) {
      expect(state.serpents[i]!.showJoyHint).toBe(false);
    }
  });

  it('steers accurately on keyboard Up -> Left rollover without anchor drift', () => {
    const rng = createRng(123);
    const seats = makeSeats(['casual', 'casual', 'casual', 'casual']);
    let state = seaSerpentGame.createInitialState(
      {
        seats,
        seed: 123,
        durationSec: 45,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as SeaSerpentState;

    // Position Seat 0 cleanly in open center lagoon facing right (0 rad)
    state.serpents[0]!.x = 500;
    state.serpents[0]!.y = 310;
    state.serpents[0]!.angle = 0;

    // Hold keyboard Up (pressed: false, pointerActive: true, origin: center, y: center - 120)
    const keyUp: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: false,
      pointerActive: true,
      originX: ARENA_WIDTH / 2,
      originY: ARENA_HEIGHT / 2,
      x: ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2 - 120,
      dx: 0,
      dy: -9,
    };
    for (let i = 0; i < 25; i++) {
      const res = seaSerpentGame.step(
        state,
        FIXED_DT,
        [keyUp, createIdleSeatInput(1), createIdleSeatInput(2), createIdleSeatInput(3)],
        rng,
      );
      state = res.state as SeaSerpentState;
    }
    expect(Math.abs(state.serpents[0]!.angle + Math.PI / 2)).toBeLessThan(0.12);

    // Roll immediately to keyboard Left without releasing keys in between
    const keyLeft: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: false,
      pointerActive: true,
      originX: ARENA_WIDTH / 2,
      originY: ARENA_HEIGHT / 2,
      x: ARENA_WIDTH / 2 - 120,
      y: ARENA_HEIGHT / 2,
      dx: -9,
      dy: 0,
    };
    for (let i = 0; i < 30; i++) {
      const res = seaSerpentGame.step(
        state,
        FIXED_DT,
        [keyLeft, createIdleSeatInput(1), createIdleSeatInput(2), createIdleSeatInput(3)],
        rng,
      );
      state = res.state as SeaSerpentState;
    }
    // Heading must converge cleanly to straight left (±PI), never stuck at a 31° diagonal!
    expect(Math.abs(Math.abs(state.serpents[0]!.angle) - Math.PI)).toBeLessThan(0.08);
  });

  it(
    'Monte Carlo balance: expert beats casual and clumsy while clumsy still scores well',
    () => {
      const runs = 32;
      let expertWins = 0;
      let expertTotal = 0;
      let casualTotal = 0;
      let clumsyTotal = 0;

      for (let i = 0; i < runs; i++) {
        const run = runHeadlessMatch(2000 + i, ['expert', 'casual', 'casual', 'clumsy']);
        expect(run.finished).toBe(true);
        expect(run.result.durationSec).toBeLessThanOrEqual(45.1);
        if (run.result.winnerSeatIndices.includes(0)) expertWins++;
        expertTotal += run.result.scores[0] ?? 0;
        casualTotal += ((run.result.scores[1] ?? 0) + (run.result.scores[2] ?? 0)) / 2;
        clumsyTotal += run.result.scores[3] ?? 0;
      }

      const avgExpert = expertTotal / runs;
      const avgCasual = casualTotal / runs;
      const avgClumsy = clumsyTotal / runs;

      expect(avgExpert).toBeGreaterThan(avgClumsy * 1.6);
      expect(avgExpert).toBeGreaterThan(avgCasual);
      expect(expertWins).toBeGreaterThanOrEqual(Math.floor(runs * 0.4));
      expect(avgClumsy).toBeGreaterThan(15);
    },
    15_000,
  );

  it(
    'Monte Carlo fairness: 4 identical bots show tight seat symmetry',
    () => {
      const symRuns = 28;
      const seatScoreSums = [0, 0, 0, 0];
      for (let i = 0; i < symRuns; i++) {
        const run = runHeadlessMatch(5000 + i, ['casual', 'casual', 'casual', 'casual']);
        expect(run.finished).toBe(true);
        for (let s = 0; s < 4; s++) {
          seatScoreSums[s] = (seatScoreSums[s] ?? 0) + (run.result.scores[s] ?? 0);
        }
      }
      const symAvgs = seatScoreSums.map((sum) => sum / symRuns);
      const maxAvg = Math.max(...symAvgs);
      const minAvg = Math.min(...symAvgs);
      expect(maxAvg - minAvg).toBeLessThan(maxAvg * 0.25);
    },
    15_000,
  );
});
