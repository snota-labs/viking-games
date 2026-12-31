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
const START_X = 138;
const FINISH_X = 886;
const LANE_YS = [118, 222, 326, 430] as const;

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

function boatScreenX(distance: number): number {
  const ratio = Math.max(0, Math.min(1.03, distance / RACE_DISTANCE));
  return START_X + ratio * (FINISH_X - START_X);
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

  return {
    boats,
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
  events: GameEvent[],
  capAtGood = false,
): void {
  const laneY = LANE_YS[boat.seatIndex % LANE_YS.length] ?? LANE_YS[0];
  const bx = boatScreenX(boat.distance);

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
            applyDrumStrike(boat, expected, frenzy, events);
          } else {
            applyDrumStrike(boat, 'right', frenzy, events);
          }
        } else if (inp.justPressed) {
          const targetBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
          const expected = expectedHandForBeat(targetBeat);
          const offsetSec = Math.abs(targetBeat - boat.beatCursor) * boat.beatIntervalSec;
          const { goodSec } = getTimingWindows(boat.beatIntervalSec);
          // Forgiving floor: tapping cleanly on an even (↑) beat still rows forward as a Good hit,
          // while Press (↓) + Hold + Release (↑) unlocks full Perfect streaks!
          if (expected === 'left' && offsetSec <= goodSec) {
            applyDrumStrike(boat, 'left', frenzy, events, true);
          } else {
            applyDrumStrike(boat, 'right', frenzy, events);
          }
        } else if (inp.justReleased) {
          // Real touchscreen quick-taps (60–170ms) lift shortly after a successful press:
          // treat that quick lift as a neutral finger release so 6yo tappers aren't penalized on lift!
          const isQuickTapLift =
            boat.holdSec < 0.18 &&
            boat.beatCursor - boat.lastHitBeatIndex < 0.36;
          if (!isQuickTapLift) {
            applyDrumStrike(boat, 'left', frenzy, events);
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
            x: boatScreenX(boat.distance) - 12,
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
      boat.oarPhase += dt * (2.6 + boat.speed * 0.18);
    }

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
        x: FINISH_X - 20,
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
    // 1. Sparkling fjord water surface overlay & 4 lane water tracks
    drawFjordRaceCourse(ctx, state, view.timeSec);

    // 2. Render each lane's Viking longboat + alternating press/release beat bar
    for (let i = 0; i < state.boats.length; i++) {
      const boat = state.boats[i]!;
      const laneY = LANE_YS[i % LANE_YS.length] ?? LANE_YS[0];
      drawVikingLongboat(ctx, boat, laneY, state.frenzy, view.timeSec, art);
      drawBeatIndicator(ctx, boat, laneY, view.timeSec);
    }

    // 3. Large, crystal-clear Rhythm Drum Bar at bottom for solo 1P readability on phone screens
    const humanBoats = state.boats.filter((b) => b.isHuman);
    if (humanBoats.length === 1) {
      drawHeroBeatBar(ctx, humanBoats[0]!, view.timeSec);
    }
  },

  renderCardArt(ctx, w, h, art) {
    art.drawFjordBackdrop(ctx, w, h, 3.0);

    // Mini colorful Viking longboat cruising across the fjord
    ctx.save();
    const cx = w * 0.52;
    const cy = h * 0.62;
    // Water wake
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.7)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - 56, cy + 8);
    ctx.lineTo(cx - 26, cy + 8);
    ctx.stroke();

    // Wooden hull
    ctx.beginPath();
    ctx.moveTo(cx - 38, cy - 2);
    ctx.quadraticCurveTo(cx, cy + 18, cx + 42, cy - 4);
    ctx.lineTo(cx + 32, cy + 14);
    ctx.quadraticCurveTo(cx, cy + 22, cx - 30, cy + 14);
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

    // Viking avatar + crossed drumsticks on drum
    art.drawVikingAvatar(ctx, { x: cx + 10, y: cy - 10, radius: 13, seatIndex: 0, mood: 'cheer', showShadow: false });

    // Glowing drum icon on left with crossed drumsticks
    const dx = w * 0.25;
    const dy = h * 0.42;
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

