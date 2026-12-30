import { describe, expect, it } from 'vitest';
import { getVikingSpec } from '../../art/index.ts';
import { FIXED_DT } from '../../engine/loop.ts';
import { createRng } from '../../engine/rng.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type BotProfile, type SeatConfig } from '../types.ts';
import { warmupGame } from './index.ts';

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
  let state = warmupGame.createInitialState(
    {
      seats,
      seed,
      durationSec: warmupGame.defaultDurationSec,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    },
    rng,
  );

  let finished = false;
  let ticks = 0;
  while (!finished && ticks < 60 * 30) {
    const inputs = seats.map((s) =>
      warmupGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = warmupGame.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
    ticks++;
  }

  return {
    finished,
    ticks,
    hud: warmupGame.getHudState(state),
    result: warmupGame.getResults(state),
  };
}

describe('warmup (Shield Tap) headless simulation', () => {
  it('is 100% deterministic for the same seed', () => {
    const runA = runHeadlessMatch(777, ['casual', 'casual', 'casual', 'casual']);
    const runB = runHeadlessMatch(777, ['casual', 'casual', 'casual', 'casual']);
    expect(runA.finished).toBe(true);
    expect(runA.ticks).toBe(runB.ticks);
    expect(runA.result).toEqual(runB.result);
  });

  it('completes reliably within 15s and rewards skill while letting clumsy bots score', () => {
    let expertWins = 0;
    let clumsyTotalScore = 0;
    const runs = 40;

    for (let i = 0; i < runs; i++) {
      const run = runHeadlessMatch(1000 + i, ['expert', 'casual', 'casual', 'clumsy']);
      expect(run.finished).toBe(true);
      expect(run.result.durationSec).toBeLessThanOrEqual(warmupGame.defaultDurationSec + 0.05);
      if (run.result.winnerSeatIndices.includes(0)) expertWins++;
      clumsyTotalScore += run.result.scores[3] ?? 0;
    }

    expect(expertWins).toBeGreaterThan(runs * 0.5);
    expect(clumsyTotalScore / runs).toBeGreaterThan(1);
  });
});
