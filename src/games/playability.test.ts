import { describe, expect, it } from 'vitest';
import { buildMatchSeats } from '../app/seats.ts';
import { FIXED_DT } from '../engine/loop.ts';
import { createRng } from '../engine/rng.ts';
import { CORE_GAMES } from './registry.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type AnyMiniGame,
  type BotProfile,
  type ControlGesture,
  type RoundResult,
  type SeatInput,
} from './types.ts';

const VALID_GESTURES = new Set<ControlGesture>([
  'drag',
  'drag-paddle',
  'hold-release',
  'press-release',
  'tap',
  'swipe-lanes',
  'tap-targets',
]);

/**
 * Simulates a realistic human player on Seat 0 by adding a small FIFO
 * visual-motor pipeline lag (`delayTicks` frames at 60Hz) on top of a chosen
 * skill profile, while Seats 1..N use the exact shipped solo bot lineup from
 * `buildMatchSeats()`.
 */
function simulateSoloMatchWithHumanProxy(
  game: AnyMiniGame,
  seed: number,
  humanProfile: BotProfile,
  delayTicks: number,
): { result: RoundResult; finished: boolean; ticks: number } {
  const rng = createRng(seed);
  const humanRng = rng.fork(9973);
  const mode: 'quick' | 'cup' = game.seatCount(1, 'quick') === 1 ? 'cup' : 'quick';
  const totalSeats = game.seatCount(1, mode);
  const seats = buildMatchSeats(totalSeats, 1);

  let state = game.createInitialState(
    {
      seats,
      seed,
      durationSec: game.defaultDurationSec,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode,
    },
    rng,
  );

  const delayQueue: SeatInput[] = [];
  for (let i = 0; i < delayTicks; i++) {
    delayQueue.push(createIdleSeatInput(0));
  }

  let finished = false;
  let ticks = 0;
  let prevDeliveredPressed = false;
  const maxTicks = Math.ceil((game.defaultDurationSec + 12) / FIXED_DT);

  while (!finished && ticks < maxTicks) {
    const rawHuman = game.computeBotInput(state, 0, humanProfile, humanRng);
    let humanInput: SeatInput;
    if (delayTicks > 0) {
      delayQueue.push(rawHuman);
      const delayed = delayQueue.shift() ?? createIdleSeatInput(0);
      // Re-derive clean press/release edges from the delayed stream so pipeline lag
      // never emits phantom duplicate edges while state.pressed hasn't updated yet.
      const justPressed = delayed.pressed && !prevDeliveredPressed;
      const justReleased = !delayed.pressed && prevDeliveredPressed;
      prevDeliveredPressed = delayed.pressed;
      humanInput = {
        ...delayed,
        justPressed,
        justReleased,
        bufferedPress: justPressed,
      };
    } else {
      humanInput = rawHuman;
    }

    const inputs: SeatInput[] = seats.map((seat, idx) =>
      idx === 0
        ? humanInput
        : game.computeBotInput(state, seat.seatIndex, seat.botProfile, rng),
    );
    const res = game.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
    ticks += 1;
  }

  return {
    result: game.getResults(state),
    finished,
    ticks,
  };
}

function getSeatPlacement(result: RoundResult, seatIndex: number): number {
  const myScore = result.scores[seatIndex] ?? 0;
  let strictlyBetter = 0;
  for (let i = 0; i < result.scores.length; i++) {
    if ((result.scores[i] ?? 0) > myScore) {
      strictlyBetter += 1;
    }
  }
  return strictlyBetter + 1;
}