function drawFjordRaceCourse(
  ctx: CanvasRenderingContext2D,
  state: LongboatDrumsState,
  timeSec: number,
): void {
  ctx.save();

  // Soft translucent fjord water band framing the 4 lanes
  const topY = LANE_YS[0] - 54;
  const bottomY = LANE_YS[3] + 56;
  const waterGrad = ctx.createLinearGradient(0, topY, 0, bottomY);
  waterGrad.addColorStop(0, 'rgba(43, 108, 176, 0.46)');
  waterGrad.addColorStop(0.5, 'rgba(59, 130, 196, 0.54)');
  waterGrad.addColorStop(1, 'rgba(30, 82, 144, 0.62)');
  ctx.fillStyle = waterGrad;
  ctx.beginPath();
  ctx.roundRect(42, topY, ARENA_WIDTH - 84, bottomY - topY, 22);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.45)';
  ctx.stroke();

  // Lane divider buoy ropes + bobbing wooden buoys
  for (let i = 0; i < 3; i++) {
    const divY = (LANE_YS[i]! + LANE_YS[i + 1]!) / 2;
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.35)';
    ctx.lineWidth = 2.2;
    ctx.setLineDash([12, 12]);
    ctx.beginPath();
    ctx.moveTo(76, divY);
    ctx.lineTo(FINISH_X + 24, divY);
    ctx.stroke();
    ctx.setLineDash([]);

    for (let bx = 180; bx <= 840; bx += 165) {
      const bob = Math.sin(timeSec * 2.6 + bx * 0.03 + i) * 2.2;
      ctx.beginPath();
      ctx.arc(bx, divY + bob, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.parchment : PALETTE.woodBirch;
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  }

  // Start buoy line
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.6)';
  ctx.lineWidth = 3;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(START_X, topY + 10);
  ctx.lineTo(START_X, bottomY - 10);
  ctx.stroke();
  ctx.setLineDash([]);

  // Start buoys top & bottom
  for (const by of [topY + 10, bottomY - 10]) {
    ctx.beginPath();
    ctx.arc(START_X, by, 9, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }

  // Festive checkered Finish Banner spanning all 4 lanes!
  const checkerSize = 12;
  const cols = 2;
  const rows = Math.floor((bottomY - topY - 16) / checkerSize);
  const bannerTop = topY + 8;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? PALETTE.parchment : PALETTE.outline;
      ctx.fillRect(
        FINISH_X + c * checkerSize,
        bannerTop + r * checkerSize,
        checkerSize,
        checkerSize,
      );
    }
  }
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(FINISH_X, bannerTop, cols * checkerSize, rows * checkerSize);

  // Festive fluttering finish flags at top & bottom of finish line
  for (const fy of [bannerTop - 2, bannerTop + rows * checkerSize + 2]) {
    const wave = Math.sin(timeSec * 6 + fy) * 4;
    ctx.beginPath();
    ctx.moveTo(FINISH_X + 12, fy);
    ctx.lineTo(FINISH_X + 38, fy - 7 + wave);
    ctx.lineTo(FINISH_X + 30, fy + 6 + wave);
    ctx.closePath();
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.stroke();
  }

  // Golden Fjord Frenzy breeze lines sweeping right
  if (state.frenzy) {
    ctx.strokeStyle = 'rgba(255, 232, 158, 0.38)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const fx = ((timeSec * 320 + i * 170) % (ARENA_WIDTH - 120)) + 60;
      const fy = topY + 26 + (i * (bottomY - topY - 52)) / 5;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(fx + 52, fy);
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
  const bx = boatScreenX(boat.distance);
  const bob = Math.sin(timeSec * 4.2 + boat.seatIndex * 1.3) * 2.5;
  const wobbleRot =
    boat.wobbleTimer > 0 ? Math.sin(boat.wobbleTimer * 34) * 0.14 : 0;
  const speedRatio = Math.max(0, Math.min(1, (boat.speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)));

  ctx.save();
  ctx.translate(bx, laneY - 4 + bob);

  // Water wake spray behind stern
  const wakeLen = 24 + speedRatio * 56;
  ctx.strokeStyle =
    boat.streak >= 4 || frenzy
      ? 'rgba(255, 232, 158, 0.72)'
      : 'rgba(216, 241, 252, 0.65)';
  ctx.lineWidth = 3 + speedRatio * 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-44, 6);
  ctx.lineTo(-44 - wakeLen, 13);
  ctx.moveTo(-42, -2);
  ctx.lineTo(-42 - wakeLen * 0.85, -8);
  ctx.stroke();

  ctx.rotate(wobbleRot);

  // Rowing oars dipping into water in rhythm
  for (let o = 0; o < 3; o++) {
    const ox = -22 + o * 18;
    const sweep = Math.sin(boat.oarPhase + o * 0.35) * 10;
    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(ox, 6);
    ctx.lineTo(ox - 6 + sweep, 22);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  // Striped billowing Viking sail
  ctx.save();
  const billow = 12 + speedRatio * 10;
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(-6, 4);
  ctx.lineTo(-6, -38);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-8, -36);
  ctx.quadraticCurveTo(10 + billow, -22, -6, -6);
  ctx.lineTo(-24, -8);
  ctx.quadraticCurveTo(-14 + billow * 0.4, -22, -24, -34);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Cream stripe on sail
  ctx.beginPath();
  ctx.moveTo(-16, -34);
  ctx.quadraticCurveTo(-2 + billow * 0.55, -22, -14, -7);
  ctx.strokeStyle = PALETTE.parchment;
  ctx.lineWidth = 4.5;
  ctx.stroke();

  // Seat emblem on sail for crisp colorblind identification
  art.drawEmblem(ctx, spec.emblem, -8, -21, 6.5, spec.textOnColor, PALETTE.outline);
  ctx.restore();

  // Curved wooden longboat hull + friendly dragon prow
  ctx.beginPath();
  ctx.moveTo(-48, -8);
  ctx.quadraticCurveTo(-40, 14, -18, 15);
  ctx.lineTo(24, 15);
  ctx.quadraticCurveTo(44, 14, 52, -10);
  // Friendly curled dragon head prow
  ctx.quadraticCurveTo(58, -19, 49, -22);
  ctx.quadraticCurveTo(43, -22, 42, -13);
  ctx.quadraticCurveTo(36, 2, 22, 4);
  ctx.lineTo(-24, 4);
  ctx.quadraticCurveTo(-36, 2, -42, -10);
  ctx.closePath();
  const hullGrad = ctx.createLinearGradient(0, -10, 0, 16);
  hullGrad.addColorStop(0, PALETTE.woodBirch);
  hullGrad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = hullGrad;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // 3 tiny round Norse shields lining the side of the hull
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

  // Animated Left & Right wooden drumsticks striking the drum!
  // Right stick (Press) on right side, Left stick (Release) on left side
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

  ctx.restore();
}

