import { PALETTE } from '../../art/index.ts';
import type { SeededRng } from '../../engine/rng.ts';
import {
  computeRankings,
  createIdleSeatInput,
  defineMiniGame,
  type BotProfile,
  type GameEvent,
  type GameHudState,
  type RoundConfig,
  type RoundResult,
  type SeatInput,
  type StepResult,
} from '../types.ts';
import { renderRuneEcho, renderRuneEchoCardArt } from './render.ts';
import {
  getRuneCircleForSeat,
  RUNE_ECHO_DURATION_SEC,
  RUNE_ECHO_FRENZY_SEC,
  RUNE_STONE_SPECS,
  RUNE_TAP_HIT_MULT,
  type RuneEchoSeatState,
  type RuneEchoState,
  type RuneId,
} from './types.ts';

const BOT_STEP_EPS = 1 / 60;
const SOLO_MAX_SEQ_LEN = 7;
const DUEL_MAX_SEQ_LEN = 6;
const STONE_FLASH_SEC = 0.34;
const CELEBRATE_CLEAR_SEC = 0.56;
const CELEBRATE_MISS_SEC = 0.78;
const WATCH_LEAD_IN_SEC = 0.34;
const DOUBLE_TAP_BOUNCE_GUARD_SEC = 0.085;
const TRAILING_TAP_EXTEND_SEC = 0.45;

/** Deterministic unit hash in [0, 1) for pure, zero-mutation bot decision making. */
function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0xc2b2ae35);
  h = Math.imul(h ^ (c + 0x27d4eb2d), 0x165667b1);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function createSeatState(seatIndex: number, isBot: boolean): RuneEchoSeatState {
  return {
    seatIndex,
    isBot,
    score: 0,
    streak: 0,
    maxStreak: 0,
    wavesCleared: 0,
    notesMatched: 0,
    swiftBonuses: 0,
    attempt: 'echoing',
    echoProgress: 0,
    echoStepTimer: 0,
    lastMatchedStone: null,
    stoneFlash: [0, 0, 0, 0],
    wrongStoneIndex: null,
    wrongFlashTimer: 0,
    hintStoneIndex: null,
    clearedFlashTimer: 0,
    swiftAwarded: false,
  };
}

function generateSequence(length: number, waveNumber: number, rng: SeededRng): RuneId[] {
  const seq: RuneId[] = [];
  for (let i = 0; i < length; i++) {
    let candidate = rng.int(0, 3) as RuneId;
    // On Wave 1 keep the 2-note opener distinct so a 6yo sees a clear two-stone dance
    if (waveNumber === 1 && i > 0 && candidate === seq[i - 1]) {
      candidate = ((candidate + rng.int(1, 3)) % 4) as RuneId;
    }
    // Never repeat the exact same stone 3 times in a row
    if (i >= 2 && candidate === seq[i - 1] && candidate === seq[i - 2]) {
      candidate = ((candidate + rng.int(1, 3)) % 4) as RuneId;
    }
    seq.push(candidate);
  }
  return seq;
}

function startWatchWave(state: RuneEchoState, rng: SeededRng, events?: GameEvent[]): void {
  const maxLen = state.isSolo ? SOLO_MAX_SEQ_LEN : DUEL_MAX_SEQ_LEN;
  const clampedLen = Math.max(2, Math.min(maxLen, state.targetLength));
  state.targetLength = clampedLen;
  state.sequence = generateSequence(clampedLen, state.waveNumber, rng);
  state.phase = 'watch';
  state.watchIndex = 0;
  state.watchTimer = 0;
  state.watchLeadInSec = state.waveNumber === 1 ? 0.24 : WATCH_LEAD_IN_SEC;
  state.watchStepOnSec = Math.max(
    0.27,
    0.42 - (state.waveNumber - 1) * 0.016 - (state.frenzy ? 0.04 : 0),
  );
  state.watchStepGapSec = Math.max(0.1, 0.16 - (state.waveNumber - 1) * 0.008);
  state.watchActive = false;
  state.echoElapsedSec = 0;
  const baseLimit = 2.6 + clampedLen * 0.92;
  state.echoLimitSec = baseLimit;
  state.echoBaseLimitSec = baseLimit;
  state.echoRingAnchorFrac = 1;
  state.echoRingAnchorElapsed = 0;
  state.maxWaveLength = Math.max(state.maxWaveLength, clampedLen);
  state.swiftClaimed = false;
  state.celebrateTimer = 0;

  for (const seat of state.seats) {
    seat.attempt = 'echoing';
    seat.echoProgress = 0;
    seat.echoStepTimer = 0;
    seat.lastMatchedStone = null;
    seat.wrongStoneIndex = null;
    seat.wrongFlashTimer = 0;
    seat.hintStoneIndex = null;
    seat.clearedFlashTimer = 0;
    seat.swiftAwarded = false;
  }

  // If lead-in is already 0, light the first note cleanly
  if (state.watchLeadInSec <= 0 && events) {
    triggerWatchStep(state, events);
  }
}

