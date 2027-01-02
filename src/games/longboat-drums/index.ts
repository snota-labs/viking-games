import { PALETTE, getVikingSpec } from '../../art/index.ts';
import type { SeededRng } from '../../engine/rng.ts';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  computeRankings,
  createIdleSeatInput,
  defineMiniGame,
  type BotProfile,
  type GameEvent,
  type GameHudState,
  type RoundConfig,
  type RoundResult,
  type VisibleArenaBounds,
} from '../types.ts';

export const RACE_DISTANCE = 1000;
export const WORLD_START_X = 180;
const WORLD_RACE_LEN = 1600;
export const WORLD_FINISH_X = WORLD_START_X + WORLD_RACE_LEN;
const LANE_YS = [118, 222, 326, 430] as const;
const LANE_MID_Y = (LANE_YS[0] + LANE_YS[3]) / 2;

/**
 * Maps each seat to the lane closest to its Norse drum control:
 * - 1P & 2P: Red (P1) in the bottom lane right above P1's drum, Blue (P2) in the top lane right below P2's portrait drum.
 * - 3P & 4P: Red & Blue (bottom drums) in the lower two lanes, Amber & Teal (top drums) in the upper two lanes.
 */
export function laneYForSeat(seatIndex: number, humanCount: number): number {
  const order = humanCount >= 3 ? ([3, 2, 1, 0] as const) : ([3, 0, 2, 1] as const);
  const laneIdx = order[seatIndex % order.length] ?? 0;
  return LANE_YS[laneIdx] ?? LANE_YS[0];
}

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
  /** Monotonically increasing beat timeline; odd integers = LEFT (press), even = RIGHT (release). */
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
  camXVel: number;
  camSpan: number;
  camSpanVel: number;
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  finished: boolean;
  winnerSeat: number | null;
}