function drawBeatIndicator(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  laneY: number,
  timeSec: number,
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const barW = 166;
  const barH = 26;
  const rawCenterX = boatScreenX(boat.distance) + 4;
  const barCenterX = Math.max(58 + barW / 2, Math.min(ARENA_WIDTH - 58 - barW / 2, rawCenterX));
  const barLeft = barCenterX - barW / 2;
  const barY = laneY + 28;
  const hitX = barLeft + 30;
  const pixelsPerBeat = 54;

  ctx.save();

  // Compact translucent wooden/fjord beat track bar directly beneath the boat
  ctx.fillStyle = 'rgba(28, 36, 56, 0.62)';
  ctx.strokeStyle = boat.pressed ? PALETTE.gold : 'rgba(255, 247, 230, 0.55)';
  ctx.lineWidth = boat.pressed ? 2.6 : 1.8;
  ctx.beginPath();
  ctx.roundRect(barLeft, barY - barH / 2, barW, barH, 13);
  ctx.fill();
  ctx.stroke();

  // Clip scrolling beat markers & hold ribbons cleanly inside the bar
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barLeft + 2, barY - barH / 2 + 2, barW - 4, barH - 4, 11);
  ctx.clip();

  const firstBeat = Math.max(1, Math.floor(boat.beatCursor - 0.5));
  const lastBeat = firstBeat + 4;

  // Draw glowing hold-ribbons connecting each odd (PRESS ↓) beat to its paired even (RELEASE ↑) beat!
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

  // Draw alternating beat pips: odd = solid gold/seat DOWN arrow (PRESS / Right stick), even = bright UP arrow (RELEASE / Left stick)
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

    // Pure universal iconic arrow (↓ = press down, ↑ = lift up) — zero English text!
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

  // Center-left Target Drum Ring (pulses as each beat arrives!)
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

  // Iconic hit-quality burst right next to the target ring (pure symbols, zero English words)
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

  // Subtle glowing streak flame pips on right end of bar when streak >= 3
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
 * Large, high-contrast bottom Rhythm Drum Bar rendered for 1-player matches so
 * alternating ↓ (press/hold) and ↑ (release) beats stay unmistakable even on narrow phone screens.
 */
