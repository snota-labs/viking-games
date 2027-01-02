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
import { renderPuffinPop, renderPuffinPopCardArt } from './render.ts';
import {
  getBurrowLayoutForSeat,
  PUFFIN_DURATION_SEC,
  PUFFIN_FRENZY_SEC,
  PUFFIN_TAP_HIT_MULT,
  type PuffinBurrow,
  type PuffinKind,
  type PuffinPopState,
  type PuffinSeatState,
} from './types.ts';

const RISE_SEC = 0.16;
const HIDE_SEC = 0.18;
const CAUGHT_SEC = 0.36;
const BONKED_SEC = 0.44;
const BOT_STEP_EPS = 1 / 60;

function createBurrowsForSeat(isSolo: boolean, seatIndex: number): PuffinBurrow[] {
  const layout = getBurrowLayoutForSeat(isSolo, seatIndex);
  return layout.map((slot, index) => ({
    index,
    seatIndex,
    x: slot.x,
    y: slot.y,
    radius: slot.radius,
    phase: 'empty',
    kind: 'fish',
    popProgress: 0,
    phaseTimer: 0,
    visibleAge: 0,
    dwellSec: 1.5,
    waveId: 0,
    wiggleOffset: index * 1.13 + seatIndex * 2.1,
    fxTimer: 0,
  }));
}

function createSeatState(isSolo: boolean, seatIndex: number): PuffinSeatState {
  return {
    seatIndex,
    score: 0,
    streak: 0,
    maxStreak: 0,
    fishCaught: 0,
    goldenCaught: 0,
    snowballsBonked: 0,
    streakBonuses: 0,
    burrows: createBurrowsForSeat(isSolo, seatIndex),
  };
}

/** Deterministic unit hash in [0, 1) for pure, zero-mutation bot decision making. */
function hash01(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (b + 0x7f4a7c15), 0xc2b2ae35);
  h = Math.imul(h ^ (c + 0x27d4eb2d), 0x165667b1);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function spawnPuffinInSlot(
  state: PuffinPopState,
  slotIndex: number,
  kind: PuffinKind,
  baseDwellSec: number,
  maxSimultaneous: number,
  maxSnowballs: number,
): boolean {
  const waveId = state.nextWaveId++;
  let spawnedAny = false;

  // Subtle diegetic catch-up in 2-seat duels: trailing player gets +10% gentler dwell window
  const maxScore = state.seats.reduce((m, s) => Math.max(m, s.score), 0);

  for (const seat of state.seats) {
    const burrow = seat.burrows[slotIndex];
    if (!burrow || burrow.phase !== 'empty') continue;

    // Enforce caps symmetrically per seat so one player's speed/idle state never starves or floods the other
    const seatStats = countActiveBurrows(seat);
    if (seatStats.total >= maxSimultaneous) continue;
    if (kind === 'snowball' && seatStats.snowballs >= maxSnowballs) continue;

    const trailingBonus = !state.isSolo && maxScore - seat.score >= 3 ? 1.1 : 1.0;
    burrow.phase = 'rising';
    burrow.kind = kind;
    burrow.popProgress = 0;
    burrow.phaseTimer = 0;
    burrow.visibleAge = 0;
    burrow.dwellSec = baseDwellSec * trailingBonus;
    burrow.waveId = waveId;
    burrow.fxTimer = 0;
    spawnedAny = true;
  }

  return spawnedAny;
}

function countActiveBurrows(seat: PuffinSeatState): { total: number; snowballs: number } {
  let total = 0;
  let snowballs = 0;
  for (const b of seat.burrows) {
    if (b.phase === 'rising' || b.phase === 'up') {
      total += 1;
      if (b.kind === 'snowball') snowballs += 1;
    }
  }
  return { total, snowballs };
}