describe('Cross-game playability, invariants, and shipped 1P solo balance', () => {
  it('enforces universal structural contracts across every registered mini-game', () => {
    expect(CORE_GAMES.length).toBeGreaterThanOrEqual(6);
    for (const game of CORE_GAMES) {
      expect(game.implemented, `${game.id} implemented`).toBe(true);
      expect(game.minHumanPlayers, `${game.id} minHumanPlayers`).toBe(1);
      expect(game.defaultDurationSec, `${game.id} duration min`).toBeGreaterThanOrEqual(30);
      expect(game.defaultDurationSec, `${game.id} duration max`).toBeLessThanOrEqual(60);
      expect(VALID_GESTURES.has(game.controlHint.gesture), `${game.id} gesture`).toBe(true);
      expect(typeof game.renderCardArt, `${game.id} renderCardArt`).toBe('function');
      for (let humans = 1; humans <= game.maxHumanPlayers; humans++) {
        expect(game.seatCount(humans, 'quick'), `${game.id} quick seatCount(${humans})`).toBeGreaterThanOrEqual(
          humans,
        );
        expect(game.seatCount(humans, 'cup'), `${game.id} cup seatCount(${humans})`).toBeGreaterThanOrEqual(
          humans,
        );
      }
    }
  });

  it('finishes cleanly with zero NaN/soft-locks when all seats are idle or spamming multi-frame touches', () => {
    for (const game of CORE_GAMES) {
      const modesToTest: readonly ('quick' | 'cup')[] =
        game.seatCount(1, 'quick') !== game.seatCount(1, 'cup')
          ? ['quick', 'cup']
          : ['quick'];

      for (const mode of modesToTest) {
        const totalSeats = game.seatCount(1, mode);
        const seats = buildMatchSeats(totalSeats, totalSeats);

        // 1) Completely idle seats must still terminate cleanly within duration budget
        const idleRng = createRng(4100 + game.id.length + (mode === 'cup' ? 17 : 0));
        let idleState = game.createInitialState(
          {
            seats,
            seed: 4100 + game.id.length + (mode === 'cup' ? 17 : 0),
            durationSec: game.defaultDurationSec,
            arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
            mode,
          },
          idleRng,
        );
        let idleFinished = false;
        const maxTicks = Math.ceil((game.defaultDurationSec + 10) / FIXED_DT);
        for (let t = 0; t < maxTicks && !idleFinished; t++) {
          const res = game.step(
            idleState,
            FIXED_DT,
            seats.map((s) => createIdleSeatInput(s.seatIndex)),
            idleRng,
          );
          idleState = res.state;
          idleFinished = res.finished;
        }
        expect(idleFinished, `${game.id} (${mode}) idle finish`).toBe(true);
        const idleResult = game.getResults(idleState);
        for (const score of idleResult.scores) {
          expect(Number.isFinite(score), `${game.id} (${mode}) idle finite score`).toBe(true);
          expect(score, `${game.id} (${mode}) idle non-negative score`).toBeGreaterThanOrEqual(0);
        }

        // 2) Rapid 5-tick press/release & swirling touch drag stress test
        const spamRng = createRng(5200 + game.id.length + (mode === 'cup' ? 17 : 0));
        let spamState = game.createInitialState(
          {
            seats,
            seed: 5200 + game.id.length + (mode === 'cup' ? 17 : 0),
            durationSec: game.defaultDurationSec,
            arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
            mode,
          },
          spamRng,
        );
        let spamFinished = false;
        for (let t = 0; t < maxTicks && !spamFinished; t++) {
          const phase = t % 10;
          const pressed = phase < 5;
          const justPressed = phase === 0;
          const justReleased = phase === 5;
          const angle = t * 0.25;
          const spamInputs: SeatInput[] = seats.map((s) => {
            const cx = s.seatIndex % 2 === 0 ? 250 : 750;
            const cy = 310;
            const x = cx + Math.cos(angle + s.seatIndex) * 90;
            const y = cy + Math.sin(angle + s.seatIndex) * 90;
            return {
              seatIndex: s.seatIndex,
              pressed,
              justPressed,
              justReleased,
              bufferedPress: justPressed,
              holdSec: pressed ? phase * FIXED_DT : 0,
              pointerActive: true,
              x,
              y,
              originX: cx,
              originY: cy,
              dx: Math.cos(angle) * 6,
              dy: Math.sin(angle) * 6,
              relativeDrag: game.inputMode === 'drag-halves',
              laneDelta:
                game.inputMode === 'swipe-lanes'
                  ? t % 17 === 0
                    ? 1
                    : t % 23 === 0
                      ? -1
                      : 0
                  : 0,
            };
          });
          const res = game.step(spamState, FIXED_DT, spamInputs, spamRng);
          spamState = res.state;
          spamFinished = res.finished;
        }
        expect(spamFinished, `${game.id} (${mode}) stress finish`).toBe(true);
        const spamResult = game.getResults(spamState);
        for (const score of spamResult.scores) {
          expect(Number.isFinite(score), `${game.id} (${mode}) stress finite score`).toBe(true);
          expect(score, `${game.id} (${mode}) stress non-negative score`).toBeGreaterThanOrEqual(0);
        }
      }
    }
  }, 15_000);

  it(
    'shipped 1P solo lineup: realistic casual human is competitive and 6yo clumsy proxy scores & avoids perpetual last place',
    () => {
      const casualTrials = 28;
      const clumsyTrials = 24;
      const failures: string[] = [];
      const reportLines: string[] = [];

      for (const game of CORE_GAMES) {
        const totalSeats = game.seatCount(1);

        // 1) Delayed casual human proxy (2-tick / ~33ms pipeline lag) vs shipped 1P bots
        let casualWins = 0;
        let casualDeadLast = 0;
        let casualScoreSum = 0;
        let botScoreSum = 0;

        for (let i = 0; i < casualTrials; i++) {
          const { result, finished } = simulateSoloMatchWithHumanProxy(
            game,
            8100 + i * 31,
            'casual',
            2,
          );
          expect(finished, `${game.id} casual trial ${i} finished`).toBe(true);
          expect(
            result.durationSec,
            `${game.id} casual trial ${i} duration`,
          ).toBeLessThanOrEqual(game.defaultDurationSec + 5);

          const place = getSeatPlacement(result, 0);
          if (place === 1) casualWins += 1;
          if (place === totalSeats) casualDeadLast += 1;

          casualScoreSum += result.scores[0] ?? 0;
          let botsMean = 0;
          for (let s = 1; s < totalSeats; s++) {
            botsMean += result.scores[s] ?? 0;
          }
          botScoreSum += botsMean / Math.max(1, totalSeats - 1);
        }

        const casualWinRate = casualWins / casualTrials;
        const casualLastRate = casualDeadLast / casualTrials;
        const avgCasualHuman = casualScoreSum / casualTrials;
        const avgBots = botScoreSum / casualTrials;

        // 2) 6yo clumsy kid proxy vs shipped 1P bots: always scores and beats bots in some matches
        let clumsyScoreSum = 0;
        let clumsyNotLast = 0;
        for (let i = 0; i < clumsyTrials; i++) {
          const { result, finished } = simulateSoloMatchWithHumanProxy(
            game,
            9100 + i * 37,
            'clumsy',
            0,
          );
          expect(finished, `${game.id} clumsy trial ${i} finished`).toBe(true);
          clumsyScoreSum += result.scores[0] ?? 0;
          const myClumsyScore = result.scores[0] ?? 0;
          const minBotScore = Math.min(...result.scores.slice(1));
          if (myClumsyScore > minBotScore) {
            clumsyNotLast += 1;
          }
        }

        const avgClumsy = clumsyScoreSum / clumsyTrials;
        const clumsyNotLastRate = clumsyNotLast / clumsyTrials;

        reportLines.push(
          `${game.id.padEnd(15)} | casualWin=${(casualWinRate * 100).toFixed(0)}% last=${(casualLastRate * 100).toFixed(0)}% avg=${avgCasualHuman.toFixed(1)} vs bots=${avgBots.toFixed(1)} | clumsyAvg=${avgClumsy.toFixed(1)} notLast=${(clumsyNotLastRate * 100).toFixed(0)}%`,
        );

        const minWin = totalSeats === 2 ? 0.25 : 0.2;
        const maxLast = totalSeats === 2 ? 0.72 : 0.35;
        if (casualWinRate < minWin) {
          failures.push(`${game.id}: delayed casual win rate ${(casualWinRate * 100).toFixed(1)}% < ${minWin * 100}%`);
        }
        if (casualLastRate > maxLast) {
          failures.push(`${game.id}: delayed casual last rate ${(casualLastRate * 100).toFixed(1)}% > ${maxLast * 100}%`);
        }
        if (avgCasualHuman < avgBots * 0.7) {
          failures.push(`${game.id}: delayed casual avg ${avgCasualHuman.toFixed(1)} < 70% of bots ${avgBots.toFixed(1)}`);
        }
        if (avgClumsy <= 0) {
          failures.push(`${game.id}: clumsy avg score ${avgClumsy.toFixed(1)} <= 0`);
        }
        if (totalSeats > 2 && clumsyNotLastRate < 0.3) {
          failures.push(`${game.id}: clumsy not-last rate ${(clumsyNotLastRate * 100).toFixed(1)}% < 30%`);
        }
      }

      if (failures.length > 0) {
        throw new Error(`Solo playability balance failures:\n${failures.join('\n')}\n\nSummary:\n${reportLines.join('\n')}`);
      }
    },
    60_000,
  );
});