function drawHeroBeatBar(
  ctx: CanvasRenderingContext2D,
  boat: LongboatSeat,
  timeSec: number,
): void {
  const spec = getVikingSpec(boat.seatIndex);
  const barW = 470;
  const barH = 60;
  const barLeft = ARENA_WIDTH / 2 - barW / 2;
  const barY = 550;
  const hitX = barLeft + 68;
  const pixelsPerBeat = 114;

  ctx.save();

  // Outer carved frame
  ctx.fillStyle = 'rgba(28, 36, 56, 0.78)';
  ctx.strokeStyle = boat.pressed ? PALETTE.gold : PALETTE.parchment;
  ctx.lineWidth = boat.pressed ? 4 : 3;
  ctx.beginPath();
  ctx.roundRect(barLeft, barY - barH / 2, barW, barH, 30);
  ctx.fill();
  ctx.stroke();

  // Clip scrolling notes & hold ribbons inside the hero bar
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(barLeft + 4, barY - barH / 2 + 4, barW - 8, barH - 8, 26);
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
    ctx.fillRect(xStart, barY - 10, xEnd - xStart, 20);
  }

  // Large crisp ↓ (press) and ↑ (release) notes
  for (let k = firstBeat; k <= lastBeat; k++) {
    if (k <= boat.lastHitBeatIndex) continue;
    const px = hitX + (k - boat.beatCursor) * pixelsPerBeat;
    if (px < barLeft - 28 || px > barLeft + barW + 28) continue;

    const isPressBeat = k % 2 === 1;
    const dist = Math.abs(k - boat.beatCursor);
    const scale = dist < 0.25 ? 1.14 : 1;
    const rad = 19 * scale;

    ctx.beginPath();
    ctx.arc(px, barY, rad, 0, Math.PI * 2);
    ctx.fillStyle = isPressBeat ? spec.color : PALETTE.snow;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.strokeStyle = isPressBeat ? spec.textOnColor : PALETTE.fjordDeep;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (isPressBeat) {
      ctx.moveTo(px, barY - 8.5);
      ctx.lineTo(px, barY + 8);
      ctx.moveTo(px - 6.5, barY + 1.5);
      ctx.lineTo(px, barY + 8.5);
      ctx.lineTo(px + 6.5, barY + 1.5);
    } else {
      ctx.moveTo(px, barY + 8.5);
      ctx.lineTo(px, barY - 8);
      ctx.moveTo(px - 6.5, barY - 1.5);
      ctx.lineTo(px, barY - 8.5);
      ctx.lineTo(px + 6.5, barY - 1.5);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Large pulsing target drum ring on left
  const nextBeat = candidateBeatIndex(boat.beatCursor, boat.lastHitBeatIndex);
  const closeness = Math.max(0, 1 - Math.abs(nextBeat - boat.beatCursor) * 2.4);
  const pulseR = 23 + closeness * 4 + (boat.pressed ? 2 : 0);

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
  ctx.lineWidth = 5;
  ctx.stroke();

  if (boat.feedbackTimer > 0) {
    const t = boat.feedbackTimer / 0.34;
    ctx.save();
    ctx.globalAlpha = Math.min(1, t * 1.4);
    ctx.font = '900 24px system-ui, -apple-system, sans-serif';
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
    const popY = barY - 34 - (1 - t) * 12;
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.strokeText(icon, hitX, popY);
    ctx.fillStyle = color;
    ctx.fillText(icon, hitX, popY);
    ctx.restore();
  }

  if (boat.streak >= 3) {
    const starScale = 1 + Math.sin(timeSec * 12) * 0.14;
    ctx.save();
    ctx.translate(barLeft + barW - 24, barY);
    ctx.scale(starScale, starScale);
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '900 22px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★', 0, 0);
    ctx.restore();
  }

  ctx.restore();
}
