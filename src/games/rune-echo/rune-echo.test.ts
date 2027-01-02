import { describe, expect, it } from 'vitest';
import { buildMatchSeats } from '../../app/seats.ts';
import { FIXED_DT } from '../../engine/loop.ts';
import { createRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  createIdleSeatInput,
  type BotProfile,
  type GameEvent,
  type SeatInput,
} from '../types.ts';
import { getEchoCountdownFrac, runeEchoGame } from './index.ts';
import {
  getRuneCircleForSeat,
  RUNE_ECHO_DURATION_SEC,
  type RuneEchoState,
  type RuneId,
} from './types.ts';

function runDuelSim(
  profiles: [BotProfile, BotProfile],
  seed: number,
): { scores: readonly number[]; durationSec: number } {
  const rng = createRng(seed);
  const seats = buildMatchSeats(2, 0).map((s, idx) => ({
    ...s,
    botProfile: profiles[idx] ?? 'casual',
  }));
  let state = runeEchoGame.createInitialState(
    {
      seats,
      seed,
      durationSec: RUNE_ECHO_DURATION_SEC,
      arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
      mode: 'quick',
    },
    rng,
  );
  let finished = false;
  const maxTicks = Math.ceil((RUNE_ECHO_DURATION_SEC + 5) / FIXED_DT);
  for (let t = 0; t < maxTicks && !finished; t++) {
    const inputs = seats.map((s) =>
      runeEchoGame.computeBotInput(state, s.seatIndex, s.botProfile, rng),
    );
    const res = runeEchoGame.step(state, FIXED_DT, inputs, rng);
    state = res.state;
    finished = res.finished;
  }
  expect(finished).toBe(true);
  const results = runeEchoGame.getResults(state);
  return { scores: results.scores, durationSec: results.durationSec };
}