function triggerWatchStep(state: RuneEchoState, events: GameEvent[]): void {
  const noteId = state.sequence[state.watchIndex];
  if (noteId === undefined) return;
  state.watchActive = true;
  state.watchTimer = 0;

  const spec = RUNE_STONE_SPECS[noteId];
  for (const seat of state.seats) {
    const circle = getRuneCircleForSeat(state.isSolo, seat.seatIndex);
    const stone = circle.stones[noteId];
    state.ripples.push({
      x: stone.x,
      y: stone.y,
      age: 0,
      maxAge: 0.42,
      color: spec.light,
      kind: 'watch',
    });
  }

  events.push({
    type: 'rune-note',
    noteIndex: noteId,
    phase: 'watch',
  });
}

function enterEchoPhase(state: RuneEchoState): void {
  state.phase = 'echo';
  state.watchActive = false;
  state.echoElapsedSec = 0;
  state.echoRingAnchorFrac = 1;
  state.echoRingAnchorElapsed = 0;
  for (const seat of state.seats) {
    seat.attempt = 'echoing';
    seat.echoProgress = 0;
    seat.echoStepTimer = 0;
    seat.lastMatchedStone = null;
  }
}

export function getEchoCountdownFrac(state: RuneEchoState): number {
  const span = Math.max(0.05, state.echoLimitSec - state.echoRingAnchorElapsed);
  const progress = Math.max(0, Math.min(1, (state.echoElapsedSec - state.echoRingAnchorElapsed) / span));
  return Math.max(0, Math.min(1, state.echoRingAnchorFrac * (1 - progress)));
}

function enterCelebratePhase(state: RuneEchoState): void {
  state.phase = 'celebrate';
  state.watchActive = false;
  const anyMissed = state.seats.some((s) => s.attempt !== 'cleared');
  state.celebrateTimer = 0;
  state.celebrateDurationSec = anyMissed ? CELEBRATE_MISS_SEC : CELEBRATE_CLEAR_SEC;
}

function findTappedStone(
  state: RuneEchoState,
  seatIndex: number,
  x: number,
  y: number,
): RuneId | null {
  const circle = getRuneCircleForSeat(state.isSolo, seatIndex);
  let bestId: RuneId | null = null;
  let bestDistSq = Infinity;

  for (const stone of circle.stones) {
    const maxR = stone.radius * RUNE_TAP_HIT_MULT;
    const dx = x - stone.x;
    const dy = y - stone.y;
    const dSq = dx * dx + dy * dy;
    if (dSq <= maxR * maxR && dSq < bestDistSq) {
      bestDistSq = dSq;
      bestId = stone.id;
    }
  }

  return bestId;
}

