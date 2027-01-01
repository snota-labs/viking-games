import { PALETTE, getVikingSpec } from '../../art/index.ts';
import type { SeededRng } from '../../engine/rng.ts';
import {
  ARENA_WIDTH,
  computeRankings,
  createIdleSeatInput,
  defineMiniGame,
  type BotProfile,
  type GameEvent,
  type GameHudState,
  type RoundConfig,
  type RoundResult,
} from '../types.ts';

export const RACE_DISTANCE = 1000;
const WORLD_START_X = 180;
const WORLD_RACE_LEN = 1600;
const WORLD_FINISH_X = WORLD_START_X + WORLD_RACE_LEN;
const LANE_YS = [118, 222, 326, 430] as const;
const LANE_MID_Y = (LANE_YS[0] + LANE_YS[3]) / 2;

const BASE_BEAT_INTERVAL = 0.62;
const FAST_BEAT_INTERVAL = 0.42;
const FRENZY_BEAT_INTERVAL = 0.38;

const PERFECT_WINDOW_MAX_SEC = 0.135;
const GOOD_WINDOW_MAX_SEC = 0.25;

const MIN_SPEED = 8;
const BASE_CRUISE_SPEED = 9.5;
const MAX_SPEED = 39;
const FRENZY_MAX_SPEED = 45;
const DRAG_RATE = 0.78;
const FINISH_LINE_BONUS = 5;
const FRENZY_TIME_LEFT_SEC = 10;

export type DrumHand = 'right' | 'left';
export type BeatFeedbackKind = 'none' | 'perfect' | 'good' | 'miss';

export interface FjordIceberg {
  x: number;
  y: number;
  size: number;
  variant: number;
  bobPhase: number;
  flip: 1 | -1;
}

export interface LongboatSeat {
  seatIndex: number;
  isHuman: boolean;
  distance: number;
  speed: number;
  cadenceLevel: number;
  beatIntervalSec: number;
  /** Monotonically increasing beat timeline; odd integers = RIGHT (press), even = LEFT (release). */
  beatCursor: number;
  lastHitBeatIndex: number;
  lastOverholdBeatIndex: number;
  pressed: boolean;
  holdSec: number;
  streak: number;
  maxStreak: number;
  perfectHits: number;
  goodHits: number;
  misses: number;
  rightHits: number;
  leftHits: number;
  oarPhase: number;
  rightStickAnim: number;
  leftStickAnim: number;
  wobbleTimer: number;
  feedbackKind: BeatFeedbackKind;
  feedbackTimer: number;
  finishedRace: boolean;
  finishOrder: number;
  /** Deterministic bot rhythm plan fields. */
  botNextBeatIndex: number;
  botTimingOffsetSec: number;
}

export interface LongboatDrumsState {
  boats: LongboatSeat[];
  icebergs: readonly FjordIceberg[];
  camX: number;
  camSpan: number;
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  finished: boolean;
  winnerSeat: number | null;
}

export function expectedHandForBeat(beatIndex: number): DrumHand {
  return beatIndex % 2 === 1 ? 'right' : 'left';
}

function computeBeatInterval(cadenceLevel: number, frenzy: boolean): number {
  const targetFast = frenzy ? FRENZY_BEAT_INTERVAL : FAST_BEAT_INTERVAL;
  const clamped = Math.max(0, Math.min(1, cadenceLevel));
  return BASE_BEAT_INTERVAL - (BASE_BEAT_INTERVAL - targetFast) * clamped;
}

function getTimingWindows(beatIntervalSec: number): {
  perfectSec: number;
  goodSec: number;
} {
  return {
    perfectSec: Math.min(PERFECT_WINDOW_MAX_SEC, beatIntervalSec * 0.28),
    goodSec: Math.min(GOOD_WINDOW_MAX_SEC, beatIntervalSec * 0.46),
  };
}

function boatWorldX(distance: number): number {
  const ratio = Math.max(0, Math.min(1.04, distance / RACE_DISTANCE));
  return WORLD_START_X + ratio * WORLD_RACE_LEN;
}

function computeCameraTarget(boats: readonly LongboatSeat[]): { camX: number; camSpan: number } {
  const humanBoats = boats.filter((b) => b.isHuman);
  if (humanBoats.length === 1) {
    const hero = humanBoats[0]!;
    const heroX = boatWorldX(hero.distance);
    let minFrame = heroX - 165;
    let maxFrame = heroX + 275;

    // Auto zoom-out gently to include nearby rivals battling alongside the player
    for (const other of boats) {
      if (other.seatIndex === hero.seatIndex) continue;
      const ox = boatWorldX(other.distance);
      if (Math.abs(ox - heroX) <= 340) {
        minFrame = Math.min(minFrame, ox - 110);
        maxFrame = Math.max(maxFrame, ox + 120);
      }
    }

    // Pull finish line into view smoothly during the final sprint
    if (WORLD_FINISH_X - heroX <= 360) {
      maxFrame = Math.max(maxFrame, WORLD_FINISH_X + 75);
    }

    const span = Math.max(500, Math.min(760, maxFrame - minFrame));
    // Keep the player's boat nicely anchored near center-left while showing rivals ahead
    const centerBias = (minFrame + maxFrame) * 0.5;
    const camX = heroX + 55 + (centerBias - (heroX + 55)) * 0.35;
    return {
      camX: Math.max(WORLD_START_X + 55, Math.min(WORLD_FINISH_X - 45, camX)),
      camSpan: span,
    };
  }

  // 2P–4P (or all-bot demo): frame every human boat cleanly with auto zoom-out as the pack spreads
  const tracked = humanBoats.length > 0 ? humanBoats : boats;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const b of tracked) {
    const wx = boatWorldX(b.distance);
    if (wx < minX) minX = wx;
    if (wx > maxX) maxX = wx;
  }
  if (!Number.isFinite(minX)) {
    return { camX: WORLD_START_X + 120, camSpan: 600 };
  }
  const span = Math.max(560, Math.min(WORLD_RACE_LEN + 280, maxX - minX + 340));
  const camX = (minX + maxX) * 0.5 + 30;
  return {
    camX: Math.max(WORLD_START_X + 80, Math.min(WORLD_FINISH_X - 40, camX)),
    camSpan: span,
  };
}

function projectFxX(worldX: number, camX: number, camSpan: number): number {
  const approxZoom = Math.max(0.7, Math.min(1.5, ARENA_WIDTH / Math.max(460, camSpan)));
  const sx = ARENA_WIDTH / 2 + (worldX - camX) * approxZoom;
  return Math.max(60, Math.min(ARENA_WIDTH - 60, sx));
}

function createInitialIcebergs(rng: SeededRng): FjordIceberg[] {
  const icebergs: FjordIceberg[] = [];
  // Upper fjord icebergs (clear of Lane 0 at y=118)
  for (let i = 0; i < 14; i++) {
    const x = -140 + i * 165 + rng.range(-38, 38);
    const band = i % 2 === 0 ? rng.range(-125, -42) : rng.range(-270, -145);
    icebergs.push({
      x,
      y: band,
      size: rng.range(24, 52),
      variant: i % 4,
      bobPhase: rng.range(0, Math.PI * 2),
      flip: rng.chance(0.5) ? 1 : -1,
    });
  }
  // Lower fjord icebergs (clear of Lane 3 at y=430 and compact beat indicators)
  for (let i = 0; i < 14; i++) {
    const x = -80 + i * 168 + rng.range(-40, 40);
    const band = i % 2 === 0 ? rng.range(555, 655) : rng.range(695, 860);
    icebergs.push({
      x,
      y: band,
      size: rng.range(26, 56),
      variant: (i + 2) % 4,
      bobPhase: rng.range(0, Math.PI * 2),
      flip: rng.chance(0.5) ? 1 : -1,
    });
  }
  return icebergs;
}