export function expectedHandForBeat(beatIndex: number): DrumHand {
  return beatIndex % 2 === 1 ? 'left' : 'right';
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 === edge1) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Exact analytical critically damped spring step (C1 smooth velocity, zero overshoot). */
function stepCriticallyDamped(
  value: number,
  vel: number,
  target: number,
  omega: number,
  dt: number,
): { value: number; vel: number } {
  const delta = value - target;
  const exp = Math.exp(-omega * dt);
  const nextDelta = (delta + (vel + omega * delta) * dt) * exp;
  const nextVel = (vel - omega * (vel + omega * delta) * dt) * exp;
  return { value: target + nextDelta, vel: nextVel };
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

export function boatWorldX(distance: number): number {
  const ratio = Math.max(0, Math.min(1.04, distance / RACE_DISTANCE));
  return WORLD_START_X + ratio * WORLD_RACE_LEN;
}

export function computeCameraTarget(boats: readonly LongboatSeat[]): { camX: number; camSpan: number } {
  const humanBoats = boats.filter((b) => b.isHuman);
  if (humanBoats.length === 1) {
    const hero = humanBoats[0]!;
    const heroX = boatWorldX(hero.distance);
    const baseMin = heroX - 155;
    const baseMax = Math.min(WORLD_FINISH_X + 125, heroX + 265);
    let minFrame = baseMin;
    let maxFrame = baseMax;

    // Smoothly blend nearby rivals into the frame (zero discontinuous threshold jump!)
    for (const other of boats) {
      if (other.seatIndex === hero.seatIndex) continue;
      const ox = boatWorldX(other.distance);
      const weight = smoothstep(440, 220, Math.abs(ox - heroX));
      if (weight > 0) {
        const rivalMin = ox - 110;
        const rivalMax = Math.min(WORLD_FINISH_X + 125, ox + 125);
        if (rivalMin < baseMin) {
          minFrame = Math.min(minFrame, baseMin + (rivalMin - baseMin) * weight);
        }
        if (rivalMax > baseMax) {
          maxFrame = Math.max(maxFrame, baseMax + (rivalMax - baseMax) * weight);
        }
      }
    }

    // Smoothly glide the Viking finish flag gate into view during the final approach
    const finishWeight = smoothstep(740, 340, WORLD_FINISH_X - heroX);
    if (finishWeight > 0) {
      const finishGoal = WORLD_FINISH_X + 115;
      if (finishGoal > maxFrame) {
        maxFrame = maxFrame + (finishGoal - maxFrame) * finishWeight;
      }
    }

    const span = Math.max(500, Math.min(WORLD_RACE_LEN + 360, maxFrame - minFrame));
    const center = (minFrame + maxFrame) * 0.5;
    const preferred = heroX + 50 + (center - (heroX + 50)) * 0.45;
    const minValidCam = maxFrame - span * 0.5;
    const maxValidCam = minFrame + span * 0.5;
    const camX = Math.max(minValidCam, Math.min(maxValidCam, preferred));
    return {
      camX: Math.max(WORLD_START_X + 55, Math.min(WORLD_FINISH_X - 45, camX)),
      camSpan: span,
    };
  }

  // 2P–4P (or all-bot demo): frame every human boat AND smoothly pull the finish line into view
  // so pulling far ahead NEVER clips the leader or pushes the finish line off-screen.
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

  const frameLeft = minX - 135;
  let frameRight = Math.min(WORLD_FINISH_X + 135, maxX + 195);
  const finishWeight = smoothstep(740, 340, WORLD_FINISH_X - maxX);
  if (finishWeight > 0) {
    const finishGoal = WORLD_FINISH_X + 115;
    if (finishGoal > frameRight) {
      frameRight = frameRight + (finishGoal - frameRight) * finishWeight;
    }
  }

  const span = Math.max(540, Math.min(WORLD_RACE_LEN + 380, frameRight - frameLeft));
  const center = (frameLeft + frameRight) * 0.5;
  const minValidCam = frameRight - span * 0.5;
  const maxValidCam = frameLeft + span * 0.5;
  const nudgedStart = Math.max(WORLD_START_X + 75, center);
  const camX = Math.max(minValidCam, Math.min(maxValidCam, nudgedStart));
  return {
    camX,
    camSpan: span,
  };
}

export interface LongboatRenderCamera {
  readonly camX: number;
  readonly renderZoom: number;
  readonly visibleMinX: number;
  readonly visibleMaxX: number;
}

export function computeRenderCamera(
  state: Pick<LongboatDrumsState, 'boats' | 'camX' | 'camSpan'>,
  isPortrait: boolean,
  maxVerticalZoom = 2.0,
): LongboatRenderCamera {
  const humanBoats = state.boats.filter((b) => b.isHuman);
  const humanCount = humanBoats.length;
  const isSolo = humanCount === 1;

  const fitZoom = ARENA_WIDTH / Math.max(500, state.camSpan);
  const maxZoom = isPortrait
    ? isSolo
      ? 1.85
      : 1.62
    : isSolo
      ? 1.04
      : humanCount >= 3
        ? 0.8
        : 0.92;
  const minZoom = 0.46;

  let renderZoom = Math.max(
    minZoom,
    Math.min(maxZoom, maxVerticalZoom, isPortrait ? fitZoom : fitZoom * 0.94),
  );
  let camX = state.camX;

  // Airtight framing guarantee: even during rapid acceleration or large multi-player leads,
  // every human boat AND the finish line (once approached) remain unclipped inside the viewport.
  const tracked = humanBoats.length > 0 ? humanBoats : state.boats;
  if (tracked.length > 0) {
    let minX = Infinity;
    let maxX = -Infinity;
    for (const b of tracked) {
      const wx = boatWorldX(b.distance);
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
    }
    const reqLeft = minX - 95;
    let reqRight = maxX + 105;
    const finishWeight = smoothstep(740, 340, WORLD_FINISH_X - maxX);
    if (finishWeight > 0) {
      const finishReq = WORLD_FINISH_X + 75;
      if (finishReq > reqRight) {
        reqRight = reqRight + (finishReq - reqRight) * finishWeight;
      }
    }
    const reqSpan = reqRight - reqLeft;
    if (reqSpan > ARENA_WIDTH / renderZoom) {
      renderZoom = Math.max(minZoom, ARENA_WIDTH / reqSpan);
    }
    const halfVisW = ARENA_WIDTH / (2 * renderZoom);
    const minAllowedCam = reqRight - halfVisW;
    const maxAllowedCam = reqLeft + halfVisW;
    if (minAllowedCam <= maxAllowedCam) {
      camX = Math.max(minAllowedCam, Math.min(maxAllowedCam, camX));
    } else {
      camX = (reqLeft + reqRight) * 0.5;
    }
  }

  const halfVisW = ARENA_WIDTH / (2 * renderZoom);
  return {
    camX,
    renderZoom,
    visibleMinX: camX - halfVisW,
    visibleMaxX: camX + halfVisW,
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
    camXVel: 0,
    camSpan: initialCam.camSpan,
    camSpanVel: 0,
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
  humanCount: number,
  events: GameEvent[],
  capAtGood = false,
): void {
  const laneY = laneYForSeat(boat.seatIndex, humanCount);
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
        isBot: !boat.isHuman,
      });
      events.push({
        type: 'sparkle',
        x: bx + 16,
        y: laneY - 12,
        color: PALETTE.gold,
        count: 6,
        silentAudio: true,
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
        isBot: !boat.isHuman,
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
      isBot: !boat.isHuman,
    });
    events.push({
      type: 'splash',
      x: bx - 10,
      y: laneY + 12,
      seatIndex: boat.seatIndex,
      silentAudio: !boat.isHuman,
      silentHaptics: true,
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

    const humanCount = boats.reduce((n, b) => n + (b.isHuman ? 1 : 0), 0);

    for (let i = 0; i < boats.length; i++) {
      const boat = boats[i]!;
      const inp = inputs[i];

      boat.beatIntervalSec = computeBeatInterval(boat.cadenceLevel, frenzy);
      boat.beatCursor += dt / boat.beatIntervalSec;

      if (inp) {
        // Signature mechanic: Press = Left Drumstick, Release = Right Drumstick.
        // Handle sub-tick taps (justPressed && justReleased in same tick) cleanly without double-penalizing!
        if (inp.justPressed && inp.justReleased) {
          const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
          const expected = expectedHandForBeat(targetBeat);
          const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
          const { goodSec } = getTimingWindows(boat.beatIntervalSec);
          if (offsetSec <= goodSec) {
            applyDrumStrike(boat, expected, frenzy, prev.camX, prev.camSpan, humanCount, events);
          } else {
            applyDrumStrike(boat, 'left', frenzy, prev.camX, prev.camSpan, humanCount, events);
          }
        } else if (inp.justPressed) {
          const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
          const expected = expectedHandForBeat(targetBeat);
          const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
          const { goodSec } = getTimingWindows(boat.beatIntervalSec);
          // Forgiving floor: tapping cleanly on an even (↑) beat still rows forward as a Good hit,
          // while Press (↓, left stick) + Hold + Release (↑, right stick) unlocks full Perfect streaks!
          if (expected === 'right' && offsetSec <= goodSec) {
            applyDrumStrike(boat, 'right', frenzy, prev.camX, prev.camSpan, humanCount, events, true);
          } else {
            applyDrumStrike(boat, 'left', frenzy, prev.camX, prev.camSpan, humanCount, events);
          }
        } else if (inp.justReleased) {
          // Real touchscreen quick-taps (60–170ms) lift shortly after a successful press:
          // treat that quick lift as a neutral finger release so 6yo tappers aren't penalized on lift!
          const isQuickTapLift =
            boat.holdSec < 0.18 &&
            boat.beatCursor - boat.lastHitBeatIndex < 0.36;
          if (!isQuickTapLift) {
            applyDrumStrike(boat, 'right', frenzy, prev.camX, prev.camSpan, humanCount, events);
          }
        }

        boat.pressed = inp.pressed;
        boat.holdSec = inp.pressed ? boat.holdSec + dt : 0;
      }

      // Over-hold detection: holding past an unhit RIGHT (even) beat triggers a comical oar-drag splash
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
          const laneY = laneYForSeat(boat.seatIndex, humanCount);
          events.push({
            type: 'splash',
            x: projectFxX(boatWorldX(boat.distance), prev.camX, prev.camSpan) - 12,
            y: laneY + 12,
            seatIndex: boat.seatIndex,
            silentAudio: !boat.isHuman,
            silentHaptics: true,
          });
        } else if (passedBeat > boat.lastHitBeatIndex && passedBeat > boat.lastOverholdBeatIndex) {
          // Missed beat gently breaks streak & relaxes cadence without stalling
          boat.lastOverholdBeatIndex = passedBeat;
          boat.streak = 0;
          boat.cadenceLevel = Math.max(0, boat.cadenceLevel - 0.1);
        }
      }

      // Sync botNextBeatIndex so bots ALWAYS alternate odd (LEFT press) when unpressed and even (RIGHT release) when pressed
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

    // Critically damped camera tracking & zoom framing (C1 continuous velocity, zero overshoot, zero sudden snaps)
    const targetCam = computeCameraTarget(boats);
    const nextCamX = stepCriticallyDamped(prev.camX, prev.camXVel, targetCam.camX, 5.4, dt);
    const zoomOmega = targetCam.camSpan > prev.camSpan ? 4.8 : 2.8;
    const nextCamSpan = stepCriticallyDamped(
      prev.camSpan,
      prev.camSpanVel,
      targetCam.camSpan,
      zoomOmega,
      dt,
    );
    const camX = nextCamX.value;
    const camSpan = nextCamSpan.value;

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
      const laneY = laneYForSeat(first.seatIndex, humanCount);
      events.push({
        type: 'score',
        seatIndex: first.seatIndex,
        delta: FINISH_LINE_BONUS,
        x: projectFxX(WORLD_FINISH_X - 20, camX, camSpan),
        y: laneY - 26,
        streak: first.streak,
        silentAudio: true,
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
        camXVel: nextCamX.vel,
        camSpan,
        camSpanVel: nextCamSpan.vel,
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
    // Use early-tap misses (negative offset) so bots never suffer double overhold + late-release stalls.
    const raw = boat.botTimingOffsetSec;
    let offsetSec: number;
    if (profile === 'expert') {
      offsetSec = raw * 0.062;
    } else if (profile === 'casual') {
      // Crisp competitive pace (~14% natural mistimes) that gives real players a lively neck-and-neck race
      offsetSec = Math.abs(raw) > 0.86 ? -0.25 : raw * 0.145;
    } else {
      // Clumsy: (~32% comical mistimes) still rows briskly enough to stay in sight while trailing casual & human
      offsetSec = Math.abs(raw) > 0.68 ? -0.27 : raw * 0.195;
    }

    // Add tiny deterministic jitter sample so rng stays consumed symmetrically across seats
    const tinyJitter = (rng.next() - 0.5) * 0.008;
    const targetBeat = boat.botNextBeatIndex;
    const timeUntilBeat = (targetBeat - boat.beatCursor) * boat.beatIntervalSec;
    const triggerNow = timeUntilBeat <= -(offsetSec + tinyJitter);

    if (!boat.pressed) {
      // Waiting to PRESS on an odd (LEFT) beat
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

    // Currently holding; waiting to RELEASE on an even (RIGHT) beat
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
      frenzyKind: 'sprint',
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
    const hudLayout = computeDrumHudLayout(humanBoats, isPortrait, view.visibleArena);

    const cam = computeRenderCamera(state, isPortrait, hudLayout.maxVerticalZoom);
    const { camX, renderZoom, visibleMinX, visibleMaxX } = cam;
    const focusY = LANE_MID_Y;
    const screenFocusY = hudLayout.screenFocusY;

    // 1. Full-viewport sunlit arctic fjord water backdrop (seamless across tall portrait & wide tablets)
    drawArcticRaceWater(ctx, camX, renderZoom, view.timeSec, state.frenzy);

    // 2. World-space camera layer: icebergs, textured currents, buoys, finish line, longboats & oars
    ctx.save();
    ctx.translate(ARENA_WIDTH / 2, screenFocusY);
    ctx.scale(renderZoom, renderZoom);
    ctx.translate(-camX, -focusY);

    drawFjordRaceCourse(ctx, state, visibleMinX, visibleMaxX, view.timeSec);

    // Passing scenic arctic icebergs along upper & lower fjord waters
    for (const berg of state.icebergs) {
      if (berg.x < visibleMinX - 180 || berg.x > visibleMaxX + 180) continue;
      drawFjordIceberg(ctx, berg, view.timeSec);
    }

    // 4 Viking longboats drawn top-to-bottom so lower sails & hulls layer naturally in front of upper lanes
    const humanCount = humanBoats.length;
    const drawOrder = state.boats
      .map((boat) => ({ boat, laneY: laneYForSeat(boat.seatIndex, humanCount) }))
      .sort((a, b) => a.laneY - b.laneY);
    for (const { boat, laneY } of drawOrder) {
      drawVikingLongboat(ctx, boat, laneY, state.frenzy, view.timeSec, art);
    }

    ctx.restore();

    // 3. Screen-space offscreen rival edge indicators (when zoomed in)
    drawOffscreenRivalPips(
      ctx,
      state.boats,
      humanCount,
      visibleMinX,
      visibleMaxX,
      renderZoom,
      focusY,
      screenFocusY,
      art,
    );

    // 4. Control-adjacent Rhythm Drum Bars for every human player (1P–4P, portrait & landscape)
    for (const bar of hudLayout.bars) {
      const boat = state.boats[bar.seatIndex];
      if (!boat) continue;
      drawPlayerBeatBar(ctx, boat, bar, view.timeSec, art);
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

    // Mini colorful Viking longboat with forward-catching oars and organic seafoam wake
    const cx = w * 0.54;
    const cy = h * 0.6;
    ctx.strokeStyle = 'rgba(232, 249, 255, 0.78)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy + 12);
    ctx.quadraticCurveTo(cx - 46, cy + 15, cx - 64, cy + 20);
    ctx.moveTo(cx - 28, cy + 5);
    ctx.quadraticCurveTo(cx - 44, cy + 2, cx - 58, cy - 3);
    ctx.stroke();

    // Bold oars reaching forward to catch & pull through water
    for (let o = 0; o < 3; o++) {
      const ox = cx - 18 + o * 16;
      ctx.beginPath();
      ctx.ellipse(ox + 6, cy + 24, 6, 2.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(232, 249, 255, 0.65)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(ox, cy + 6);
      ctx.lineTo(ox + 6, cy + 24);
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
    ctx.moveTo(dx - 11, dy + 11);
    ctx.lineTo(dx - 2, dy - 3);
    ctx.moveTo(dx + 11, dy + 11);
    ctx.lineTo(dx + 2, dy - 3);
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
  _renderZoom: number,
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

  // Zoom-independent scrolling layered depth currents (keeps water gliding steadily during zoom transitions)
  const parallaxShift = -(camX * 0.45) % 240;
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
  const rippleShift = -(camX * 0.72) % 190;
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
  const sparkleShift = -(camX * 0.85) % 260;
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

  // Norse Fjord Finish Gate: floating Viking flagposts, nautical pennant line & gilded buoys
  if (WORLD_FINISH_X >= visibleMinX - 110 && WORLD_FINISH_X <= visibleMaxX + 120) {
    const gateTop = topY - 8;
    const gateBottom = bottomY + 8;

    // Gentle sunlit water sheen beneath the finish threshold
    const sheenGrad = ctx.createLinearGradient(WORLD_FINISH_X - 14, 0, WORLD_FINISH_X + 18, 0);
    sheenGrad.addColorStop(0, 'rgba(255, 247, 230, 0)');
    sheenGrad.addColorStop(0.5, 'rgba(255, 247, 230, 0.2)');
    sheenGrad.addColorStop(1, 'rgba(255, 247, 230, 0)');
    ctx.fillStyle = sheenGrad;
    ctx.fillRect(WORLD_FINISH_X - 14, gateTop, 32, gateBottom - gateTop);

    // Floating nautical braided rope stretched between top & bottom Viking flagposts
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 5.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(WORLD_FINISH_X, gateTop);
    ctx.lineTo(WORLD_FINISH_X, gateBottom);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(WORLD_FINISH_X, gateTop);
    ctx.lineTo(WORLD_FINISH_X, gateBottom);
    ctx.stroke();

    // Festive mini Norse bunting pennants fluttering in the fjord breeze along the rope
    // (stop above the bottom flagpole finial so the grand bottom Viking banner stays unobstructed)
    const pennantColors = [PALETTE.gold, '#D9463E', PALETTE.parchment] as const;
    const pennantStep = 28;
    let pIdx = 0;
    for (let py = gateTop + 22; py <= gateBottom - 58; py += pennantStep) {
      const flutter = Math.sin(timeSec * 6.8 + py * 0.045) * 3.2;
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X + 1, py - 6.5);
      ctx.lineTo(WORLD_FINISH_X + 17, py + flutter);
      ctx.lineTo(WORLD_FINISH_X + 1, py + 6.5);
      ctx.closePath();
      ctx.fillStyle = pennantColors[pIdx % pennantColors.length]!;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
      pIdx += 1;
    }

    // Gilded wooden buoys marking each lane divider along the finish rope
    for (let i = 0; i < 3; i++) {
      const divY = (LANE_YS[i]! + LANE_YS[i + 1]!) / 2;
      const bob = Math.sin(timeSec * 3.1 + i * 1.4) * 2.2;
      ctx.beginPath();
      ctx.ellipse(WORLD_FINISH_X, divY + bob + 2.5, 13, 5.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(232, 249, 255, 0.52)';
      ctx.lineWidth = 1.8;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(WORLD_FINISH_X, divY + bob, 8.2, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(WORLD_FINISH_X - 2, divY + bob - 2, 2.6, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
    }

    // Two grand carved wooden Viking Flagposts with billowing crimson-and-gold swallowtail banners
    for (const [postIdx, postY] of [
      [0, gateTop],
      [1, gateBottom],
    ] as const) {
      const bob = Math.sin(timeSec * 2.6 + postIdx * 2.1) * 2.2;
      const baseY = postY + bob;
      const poleTopY = baseY - 46;
      const waveA = Math.sin(timeSec * 6.2 + postIdx * 1.7) * 4.2;
      const waveB = Math.sin(timeSec * 6.2 + postIdx * 1.7 - 1.2) * 5.8;

      // Floating timber-ring buoy base & water ripple
      ctx.beginPath();
      ctx.ellipse(WORLD_FINISH_X, baseY + 4, 21, 8.5, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(232, 249, 255, 0.58)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(WORLD_FINISH_X, baseY + 1, 14, 7.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.woodPine;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();

      // Billowing Nordic swallowtail banner (crimson + golden Scandinavian cross trim)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X + 2, poleTopY + 5);
      ctx.quadraticCurveTo(
        WORLD_FINISH_X + 25,
        poleTopY + 1 + waveA,
        WORLD_FINISH_X + 52,
        poleTopY + 4 + waveB,
      );
      ctx.lineTo(WORLD_FINISH_X + 41, poleTopY + 16 + waveB * 0.85);
      ctx.lineTo(WORLD_FINISH_X + 52, poleTopY + 28 + waveB);
      ctx.quadraticCurveTo(
        WORLD_FINISH_X + 25,
        poleTopY + 25 + waveA,
        WORLD_FINISH_X + 2,
        poleTopY + 27,
      );
      ctx.closePath();
      ctx.fillStyle = '#D9463E';
      ctx.fill();

      // Golden horizontal Norse banner stripe inside the swallowtail
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 5.4;
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X + 2, poleTopY + 16);
      ctx.quadraticCurveTo(
        WORLD_FINISH_X + 24,
        poleTopY + 13 + waveA,
        WORLD_FINISH_X + 46,
        poleTopY + 16 + waveB * 0.85,
      );
      ctx.stroke();

      // Vertical gold cross-bar near the hoist
      ctx.lineWidth = 4.6;
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X + 16, poleTopY + 2);
      ctx.lineTo(WORLD_FINISH_X + 16, poleTopY + 30);
      ctx.stroke();
      ctx.restore();

      // Crisp dark banner outline
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
      ctx.restore();

      // Carved dark-oak flagpole
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 7.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X, baseY + 1);
      ctx.lineTo(WORLD_FINISH_X, poleTopY);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.woodDark;
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(WORLD_FINISH_X, baseY + 1);
      ctx.lineTo(WORLD_FINISH_X, poleTopY);
      ctx.stroke();

      // Gleaming golden Norse orb finial on top of the pole
      ctx.beginPath();
      ctx.arc(WORLD_FINISH_X, poleTopY - 2, 5.2, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.gold;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.outline;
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

export interface OarPose {
  /** Horizontal reach in [-1, +1]; +1 = forward catch toward bow (+X), -1 = rear finish toward stern (-X). */
  readonly sweepNorm: number;
  /** Immersion depth in [0, 1] during the in-water power drive (sin(phase) > 0, sweeping backward -X). */
  readonly submerged: number;
  /** Aerial lift height in [0, 1] during the feathered recovery stroke (sin(phase) <= 0, sweeping forward +X). */
  readonly lift: number;
  /** Instantaneous horizontal sweep velocity sign: negative (-X) while submerged (pushing water back to propel boat right). */
  readonly sweepVelocity: number;
}

/**
 * Physically accurate forward-rowing oar cycle for a longboat moving left-to-right (+X):
 * - Catch (phase = 0): blade reaches forward (+X) and enters the water.
 * - Drive (0 < phase < PI): blade stays submerged (submerged > 0) while pulling BACKWARD (-X) through water.
 * - Extract (phase = PI): blade exits at the rear (-X) and feathers.
 * - Recovery (PI < phase < 2*PI): blade lifts clearly into the air (lift > 0) while swinging FORWARD (+X) to catch.
 */
export function computeOarPose(phase: number): OarPose {
  const driveWave = Math.sin(phase);
  return {
    sweepNorm: Math.cos(phase),
    submerged: Math.max(0, driveWave),
    lift: Math.max(0, -driveWave),
    sweepVelocity: -driveWave,
  };
}

function drawLongboatWaterWake(
  ctx: CanvasRenderingContext2D,
  seatIndex: number,
  speedRatio: number,
  frenzy: boolean,
  timeSec: number,
): void {
  const wakeLen = 54 + speedRatio * 96 + (frenzy ? 12 : 0);
  const spread = 17 + speedRatio * 13;
  const waveSpeed = 7.2 + speedRatio * 4.4;
  const seed = seatIndex * 1.9;

  ctx.save();

  // 1. Soft dark water-contact shadow grounding the longboat hull in the fjord
  ctx.beginPath();
  ctx.ellipse(2, 14, 46, 9.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(10, 38, 74, 0.34)';
  ctx.fill();

  // 2. Soft feathered Kelvin wake wash (fades smoothly to 0 before the tail — zero hard geometric cone edge)
  const segments = 7;
  const upperPts: [number, number][] = [];
  const lowerPts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const x = -28 - u * wakeLen;
    const swell = Math.sin(u * 7.5 - timeSec * waveSpeed + seed) * (2.2 + u * 4.5);
    const halfW = 9 + Math.pow(u, 0.78) * spread;
    upperPts.push([x, 4 - halfW + swell * 0.75]);
    lowerPts.push([x, 6 + halfW + swell]);
  }

  ctx.beginPath();
  ctx.moveTo(18, 12);
  ctx.quadraticCurveTo(-8, 16, lowerPts[0]![0], lowerPts[0]![1]);
  for (let i = 1; i < lowerPts.length; i++) {
    const prev = lowerPts[i - 1]!;
    const curr = lowerPts[i]!;
    ctx.quadraticCurveTo((prev[0] + curr[0]) * 0.5, (prev[1] + curr[1]) * 0.5, curr[0], curr[1]);
  }
  const lastLower = lowerPts[lowerPts.length - 1]!;
  const lastUpper = upperPts[upperPts.length - 1]!;
  ctx.quadraticCurveTo(lastLower[0] - 14, (lastLower[1] + lastUpper[1]) * 0.5, lastUpper[0], lastUpper[1]);
  for (let i = upperPts.length - 2; i >= 0; i--) {
    const next = upperPts[i + 1]!;
    const curr = upperPts[i]!;
    ctx.quadraticCurveTo((next[0] + curr[0]) * 0.5, (next[1] + curr[1]) * 0.5, curr[0], curr[1]);
  }
  ctx.quadraticCurveTo(-8, -5, 18, -2);
  ctx.closePath();

  const washGrad = ctx.createLinearGradient(-22, 0, -28 - wakeLen * 0.88, 0);
  washGrad.addColorStop(0, `rgba(186, 238, 255, ${(0.24 + speedRatio * 0.14).toFixed(2)})`);
  washGrad.addColorStop(0.45, `rgba(164, 226, 250, ${(0.12 + speedRatio * 0.08).toFixed(2)})`);
  washGrad.addColorStop(0.85, 'rgba(164, 226, 250, 0.02)');
  washGrad.addColorStop(1, 'rgba(164, 226, 250, 0)');
  ctx.fillStyle = washGrad;
  ctx.fill();

  // 3. Staggered, curling Kelvin wavelets peeling outward (distinct arched crests, never one continuous line!)
  ctx.lineCap = 'round';
  const waveletCount = 5;
  for (const side of [-1, 1] as const) {
    for (let c = 0; c < waveletCount; c++) {
      const sideOffset = side === 1 ? 0.11 : 0;
      const u = (c / waveletCount + sideOffset + timeSec * (0.58 + speedRatio * 0.58) + seatIndex * 0.17) % 1;
      const arcSpan = 0.12 + u * 0.05;
      const uEnd = Math.min(1, u + arcSpan);
      const fade = Math.sin(u * Math.PI) * Math.pow(1 - u, 0.75);
      if (fade <= 0.05) continue;

      const x0 = -28 - u * wakeLen;
      const x1 = -28 - uEnd * wakeLen;
      // Curve each wavelet smoothly outward like a curling boat swell
      const y0 = 5 + side * (8 + Math.pow(u, 0.78) * spread * 0.85);
      const y1 = 5 + side * (12 + Math.pow(uEnd, 0.78) * spread * 1.15);
      const ripple = Math.sin(u * 9 - timeSec * waveSpeed + seed + side) * 2.4;
      const cx = x0 + (x1 - x0) * 0.42;
      const cy = (y0 + y1) * 0.5 + side * (4.6 + u * 3.0) + ripple;

      // Subtle shaded water trough tucked outside each curling wave crest
      ctx.beginPath();
      ctx.moveTo(x0, y0 + side * 3.0);
      ctx.quadraticCurveTo(cx, cy + side * 3.6, x1, y1 + side * 2.8);
      ctx.strokeStyle = `rgba(12, 50, 94, ${(fade * 0.26).toFixed(2)})`;
      ctx.lineWidth = (3.0 + speedRatio * 1.5) * (1 - u * 0.35);
      ctx.stroke();

      // Crisp frothy arctic whitewater curl
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo(cx, cy, x1, y1);
      ctx.strokeStyle = `rgba(244, 253, 255, ${(fade * (0.64 + speedRatio * 0.3)).toFixed(2)})`;
      ctx.lineWidth = (2.6 + speedRatio * 1.8) * (1 - u * 0.42);
      ctx.stroke();
    }
  }

  // 4. Churning stern turbulence: undulating inner froth eddies & dissipating seafoam patches
  const bubbleCount = 12;
  for (let b = 0; b < bubbleCount; b++) {
    const u = (b / bubbleCount + timeSec * (0.68 + speedRatio * 0.68) + seatIndex * 0.13) % 1;
    const bx = -36 - u * wakeLen * 0.88;
    const laneSpread = ((b % 5) - 2) * (2.6 + u * 5.8);
    const sway = Math.sin(timeSec * 6.5 + b * 2.3 + seed) * (1.8 + u * 2.6);
    const by = 5 + laneSpread + sway;
    const rx = (2.4 + (b % 3) * 1.2 + speedRatio * 1.8) * (0.7 + u * 0.65);
    const ry = rx * 0.52;
    const alpha = Math.sin(Math.min(1, u * 3.5) * Math.PI * 0.5) * Math.pow(1 - u, 1.35) * (0.58 + speedRatio * 0.28);

    if (b % 4 === 0) {
      // Soft open foam ring eddy
      ctx.beginPath();
      ctx.ellipse(bx, by, rx * 1.25, ry * 1.25, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 249, 255, ${(alpha * 0.72).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = b % 2 === 0
        ? `rgba(246, 253, 255, ${alpha.toFixed(2)})`
        : `rgba(198, 240, 255, ${(alpha * 0.88).toFixed(2)})`;
      ctx.fill();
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
  const bob = Math.sin(timeSec * 4.2 + boat.seatIndex * 1.3) * 2.2;
  const wobbleRot =
    boat.wobbleTimer > 0 ? Math.sin(boat.wobbleTimer * 34) * 0.14 : 0;
  const speedRatio = Math.max(0, Math.min(1, (boat.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));
  // Tight rhythmic unison when drumming cleanly; brief playful stagger during mistime wobbles
  const oarStagger = 0.1 + (boat.wobbleTimer > 0 ? (boat.wobbleTimer / 0.34) * 0.55 : 0);

  ctx.save();
  ctx.translate(bx, laneY - 6 + bob);
  ctx.scale(1.1, 1.1);

  // Organic arctic Kelvin wake, curved wave crests & churning stern seafoam
  drawLongboatWaterWake(ctx, boat.seatIndex, speedRatio, frenzy, timeSec);

  ctx.rotate(wobbleRot);

  // Far-side upper rowing oars (synchronized forward catch -> backward in-water power drive)
  for (let o = 0; o < 3; o++) {
    const ox = -22 + o * 16.5;
    const pose = computeOarPose(boat.oarPhase + o * oarStagger);
    const tipX = ox + 2 + pose.sweepNorm * 12;
    const tipY = pose.submerged > 0
      ? -17 - pose.submerged * 4.5
      : -17 + pose.lift * 4.0;

    if (pose.submerged > 0.08) {
      const s = pose.submerged;
      ctx.beginPath();
      ctx.ellipse(tipX - 3.5, tipY, 5.5 + s * 4.5, 2.2 + s * 1.4, 0, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 249, 255, ${(0.28 + s * 0.44).toFixed(2)})`;
      ctx.lineWidth = 1.8;
      ctx.stroke();
    }

    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ox, -5);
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

  // Crisp parting bow wave & waterline foam curling along the prow
  const bowPulse = Math.sin(timeSec * 8.2 + boat.seatIndex * 1.6) * 1.4;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(45, 7 + bowPulse * 0.4);
  ctx.quadraticCurveTo(37, 17 + bowPulse * 0.6, 14, 18.5);
  ctx.quadraticCurveTo(-2, 19.2, -14, 17.5);
  ctx.strokeStyle = `rgba(244, 252, 255, ${(0.58 + speedRatio * 0.34).toFixed(2)})`;
  ctx.lineWidth = 2.4 + speedRatio * 1.6;
  ctx.stroke();

  if (speedRatio > 0.22) {
    const sprayAlpha = Math.min(0.85, (speedRatio - 0.2) * 1.1);
    ctx.fillStyle = `rgba(244, 252, 255, ${sprayAlpha.toFixed(2)})`;
    for (let d = 0; d < 3; d++) {
      const du = (d / 3 + timeSec * 2.2 + boat.seatIndex * 0.31) % 1;
      const dx = 44 - du * 14;
      const dy = 10 - Math.sin(du * Math.PI) * (5 + speedRatio * 5) + du * 6;
      const dr = (1.6 + speedRatio * 1.1) * (1 - du * 0.55);
      ctx.beginPath();
      ctx.arc(dx, dy, dr, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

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

  // Near-side rowing oars: forward catch (+X) -> deep in-water backward pull (-X) -> lifted feathered recovery (+X)
  for (let o = 0; o < 4; o++) {
    const ox = -26 + o * 16.5;
    const pose = computeOarPose(boat.oarPhase + o * oarStagger);
    const tipX = ox + 3 + pose.sweepNorm * 14;
    const tipY = pose.submerged > 0
      ? 23.5 + pose.submerged * 6.5
      : 23.5 - pose.lift * 6.5;

    if (pose.submerged > 0.05) {
      // Backward-streaming whitewater swirl & foam droplets pushed astern (-X) by the driving blade
      const s = pose.submerged;
      ctx.beginPath();
      ctx.ellipse(tipX - 4.5, tipY + 1.5, 7 + s * 6.5, 2.8 + s * 2.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(216, 246, 255, ${(0.18 + s * 0.24).toFixed(2)})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(242, 252, 255, ${(0.42 + s * 0.44).toFixed(2)})`;
      ctx.lineWidth = 2.0;
      ctx.stroke();

      // Trailing foam bubbles pushed behind the oar blade
      ctx.fillStyle = `rgba(244, 252, 255, ${(0.45 + s * 0.35).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(tipX - 9 - s * 4, tipY + 1, 1.8 + s * 1.1, 0, Math.PI * 2);
      ctx.arc(tipX - 14 - s * 5, tipY + 2.5, 1.3 + s * 0.8, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Soft shadow on the fjord surface directly below the lifted recovering oar blade
      const shadowAlpha = Math.max(0.08, 0.24 - pose.lift * 0.12);
      ctx.beginPath();
      ctx.ellipse(tipX, 25.5, 6.2, 2.2, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(10, 38, 74, ${shadowAlpha.toFixed(2)})`;
      ctx.fill();

      // Tiny glistening water droplets shaking off just after blade extraction at the rear
      if (pose.sweepNorm < -0.35 && pose.lift < 0.65) {
        const dropAlpha = (0.65 - pose.lift) * 1.1;
        ctx.fillStyle = `rgba(235, 250, 255, ${Math.min(0.8, dropAlpha).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(tipX - 2, tipY + 5 + pose.lift * 6, 1.7, 0, Math.PI * 2);
        ctx.arc(tipX + 2, tipY + 3 + pose.lift * 4, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Thick outlined birch oar shaft
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 6.0;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ox, 8.5);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(ox, 8.5);
    ctx.lineTo(tipX, tipY);
    ctx.stroke();

    // Rounded wooden oar blade: full vertical catch in water, feathered slim profile in air
    const bladeAngle = Math.atan2(tipY - 8.5, tipX - ox);
    const bladeHalfH = pose.submerged > 0 ? 3.8 : 2.3;
    ctx.save();
    ctx.translate(tipX, tipY);
    ctx.rotate(bladeAngle);
    ctx.beginPath();
    ctx.ellipse(2, 0, 6.4, bladeHalfH, 0, 0, Math.PI * 2);
    ctx.fillStyle = pose.submerged > 0 ? '#E8E0C8' : PALETTE.parchment;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();

    // Crisp foreground whitewater splash arc cutting across the submerged blade
    if (pose.submerged > 0.12) {
      const s = pose.submerged;
      ctx.beginPath();
      ctx.moveTo(tipX - 5, tipY + 1);
      ctx.quadraticCurveTo(tipX, tipY - 2.5 - s * 1.5, tipX + 5.5, tipY + 1.5);
      ctx.strokeStyle = `rgba(248, 253, 255, ${(0.55 + s * 0.4).toFixed(2)})`;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.stroke();
    }
  }

  ctx.restore();
}

export interface BeatBarPlacement {
  readonly seatIndex: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly barW: number;
  readonly barH: number;
  readonly rotated180: boolean;
}

export interface DrumHudLayout {
  readonly bars: readonly BeatBarPlacement[];
  readonly screenFocusY: number;
  readonly maxVerticalZoom: number;
}

export function computeDrumHudLayout(
  humanBoats: readonly Pick<LongboatSeat, 'seatIndex'>[],
  isPortrait: boolean,
  visibleArena?: VisibleArenaBounds,
): DrumHudLayout {
  const va: VisibleArenaBounds = visibleArena ?? {
    left: 0,
    right: ARENA_WIDTH,
    top: isPortrait ? -260 : 0,
    bottom: isPortrait ? 860 : ARENA_HEIGHT,
  };
  const humanCount = humanBoats.length;
  const bars: BeatBarPlacement[] = [];
  let topLaneBound: number;
  let bottomLaneBound: number;

  if (humanCount <= 1) {
    const barW = isPortrait ? 780 : 490;
    const barH = isPortrait ? 92 : 58;
    const bottomGap = isPortrait ? 20 : 10;
    const barY = va.bottom - barH / 2 - bottomGap;
    if (humanBoats[0]) {
      bars.push({
        seatIndex: humanBoats[0].seatIndex,
        centerX: ARENA_WIDTH / 2,
        centerY: barY,
        barW,
        barH,
        rotated180: false,
      });
    }
    topLaneBound = va.top + (isPortrait ? 24 : 16);
    bottomLaneBound = humanBoats[0] ? barY - barH / 2 - (isPortrait ? 24 : 16) : va.bottom - 20;
  } else if (humanCount === 2) {
    if (isPortrait) {
      // Face-to-face 2P portrait: P1 upright right above bottom drum, P2 rotated 180° right below top drum
      const barW = 780;
      const barH = 88;
      const edgeGap = 18;
      const p1Y = va.bottom - barH / 2 - edgeGap;
      const p2Y = va.top + barH / 2 + edgeGap;
      bars.push(
        {
          seatIndex: humanBoats[0]!.seatIndex,
          centerX: ARENA_WIDTH / 2,
          centerY: p1Y,
          barW,
          barH,
          rotated180: false,
        },
        {
          seatIndex: humanBoats[1]!.seatIndex,
          centerX: ARENA_WIDTH / 2,
          centerY: p2Y,
          barW,
          barH,
          rotated180: true,
        },
      );
      topLaneBound = p2Y + barH / 2 + 24;
      bottomLaneBound = p1Y - barH / 2 - 24;
    } else {
      // Side-by-side 2P landscape: P1 bottom-left above P1 drum, P2 bottom-right above P2 drum
      const barW = 456;
      const barH = 56;
      const barY = va.bottom - barH / 2 - 10;
      bars.push(
        {
          seatIndex: humanBoats[0]!.seatIndex,
          centerX: 248,
          centerY: barY,
          barW,
          barH,
          rotated180: false,
        },
        {
          seatIndex: humanBoats[1]!.seatIndex,
          centerX: 752,
          centerY: barY,
          barW,
          barH,
          rotated180: false,
        },
      );
      topLaneBound = va.top + 16;
      bottomLaneBound = barY - barH / 2 - 14;
    }
  } else if (isPortrait) {
    // 3P–4P portrait: P1/P2 above bottom corner drums, P3/P4 below top corner drums
    const barW = 468;
    const barH = 74;
    const edgeGap = 18;
    const bottomY = va.bottom - barH / 2 - edgeGap;
    const topY = va.top + barH / 2 + edgeGap;
    const slots: readonly [number, number][] = [
      [248, bottomY],
      [752, bottomY],
      [248, topY],
      [752, topY],
    ];
    for (let idx = 0; idx < humanBoats.length && idx < slots.length; idx++) {
      const [cx, cy] = slots[idx]!;
      bars.push({
        seatIndex: humanBoats[idx]!.seatIndex,
        centerX: cx,
        centerY: cy,
        barW,
        barH,
        rotated180: false,
      });
    }
    topLaneBound = topY + barH / 2 + 22;
    bottomLaneBound = bottomY - barH / 2 - 22;
  } else {
    // 3P–4P landscape: P1/P2 above bottom corner drums, P3/P4 neatly below top corner drums
    const barW = 380;
    const barH = 46;
    const bottomY = va.bottom - barH / 2 - 8;
    const topY = va.top + 92;
    const slots: readonly [number, number][] = [
      [208, bottomY],
      [792, bottomY],
      [208, topY],
      [792, topY],
    ];
    for (let idx = 0; idx < humanBoats.length && idx < slots.length; idx++) {
      const [cx, cy] = slots[idx]!;
      bars.push({
        seatIndex: humanBoats[idx]!.seatIndex,
        centerX: cx,
        centerY: cy,
        barW,
        barH,
        rotated180: false,
      });
    }
    topLaneBound = topY + barH / 2 + 12;
    bottomLaneBound = bottomY - barH / 2 - 12;
  }

  const openH = Math.max(220, bottomLaneBound - topLaneBound);
  const screenFocusY = (topLaneBound + bottomLaneBound) * 0.5;
  const maxVerticalZoom = Math.max(0.48, openH / 422);

  return {
    bars,
    screenFocusY,
    maxVerticalZoom,
  };
}

/**
 * Subtle screen-edge arrow pips whenever a rival boat is currently ahead or behind the zoomed camera view.
 */
function drawOffscreenRivalPips(
  ctx: CanvasRenderingContext2D,
  boats: readonly LongboatSeat[],
  humanCount: number,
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
    const laneY = laneYForSeat(boat.seatIndex, humanCount);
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
 * Control-adjacent Rhythm Drum Bar rendered right beside each human player's Norse drum control
 * (1P–4P, portrait & landscape, rotated 180° for P2 in face-to-face 2P portrait).
 */
function drawPlayerBeatBar(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  placement: BeatBarPlacement,
  timeSec: number,
  art: Parameters<NonNullable<typeof longboatDrumsGame.render>>[3],
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const { centerX, centerY, barW, barH, rotated180 } = placement;
  const uiScale = barH / 60;
  const barLeft = -barW / 2;
  const hitX = barLeft + Math.round(barH * 0.92);
  const pixelsPerBeat = Math.max(82, Math.min(176, (barW - barH * 1.45) / 3.65));

  ctx.save();
  ctx.translate(centerX, centerY);
  if (rotated180) {
    ctx.rotate(Math.PI);
  }

  // Outer carved frame tinted with seat identity (glows gold while holding)
  ctx.fillStyle = 'rgba(24, 34, 54, 0.84)';
  ctx.strokeStyle = boat.pressed ? PALETTE.gold : spec.color;
  ctx.lineWidth = (boat.pressed ? 4.2 : 3.4) * uiScale;
  ctx.beginPath();
  ctx.roundRect(barLeft, -barH / 2, barW, barH, barH / 2);
  ctx.fill();
  ctx.stroke();

  // Inner subtle parchment trim
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.34)';
  ctx.lineWidth = 1.6 * uiScale;
  ctx.beginPath();
  ctx.roundRect(barLeft + 3 * uiScale, -barH / 2 + 3 * uiScale, barW - 6 * uiScale, barH - 6 * uiScale, barH / 2 - 3 * uiScale);
  ctx.stroke();

  // Clip scrolling notes & hold ribbons inside the bar
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barLeft + 4 * uiScale, -barH / 2 + 4 * uiScale, barW - 8 * uiScale, barH - 8 * uiScale, barH / 2 - 4 * uiScale);
  ctx.clip();

  const firstBeat = Math.max(1, Math.floor(boat.beatCursor - 0.5));
  const lastBeat = firstBeat + 5;

  // Hold ribbons connecting odd (↓) to even (↑)
  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k % 2 !== 1) continue;
    const xStart = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    const xEnd = hitX + (k + 1 - boat.beatCursor) * pixelsPerBeat;
    const isActiveHold = boat.pressed && boat.beatCursor >= k - 0.35 && boat.beatCursor <= k + 1.25;
    ctx.fillStyle = isActiveHold
      ? 'rgba(246, 195, 67, 0.86)'
      : 'rgba(255, 247, 230, 0.28)';
    const ribbonH = 19 * uiScale;
    ctx.fillRect(xStart, -ribbonH / 2, xEnd - xStart, ribbonH);
  }

  // Mini Norse parchment drumhead hit-target on the left end of the track
  const nextBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
  const closeness = Math.max(0, 1 - Math.abs(nextBeat - boat.beatCursor) * 2.4);
  const strikeKick = Math.max(boat.rightStickAnim, boat.leftStickAnim);
  const drumBaseR = (21.5 + closeness * 2.4 + strikeKick * 2.2) * uiScale;

  ctx.beginPath();
  ctx.arc(hitX, 0, drumBaseR + 3.2 * uiScale, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.woodDark;
  ctx.fill();
  ctx.lineWidth = 2.2 * uiScale;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(hitX, 0, drumBaseR, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.parchment;
  ctx.fill();
  ctx.lineWidth = 3.2 * uiScale;
  ctx.strokeStyle = spec.color;
  ctx.stroke();

  // Subtle player emblem centered on the mini drumhead target for instant seat identification
  ctx.save();
  ctx.globalAlpha = 0.34;
  art.drawEmblem(ctx, spec.emblem, hitX, 0, 10 * uiScale, spec.color, PALETTE.outline);
  ctx.restore();

  // Crisp ↓ (press) and ↑ (release) notes scrolling onto the drumhead
  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k <= boat.lastHitBeatIndex) continue;
    const px = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    if (px < barLeft - 36 * uiScale || px > barLeft + barW + 36 * uiScale) continue;

    const isPressBeat = k % 2 === 1;
    const dist = Math.abs(k - boat.beatCursor);
    const scale = dist < 0.25 ? 1.14 : 1;
    const rad = 18 * uiScale * scale;

    ctx.beginPath();
    ctx.arc(px, 0, rad, 0, Math.PI * 2);
    ctx.fillStyle = isPressBeat ? spec.color : PALETTE.snow;
    ctx.fill();
    ctx.lineWidth = 3 * uiScale;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.strokeStyle = isPressBeat ? spec.textOnColor : PALETTE.fjordDeep;
    ctx.lineWidth = 4 * uiScale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (isPressBeat) {
      ctx.moveTo(px, -8 * uiScale);
      ctx.lineTo(px, 7.5 * uiScale);
      ctx.moveTo(px - 6 * uiScale, 1.5 * uiScale);
      ctx.lineTo(px, 8 * uiScale);
      ctx.lineTo(px + 6 * uiScale, 1.5 * uiScale);
    } else {
      ctx.moveTo(px, 8 * uiScale);
      ctx.lineTo(px, -7.5 * uiScale);
      ctx.moveTo(px - 6 * uiScale, -1.5 * uiScale);
      ctx.lineTo(px, -8 * uiScale);
      ctx.lineTo(px + 6 * uiScale, -1.5 * uiScale);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Pulsing feedback halo around the mini drumhead target
  const pulseR = drumBaseR + 4.4 * uiScale + (boat.pressed ? 1.8 * uiScale : 0);
  ctx.beginPath();
  ctx.arc(hitX, 0, pulseR, 0, Math.PI * 2);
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
  ctx.lineWidth = 3.8 * uiScale;
  ctx.stroke();

  if (boat.feedbackTimer > 0) {
    const t = Math.max(0, Math.min(1, boat.feedbackTimer / 0.34));
    const progress = 1 - t;
    const ringColor =
      boat.feedbackKind === 'perfect'
        ? PALETTE.goldLight
        : boat.feedbackKind === 'good'
          ? PALETTE.fjordFoam
          : PALETTE.hazardRing;
    ctx.save();
    ctx.globalAlpha = t * 0.85;
    ctx.beginPath();
    ctx.arc(hitX, 0, drumBaseR + (5 + progress * 15) * uiScale, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = (4.2 - progress * 2.2) * uiScale;
    ctx.stroke();
    ctx.restore();
  }

  if (boat.streak >= 3) {
    const starScale = 1 + Math.sin(timeSec * 12) * 0.14;
    ctx.save();
    ctx.translate(barLeft + barW - 22 * uiScale, 0);
    ctx.scale(starScale, starScale);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = `900 ${Math.round(21 * uiScale)}px system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