function resolveSeatTap(
  state: RuneEchoState,
  seat: RuneEchoSeatState,
  x: number,
  y: number,
  events: GameEvent[],
): void {
  // Eager taps during Watch never punish a 6yo — show a soft frost ripple and ignore
  if (state.phase === 'watch') {
    if (!seat.isBot) {
      state.ripples.push({
        x,
        y,
        age: 0,
        maxAge: 0.28,
        color: 'rgba(198, 232, 255, 0.72)',
        kind: 'early',
      });
    }
    return;
  }

  if (state.phase !== 'echo' || seat.attempt !== 'echoing') {
    return;
  }

  const tappedId = findTappedStone(state, seat.seatIndex, x, y);
  if (tappedId === null) {
    return;
  }

  const circle = getRuneCircleForSeat(state.isSolo, seat.seatIndex);
  const stone = circle.stones[tappedId];
  const spec = RUNE_STONE_SPECS[tappedId];
  const expectedId = state.sequence[seat.echoProgress];
  if (expectedId === undefined) return;

  if (tappedId === expectedId) {
    seat.stoneFlash[tappedId] = STONE_FLASH_SEC;
    seat.lastMatchedStone = tappedId;
    seat.echoProgress += 1;
    seat.echoStepTimer = 0;
    seat.notesMatched += 1;

    const mult = state.frenzy ? 2 : 1;
    const notePts = 1 * mult;
    seat.score += notePts;

    // Gentle flow extension for a trailing player still accurately tapping after rival cleared
    if (!state.isSolo && state.swiftClaimed && seat.echoProgress < state.sequence.length) {
      const currentFrac = getEchoCountdownFrac(state);
      const extended = Math.min(state.echoBaseLimitSec, state.echoLimitSec + TRAILING_TAP_EXTEND_SEC);
      if (extended > state.echoLimitSec) {
        state.echoRingAnchorFrac = currentFrac;
        state.echoRingAnchorElapsed = state.echoElapsedSec;
        state.echoLimitSec = extended;
      }
    }

    state.ripples.push({
      x: stone.x,
      y: stone.y,
      age: 0,
      maxAge: 0.42,
      color: spec.light,
      kind: 'correct',
    });

    const completedWave = seat.echoProgress >= state.sequence.length;

    // Pure musical note carries audio & light tactile feedback; final note adds staggered C-pentatonic chord
    events.push({
      type: 'rune-note',
      noteIndex: tappedId,
      phase: 'echo',
      seatIndex: seat.seatIndex,
      isBot: seat.isBot,
      clearChord: completedWave,
    });
    events.push({
      type: 'score',
      seatIndex: seat.seatIndex,
      delta: notePts,
      x: stone.x,
      y: stone.y - 16,
      streak: seat.streak,
      silentAudio: true,
    });

    if (completedWave) {
      // Full sequence echoed cleanly!
      seat.attempt = 'cleared';
      seat.wavesCleared += 1;
      seat.streak += 1;
      if (seat.streak > seat.maxStreak) {
        seat.maxStreak = seat.streak;
      }
      seat.clearedFlashTimer = 0.56;

      let clearBonus = state.sequence.length * mult;
      // Every 3rd consecutive clean wave awards an Aurora Harmonic bonus (+2, or +4 in Frenzy)
      if (seat.streak % 3 === 0) {
        clearBonus += 2 * mult;
      }
      // First player to finish cleanly in a 2-seat duel earns +1 Swift Echo bonus
      if (!state.isSolo && !state.swiftClaimed) {
        state.swiftClaimed = true;
        seat.swiftAwarded = true;
        seat.swiftBonuses += 1;
        clearBonus += 1;
        // Scale remaining grace smoothly with sequence length so a 6yo still has room to finish
        const scaledGrace = Math.max(2.6, 1.35 + state.sequence.length * 0.55);
        const trimmedLimit = Math.min(state.echoLimitSec, state.echoElapsedSec + scaledGrace);
        if (trimmedLimit < state.echoLimitSec) {
          state.echoRingAnchorFrac = getEchoCountdownFrac(state);
          state.echoRingAnchorElapsed = state.echoElapsedSec;
          state.echoLimitSec = trimmedLimit;
        }
      }

      seat.score += clearBonus;
      for (let i = 0; i < 4; i++) {
        seat.stoneFlash[i] = Math.max(seat.stoneFlash[i]!, 0.36);
      }

      state.ripples.push({
        x: circle.centerX,
        y: circle.centerY,
        age: 0,
        maxAge: 0.55,
        color: PALETTE.gold,
        kind: 'clear',
      });

      events.push({
        type: 'score',
        seatIndex: seat.seatIndex,
        delta: clearBonus,
        x: circle.centerX,
        y: circle.centerY - 10,
        label: seat.swiftAwarded ? `★ +${clearBonus}` : `+${clearBonus}`,
        streak: Math.min(6, seat.streak),
        // C-major pentatonic harmony chord on `rune-note` (clearChord: true) carries the clear audio cleanly
        silentAudio: true,
      });
      events.push({
        type: 'sparkle',
        x: circle.centerX,
        y: circle.centerY,
        color: PALETTE.goldLight,
        count: 14,
        silentAudio: true,
      });
    }
  } else {
    // Guard against two-finger chord / touch bounce on the stone just matched (< 85ms)
    if (
      seat.lastMatchedStone === tappedId &&
      seat.echoStepTimer < DOUBLE_TAP_BOUNCE_GUARD_SEC
    ) {
      return;
    }

    // Gentle non-punishing miss (zero negative score, friendly golden hint on the expected stone)
    seat.attempt = 'missed';
    seat.streak = 0;
    seat.wrongStoneIndex = tappedId;
    seat.wrongFlashTimer = 0.55;
    seat.hintStoneIndex = expectedId;

    state.ripples.push({
      x: stone.x,
      y: stone.y,
      age: 0,
      maxAge: 0.48,
      color: '#6E5A7B',
      kind: 'miss',
    });

    if (!seat.isBot) {
      events.push({
        type: 'bonk',
        x: stone.x,
        y: stone.y,
        intensity: 0.72,
        seatIndex: seat.seatIndex,
      });
      events.push({
        type: 'oops',
        x: stone.x,
        y: stone.y,
        seatIndex: seat.seatIndex,
      });
    }
  }
}