function createInitialState(config: RoundConfig, rng: SeededRng): LongboatDrumsState {
  const boats: LongboatSeat[] = config.seats.map((seat) => ({
    seatIndex: seat.seatIndex,
    isHuman: !seat.isBot,
    distance: 0,
    speed: BASE_CRUISE_SPEED,
    cadenceLevel: 0,
    beatIntervalSec: BASE_BEAT_INTERVAL,
    beatCursor: 0.25,
    lastHitBeatIndex: 0,
    lastOverholdBeatIndex: 0,
    pressed: false,
    holdSec: 0,
    streak: 0,
    maxStreak: 0,
    perfectHits: 0,
    goodHits: 0,
    misses: 0,
    rightHits: 0,
    leftHits: 0,
    oarPhase: seat.seatIndex * 0.7,
    rightStickAnim: 0,
    leftStickAnim: 0,
    wobbleTimer: 0,
    feedbackKind: 'none',
    feedbackTimer: 0,
    finishedRace: false,
    finishOrder: 0,
    botNextBeatIndex: 1,
    botTimingOffsetSec: rng.range(-1, 1),
  }));

  const icebergs = createInitialIcebergs(rng);
  const initialCam = computeCameraTarget(boats);

  return {
    boats,
    icebergs,
    camX: initialCam.camX,
    camSpan: initialCam.camSpan,
    elapsedSec: 0,
    durationSec: config.durationSec,
    frenzy: false,
    frenzyTriggered: false,
    finished: false,
    winnerSeat: null,
  };
}

function candidateBeatIndex(beatCursor: number, lastHitBeatIndex: number): number {
  const nearest = Math.max(1, Math.round(beatCursor));
  if (nearest <= lastHitBeatIndex) {
    return lastHitBeatIndex + 1;
  }
  return nearest;
}

function applyDrumStrike(
  boat: LongboatSeat,
  hand: DrumHand,
  frenzy: boolean,
  camX: number,
  camSpan: number,
  events: GameEvent[],
  capAtGood = false,
): void {
  const laneY = LANE_YS[boat.seatIndex % LANE_YS.length] ?? LANE_YS[0];
  const bx = projectFxX(boatWorldX(boat.distance), camX, camSpan);

  if (hand === 'right') {
    boat.rightStickAnim = 1;
  } else {
    boat.leftStickAnim = 1;
  }

  const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
  const expectedHand = expectedHandForBeat(targetBeat);
  const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
  const { perfectSec, goodSec } = getTimingWindows(boat.beatIntervalSec);

  const maxSpd = frenzy ? FRENZY_MAX_SPEED : MAX_SPEED;
  const frenzyMult = frenzy ? 1.16 : 1;

  if (hand === expectedHand && offsetSec <= goodSec) {
    boat.lastHitBeatIndex = targetBeat;
    if (hand === 'right') boat.rightHits += 1;
    else boat.leftHits += 1;

    if (!capAtGood && offsetSec <= perfectSec) {
      boat.streak += 1;
      boat.maxStreak = Math.max(boat.maxStreak, boat.streak);
      boat.perfectHits += 1;
      boat.cadenceLevel = Math.min(1, boat.cadenceLevel + 0.16);
      const streakBonus = Math.min(6, boat.streak) * 0.65;
      boat.speed = Math.min(maxSpd, (Math.max(boat.speed, 20) + 4.9 + streakBonus) * frenzyMult);
      boat.distance += 2.4 * frenzyMult;
      boat.feedbackKind = 'perfect';
      boat.feedbackTimer = 0.34;

      events.push({
        type: 'drum',
        hand,
        quality: 'perfect',
        seatIndex: boat.seatIndex,
      });
      events.push({
        type: 'sparkle',
        x: bx + 16,
        y: laneY - 12,
        color: PALETTE.gold,
        count: 6,
      });
    } else {
      boat.streak += 1;
      boat.maxStreak = Math.max(boat.maxStreak, boat.streak);
      boat.goodHits += 1;
      boat.cadenceLevel = Math.min(1, boat.cadenceLevel + 0.08);
      const streakBonus = Math.min(4, boat.streak) * 0.35;
      boat.speed = Math.min(maxSpd * 0.88, (Math.max(boat.speed, 17) + 2.9 + streakBonus) * frenzyMult);
      boat.distance += 1.2 * frenzyMult;
      boat.feedbackKind = 'good';
      boat.feedbackTimer = 0.28;

      events.push({
        type: 'drum',
        hand,
        quality: 'good',
        seatIndex: boat.seatIndex,
      });
    }
  } else {
    // Funny comical splash/wobble, gentle speed dip (never stalls at zero!)
    boat.streak = 0;
    boat.misses += 1;
    boat.cadenceLevel = Math.max(0, boat.cadenceLevel - 0.2);
    boat.speed = Math.max(MIN_SPEED, boat.speed * 0.84);
    boat.wobbleTimer = 0.34;
    boat.feedbackKind = 'miss';
    boat.feedbackTimer = 0.32;

    events.push({
      type: 'drum',
      hand,
      quality: 'miss',
      seatIndex: boat.seatIndex,
    });
    events.push({
      type: 'splash',
      x: bx - 10,
      y: laneY + 12,
    });
  }

  boat.beatIntervalSec = computeBeatInterval(boat.cadenceLevel, frenzy);
}

function computeSeatScore(boat: LongboatSeat): number {
  const pct = Math.min(100, Math.floor((boat.distance / RACE_DISTANCE) * 100));
  return boat.finishOrder === 1 ? pct + FINISH_LINE_BONUS : pct;
}