describe('Rune Echo mini-game', () => {
  it('configures 1P Quick Play as pure 1-seat solo with Solo Personal Best, and Cup/2P as 2-seat duel', () => {
    expect(runeEchoGame.maxHumanPlayers).toBe(2);
    expect(runeEchoGame.inputMode).toBe('tap-targets');
    expect(runeEchoGame.soloHighScore).toBe(true);
    expect(runeEchoGame.seatCount(1, 'quick')).toBe(1);
    expect(runeEchoGame.seatCount(1, 'cup')).toBe(2);
    expect(runeEchoGame.seatCount(2, 'quick')).toBe(2);
    expect(runeEchoGame.seatCount(2, 'cup')).toBe(2);
  });

  it('plays musical rune notes during Watch, ignores eager early taps without penalty, and awards score + escalation on Echo', () => {
    const rng = createRng(4242);
    const seats = buildMatchSeats(1, 1);
    let state = runeEchoGame.createInitialState(
      {
        seats,
        seed: 4242,
        durationSec: RUNE_ECHO_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneEchoState;

    const watchEvents: GameEvent[] = [];
    const circle = getRuneCircleForSeat(true, 0);

    // Step through Watch phase while sending an eager early tap on tick 5
    for (let t = 0; t < 240 && state.phase === 'watch'; t++) {
      const input: SeatInput =
        t === 5
          ? {
              ...createIdleSeatInput(0),
              pressed: true,
              justPressed: true,
              tapPoints: [{ x: circle.stones[0].x, y: circle.stones[0].y }],
            }
          : createIdleSeatInput(0);
      const res = runeEchoGame.step(state, FIXED_DT, [input], rng);
      state = res.state as RuneEchoState;
      watchEvents.push(...res.events);
    }

    expect(state.phase).toBe('echo');
    expect(state.sequence.length).toBe(2);
    expect(state.seats[0]!.score).toBe(0);
    expect(state.seats[0]!.attempt).toBe('echoing');

    const watchNotes = watchEvents.filter((e) => e.type === 'rune-note' && e.phase === 'watch');
    expect(watchNotes.length).toBe(2);

    // Echo back the exact sequence via tapPoints
    const echoEvents: GameEvent[] = [];
    for (const noteId of state.sequence) {
      const stone = circle.stones[noteId];
      const tapInput: SeatInput = {
        ...createIdleSeatInput(0),
        pressed: true,
        justPressed: true,
        x: stone.x,
        y: stone.y,
        tapPoints: [{ x: stone.x, y: stone.y }],
      };
      const res = runeEchoGame.step(state, FIXED_DT, [tapInput], rng);
      state = res.state as RuneEchoState;
      echoEvents.push(...res.events);
    }

    expect(state.seats[0]!.attempt).toBe('cleared');
    // 2 notes (+2) + clear bonus (+2) = 4 points
    expect(state.seats[0]!.score).toBe(4);
    expect(state.seats[0]!.streak).toBe(1);
    expect(state.phase).toBe('celebrate');

    // Echo rune-note cues + clearChord on final note + silentAudio score/sparkle so melody stays pure
    const echoNotes = echoEvents.filter((e) => e.type === 'rune-note' && e.phase === 'echo');
    expect(echoNotes.length).toBe(2);
    expect(echoNotes[1]?.type === 'rune-note' && echoNotes[1].clearChord).toBe(true);
    for (const ev of echoEvents) {
      if (ev.type === 'score' || ev.type === 'sparkle') {
        expect(ev.silentAudio).toBe(true);
      }
    }

    // Advance past celebrate into Wave 2 -> sequence escalates to length 3
    for (let t = 0; t < 60 && state.phase === 'celebrate'; t++) {
      const res = runeEchoGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
      state = res.state as RuneEchoState;
    }
    expect(state.phase).toBe('watch');
    expect(state.waveNumber).toBe(2);
    expect(state.sequence.length).toBe(3);
  });

  it('never deducts points on a wrong tap and reveals a friendly hint on the expected runestone', () => {
    const rng = createRng(9001);
    const seats = buildMatchSeats(1, 1);
    let state = runeEchoGame.createInitialState(
      {
        seats,
        seed: 9001,
        durationSec: RUNE_ECHO_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneEchoState;

    for (let t = 0; t < 240 && state.phase === 'watch'; t++) {
      const res = runeEchoGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
      state = res.state as RuneEchoState;
    }
    expect(state.phase).toBe('echo');

    const expected = state.sequence[0]!;
    const wrong = ((expected + 1) % 4) as RuneId;
    const circle = getRuneCircleForSeat(true, 0);
    const wrongStone = circle.stones[wrong];

    const res = runeEchoGame.step(
      state,
      FIXED_DT,
      [
        {
          ...createIdleSeatInput(0),
          pressed: true,
          justPressed: true,
          tapPoints: [{ x: wrongStone.x, y: wrongStone.y }],
        },
      ],
      rng,
    );
    state = res.state as RuneEchoState;

    expect(state.seats[0]!.score).toBe(0);
    expect(state.seats[0]!.attempt).toBe('missed');
    expect(state.seats[0]!.hintStoneIndex).toBe(expected);
    expect(state.seats[0]!.wrongStoneIndex).toBe(wrong);
    expect(res.events.some((e) => e.type === 'oops')).toBe(true);
    expect(res.events.some((e) => e.type === 'score')).toBe(false);
  });

  it('guards against two-finger chord bounces on the just-matched stone while allowing intentional repeats', () => {
    const rng = createRng(4242);
    const seats = buildMatchSeats(1, 1);
    let state = runeEchoGame.createInitialState(
      {
        seats,
        seed: 4242,
        durationSec: RUNE_ECHO_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneEchoState;

    for (let t = 0; t < 240 && state.phase === 'watch'; t++) {
      const res = runeEchoGame.step(state, FIXED_DT, [createIdleSeatInput(0)], rng);
      state = res.state as RuneEchoState;
    }
    expect(state.phase).toBe('echo');

    const circle = getRuneCircleForSeat(true, 0);
    const first = state.sequence[0]!;
    const second = state.sequence[1]!;
    expect(first).not.toBe(second);

    // Two simultaneous fingers landing on Stone[first] in the same tick must NOT fail step 2
    const stFirst = circle.stones[first];
    const bounceRes = runeEchoGame.step(
      state,
      FIXED_DT,
      [
        {
          ...createIdleSeatInput(0),
          pressed: true,
          justPressed: true,
          tapPoints: [
            { x: stFirst.x, y: stFirst.y },
            { x: stFirst.x + 2, y: stFirst.y - 2 },
          ],
        },
      ],
      rng,
    );
    state = bounceRes.state as RuneEchoState;
    expect(state.seats[0]!.attempt).toBe('echoing');
    expect(state.seats[0]!.echoProgress).toBe(1);
    expect(bounceRes.events.some((e) => e.type === 'oops')).toBe(false);

    // Tapping the real second stone still clears the wave cleanly
    const stSecond = circle.stones[second];
    const clearRes = runeEchoGame.step(
      state,
      FIXED_DT,
      [
        {
          ...createIdleSeatInput(0),
          pressed: true,
          justPressed: true,
          tapPoints: [{ x: stSecond.x, y: stSecond.y }],
        },
      ],
      rng,
    );
    state = clearRes.state as RuneEchoState;
    expect(state.seats[0]!.attempt).toBe('cleared');
  });

  it('keeps the 2P countdown ring continuous when the faster seat finishes first', () => {
    const rng = createRng(7777);
    const seats = buildMatchSeats(2, 2);
    let state = runeEchoGame.createInitialState(
      {
        seats,
        seed: 7777,
        durationSec: RUNE_ECHO_DURATION_SEC,
        arena: { width: ARENA_WIDTH, height: ARENA_HEIGHT },
        mode: 'quick',
      },
      rng,
    ) as RuneEchoState;

    for (let t = 0; t < 240 && state.phase === 'watch'; t++) {
      const res = runeEchoGame.step(
        state,
        FIXED_DT,
        [createIdleSeatInput(0), createIdleSeatInput(1)],
        rng,
      );
      state = res.state as RuneEchoState;
    }
    expect(state.phase).toBe('echo');

    // Advance 0.5s into Echo, measure countdown fraction right before Seat 0 clears
    for (let t = 0; t < 30; t++) {
      const res = runeEchoGame.step(
        state,
        FIXED_DT,
        [createIdleSeatInput(0), createIdleSeatInput(1)],
        rng,
      );
      state = res.state as RuneEchoState;
    }
    const fracBefore = getEchoCountdownFrac(state);

    const circle0 = getRuneCircleForSeat(false, 0);
    for (const id of state.sequence) {
      const st = circle0.stones[id];
      const res = runeEchoGame.step(
        state,
        FIXED_DT,
        [
          {
            ...createIdleSeatInput(0),
            pressed: true,
            justPressed: true,
            tapPoints: [{ x: st.x, y: st.y }],
          },
          createIdleSeatInput(1),
        ],
        rng,
      );
      state = res.state as RuneEchoState;
    }
    const fracAfter = getEchoCountdownFrac(state);
    expect(state.seats[0]!.attempt).toBe('cleared');
    expect(state.seats[1]!.attempt).toBe('echoing');
    // Countdown ring must remain continuous with zero sudden snap backward
    expect(Math.abs(fracBefore - fracAfter)).toBeLessThan(0.06);
  });

  it('preserves clear expert > casual > clumsy skill hierarchy and 2-seat symmetry across Monte Carlo trials', () => {
    let expertSum = 0;
    let casualSum = 0;
    let clumsySum = 0;
    const trials = 20;

    for (let i = 0; i < trials; i++) {
      const ec = runDuelSim(['expert', 'casual'], 3000 + i * 19);
      expertSum += ec.scores[0]!;
      casualSum += ec.scores[1]!;

      const cc = runDuelSim(['casual', 'clumsy'], 4000 + i * 23);
      clumsySum += cc.scores[1]!;
    }

    const avgExpert = expertSum / trials;
    const avgCasual = casualSum / trials;
    const avgClumsy = clumsySum / trials;

    expect(avgExpert).toBeGreaterThan(avgCasual * 1.15);
    expect(avgCasual).toBeGreaterThan(avgClumsy * 1.15);
    expect(avgClumsy).toBeGreaterThan(6);

    // Seat symmetry check (2 casual bots)
    let seat0Total = 0;
    let seat1Total = 0;
    for (let i = 0; i < 24; i++) {
      const sym = runDuelSim(['casual', 'casual'], 6000 + i * 29);
      seat0Total += sym.scores[0]!;
      seat1Total += sym.scores[1]!;
    }
    const mean = (seat0Total + seat1Total) / 2;
    expect(Math.abs(seat0Total - seat1Total) / Math.max(1, mean)).toBeLessThan(0.2);
  });
});