function createInitialRuneEchoState(config: RoundConfig, rng: SeededRng): RuneEchoState {
  const seatCount = Math.max(1, Math.min(2, config.seats.length));
  const isSolo = seatCount === 1;
  const seats: RuneEchoSeatState[] = [];
  for (let i = 0; i < seatCount; i++) {
    const cfg = config.seats[i];
    seats.push(createSeatState(i, cfg ? cfg.isBot : i > 0));
  }

  const state: RuneEchoState = {
    seed: config.seed >>> 0,
    isSolo,
    seatCount,
    seats,
    ripples: [],
    phase: 'watch',
    waveNumber: 1,
    targetLength: 2,
    sequence: [],
    watchIndex: 0,
    watchTimer: 0,
    watchStepOnSec: 0.42,
    watchStepGapSec: 0.16,
    watchLeadInSec: 0.24,
    watchActive: false,
    echoElapsedSec: 0,
    echoLimitSec: 4.5,
    echoBaseLimitSec: 4.5,
    echoRingAnchorFrac: 1,
    echoRingAnchorElapsed: 0,
    swiftClaimed: false,
    maxWaveLength: 2,
    celebrateTimer: 0,
    celebrateDurationSec: CELEBRATE_CLEAR_SEC,
    elapsedSec: 0,
    durationSec: config.durationSec || RUNE_ECHO_DURATION_SEC,
    frenzy: false,
    frenzyTriggered: false,
    lastCountdownSec: 4,
    finished: false,
  };

  startWatchWave(state, rng);
  return state;
}