export const longboatDrumsGame = defineMiniGame<LongboatDrumsState>({
  id: 'longboat-drums',
  titleKey: 'game_longboat_drums_name',
  descKey: 'game_longboat_drums_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 42,
  implemented: true,
  accentColor: '#D99B52',
  controlHint: {
    gesture: 'press-release',
    hintKey: 'hintPressRelease',
  },

  createInitialState,

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);

    const prevLeaderDist = prev.boats.reduce((m, b) => Math.max(m, b.distance), 0);
    const frenzy = timeLeft <= FRENZY_TIME_LEFT_SEC || prevLeaderDist >= RACE_DISTANCE * 0.75;
    let frenzyTriggered = prev.frenzyTriggered;
    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
    }

    const boats = prev.boats.map((b) => ({
      ...b,
      rightStickAnim: Math.max(0, b.rightStickAnim - dt * 5.8),
      leftStickAnim: Math.max(0, b.leftStickAnim - dt * 5.8),
      wobbleTimer: Math.max(0, b.wobbleTimer - dt),
      feedbackTimer: Math.max(0, b.feedbackTimer - dt),
    }));

    for (let i = 0; i < boats.length; i++) {
      const boat = boats[i]!;
      const inp = inputs[i];

      boat.beatIntervalSec = computeBeatInterval(boat.cadenceLevel, frenzy);
      boat.beatCursor += dt / boat.beatIntervalSec;

      if (inp) {
        // Signature mechanic: Press = Right Drumstick, Release = Left Drumstick.
        // Handle sub-tick taps (justPressed && justReleased in same tick) cleanly without double-penalizing!
        if (inp.justPressed && inp.justReleased) {
          const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
          const expected = expectedHandForBeat(targetBeat);
          const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
          const { goodSec } = getTimingWindows(boat.beatIntervalSec);
          if (offsetSec <= goodSec) {
            applyDrumStrike(boat, expected, frenzy, prev.camX, prev.camSpan, events);
          } else {
            applyDrumStrike(boat, 'right', frenzy, prev.camX, prev.camSpan, events);
          }
        } else if (inp.justPressed) {
          const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
          const expected = expectedHandForBeat(targetBeat);
          const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
          const { goodSec } = getTimingWindows(boat.beatIntervalSec);
          // Forgiving floor: tapping cleanly on an even (↑) beat still rows forward as a Good hit,
          // while Press (↓) + Hold + Release (↑) unlocks full Perfect streaks!
          if (expected === 'left' && offsetSec <= goodSec) {
            applyDrumStrike(boat, 'left', frenzy, prev.camX, prev.camSpan, events, true);
          } else {
            applyDrumStrike(boat, 'right', frenzy, prev.camX, prev.camSpan, events);
          }
        } else if (inp.justReleased) {
          // Real touchscreen quick-taps (60–170ms) lift shortly after a successful press:
          // treat that quick lift as a neutral finger release so 6yo tappers aren't penalized on lift!
          const isQuickTapLift =
            boat.holdSec < 0.18 &&
            boat.beatCursor - boat.lastHitBeatIndex < 0.36;
          if (!isQuickTapLift) {
            applyDrumStrike(boat, 'left', frenzy, prev.camX, prev.camSpan, events);
          }
        }

        boat.pressed = inp.pressed;
        boat.holdSec = inp.pressed ? boat.holdSec + dt : 0;
      }

      // Over-hold detection: holding past an unhit LEFT (even) beat triggers a comical oar-drag splash
      const passedBeat = Math.floor(boat.beatCursor - 0.48);
      if (passedBeat >= 1) {
        if (
          boat.pressed &&
          passedBeat % 2 === 0 &&
          passedBeat > boat.lastHitBeatIndex &&
          passedBeat > boat.lastOverholdBeatIndex
        ) {
          boat.lastOverholdBeatIndex = passedBeat;
          boat.streak = 0;
          boat.misses += 1;
          boat.cadenceLevel = Math.max(0, boat.cadenceLevel - 0.2);
          boat.speed = Math.max(MIN_SPEED, boat.speed * 0.8);
          boat.wobbleTimer = 0.32;
          boat.feedbackKind = 'miss';
          boat.feedbackTimer = 0.28;
          const laneY = LANE_YS[boat.seatIndex % LANE_YS.length] ?? LANE_YS[0];
          events.push({
            type: 'splash',
            x: projectFxX(boatWorldX(boat.distance), prev.camX, prev.camSpan) - 12,
            y: laneY + 12,
          });
        } else if (passedBeat > boat.lastHitBeatIndex && passedBeat > boat.lastOverholdBeatIndex) {
          // Missed beat gently breaks streak & relaxes cadence without stalling
          boat.lastOverholdBeatIndex = passedBeat;
          boat.streak = 0;
          boat.cadenceLevel = Math.max(0, boat.cadenceLevel - 0.1);
        }
      }

      // Sync botNextBeatIndex so bots ALWAYS alternate odd (RIGHT press) when unpressed and even (LEFT release) when pressed
      const minUpcoming = Math.max(1, Math.floor(boat.beatCursor - 0.25) + 1);
      const wantOdd = !boat.pressed;
      const needReplan =
        boat.botNextBeatIndex <= boat.lastHitBeatIndex ||
        boat.botNextBeatIndex < Math.floor(boat.beatCursor - 0.35) ||
        (boat.botNextBeatIndex % 2 === 1) !== wantOdd;

      if (needReplan) {
        let nextK = Math.max(minUpcoming, boat.lastHitBeatIndex + 1);
        if ((nextK % 2 === 1) !== wantOdd) {
          nextK += 1;
        }
        boat.botNextBeatIndex = nextK;
        // Neutral placeholder offset; computeBotInput scales it cleanly by profile using rng when needed
        boat.botTimingOffsetSec = rng.range(-1, 1);
      }

      // Gentle water drag toward base cruise speed (never stalls at 0!)
      boat.speed += (BASE_CRUISE_SPEED - boat.speed) * Math.min(1, dt * DRAG_RATE);
      boat.speed = Math.max(MIN_SPEED, boat.speed);

      // Subtle trailing tailwind breeze keeps races close without erasing skill
      const deficit = Math.max(0, prevLeaderDist - boat.distance);
      const tailwindMult = deficit > 65 ? 1 + Math.min(0.12, ((deficit - 65) / 500) * 0.12) : 1;

      boat.distance += boat.speed * tailwindMult * dt;
      boat.oarPhase += dt * (2.8 + boat.speed * 0.2);
    }

    // Smooth camera tracking & automatic zoom-out framing
    const targetCam = computeCameraTarget(boats);
    const camFollow = 1 - Math.exp(-5.5 * dt);
    const zoomFollow = 1 - Math.exp(-3.4 * dt);
    const camX = prev.camX + (targetCam.camX - prev.camX) * camFollow;
    const camSpan = prev.camSpan + (targetCam.camSpan - prev.camSpan) * zoomFollow;

    // Check finish line crossing
    let winnerSeat: number | null = prev.winnerSeat;
    const finishers = boats
      .filter((b) => b.distance >= RACE_DISTANCE)
      .sort((a, b) => b.distance - a.distance || a.seatIndex - b.seatIndex);

    if (finishers.length > 0) {
      const first = finishers[0]!;
      first.finishedRace = true;
      first.finishOrder = 1;
      winnerSeat = first.seatIndex;
      const laneY = LANE_YS[first.seatIndex % LANE_YS.length] ?? LANE_YS[0];
      events.push({
        type: 'score',
        seatIndex: first.seatIndex,
        delta: FINISH_LINE_BONUS,
        x: projectFxX(WORLD_FINISH_X - 20, camX, camSpan),
        y: laneY - 26,
        streak: first.streak,
      });
      events.push({ type: 'horn', kind: 'finish' });
    }

    const finished = finishers.length > 0 || elapsedSec >= prev.durationSec;
    if (finished && finishers.length === 0) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        boats,
        icebergs: prev.icebergs,
        camX,
        camSpan,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        frenzy,
        frenzyTriggered,
        finished,
        winnerSeat,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile: BotProfile, rng) {
    const base = createIdleSeatInput(seatIndex);
    const boat = state.boats[seatIndex];
    if (!boat || state.finished) return base;

    // Derive profile-specific timing offset deterministically from boat.botTimingOffsetSec in [-1, 1]
    const raw = boat.botTimingOffsetSec;
    let offsetSec: number;
    if (profile === 'expert') {
      offsetSec = raw * 0.085;
    } else if (profile === 'casual') {
      // Top ~28% of raw range produces natural mistimes so players can race & beat casual rivals
      offsetSec = Math.abs(raw) > 0.72 ? Math.sign(raw) * 0.31 : raw * 0.21;
    } else {
      // Clumsy: wide timing spread & frequent comical misses (~48%), still rows happily!
      offsetSec = Math.abs(raw) > 0.52 ? Math.sign(raw) * 0.31 : raw * 0.25;
    }

    // Add tiny deterministic jitter sample so rng stays consumed symmetrically across seats
    const tinyJitter = (rng.next() - 0.5) * 0.008;
    const targetBeat = boat.botNextBeatIndex;
    const timeUntilBeat = (targetBeat - boat.beatCursor) * boat.beatIntervalSec;
    const triggerNow = timeUntilBeat <= -(offsetSec + tinyJitter);

    if (!boat.pressed) {
      // Waiting to PRESS on an odd (RIGHT) beat
      if (targetBeat % 2 === 1 && triggerNow) {
        return {
          ...base,
          pressed: true,
          justPressed: true,
          bufferedPress: true,
        };
      }
      return base;
    }

    // Currently holding; waiting to RELEASE on an even (LEFT) beat
    if (targetBeat % 2 === 0 && triggerNow) {
      return {
        ...base,
        pressed: false,
        justReleased: true,
        holdSec: boat.holdSec,
      };
    }

    return {
      ...base,
      pressed: true,
      holdSec: boat.holdSec + 1 / 60,
    };
  },

  getHudState(state): GameHudState {
    return {
      scores: state.boats.map((b) => computeSeatScore(b)),
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
      targetScore: 100,
    };
  },

  getResults(state): RoundResult {
    const scores = state.boats.map((b) => computeSeatScore(b));
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    const totalPerfects = state.boats.reduce((a, b) => a + b.perfectHits, 0);
    const totalRight = state.boats.reduce((a, b) => a + b.rightHits, 0);
    const totalLeft = state.boats.reduce((a, b) => a + b.leftHits, 0);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        perfectHits: totalPerfects,
        rightHits: totalRight,
        leftHits: totalLeft,
        finishedByCrossing: state.winnerSeat !== null,
      },
    };
  },

  render(ctx, state, view, art) {
    const isPortrait = view.layout === 'portrait';
    const humanBoats = state.boats.filter((b) => b.isHuman);
    const isSolo = humanBoats.length === 1;

    // Portrait zooms generously so longboats & oars fill the tall viewport clearly;
    // landscape frames the lanes crisply between the top progress strip and 1P drum bar.
    const rawZoom = ARENA_WIDTH / Math.max(460, state.camSpan);
    const renderZoom = isPortrait
      ? Math.max(1.22, Math.min(isSolo ? 1.92 : 1.72, rawZoom))
      : Math.max(0.68, Math.min(1.06, rawZoom * 0.8));
    const focusY = LANE_MID_Y;
    const screenFocusY = isPortrait ? 255 : isSolo ? 296 : 314;

    const halfVisW = ARENA_WIDTH / (2 * renderZoom);
    const visibleMinX = state.camX - halfVisW;
    const visibleMaxX = state.camX + halfVisW;

    // 1. Full-viewport sunlit arctic fjord water backdrop (seamless across tall portrait & wide tablets)
    drawArcticRaceWater(ctx, state.camX, renderZoom, view.timeSec, state.frenzy);

    // 2. World-space camera layer: icebergs, textured currents, buoys, finish line, longboats & oars
    ctx.save();
    ctx.translate(ARENA_WIDTH / 2, screenFocusY);
    ctx.scale(renderZoom, renderZoom);
    ctx.translate(-state.camX, -focusY);

    drawFjordRaceCourse(ctx, state, visibleMinX, visibleMaxX, view.timeSec);

    // Passing scenic arctic icebergs along upper & lower fjord waters
    for (const berg of state.icebergs) {
      if (berg.x < visibleMinX - 180 || berg.x > visibleMaxX + 180) continue;
      drawFjordIceberg(ctx, berg, view.timeSec);
    }

    // 4 Viking longboats with bold animated oars & compact per-boat beat indicators (2–4P)
    for (let i = 0; i < state.boats.length; i++) {
      const boat = state.boats[i]!;
      const laneY = LANE_YS[i % LANE_YS.length] ?? LANE_YS[0];
      drawVikingLongboat(ctx, boat, laneY, state.frenzy, view.timeSec, art);
      if (!isSolo) {
        drawBeatIndicator(ctx, boat, laneY, view.timeSec, visibleMinX, visibleMaxX);
      } else if (!boat.isHuman) {
        // Subtle compact beat ring on rivals isn't needed in 1P — keeps focus on big boats & Hero Drum Bar
      }
    }

    ctx.restore();

    // 3. Screen-space offscreen rival edge indicators (when zoomed in)
    drawOffscreenRivalPips(
      ctx,
      state.boats,
      visibleMinX,
      visibleMaxX,
      renderZoom,
      focusY,
      screenFocusY,
      art,
    );

    // 4. Screen-space Top Mini-Race Progress Strip (all 4 Viking pips racing toward checkered flag)
    drawRaceProgressStrip(ctx, state.boats, isPortrait, art);

    // 5. Large, crystal-clear 1P Rhythm Drum Bar positioned cleanly below the zoomed lanes
    if (isSolo) {
      drawHeroBeatBar(ctx, humanBoats[0]!, view.timeSec, isPortrait);
    }
  },

  renderCardArt(ctx, w, h, art) {
    // Rich sunlit arctic fjord water backdrop
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, '#1C5B94');
    grad.addColorStop(0.5, '#2E8CC4');
    grad.addColorStop(1, '#194B7F');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Passing mini iceberg in upper fjord
    drawFjordIceberg(ctx, { x: w * 0.8, y: h * 0.22, size: 18, variant: 1, bobPhase: 0, flip: 1 }, 0);

    // Crisp water ripples
    ctx.save();
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.34)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (const [rx, ry, len] of [
      [w * 0.1, h * 0.26, 26],
      [w * 0.45, h * 0.2, 24],
      [w * 0.16, h * 0.82, 30],
      [w * 0.68, h * 0.84, 28],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.quadraticCurveTo(rx + len * 0.5, ry - 4, rx + len, ry);
      ctx.stroke();
    }

    // Mini colorful Viking longboat with bold oars cruising across the fjord
    const cx = w * 0.54;
    const cy = h * 0.6;
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 58, cy + 8);
    ctx.lineTo(cx - 26, cy + 8);
    ctx.stroke();

    // Bold oars dipping into water
    for (let o = 0; o < 3; o++) {
      const ox = cx - 18 + o * 16;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(ox, cy + 6);
      ctx.lineTo(ox - 6, cy + 24);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.woodBirch;
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }

    // Wooden hull
    ctx.beginPath();
    ctx.moveTo(cx - 40, cy - 2);
    ctx.quadraticCurveTo(cx, cy + 18, cx + 44, cy - 4);
    ctx.lineTo(cx + 34, cy + 14);
    ctx.quadraticCurveTo(cx, cy + 22, cx - 32, cy + 14);
    ctx.closePath();
    ctx.fillStyle = PALETTE.woodPine;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Striped sail
    ctx.beginPath();
    ctx.moveTo(cx - 14, cy - 34);
    ctx.quadraticCurveTo(cx + 18, cy - 20, cx - 10, cy - 4);
    ctx.closePath();
    ctx.fillStyle = '#E5484D';
    ctx.fill();
    ctx.stroke();

    // Viking avatar + drum icon
    art.drawVikingAvatar(ctx, { x: cx + 10, y: cy - 10, radius: 13, seatIndex: 0, mood: 'cheer', showShadow: false });

    const dx = w * 0.22;
    const dy = h * 0.44;
    ctx.beginPath();
    ctx.arc(dx, dy, 17, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.gold;
    ctx.stroke();
    ctx.strokeStyle = PALETTE.woodDark;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(dx - 11, dy - 11);
    ctx.lineTo(dx + 4, dy + 4);
    ctx.moveTo(dx + 11, dy - 11);
    ctx.lineTo(dx - 4, dy + 4);
    ctx.stroke();
    ctx.restore();
  },
});

