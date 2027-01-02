import { describe, expect, it } from 'vitest';
import { buildMatchSeats } from '../../app/seats.ts';
import { FIXED_DT } from '../../engine/loop.ts';
import { createRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type BotProfile,
  type SeatInput,
} from '../types.ts';
import { puffinPopGame } from './index.ts';
import { PUFFIN_DURATION_SEC, type PuffinPopState } from './types.ts';

function runSimulation(
  seed: number,
  profiles: readonly BotProfile[],
  mode: 'quick' | 'cup' = 'cup',
) {
  const rng = createRng(seed);
  const seats = buildMatchSeats(profiles.length, 0).map((s, idx) => ({
    ...s,
    botProfile: profiles[idx]!,
  }));
  let state = puffinPopGame.createInitialState(
    {
      seats,
      seed,
      durationSec: PUFFIN_DURATION_SEC,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode,
    },
    rng,
  ) as PuffinPopState;

  let finished = false;
  let ticks = 0;
  const maxTicks = Math.ceil((PUFFIN_DURATION_SEC + 5) / FIXED_DT);

  while (!finished && ticks < maxTicks) {
    const inputs: SeatInput[] = seats.map((s) =>
      puffinPopGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const stepRes = puffinPopGame.step(state, FIXED_DT, inputs, rng);
    state = stepRes.state as PuffinPopState;
    finished = stepRes.finished;
    ticks += 1;
  }

  return {
    finished,
    result: puffinPopGame.getResults(state),
    state,
  };
}

describe('Puffin Pop mini-game', () => {
  it('supports pure 1P solo 3x3 (9 burrows) in Quick Play and mirrored 2-seat 2x3 (6 burrows each) in 2P/Cup', () => {
    expect(puffinPopGame.maxHumanPlayers).toBe(2);
    expect(puffinPopGame.seatCount(1, 'quick')).toBe(1);
    expect(puffinPopGame.seatCount(1, 'cup')).toBe(2);
    expect(puffinPopGame.seatCount(2, 'quick')).toBe(2);
    expect(puffinPopGame.seatCount(2, 'cup')).toBe(2);
    expect(puffinPopGame.soloHighScore).toBe(true);

    const soloRng = createRng(101);
    const soloState = puffinPopGame.createInitialState(
      {
        seats: buildMatchSeats(1, 1),
        seed: 101,
        durationSec: PUFFIN_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      soloRng,
    ) as PuffinPopState;
    expect(soloState.isSolo).toBe(true);
    expect(soloState.seats.length).toBe(1);
    expect(soloState.seats[0]!.burrows.length).toBe(9);

    const duelRng = createRng(202);
    const duelState = puffinPopGame.createInitialState(
      {
        seats: buildMatchSeats(2, 2),
        seed: 202,
        durationSec: PUFFIN_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      duelRng,
    ) as PuffinPopState;
    expect(duelState.isSolo).toBe(false);
    expect(duelState.seats.length).toBe(2);
    expect(duelState.seats[0]!.burrows.length).toBe(6);
    expect(duelState.seats[1]!.burrows.length).toBe(6);
  });

  it('awards +1/+3 points on fish/golden catches, streak bonuses, and zero negative points on snowball bonks', () => {
    const rng = createRng(303);
    let state = puffinPopGame.createInitialState(
      {
        seats: buildMatchSeats(1, 1),
        seed: 303,
        durationSec: PUFFIN_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as PuffinPopState;

    // Step 12 frames (~0.2s) so opening fish puffins finish rising
    for (let i = 0; i < 12; i++) {
      state = puffinPopGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng).state as PuffinPopState;
    }

    const activeFish = state.seats[0]!.burrows.find(
      (b) => (b.phase === 'rising' || b.phase === 'up') && b.kind !== 'snowball',
    );
    expect(activeFish).toBeDefined();

    // Tap directly on the peeking fish puffin
    const tapFishInput: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      justPressed: true,
      x: activeFish!.x,
      y: activeFish!.y,
    };
    const catchRes = puffinPopGame.step(state, FIXED_DT, [tapFishInput], rng);
    state = catchRes.state as PuffinPopState;
    const expectedBase = activeFish!.kind === 'golden' ? 3 : 1;
    expect(state.seats[0]!.score).toBe(expectedBase);
    expect(state.seats[0]!.streak).toBe(1);
    expect(catchRes.events.some((e) => e.type === 'score' && e.delta === expectedBase)).toBe(true);

    // Force a snowball puffin into burrow 0 and tap it: score must NOT go negative, streak resets, bonk+oops fire
    const snowBurrow = state.seats[0]!.burrows[0]!;
    snowBurrow.phase = 'up';
    snowBurrow.kind = 'snowball';
    snowBurrow.popProgress = 1;
    snowBurrow.phaseTimer = 0.2;

    const tapSnowInput: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      justPressed: true,
      x: snowBurrow.x,
      y: snowBurrow.y,
    };
    const bonkRes = puffinPopGame.step(state, FIXED_DT, [tapSnowInput], rng);
    state = bonkRes.state as PuffinPopState;
    expect(state.seats[0]!.score).toBe(expectedBase);
    expect(state.seats[0]!.streak).toBe(0);
    expect(bonkRes.events.some((e) => e.type === 'bonk')).toBe(true);
    expect(bonkRes.events.some((e) => e.type === 'oops')).toBe(true);
    expect(bonkRes.events.some((e) => e.type === 'score')).toBe(false);
  });

  it('handles simultaneous multi-finger tapPoints in a single tick without double-scoring one burrow', () => {
    const rng = createRng(404);
    let state = puffinPopGame.createInitialState(
      {
        seats: buildMatchSeats(1, 1),
        seed: 404,
        durationSec: PUFFIN_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as PuffinPopState;

    const b0 = state.seats[0]!.burrows[0]!;
    const b1 = state.seats[0]!.burrows[1]!;
    b0.phase = 'up';
    b0.kind = 'fish';
    b0.popProgress = 1;
    b1.phase = 'up';
    b1.kind = 'golden';
    b1.popProgress = 1;

    const multiTapInput: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      justPressed: true,
      x: b0.x,
      y: b0.y,
      tapPoints: [
        { x: b0.x, y: b0.y },
        { x: b0.x + 4, y: b0.y - 3 }, // duplicate same-frame tap on already-caught b0 must be ignored
        { x: b1.x, y: b1.y },
      ],
    };

    const res = puffinPopGame.step(state, FIXED_DT, [multiTapInput], rng);
    state = res.state as PuffinPopState;
    expect(state.seats[0]!.score).toBe(4); // +1 fish + 3 golden, never +5
    expect(state.seats[0]!.fishCaught).toBe(1);
    expect(state.seats[0]!.goldenCaught).toBe(1);
  });

  it('maintains clear skill hierarchy (expert > casual > clumsy) and seat symmetry in 2-seat duels', () => {
    let expertSum = 0;
    let casualSum = 0;
    let clumsySum = 0;
    const trials = 16;

    for (let i = 0; i < trials; i++) {
      const ec = runSimulation(6000 + i * 19, ['expert', 'casual']);
      expect(ec.finished).toBe(true);
      expertSum += ec.result.scores[0] ?? 0;
      casualSum += ec.result.scores[1] ?? 0;

      const cc = runSimulation(7000 + i * 23, ['casual', 'clumsy']);
      expect(cc.finished).toBe(true);
      clumsySum += cc.result.scores[1] ?? 0;
    }

    expect(expertSum / trials).toBeGreaterThan(casualSum / trials);
    expect(casualSum / trials).toBeGreaterThan(clumsySum / trials);
    expect(clumsySum / trials).toBeGreaterThan(10);

    // Seat symmetry: mirrored spawns yield near-equal scores for identical bots AND swapped skill matchups
    let seat0Sum = 0;
    let seat1Sum = 0;
    let expertAsSeat0 = 0;
    let expertAsSeat1 = 0;
    for (let i = 0; i < 16; i++) {
      const sym = runSimulation(8000 + i * 29, ['casual', 'casual']);
      seat0Sum += sym.result.scores[0] ?? 0;
      seat1Sum += sym.result.scores[1] ?? 0;

      const s0Exp = runSimulation(8500 + i * 31, ['expert', 'clumsy']);
      const s1Exp = runSimulation(8500 + i * 31, ['clumsy', 'expert']);
      expertAsSeat0 += s0Exp.result.scores[0] ?? 0;
      expertAsSeat1 += s1Exp.result.scores[1] ?? 0;
    }
    const mean0 = seat0Sum / 16;
    const mean1 = seat1Sum / 16;
    expect(Math.abs(mean0 - mean1) / Math.max(1, (mean0 + mean1) / 2)).toBeLessThan(0.18);

    const exp0Mean = expertAsSeat0 / 16;
    const exp1Mean = expertAsSeat1 / 16;
    expect(Math.abs(exp0Mean - exp1Mean) / Math.max(1, (exp0Mean + exp1Mean) / 2)).toBeLessThan(0.12);
  });

  it('grants forgiving catch window on retreating fish puffins while still clearly visible (never on hiding snowballs)', () => {
    const rng = createRng(909);
    let state = puffinPopGame.createInitialState(
      {
        seats: buildMatchSeats(1, 1),
        seed: 909,
        durationSec: PUFFIN_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as PuffinPopState;

    const bFish = state.seats[0]!.burrows[0]!;
    bFish.phase = 'hiding';
    bFish.kind = 'fish';
    bFish.popProgress = 0.7;
    bFish.phaseTimer = 0.05;

    const bSnow = state.seats[0]!.burrows[1]!;
    bSnow.phase = 'hiding';
    bSnow.kind = 'snowball';
    bSnow.popProgress = 0.7;
    bSnow.phaseTimer = 0.05;

    const tapInput: SeatInput = {
      ...createIdleSeatInput(0),
      pressed: true,
      justPressed: true,
      x: bFish.x,
      y: bFish.y,
      tapPoints: [
        { x: bFish.x, y: bFish.y },
        { x: bSnow.x, y: bSnow.y },
      ],
    };

    const res = puffinPopGame.step(state, FIXED_DT, [tapInput], rng);
    state = res.state as PuffinPopState;
    expect(state.seats[0]!.score).toBe(1);
    expect(state.seats[0]!.snowballsBonked).toBe(0);
    expect(res.events.some((e) => e.type === 'bonk')).toBe(false);
  });
});