function spawnWave(state: PuffinPopState, rng: SeededRng): void {
  const slotCount = state.seats[0]?.burrows.length ?? 0;
  if (slotCount === 0) return;

  const isOpening = state.elapsedSec < 7;
  const maxSimultaneous = state.isSolo
    ? state.frenzy
      ? 5
      : isOpening
        ? 3
        : 4
    : state.frenzy
      ? 4
      : isOpening
        ? 2
        : 3;

  const maxSnowballs = state.isSolo ? 2 : 1;

  // Gather slots that are empty across at least one seat (preferring slots empty on ALL seats for mirrored fairness)
  const allEmptySlots: number[] = [];
  const anyEmptySlots: number[] = [];
  for (let i = 0; i < slotCount; i++) {
    const emptyEverywhere = state.seats.every((s) => s.burrows[i]?.phase === 'empty');
    const emptySomewhere = state.seats.some((s) => s.burrows[i]?.phase === 'empty');
    if (emptyEverywhere) allEmptySlots.push(i);
    if (emptySomewhere) anyEmptySlots.push(i);
  }
  const candidatePool = allEmptySlots.length > 0 ? allEmptySlots : anyEmptySlots;
  if (candidatePool.length === 0) return;

  // Symmetric active/snowball checks across all seats so neither seat can starve or over-snowball the other
  let minActiveTotal = Infinity;
  let maxActiveSnowballs = 0;
  for (const seat of state.seats) {
    const st = countActiveBurrows(seat);
    if (st.total < minActiveTotal) minActiveTotal = st.total;
    if (st.snowballs > maxActiveSnowballs) maxActiveSnowballs = st.snowballs;
  }
  if (minActiveTotal >= maxSimultaneous) return;

  // Decide how many burrows pop in this wave (2 on opening wave or Frenzy bursts for joy!)
  const desiredCount =
    state.waveCount === 0
      ? Math.min(2, candidatePool.length)
      : state.frenzy && rng.chance(0.45)
        ? Math.min(2, maxSimultaneous - minActiveTotal, candidatePool.length)
        : 1;

  const shuffled = rng.shuffle(candidatePool);
  let snowballsInWave = maxActiveSnowballs;

  for (let c = 0; c < desiredCount; c++) {
    const slotIdx = shuffled[c];
    if (slotIdx === undefined) break;

    let kind: PuffinKind;
    if (state.waveCount < 2) {
      // Opening waves are 100% cheerful fish so a 6yo scores immediately on try #1
      kind = state.waveCount === 1 && c === 0 && rng.chance(0.4) ? 'golden' : 'fish';
    } else {
      const goldenChance = state.frenzy ? 0.34 : isOpening ? 0.14 : 0.22;
      const snowballChance =
        snowballsInWave >= maxSnowballs
          ? 0
          : state.frenzy
            ? 0.16
            : isOpening
              ? 0.12
              : 0.22;
      const roll = rng.next();
      if (roll < goldenChance) {
        kind = 'golden';
      } else if (roll < goldenChance + snowballChance) {
        kind = 'snowball';
        snowballsInWave += 1;
      } else {
        kind = 'fish';
      }
    }

    const baseDwell =
      kind === 'golden'
        ? state.frenzy
          ? rng.range(1.0, 1.25)
          : rng.range(1.15, 1.42)
        : kind === 'snowball'
          ? rng.range(1.25, 1.55)
          : state.frenzy
            ? rng.range(1.15, 1.45)
            : isOpening
              ? rng.range(1.55, 1.85)
              : rng.range(1.32, 1.65);

    if (spawnPuffinInSlot(state, slotIdx, kind, baseDwell, maxSimultaneous, maxSnowballs)) {
      state.waveCount += 1;
    }
  }
}

function nextSpawnInterval(state: PuffinPopState, rng: SeededRng): number {
  if (state.frenzy) return rng.range(0.36, 0.5);
  if (state.elapsedSec < 7) return rng.range(0.72, 0.92);
  if (state.elapsedSec < 18) return rng.range(0.55, 0.74);
  return rng.range(0.46, 0.64);
}

function createInitialPuffinState(config: RoundConfig, rng: SeededRng): PuffinPopState {
  const seatCount = Math.max(1, Math.min(2, config.seats.length));
  const isSolo = seatCount === 1;
  const seats: PuffinSeatState[] = [];
  for (let i = 0; i < seatCount; i++) {
    seats.push(createSeatState(isSolo, i));
  }

  const state: PuffinPopState = {
    seed: config.seed >>> 0,
    isSolo,
    seatCount,
    seats,
    ripples: [],
    elapsedSec: 0,
    durationSec: config.durationSec || PUFFIN_DURATION_SEC,
    frenzy: false,
    frenzyTriggered: false,
    lastCountdownSec: 4,
    spawnTimer: 0.22,
    waveCount: 0,
    nextWaveId: 1,
    finished: false,
  };

  // Seed one friendly opening wave immediately so players see an adorable puffin right as action begins
  spawnWave(state, rng);
  return state;
}