function stepRuneEcho(
  state: RuneEchoState,
  dt: number,
  inputs: readonly SeatInput[],
  rng: SeededRng,
): StepResult<RuneEchoState> {
  if (state.finished) {
    return { state, events: [], finished: true };
  }

  const events: GameEvent[] = [];
  state.elapsedSec += dt;

  const timeLeft = Math.max(0, state.durationSec - state.elapsedSec);
  if (!state.frenzyTriggered && timeLeft <= RUNE_ECHO_FRENZY_SEC) {
    state.frenzy = true;
    state.frenzyTriggered = true;
    events.push({ type: 'frenzy_start' });
  }

  const wholeLeft = Math.ceil(timeLeft);
  if (wholeLeft <= 3 && wholeLeft >= 1 && wholeLeft < state.lastCountdownSec) {
    state.lastCountdownSec = wholeLeft;
    events.push({ type: 'countdown', secondsLeft: wholeLeft });
  }

  // Decay per-seat visual flash timers
  for (const seat of state.seats) {
    for (let i = 0; i < 4; i++) {
      if (seat.stoneFlash[i]! > 0) {
        seat.stoneFlash[i] = Math.max(0, seat.stoneFlash[i]! - dt);
      }
    }
    if (seat.wrongFlashTimer > 0) {
      seat.wrongFlashTimer = Math.max(0, seat.wrongFlashTimer - dt);
    }
    if (seat.clearedFlashTimer > 0) {
      seat.clearedFlashTimer = Math.max(0, seat.clearedFlashTimer - dt);
    }
  }

  // Process direct canvas taps BEFORE watch -> echo transition so an eager tap on the
  // final rendered watch tick is never punished as a miss in echo!
  for (const seat of state.seats) {
    const input = inputs[seat.seatIndex];
    if (!input) continue;

    if (input.tapPoints && input.tapPoints.length > 0) {
      for (const pt of input.tapPoints) {
        resolveSeatTap(state, seat, pt.x, pt.y, events);
      }
    } else if (input.justPressed) {
      resolveSeatTap(state, seat, input.x, input.y, events);
    }
  }

  // Advance phase state machine
  if (state.phase === 'watch') {
    if (state.watchLeadInSec > 0) {
      state.watchLeadInSec -= dt;
      if (state.watchLeadInSec <= 0) {
        state.watchLeadInSec = 0;
        triggerWatchStep(state, events);
      }
    } else {
      state.watchTimer += dt;
      if (state.watchActive) {
        if (state.watchTimer >= state.watchStepOnSec) {
          state.watchActive = false;
          state.watchTimer = 0;
        }
      } else if (state.watchTimer >= state.watchStepGapSec) {
        state.watchIndex += 1;
        if (state.watchIndex < state.sequence.length) {
          triggerWatchStep(state, events);
        } else {
          enterEchoPhase(state);
        }
      }
    }
  } else if (state.phase === 'echo') {
    state.echoElapsedSec += dt;
    for (const seat of state.seats) {
      if (seat.attempt === 'echoing') {
        seat.echoStepTimer += dt;
      }
    }
  } else if (state.phase === 'celebrate') {
    state.celebrateTimer += dt;
    if (state.celebrateTimer >= state.celebrateDurationSec && timeLeft > 0.7) {
      const anyCleared = state.seats.some((s) => s.attempt === 'cleared');
      if (anyCleared) {
        state.targetLength += 1;
      } else {
        state.targetLength = Math.max(2, state.targetLength - 1);
      }
      state.waveNumber += 1;
      startWatchWave(state, rng, events);
    }
  }

  // End echo phase promptly once all seats finish or window expires
  if (state.phase === 'echo') {
    const allDone = state.seats.every((s) => s.attempt !== 'echoing');
    if (allDone || state.echoElapsedSec >= state.echoLimitSec) {
      for (const seat of state.seats) {
        if (seat.attempt === 'echoing') {
          seat.attempt = 'missed';
          seat.streak = 0;
          const expectedId = state.sequence[seat.echoProgress];
          if (expectedId !== undefined) {
            seat.hintStoneIndex = expectedId;
          }
        }
      }
      enterCelebratePhase(state);
    }
  }

  // Update visual ripples
  for (let i = state.ripples.length - 1; i >= 0; i--) {
    const r = state.ripples[i]!;
    r.age += dt;
    if (r.age >= r.maxAge) {
      state.ripples.splice(i, 1);
    }
  }

  if (state.elapsedSec >= state.durationSec) {
    state.finished = true;
    events.push({ type: 'horn', kind: 'finish' });
  }

  return { state, events, finished: state.finished };
}