const ICEBERG_OUTLINES: readonly (readonly (readonly [number, number])[])[] = [
  [
    [-1.05, 0.28],
    [-0.68, -0.42],
    [-0.12, -0.82],
    [0.44, -0.48],
    [0.98, 0.14],
    [0.52, 0.56],
    [-0.46, 0.62],
  ],
  [
    [-0.98, 0.18],
    [-0.48, -0.74],
    [0.18, -0.62],
    [0.86, -0.18],
    [1.04, 0.34],
    [0.18, 0.58],
    [-0.62, 0.52],
  ],
  [
    [-1.08, 0.1],
    [-0.36, -0.68],
    [0.24, -0.86],
    [0.92, -0.06],
    [0.74, 0.52],
    [-0.34, 0.64],
  ],
  [
    [-0.96, 0.24],
    [-0.72, -0.34],
    [-0.08, -0.76],
    [0.58, -0.58],
    [1.02, 0.18],
    [0.36, 0.6],
    [-0.54, 0.54],
  ],
];

function drawArcticRaceWater(
  ctx: CanvasRenderingContext2D,
  camX: number,
  renderZoom: number,
  timeSec: number,
  frenzy: boolean,
): void {
  ctx.save();

  // Seamless full-viewport arctic fjord water gradient (no sky-band letterbox!)
  const waterGrad = ctx.createLinearGradient(0, -820, 0, 1440);
  if (frenzy) {
    waterGrad.addColorStop(0, '#164A7E');
    waterGrad.addColorStop(0.32, '#2475B2');
    waterGrad.addColorStop(0.5, '#3CAAD6');
    waterGrad.addColorStop(0.68, '#2475B2');
    waterGrad.addColorStop(1, '#144272');
  } else {
    waterGrad.addColorStop(0, '#123E6E');
    waterGrad.addColorStop(0.3, '#1E649E');
    waterGrad.addColorStop(0.5, '#3499CC');
    waterGrad.addColorStop(0.7, '#1D619B');
    waterGrad.addColorStop(1, '#113A66');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2000, -2400, 5000, 5400);

  // Subtle scrolling layered depth currents (parallax wave texture across entire viewport)
  const parallaxShift = -(camX * renderZoom * 0.45) % 240;
  ctx.fillStyle = frenzy
    ? 'rgba(255, 240, 186, 0.08)'
    : 'rgba(182, 232, 252, 0.075)';
  for (let band = -8; band <= 14; band++) {
    const by = band * 112 + Math.sin(timeSec * 0.8 + band) * 6;
    ctx.beginPath();
    ctx.moveTo(-1400, by);
    for (let x = -1400 + parallaxShift; x <= 2600; x += 120) {
      const crest = Math.sin(x * 0.015 + band * 1.4 + timeSec * 1.2) * 14;
      ctx.quadraticCurveTo(x + 60, by + crest - 10, x + 120, by + crest);
    }
    ctx.lineTo(2600, by + 36);
    ctx.lineTo(-1400, by + 36);
    ctx.closePath();
    ctx.fill();
  }

  // Sunlit curved water caustic arcs scrolling smoothly with camera motion
  const rippleShift = -(camX * renderZoom * 0.72) % 190;
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 236, 174, 0.25)'
    : 'rgba(216, 241, 252, 0.22)';
  ctx.lineWidth = 2.8;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 20; row++) {
    const baseY = row * 72 + 18;
    const sway = Math.sin(timeSec * 1.3 + row * 0.9) * 18;
    for (let col = -4; col <= 10; col++) {
      const x = col * 190 + ((row & 1) * 95) + rippleShift + sway;
      const len = 34 + (((row * 5 + col * 3) & 3) * 12);
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + len * 0.5, baseY - 6, x + len, baseY);
      ctx.stroke();
    }
  }

  // Twinkling sunlit water flecks for crisp oceanic sparkle
  ctx.fillStyle = frenzy
    ? 'rgba(255, 244, 198, 0.42)'
    : 'rgba(235, 250, 255, 0.34)';
  const sparkleShift = -(camX * renderZoom * 0.85) % 260;
  for (let row = -10; row <= 18; row++) {
    for (let col = -3; col <= 9; col++) {
      const phase = timeSec * 2.4 + row * 1.7 + col * 2.3;
      const glow = Math.sin(phase);
      if (glow <= 0.35) continue;
      const sx = col * 260 + ((row % 3) * 84) + sparkleShift;
      const sy = row * 82 + ((col % 2) * 32);
      const r = 2.2 + (glow - 0.35) * 2.8;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

function drawFjordIceberg(
  ctx: CanvasRenderingContext2D,
  berg: FjordIceberg,
  timeSec: number,
): void {
  const shape = ICEBERG_OUTLINES[Math.abs(berg.variant) % ICEBERG_OUTLINES.length]!;
  const bobY = Math.sin(timeSec * 1.6 + berg.bobPhase) * 2.2;
  const s = berg.size;

  ctx.save();
  ctx.translate(berg.x, berg.y + bobY);
  ctx.scale(berg.flip, 1);

  const trace = (sx: number, sy: number, ox: number, oy: number): void => {
    ctx.beginPath();
    for (let i = 0; i < shape.length; i++) {
      const [vx, vy] = shape[i]!;
      const px = ox + vx * s * sx;
      const py = oy + vy * s * sy;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Submerged turquoise ice shelf grounding the iceberg into the arctic water
  trace(1.22, 1.18, 0, 5);
  ctx.fillStyle = 'rgba(102, 206, 238, 0.32)';
  ctx.fill();

  // Gentle waterline whitewater foam around base
  const foamPulse = 1.07 + Math.sin(timeSec * 2.2 + berg.bobPhase) * 0.03;
  trace(foamPulse, foamPulse * 0.96, 0, 3);
  ctx.strokeStyle = 'rgba(232, 249, 255, 0.45)';
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Main ice body
  trace(1, 1, 0, 0);
  const iceGrad = ctx.createLinearGradient(-s, -s * 0.8, s, s * 0.6);
  iceGrad.addColorStop(0, '#FFFFFF');
  iceGrad.addColorStop(0.55, '#DCF3FC');
  iceGrad.addColorStop(1, '#8CCBE8');
  ctx.fillStyle = iceGrad;
  ctx.fill();

  // Cool shaded right crystal facet for sculptural iceberg depth
  const pPeak = shape[2] ?? [0, -0.75];
  const pRight = shape[3] ?? [0.6, -0.3];
  const pBaseR = shape[4] ?? [0.9, 0.2];
  ctx.beginPath();
  ctx.moveTo(pPeak[0] * s, pPeak[1] * s);
  ctx.lineTo(pRight[0] * s, pRight[1] * s);
  ctx.lineTo(pBaseR[0] * s, pBaseR[1] * s);
  ctx.lineTo(0.08 * s, 0.35 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(84, 166, 212, 0.38)';
  ctx.fill();

  // Bright sunlit snow ridge facet
  const pLeft = shape[1] ?? [-0.6, -0.4];
  ctx.beginPath();
  ctx.moveTo(pLeft[0] * s, pLeft[1] * s);
  ctx.lineTo(pPeak[0] * s, pPeak[1] * s);
  ctx.lineTo(0.08 * s, 0.35 * s);
  ctx.lineTo(-0.32 * s, 0.28 * s);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
  ctx.fill();

  // Soft glacial outline (scenic, clearly distinct from collidable gameplay silhouettes)
  trace(1, 1, 0, 0);
  ctx.strokeStyle = 'rgba(62, 134, 178, 0.65)';
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.restore();
}

function drawFjordRaceCourse(
  ctx: CanvasRenderingContext2D,
  state: LongboatDrumsState,
  visibleMinX: number,
  visibleMaxX: number,
  timeSec: number,
): void {
  ctx.save();

  const topY = LANE_YS[0] - 50;
  const bottomY = LANE_YS[3] + 54;
  const courseLeft = Math.max(WORLD_START_X - 180, visibleMinX - 80);
  const courseRight = Math.min(WORLD_FINISH_X + 200, visibleMaxX + 80);

  // Subtle sunlit water lane channels (blended directly into the fjord — zero boxed-in border!)
  for (let i = 0; i < LANE_YS.length; i++) {
    const ly = LANE_YS[i]!;
    ctx.fillStyle =
      i % 2 === 0
        ? 'rgba(198, 240, 255, 0.085)'
        : 'rgba(22, 74, 126, 0.09)';
    ctx.fillRect(courseLeft, ly - 46, courseRight - courseLeft, 92);
  }

  // World-space lane divider buoy ropes + bobbing wooden Norse buoys
  for (let i = 0; i < 3; i++) {
    const divY = (LANE_YS[i]! + LANE_YS[i + 1]!) / 2;
    ctx.strokeStyle = 'rgba(224, 246, 255, 0.42)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([14, 14]);
    ctx.beginPath();
    ctx.moveTo(WORLD_START_X - 30, divY);
    ctx.lineTo(WORLD_FINISH_X + 26, divY);
    ctx.stroke();
    ctx.setLineDash([]);

    const firstBuoy = Math.max(
      WORLD_START_X + 120,
      Math.floor((visibleMinX - 60) / 180) * 180,
    );
    const lastBuoy = Math.min(WORLD_FINISH_X - 40, visibleMaxX + 60);
    for (let bx = firstBuoy; bx <= lastBuoy; bx += 180) {
      const bob = Math.sin(timeSec * 2.8 + bx * 0.025 + i) * 2.4;
      // Subtle buoy water ring
      ctx.beginPath();
      ctx.ellipse(bx, divY + bob + 2, 10, 4.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(224, 246, 255, 0.45)';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(bx, divY + bob, 6, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.parchment : PALETTE.woodBirch;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  }

  // Quarter-distance wooden marker buoys (25%, 50%, 75%) along outer top & bottom course banks
  for (const frac of [0.25, 0.5, 0.75] as const) {
    const mx = WORLD_START_X + WORLD_RACE_LEN * frac;
    if (mx < visibleMinX - 60 || mx > visibleMaxX + 60) continue;
    ctx.strokeStyle = 'rgba(255, 247, 230, 0.24)';
    ctx.lineWidth = 2.4;
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.moveTo(mx, topY);
    ctx.lineTo(mx, bottomY);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const by of [topY - 4, bottomY + 4]) {
      const bob = Math.sin(timeSec * 2.5 + mx * 0.02) * 2.2;
      ctx.beginPath();
      ctx.arc(mx, by + bob, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  }

  // Start buoy line
  if (WORLD_START_X >= visibleMinX - 80 && WORLD_START_X <= visibleMaxX + 80) {
    ctx.strokeStyle = 'rgba(255, 247, 230, 0.68)';
    ctx.lineWidth = 3.2;
    ctx.setLineDash([9, 9]);
    ctx.beginPath();
    ctx.moveTo(WORLD_START_X, topY);
    ctx.lineTo(WORLD_START_X, bottomY);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const by of [topY, bottomY]) {
      ctx.beginPath();
      ctx.arc(WORLD_START_X, by, 10, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.woodBirch;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  }

  // Festive checkered Finish Banner spanning all 4 lanes!
  if (WORLD_FINISH_X >= visibleMinX - 100 && WORLD_FINISH_X <= visibleMaxX + 100) {
    const checkerSize = 14;
    const cols = 2;
    const rows = Math.floor((bottomY - topY) / checkerSize);
    const bannerTop = topY;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.parchment : PALETTE.outline;
        ctx.fillRect(
          WORLD_FINISH_X + c * checkerSize,
          bannerTop + r * checkerSize,
          checkerSize,
          checkerSize,
        );
      }
    }
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    ctx.strokeRect(WORLD_FINISH_X, bannerTop, cols * checkerSize, rows * checkerSize);

    // Fluttering golden Norse finish flags at top & bottom posts
    for (const fy of [bannerTop - 4, bannerTop + rows * checkerSize + 4]) {
      const wave = Math.sin(timeSec * 6.5 + fy) * 5;
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X + 14, fy);
      ctx.lineTo(WORLD_FINISH_X + 48, fy - 9 + wave);
      ctx.lineTo(WORLD_FINISH_X + 38, fy + 8 + wave);
      ctx.closePath();
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.stroke();
    }
  }

  // Golden Fjord Frenzy breeze streaks sweeping across the visible fjord
  if (state.frenzy) {
    ctx.strokeStyle = 'rgba(255, 234, 162, 0.42)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    const visW = Math.max(400, visibleMaxX - visibleMinX);
    for (let i = 0; i < 7; i++) {
      const fx = visibleMinX + ((timeSec * 360 + i * 190) % visW);
      const fy = topY + 24 + (i * (bottomY - topY - 48)) / 6;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + 56, fy);
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawVikingLongboat(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  laneY: number,
  frenzy: boolean,
  timeSec: number,
  art: Parameters<NonNullable<typeof longboatDrumsGame.render>>[3],
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const bx = boatWorldX(boat.distance);
  const bob = Math.sin(timeSec * 4.2 + boat.seatIndex * 1.3) * 2.4;
  const wobbleRot =
    boat.wobbleTimer > 0 ? Math.sin(boat.wobbleTimer * 34) * 0.14 : 0;
  const speedRatio = Math.max(0, Math.min(1, (boat.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));

  ctx.save();
  ctx.translate(bx, laneY - 6 + bob);
  ctx.scale(1.1, 1.1);

  // Foaming V-wake spray behind stern
  const wakeLen = 30 + speedRatio * 72;
  ctx.strokeStyle =
    boat.streak >= 4 || frenzy
      ? 'rgba(255, 234, 162, 0.78)'
      : 'rgba(224, 246, 255, 0.72)';
  ctx.lineWidth = 3.6 + speedRatio * 2.8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-44, 7);
  ctx.lineTo(-44 - wakeLen, 16);
  ctx.moveTo(-42, -3);
  ctx.lineTo(-42 - wakeLen * 0.88, -11);
  ctx.stroke();

  // Inner shimmering wake foam streaks
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-46, 3);
  ctx.lineTo(-46 - wakeLen * 0.65, 6);
  ctx.moveTo(-46, -1);
  ctx.lineTo(-46 - wakeLen * 0.55, -4);
  ctx.stroke();

  ctx.rotate(wobbleRot);

  // Far-side upper rowing oars peeking smoothly behind the hull
  for (let o = 0; o < 3; o++) {
    const ox = -24 + o * 18;
    const phase = boat.oarPhase + o * 0.28;
    const sweep = Math.sin(phase) * 14;
    const tipX = ox - 4 + sweep;
    const tipY = -18 - Math.cos(phase) * 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ox, -4);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.woodPine;
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  // Striped billowing Viking sail
  ctx.save();
  const billow = 12 + speedRatio * 10;
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 4.2;
  ctx.beginPath();
  ctx.moveTo(-6, 4);
  ctx.lineTo(-6, -40);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-8, -38);
  ctx.quadraticCurveTo(10 + billow, -23, -6, -6);
  ctx.lineTo(-24, -8);
  ctx.quadraticCurveTo(-14 + billow * 0.4, -23, -24, -36);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Cream stripe on sail
  ctx.beginPath();
  ctx.moveTo(-16, -36);
  ctx.quadraticCurveTo(-2 + billow * 0.55, -23, -14, -7);
  ctx.strokeStyle = PALETTE.parchment;
  ctx.lineWidth = 4.6;
  ctx.stroke();

  // Seat emblem on sail for crisp colorblind identification
  art.drawEmblem(ctx, spec.emblem, -8, -22, 6.8, spec.textOnColor, PALETTE.outline);
  ctx.restore();

  // Curved wooden longboat hull + friendly dragon prow
  ctx.beginPath();
  ctx.moveTo(-48, -8);
  ctx.quadraticCurveTo(-40, 14, -18, 16);
  ctx.lineTo(24, 16);
  ctx.quadraticCurveTo(44, 14, 52, -10);
  // Friendly curled dragon head prow
  ctx.quadraticCurveTo(58, -19, 49, -22);
  ctx.quadraticCurveTo(43, -22, 42, -13);
  ctx.quadraticCurveTo(36, 2, 22, 4);
  ctx.lineTo(-24, 4);
  ctx.quadraticCurveTo(-36, 2, -42, -10);
  ctx.closePath();
  const hullGrad = ctx.createLinearGradient(0, -10, 0, 17);
  hullGrad.addColorStop(0, PALETTE.woodBirch);
  hullGrad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = hullGrad;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // 3 round Norse shields lining the side of the hull
  for (let s = 0; s < 3; s++) {
    art.drawWoodenShield(
      ctx,
      -18 + s * 17,
      7,
      6.5,
      s % 2 === 0 ? spec.color : PALETTE.gold,
      PALETTE.parchment,
      0,
    );
  }

  // Cheerful Viking drummer sitting behind the boat's Nordic drum
  const mood =
    boat.wobbleTimer > 0
      ? 'dizzy'
      : boat.streak >= 3 || boat.feedbackKind === 'perfect'
        ? 'cheer'
        : 'happy';

  art.drawVikingAvatar(ctx, {
    x: 12,
    y: -12,
    radius: 15,
    seatIndex: boat.seatIndex,
    mood,
    showShadow: false,
    glow: boat.streak >= 4 || frenzy,
  });

  // Nordic war drum in front of the Viking
  const drumX = 30;
  const drumY = -1;
  ctx.beginPath();
  ctx.ellipse(drumX, drumY, 10, 7, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.parchment;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Animated Left & Right wooden drumsticks striking the drum
  const rightAngle = -0.75 + boat.rightStickAnim * 0.72;
  const leftAngle = 0.75 - boat.leftStickAnim * 0.72;

  ctx.save();
  ctx.translate(drumX + 9, drumY - 12);
  ctx.rotate(rightAngle);
  ctx.strokeStyle = PALETTE.woodBirch;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(-10, 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-10, 12, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(drumX - 9, drumY - 12);
  ctx.rotate(leftAngle);
  ctx.strokeStyle = PALETTE.snow;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(10, 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(10, 12, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.glacierLight;
  ctx.fill();
  ctx.restore();

  // Bold, unmistakable near-side rowing oars with wide paddle blades & rhythmic whitewater splashes!
  for (let o = 0; o < 4; o++) {
    const ox = -28 + o * 17;
    const phase = boat.oarPhase + o * 0.25;
    const sweep = Math.sin(phase) * 16;
    const dip = Math.cos(phase);
    const tipX = ox - 5 + sweep;
    const tipY = 27 + dip * 4.5;

    // Foaming oar-dip splash ring whenever blade pulls through the water
    if (dip > -0.15) {
      const splashStrength = Math.min(1, (dip + 0.15) * 0.9);
      ctx.beginPath();
      ctx.ellipse(tipX - 2, tipY + 2, 7.5 + splashStrength * 5.5, 3.4 + splashStrength * 2.2, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 249, 255, ${(0.35 + splashStrength * 0.45).toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    // Thick outlined birch oar shaft
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 6.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ox, 9);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(ox, 9);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Wide rounded wooden oar blade at water tip
    const bladeAngle = Math.atan2(tipY - 9, tipX - ox);
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(bladeAngle);
    ctx.beginPath();
    ctx.ellipse(2, 0, 6.2, 3.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawBeatIndicator(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  laneY: number,
  timeSec: number,
  visibleMinX: number,
  visibleMaxX: number,
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const barW = 158;
  const barH = 26;
  const rawCenterX = boatWorldX(boat.distance) + 4;
  const barCenterX = Math.max(
    visibleMinX + barW / 2 + 18,
    Math.min(visibleMaxX - barW / 2 - 18, rawCenterX),
  );
  const barLeft = barCenterX - barW / 2;
  const barY = laneY + 38;
  const hitX = barLeft + 30;
  const pixelsPerBeat = 52;

  ctx.save();

  ctx.fillStyle = 'rgba(28, 36, 56, 0.68)';
  ctx.strokeStyle = boat.pressed ? PALETTE.gold : 'rgba(255, 247, 230, 0.58)';
  ctx.lineWidth = boat.pressed ? 2.6 : 1.8;
  ctx.beginPath();
  ctx.roundRect(barLeft, barY - barH / 2, barW, barH, 13);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barLeft + 2, barY - barH / 2 + 2, barW - 4, barH - 4, 11);
  ctx.clip();

  const firstBeat = Math.max(1, Math.floor(boat.beatCursor - 0.5));
  const lastBeat = firstBeat + 4;

  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k % 2 !== 1) continue;
    const xStart = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    const xEnd = hitX + (k + 1 - boat.beatCursor) * pixelsPerBeat;
    const isActiveHold = boat.pressed && boat.beatCursor >= k - 0.35 && boat.beatCursor <= k + 1.25;
    ctx.fillStyle = isActiveHold
      ? 'rgba(246, 195, 67, 0.72)'
      : 'rgba(255, 247, 230, 0.22)';
    ctx.fillRect(xStart, barY - 4.5, xEnd - xStart, 9);
  }

  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k <= boat.lastHitBeatIndex) continue;
    const px = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    if (px < barLeft - 14 || px > barLeft + barW + 14) continue;

    const isPressBeat = k % 2 === 1;
    const dist = Math.abs(k - boat.beatCursor);
    const scale = dist < 0.25 ? 1.16 : 1;
    const rad = 9.5 * scale;

    ctx.beginPath();
    ctx.arc(px, barY, rad, 0, Math.PI * 2);
    ctx.fillStyle = isPressBeat ? spec.color : PALETTE.snow;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.strokeStyle = isPressBeat ? spec.textOnColor : PALETTE.fjordDeep;
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (isPressBeat) {
      ctx.moveTo(px, barY - 4.5);
      ctx.lineTo(px, barY + 4);
      ctx.moveTo(px - 3.5, barY + 0.8);
      ctx.lineTo(px, barY + 4.5);
      ctx.lineTo(px + 3.5, barY + 0.8);
    } else {
      ctx.moveTo(px, barY + 4.5);
      ctx.lineTo(px, barY - 4);
      ctx.moveTo(px - 3.5, barY - 0.8);
      ctx.lineTo(px, barY - 4.5);
      ctx.lineTo(px + 3.5, barY - 0.8);
    }
    ctx.stroke();
  }
  ctx.restore();

  const nextBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
  const closeness = Math.max(0, 1 - Math.abs(nextBeat - boat.beatCursor) * 2.4);
  const pulseR = 12.5 + closeness * 2.5 + (boat.pressed ? 1.2 : 0);

  ctx.beginPath();
  ctx.arc(hitX, barY, pulseR, 0, Math.PI * 2);
  ctx.strokeStyle =
    boat.feedbackTimer > 0
      ? boat.feedbackKind === 'perfect'
        ? PALETTE.goldLight
        : boat.feedbackKind === 'good'
          ? PALETTE.fjordFoam
          : PALETTE.hazardRing
      : boat.pressed
        ? PALETTE.gold
        : PALETTE.parchment;
  ctx.lineWidth = 3.2;
  ctx.stroke();

  if (boat.feedbackTimer > 0) {
    const t = boat.feedbackTimer / 0.34;
    ctx.save();
    ctx.globalAlpha = Math.min(1, t * 1.4);
    ctx.font = '800 17px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const icon =
      boat.feedbackKind === 'perfect'
        ? '★'
        : boat.feedbackKind === 'good'
          ? '♪'
          : '~';
    const color =
      boat.feedbackKind === 'perfect'
        ? PALETTE.goldLight
        : boat.feedbackKind === 'good'
          ? PALETTE.fjordFoam
          : PALETTE.hazardRing;
    const popY = barY - 16 - (1 - t) * 10;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.strokeText(icon, hitX, popY);
    ctx.fillStyle = color;
    ctx.fillText(icon, hitX, popY);
    ctx.restore();
  }

  if (boat.streak >= 3) {
    const starScale = 1 + Math.sin(timeSec * 12) * 0.14;
    ctx.save();
    ctx.translate(barLeft + barW - 12, barY);
    ctx.scale(starScale, starScale);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '800 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 0);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Compact screen-space Race Progress Strip (0%..100% + checkered finish badge) so players
 * always see exact positions of all 4 longboats while the camera stays zoomed in on the action.
 */
function drawRaceProgressStrip(
  ctx: CanvasRenderingContext2D,
  boats: readonly LongboatSeat[],
  isPortrait: boolean,
  art: Parameters<NonNullable<typeof longboatDrumsGame.render>>[3],
): void {
  const barW = isPortrait ? 760 : 540;
  const barH = isPortrait ? 38 : 26;
  const barLeft = ARENA_WIDTH / 2 - barW / 2;
  const barY = isPortrait ? -224 : 20;
  const trackLeft = barLeft + (isPortrait ? 30 : 22);
  const trackRight = barLeft + barW - (isPortrait ? 44 : 32);

  ctx.save();
  ctx.fillStyle = 'rgba(20, 34, 58, 0.62)';
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.52)';
  ctx.lineWidth = isPortrait ? 3.2 : 2.2;
  ctx.beginPath();
  ctx.roundRect(barLeft, barY - barH / 2, barW, barH, barH / 2);
  ctx.fill();
  ctx.stroke();

  // Track rail
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.42)';
  ctx.lineWidth = isPortrait ? 4.5 : 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(trackLeft, barY);
  ctx.lineTo(trackRight, barY);
  ctx.stroke();

  // Tiny checkered finish emblem at right end
  const sq = isPortrait ? 7 : 5;
  const fx = trackRight + (isPortrait ? 10 : 7);
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 2; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.parchment : PALETTE.outline;
      ctx.fillRect(fx + c * sq, barY - sq + r * sq, sq, sq);
    }
  }
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(fx, barY - sq, sq * 2, sq * 2);

  // Draw bots first, human boats on top so the player's pip is always unobstructed
  const sorted = [...boats].sort((a, b) => Number(a.isHuman) - Number(b.isHuman));
  for (const b of sorted) {
    const spec = getVikingSpec(b.seatIndex);
    const ratio = Math.max(0, Math.min(1, b.distance / RACE_DISTANCE));
    const px = trackLeft + ratio * (trackRight - trackLeft);
    const pipR = isPortrait ? (b.isHuman ? 14 : 11) : b.isHuman ? 10 : 8;

    ctx.beginPath();
    ctx.arc(px, barY, pipR, 0, Math.PI * 2);
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.lineWidth = b.isHuman ? 3 : 2;
    ctx.strokeStyle = b.isHuman ? PALETTE.goldLight : PALETTE.outline;
    ctx.stroke();

    art.drawEmblem(
      ctx,
      spec.emblem,
      px,
      barY,
      pipR * 0.56,
      spec.textOnColor,
      PALETTE.outline,
    );
  }

  ctx.restore();
}

/**
 * Subtle screen-edge arrow pips whenever a rival boat is currently ahead or behind the zoomed camera view.
 */
function drawOffscreenRivalPips(
  ctx: CanvasRenderingContext2D,
  boats: readonly LongboatSeat[],
  visibleMinX: number,
  visibleMaxX: number,
  renderZoom: number,
  focusY: number,
  screenFocusY: number,
  art: Parameters<NonNullable<typeof longboatDrumsGame.render>>[3],
): void {
  for (let i = 0; i < boats.length; i++) {
    const boat = boats[i]!;
    const wx = boatWorldX(boat.distance);
    const isLeft = wx < visibleMinX - 42;
    const isRight = wx > visibleMaxX + 42;
    if (!isLeft && !isRight) continue;

    const spec = getVikingSpec(boat.seatIndex);
    const laneY = LANE_YS[i % LANE_YS.length] ?? LANE_YS[0];
    const sy = screenFocusY + (laneY - focusY) * renderZoom;
    const sx = isRight ? ARENA_WIDTH - 28 : 28;
    const dir = isRight ? 1 : -1;

    ctx.save();
    ctx.translate(sx, sy);

    // Direction chevron arrow
    ctx.beginPath();
    ctx.moveTo(dir * 20, 0);
    ctx.lineTo(dir * 9, -9);
    ctx.lineTo(dir * 9, 9);
    ctx.closePath();
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Seat color badge
    ctx.beginPath();
    ctx.arc(-dir * 4, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    art.drawEmblem(ctx, spec.emblem, -dir * 4, 0, 7.5, spec.textOnColor, PALETTE.outline);
    ctx.restore();
  }
}

/**
 * Large, high-contrast bottom Rhythm Drum Bar rendered for 1-player matches so
 * alternating ↓ (press/hold) and ↑ (release) beats stay unmistakable even on narrow phone screens.
 */
function drawHeroBeatBar(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  timeSec: number,
  isPortrait: boolean,
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const barW = isPortrait ? 740 : 470;
  const barH = isPortrait ? 90 : 60;
  const barLeft = ARENA_WIDTH / 2 - barW / 2;
  const barY = isPortrait ? 760 : 572;
  const hitX = barLeft + (isPortrait ? 96 : 68);
  const pixelsPerBeat = isPortrait ? 168 : 114;
  const uiScale = isPortrait ? 1.42 : 1;

  ctx.save();

  // Outer carved frame
  ctx.fillStyle = 'rgba(28, 36, 56, 0.8)';
  ctx.strokeStyle = boat.pressed ? PALETTE.gold : PALETTE.parchment;
  ctx.lineWidth = (boat.pressed ? 4 : 3) * uiScale;
  ctx.beginPath();
  ctx.roundRect(barLeft, barY - barH / 2, barW, barH, barH / 2);
  ctx.fill();
  ctx.stroke();

  // Clip scrolling notes & hold ribbons inside the hero bar
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barLeft + 5, barY - barH / 2 + 5, barW - 10, barH - 10, barH / 2 - 5);
  ctx.clip();

  const firstBeat = Math.max(1, Math.floor(boat.beatCursor - 0.5));
  const lastBeat = firstBeat + 4;

  // Hold ribbons connecting odd (↓) to even (↑)
  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k % 2 !== 1) continue;
    const xStart = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    const xEnd = hitX + (k + 1 - boat.beatCursor) * pixelsPerBeat;
    const isActiveHold = boat.pressed && boat.beatCursor >= k - 0.35 && boat.beatCursor <= k + 1.25;
    ctx.fillStyle = isActiveHold
      ? 'rgba(246, 195, 67, 0.85)'
      : 'rgba(255, 247, 230, 0.28)';
    const ribbonH = 20 * uiScale;
    ctx.fillRect(xStart, barY - ribbonH / 2, xEnd - xStart, ribbonH);
  }

  // Large crisp ↓ (press) and ↑ (release) notes
  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k <= boat.lastHitBeatIndex) continue;
    const px = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    if (px < barLeft - 40 || px > barLeft + barW + 40) continue;

    const isPressBeat = k % 2 === 1;
    const dist = Math.abs(k - boat.beatCursor);
    const scale = dist < 0.25 ? 1.14 : 1;
    const rad = 19 * uiScale * scale;

    ctx.beginPath();
    ctx.arc(px, barY, rad, 0, Math.PI * 2);
    ctx.fillStyle = isPressBeat ? spec.color : PALETTE.snow;
    ctx.fill();
    ctx.lineWidth = 3.2 * uiScale;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.strokeStyle = isPressBeat ? spec.textOnColor : PALETTE.fjordDeep;
    ctx.lineWidth = 4.2 * uiScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (isPressBeat) {
      ctx.moveTo(px, barY - 8.5 * uiScale);
      ctx.lineTo(px, barY + 8 * uiScale);
      ctx.moveTo(px - 6.5 * uiScale, barY + 1.5 * uiScale);
      ctx.lineTo(px, barY + 8.5 * uiScale);
      ctx.lineTo(px + 6.5 * uiScale, barY + 1.5 * uiScale);
    } else {
      ctx.moveTo(px, barY + 8.5 * uiScale);
      ctx.lineTo(px, barY - 8 * uiScale);
      ctx.moveTo(px - 6.5 * uiScale, barY - 1.5 * uiScale);
      ctx.lineTo(px, barY - 8.5 * uiScale);
      ctx.lineTo(px + 6.5 * uiScale, barY - 1.5 * uiScale);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Large pulsing target drum ring on left
  const nextBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
  const closeness = Math.max(0, 1 - Math.abs(nextBeat - boat.beatCursor) * 2.4);
  const pulseR = (23 + closeness * 4 + (boat.pressed ? 2 : 0)) * uiScale;

  ctx.beginPath();
  ctx.arc(hitX, barY, pulseR, 0, Math.PI * 2);
  ctx.strokeStyle =
    boat.feedbackTimer > 0
      ? boat.feedbackKind === 'perfect'
        ? PALETTE.goldLight
        : boat.feedbackKind === 'good'
          ? PALETTE.fjordFoam
          : PALETTE.hazardRing
      : boat.pressed
        ? PALETTE.gold
        : PALETTE.parchment;
  ctx.lineWidth = 5 * uiScale;
  ctx.stroke();

  if (boat.feedbackTimer > 0) {
    const t = boat.feedbackTimer / 0.34;
    ctx.save();
    ctx.globalAlpha = Math.min(1, t * 1.4);
    ctx.font = `900 ${Math.round(24 * uiScale)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const icon =
      boat.feedbackKind === 'perfect'
        ? '★'
        : boat.feedbackKind === 'good'
          ? '♪'
          : '~';
    const color =
      boat.feedbackKind === 'perfect'
        ? PALETTE.goldLight
        : boat.feedbackKind === 'good'
          ? PALETTE.fjordFoam
          : PALETTE.hazardRing;
    const popY = barY - (34 + (1 - t) * 12) * uiScale;
    ctx.lineWidth = 4.5 * uiScale;
    ctx.strokeStyle = PALETTE.outline;
    ctx.strokeText(icon, hitX, popY);
    ctx.fillStyle = color;
    ctx.fillText(icon, hitX, popY);
    ctx.restore();
  }

  if (boat.streak >= 3) {
    const starScale = 1 + Math.sin(timeSec * 12) * 0.14;
    ctx.save();
    ctx.translate(barLeft + barW - 24 * uiScale, barY);
    ctx.scale(starScale, starScale);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `900 ${Math.round(22 * uiScale)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