function resolveSeatTap(
  state: PuffinPopState,
  seat: PuffinSeatState,
  tapX: number,
  tapY: number,
  events: GameEvent[],
): void {
  let bestBurrow: PuffinBurrow | null = null;
  let bestDist = Infinity;

  for (const b of seat.burrows) {
    // Allow generous visual forgiveness on retreating fish/golden puffins while still clearly visible
    const isHidingCatchable =
      b.phase === 'hiding' && b.kind !== 'snowball' && b.popProgress >= 0.35;
    const isActiveVisible =
      (b.phase === 'rising' || b.phase === 'up') && b.popProgress >= 0.14;
    if (!isActiveVisible && !isHidingCatchable) continue;
    const hitR = b.radius * PUFFIN_TAP_HIT_MULT;
    // Orientation-neutral circular hitbox around the burrow mound (covers full puffin + crown in portrait & landscape)
    const dist = Math.hypot(tapX - b.x, tapY - b.y);
    if (dist <= hitR && dist < bestDist) {
      bestDist = dist;
      bestBurrow = b;
    }
  }

  if (!bestBurrow) {
    // Gentle visual ripple where the player tapped empty snow
    if (state.ripples.length < 18) {
      state.ripples.push({
        x: tapX,
        y: tapY,
        age: 0,
        maxAge: 0.26,
        color: 'rgba(255, 253, 247, 0.72)',
        kind: 'miss',
      });
    }
    return;
  }

  if (bestBurrow.kind === 'snowball') {
    bestBurrow.phase = 'bonked';
    bestBurrow.phaseTimer = 0;
    bestBurrow.fxTimer = BONKED_SEC;
    seat.streak = 0;
    seat.snowballsBonked += 1;

    state.ripples.push({
      x: bestBurrow.x,
      y: bestBurrow.y,
      age: 0,
      maxAge: 0.42,
      color: '#B9E2F5',
      kind: 'bonk',
    });

    events.push({
      type: 'bonk',
      x: bestBurrow.x,
      y: bestBurrow.y,
      intensity: 0.7,
      seatIndex: seat.seatIndex,
    });
    events.push({
      type: 'oops',
      x: bestBurrow.x,
      y: bestBurrow.y,
      seatIndex: seat.seatIndex,
    });
    events.push({
      type: 'snow',
      x: bestBurrow.x,
      y: bestBurrow.y,
      count: 14,
    });
    return;
  }

  // Joyful fish catch!
  const isGolden = bestBurrow.kind === 'golden';
  const mult = state.frenzy ? 2 : 1;
  const basePts = isGolden ? 3 : 1;
  seat.streak += 1;
  if (seat.streak > seat.maxStreak) {
    seat.maxStreak = seat.streak;
  }

  const streakBonus = seat.streak > 0 && seat.streak % 4 === 0 ? 1 : 0;
  const totalPts = basePts * mult + streakBonus;

  seat.score += totalPts;
  if (isGolden) {
    seat.goldenCaught += 1;
  } else {
    seat.fishCaught += 1;
  }
  if (streakBonus > 0) {
    seat.streakBonuses += 1;
  }

  bestBurrow.phase = 'caught';
  bestBurrow.phaseTimer = 0;
  bestBurrow.fxTimer = CAUGHT_SEC;

  state.ripples.push({
    x: bestBurrow.x,
    y: bestBurrow.y,
    age: 0,
    maxAge: isGolden ? 0.5 : 0.36,
    color: isGolden ? PALETTE.gold : '#9FE2F7',
    kind: isGolden ? 'golden' : 'catch',
  });

  events.push({
    type: 'score',
    seatIndex: seat.seatIndex,
    delta: totalPts,
    x: bestBurrow.x,
    y: bestBurrow.y - 16,
    streak: seat.streak,
  });
  events.push({
    type: 'sparkle',
    x: bestBurrow.x,
    y: bestBurrow.y - 12,
    color: isGolden ? PALETTE.goldLight : '#FFF7D6',
    count: isGolden ? 14 : 7,
  });
  if (isGolden) {
    events.push({ type: 'whoosh', pitch: 1.28 });
  }
}