function computeRuneEchoBotInput(
  state: RuneEchoState,
  seatIndex: number,
  profile: BotProfile,
  _rng: SeededRng,
): SeatInput {
  const idle = createIdleSeatInput(seatIndex);
  const seat = state.seats[seatIndex];
  if (!seat || state.finished || state.phase !== 'echo' || seat.attempt !== 'echoing') {
    return idle;
  }

  const expectedId = state.sequence[seat.echoProgress];
  if (expectedId === undefined) return idle;

  // Profile parameters calibrated for realistic human recall cadence & expert > casual > clumsy hierarchy
  const params =
    profile === 'expert'
      ? { minStep: 0.24, maxStep: 0.38, errPerStep: 0.03 }
      : profile === 'casual'
        ? { minStep: 0.44, maxStep: 0.72, errPerStep: 0.1 }
        : { minStep: 0.66, maxStep: 1.04, errPerStep: 0.22 };

  const stepKey = state.waveNumber * 31 + seat.echoProgress * 7 + seatIndex * 13;
  const delayRoll = hash01(state.seed, stepKey, 41);
  // First step in an echo wave gets a tiny natural human reaction lift
  const firstStepLift = seat.echoProgress === 0 ? 0.12 : 0;
  const targetDelay =
    params.minStep + (params.maxStep - params.minStep) * delayRoll + firstStepLift;

  if (seat.echoStepTimer < targetDelay || seat.echoStepTimer >= targetDelay + BOT_STEP_EPS) {
    return idle;
  }

  // Decide whether this step matches the expected stone or slips playfully onto a neighbor
  const errRoll = hash01(state.seed, stepKey, 97);
  // Wave 1 is friendlier so even clumsy 6yo proxies score immediately on try #1
  const effectiveErr =
    state.waveNumber === 1 ? params.errPerStep * 0.45 : params.errPerStep;
  const chosenId: RuneId =
    errRoll < effectiveErr
      ? (((expectedId + 1 + Math.floor(hash01(state.seed, stepKey, 131) * 3)) % 4) as RuneId)
      : expectedId;

  const circle = getRuneCircleForSeat(state.isSolo, seatIndex);
  const stone = circle.stones[chosenId];

  return {
    ...idle,
    pressed: true,
    justPressed: true,
    bufferedPress: true,
    pointerActive: true,
    x: stone.x,
    y: stone.y,
    originX: stone.x,
    originY: stone.y,
    tapPoints: [{ x: stone.x, y: stone.y }],
  };
}

function getRuneEchoHudState(state: RuneEchoState): GameHudState {
  return {
    scores: state.seats.map((s) => s.score),
    timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
    totalDurationSec: state.durationSec,
    frenzy: state.frenzy,
  };
}

function getRuneEchoResults(state: RuneEchoState): RoundResult {
  const scores = state.seats.map((s) => s.score);
  const { rankings, winnerSeatIndices } = computeRankings(scores);
  const totalWavesCleared = state.seats.reduce((sum, s) => sum + s.wavesCleared, 0);
  const totalNotesMatched = state.seats.reduce((sum, s) => sum + s.notesMatched, 0);
  const bestStreak = state.seats.reduce((m, s) => Math.max(m, s.maxStreak), 0);

  return {
    scores,
    rankings,
    winnerSeatIndices,
    durationSec: state.elapsedSec,
    stats: {
      totalWavesCleared,
      totalNotesMatched,
      bestStreak,
      maxWaveLength: state.maxWaveLength,
    },
  };
}

export const runeEchoGame = defineMiniGame<RuneEchoState>({
  id: 'rune-echo',
  titleKey: 'game_rune_echo_name',
  descKey: 'game_rune_echo_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 2,
  seatCount: (humanCount, mode) =>
    humanCount === 1 && mode === 'quick' ? 1 : 2,
  inputMode: 'tap-targets',
  defaultDurationSec: RUNE_ECHO_DURATION_SEC,
  implemented: true,
  accentColor: '#0D9488',
  scoreUnit: 'points',
  soloHighScore: true,
  scoreBalanceVersion: 1,
  controlHint: {
    gesture: 'tap-targets',
    hintKey: 'hintRuneEcho',
  },
  createInitialState: createInitialRuneEchoState,
  step: stepRuneEcho,
  computeBotInput: computeRuneEchoBotInput,
  getHudState: getRuneEchoHudState,
  getResults: getRuneEchoResults,
  render: renderRuneEcho,
  renderCardArt: renderRuneEchoCardArt,
});