function stepPuffinPop(
  state: PuffinPopState,
  dt: number,
  inputs: readonly SeatInput[],
  rng: SeededRng,
): StepResult<PuffinPopState> {
  if (state.finished) {
    return { state, events: [], finished: true };
  }

  const events: GameEvent[] = [];
  state.elapsedSec += dt;
  const timeLeft = Math.max(0, state.durationSec - state.elapsedSec);

  // Trigger final 10s Fjord Frenzy
  if (!state.frenzyTriggered && timeLeft <= PUFFIN_FRENZY_SEC && timeLeft > 0) {
    state.frenzy = true;
    state.frenzyTriggered = true;
    events.push({ type: 'frenzy_start' });
    // Burst an exciting Frenzy wave immediately and reset cadence so we don't double-spawn next tick
    spawnWave(state, rng);
    state.spawnTimer = nextSpawnInterval(state, rng);
  }

  // Final 3-2-1 countdown cues
  const ceilLeft = Math.ceil(timeLeft);
  if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < state.lastCountdownSec) {
    state.lastCountdownSec = ceilLeft;
    events.push({ type: 'countdown', secondsLeft: ceilLeft });
  }

  // Advance burrows
  for (const seat of state.seats) {
    for (const b of seat.burrows) {
      if (b.fxTimer > 0) {
        b.fxTimer = Math.max(0, b.fxTimer - dt);
      }
      if (b.phase === 'empty') continue;

      b.phaseTimer += dt;
      if (b.phase === 'rising') {
        b.visibleAge += dt;
        b.popProgress = Math.min(1, b.phaseTimer / RISE_SEC);
        if (b.phaseTimer >= RISE_SEC) {
          b.phase = 'up';
          b.phaseTimer = 0;
          b.popProgress = 1;
        }
      } else if (b.phase === 'up') {
        b.visibleAge += dt;
        b.popProgress = 1;
        if (b.phaseTimer >= b.dwellSec) {
          b.phase = 'hiding';
          b.phaseTimer = 0;
        }
      } else if (b.phase === 'caught') {
        b.popProgress = Math.max(0, 1 - Math.max(0, (b.phaseTimer - 0.14) / (CAUGHT_SEC - 0.14)));
        if (b.phaseTimer >= CAUGHT_SEC) {
          b.phase = 'empty';
          b.popProgress = 0;
          b.phaseTimer = 0;
        }
      } else if (b.phase === 'bonked') {
        b.popProgress = Math.max(0, 1 - Math.max(0, (b.phaseTimer - 0.2) / (BONKED_SEC - 0.2)));
        if (b.phaseTimer >= BONKED_SEC) {
          b.phase = 'empty';
          b.popProgress = 0;
          b.phaseTimer = 0;
        }
      } else if (b.phase === 'hiding') {
        b.popProgress = Math.max(0, 1 - b.phaseTimer / HIDE_SEC);
        if (b.phaseTimer >= HIDE_SEC) {
          b.phase = 'empty';
          b.popProgress = 0;
          b.phaseTimer = 0;
        }
      }
    }
  }

  // Process direct canvas taps (multi-finger safe via tapPoints, fallback to justPressed x/y)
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

  // Spawn new puffin waves on cadence
  state.spawnTimer -= dt;
  if (state.spawnTimer <= 0 && timeLeft > 0.65) {
    spawnWave(state, rng);
    state.spawnTimer = nextSpawnInterval(state, rng);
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

function computePuffinBotInput(
  state: PuffinPopState,
  seatIndex: number,
  profile: BotProfile,
  _rng: SeededRng,
): SeatInput {
  const idle = createIdleSeatInput(seatIndex);
  const seat = state.seats[seatIndex];
  if (!seat || state.finished) return idle;

  // Profile parameters calibrated for realistic mobile tap cadence & clear expert > casual > clumsy hierarchy
  const params =
    profile === 'expert'
      ? { minReact: 0.22, maxReact: 0.4, missChance: 0.05, snowballTapChance: 0.02 }
      : profile === 'casual'
        ? { minReact: 0.5, maxReact: 0.92, missChance: 0.2, snowballTapChance: 0.1 }
        : { minReact: 0.78, maxReact: 1.32, missChance: 0.36, snowballTapChance: 0.2 };

  // Evaluate active burrows deterministically by (seed, waveId, seatIndex) — zero state mutation, strictly 1-tick pulse
  const ready: { burrow: PuffinBurrow; priority: number }[] = [];

  for (const b of seat.burrows) {
    if (b.phase !== 'rising' && b.phase !== 'up') continue;
    if (b.popProgress < 0.25) continue;

    const decisionRoll = hash01(b.waveId ^ state.seed, seatIndex, 17);
    if (b.kind === 'snowball') {
      if (decisionRoll >= params.snowballTapChance) continue;
    } else if (decisionRoll < params.missChance) {
      continue;
    }

    const reactRoll = hash01(b.waveId ^ state.seed, seatIndex, 43);
    const speedFactor = b.kind === 'golden' && profile === 'expert' ? 0.85 : 1.0;
    const targetAge =
      (params.minReact + (params.maxReact - params.minReact) * reactRoll) * speedFactor;

    if (b.visibleAge >= targetAge && b.visibleAge < targetAge + BOT_STEP_EPS) {
      const priority = b.kind === 'golden' ? 3 : b.kind === 'fish' ? 2 : 1;
      ready.push({ burrow: b, priority });
    }
  }

  if (ready.length === 0) return idle;

  ready.sort((a, b) => b.priority - a.priority || a.burrow.index - b.burrow.index);
  const chosen = ready[0]!.burrow;
  const tapPoints = ready.slice(0, 2).map((r) => ({ x: r.burrow.x, y: r.burrow.y }));

  return {
    ...idle,
    pressed: true,
    justPressed: true,
    bufferedPress: true,
    pointerActive: true,
    x: chosen.x,
    y: chosen.y,
    originX: chosen.x,
    originY: chosen.y,
    tapPoints,
  };
}

function getPuffinHudState(state: PuffinPopState): GameHudState {
  return {
    scores: state.seats.map((s) => s.score),
    timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
    totalDurationSec: state.durationSec,
    frenzy: state.frenzy,
  };
}

function getPuffinResults(state: PuffinPopState): RoundResult {
  const scores = state.seats.map((s) => s.score);
  const { rankings, winnerSeatIndices } = computeRankings(scores);
  const totalFish = state.seats.reduce((sum, s) => sum + s.fishCaught, 0);
  const totalGolden = state.seats.reduce((sum, s) => sum + s.goldenCaught, 0);
  const bestStreak = state.seats.reduce((m, s) => Math.max(m, s.maxStreak), 0);

  return {
    scores,
    rankings,
    winnerSeatIndices,
    durationSec: state.elapsedSec,
    stats: {
      totalFish,
      totalGolden,
      bestStreak,
    },
  };
}

export const puffinPopGame = defineMiniGame<PuffinPopState>({
  id: 'puffin-pop',
  titleKey: 'game_puffin_pop_name',
  descKey: 'game_puffin_pop_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 2,
  seatCount: (humanCount, mode) =>
    humanCount === 1 && mode === 'quick' ? 1 : 2,
  inputMode: 'tap-targets',
  defaultDurationSec: PUFFIN_DURATION_SEC,
  implemented: true,
  accentColor: '#F59E0B',
  scoreUnit: 'points',
  soloHighScore: true,
  scoreBalanceVersion: 1,
  controlHint: {
    gesture: 'tap-targets',
    hintKey: 'hintTapPuffins',
  },
  createInitialState: createInitialPuffinState,
  step: stepPuffinPop,
  computeBotInput: computePuffinBotInput,
  getHudState: getPuffinHudState,
  getResults: getPuffinResults,
  render: renderPuffinPop,
  renderCardArt: renderPuffinPopCardArt,
});
