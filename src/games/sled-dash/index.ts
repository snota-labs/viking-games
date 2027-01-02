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
  type SeatInput,
  type StepResult,
} from '../types.ts';
import { renderSledDash, renderSledDashCardArt } from './render.ts';
import {
  getSlopeAngle,
  projectTrackPoint,
  SLED_BASE_SCREEN_X,
  SLED_CATCHUP_SPEED_MAX,
  SLED_COYOTE_SEC,
  SLED_CRUISE_SPEED,
  SLED_DURATION_SEC,
  SLED_FRENZY_SEC,
  SLED_FRENZY_SPEED_BONUS,
  SLED_GRAVITY_FALL,
  SLED_GRAVITY_HOLD,
  SLED_GRAVITY_RELEASE,
  SLED_JUMP_BUFFER_SEC,
  SLED_JUMP_VY,
  SLED_MAX_ALTITUDE,
  SLED_MAX_SCREEN_X,
  SLED_MIN_SCREEN_X,
  SLED_RAMP_AUTO_VY,
  SLED_RAMP_BOOST_SPEED,
  SLED_RAMP_TRICK_VY,
  SLED_SOLO_PROGRESSIVE_SPEED_MAX,
  SLED_SOLO_SCREEN_X,
  SLED_STREAK_SPEED_MAX,
  SLED_STREAK_SPEED_STEP,
  SLED_STUMBLE_PENALTY_SPEED,
  toArenaPoint,
  type CourseBerry,
  type CourseObstacle,
  type SledDashState,
  type SledRacerState,
} from './types.ts';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Maps seat index to visual track row (0 = top, 3 = bottom) so human seats sit
 * adjacent to their physical touch pads on portrait phones and tablets.
 */
export function getTrackRowForSeat(seatIndex: number, humanCount: number): number {
  if (humanCount <= 2) {
    // P1 bottom (row 3), P2 top (row 0), Bots middle (rows 1 & 2)
    const map = [3, 0, 1, 2] as const;
    return map[seatIndex] ?? seatIndex;
  }
  // 3P / 4P: P1 & P2 bottom rows (3, 2), P3 & P4 top rows (0, 1)
  const map = [3, 2, 0, 1] as const;
  return map[seatIndex] ?? seatIndex;
}

/**
 * Generates a deterministic, varied, rhythmically fair downhill alpine course.
 * Every point comes strictly from collecting Golden Cloudberries (+1 normal, +2 Frenzy),
 * with rich berry arcs rewarding clean hops, high holds, and wooden ski-jump ramp tricks!
 */
function generateAlpineCourse(
  rng: SeededRng,
  totalLengthPx: number,
  isSolo: boolean,
): { obstacles: CourseObstacle[]; berries: CourseBerry[] } {
  const obstacles: CourseObstacle[] = [];
  const berries: CourseBerry[] = [];
  let obsId = 1;
  let berryId = 1;

  // Welcoming opening ground berry trio so even a 6yo hears cheerful chimes within 1.5s!
  berries.push(
    { id: berryId++, worldX: 335, altitude: 15, radius: 13 },
    { id: berryId++, worldX: 405, altitude: 15, radius: 13 },
    { id: berryId++, worldX: 475, altitude: 15, radius: 13 },
  );

  let cursor = 710;
  let patternIndex = 0;

  while (cursor < totalLengthPx) {
    // Gentle onboarding on first two set-pieces (sheep hop -> wooden ramp) before full variety
    let roll: number;
    if (patternIndex === 0) {
      roll = 0;
    } else if (patternIndex === 1) {
      roll = 1;
    } else if (isSolo) {
      roll = rng.int(0, 6);
    } else {
      roll = rng.int(0, 5);
    }
    patternIndex += 1;

    if (roll === 0) {
      // Pattern A: Cozy napping sheep with a joyful 2-berry hop arc + welcoming ground follow-up
      obstacles.push({
        id: obsId++,
        kind: 'sheep',
        worldX: cursor,
        halfWidth: 18,
        height: 25,
      });
      berries.push(
        { id: berryId++, worldX: cursor - 30, altitude: 50, radius: 13 },
        { id: berryId++, worldX: cursor + 24, altitude: 54, radius: 13 },
        { id: berryId++, worldX: cursor + 155, altitude: 15, radius: 13 },
      );
      cursor += rng.range(435, 505);
    } else if (roll === 1) {
      // Pattern B: Wooden ski-jump ramp launching into a sweeping 4-berry sky rainbow!
      obstacles.push({
        id: obsId++,
        kind: 'ramp',
        worldX: cursor,
        halfWidth: 34,
        height: 22,
      });
      berries.push(
        { id: berryId++, worldX: cursor + 78, altitude: 48, radius: 13 },
        { id: berryId++, worldX: cursor + 128, altitude: 72, radius: 13 },
        { id: berryId++, worldX: cursor + 180, altitude: 70, radius: 13 },
        { id: berryId++, worldX: cursor + 230, altitude: 44, radius: 13 },
      );
      cursor += rng.range(515, 580);
    } else if (roll === 2) {
      // Pattern C: Snowdrift mound with low lead-in berry + high 3-berry crown for full hold
      berries.push(
        { id: berryId++, worldX: cursor - 115, altitude: 15, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'snowdrift',
        worldX: cursor,
        halfWidth: 20,
        height: 24,
      });
      berries.push(
        { id: berryId++, worldX: cursor - 28, altitude: 58, radius: 13 },
        { id: berryId++, worldX: cursor + 16, altitude: 72, radius: 13 },
        { id: berryId++, worldX: cursor + 60, altitude: 56, radius: 13 },
      );
      cursor += rng.range(455, 520);
    } else if (roll === 3) {
      // Pattern D: Rhythm double-hop! Short hop over sheep -> land cleanly -> hop snowdrift
      obstacles.push({
        id: obsId++,
        kind: 'sheep',
        worldX: cursor,
        halfWidth: 18,
        height: 25,
      });
      berries.push(
        { id: berryId++, worldX: cursor - 14, altitude: 50, radius: 13 },
        { id: berryId++, worldX: cursor + 30, altitude: 50, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'snowdrift',
        worldX: cursor + 265,
        halfWidth: 20,
        height: 24,
      });
      berries.push(
        { id: berryId++, worldX: cursor + 250, altitude: 52, radius: 13 },
        { id: berryId++, worldX: cursor + 294, altitude: 52, radius: 13 },
      );
      cursor += rng.range(625, 700);
    } else if (roll === 4) {
      // Pattern E: Snowy baby spruce hazard with high 3-berry soaring arc + ground lead-in
      berries.push(
        { id: berryId++, worldX: cursor - 110, altitude: 15, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'pine',
        worldX: cursor,
        halfWidth: 17,
        height: 27,
      });
      berries.push(
        { id: berryId++, worldX: cursor - 26, altitude: 58, radius: 13 },
        { id: berryId++, worldX: cursor + 18, altitude: 72, radius: 13 },
        { id: berryId++, worldX: cursor + 62, altitude: 54, radius: 13 },
      );
      cursor += rng.range(465, 535);
    } else if (roll === 5) {
      // Pattern F: Ground berry sprint directly into wooden ramp + 4-berry sky arc!
      berries.push(
        { id: berryId++, worldX: cursor - 108, altitude: 15, radius: 13 },
        { id: berryId++, worldX: cursor - 54, altitude: 15, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'ramp',
        worldX: cursor + 34,
        halfWidth: 34,
        height: 22,
      });
      berries.push(
        { id: berryId++, worldX: cursor + 112, altitude: 50, radius: 13 },
        { id: berryId++, worldX: cursor + 162, altitude: 74, radius: 13 },
        { id: berryId++, worldX: cursor + 214, altitude: 70, radius: 13 },
        { id: berryId++, worldX: cursor + 264, altitude: 44, radius: 13 },
      );
      cursor += rng.range(540, 610);
    } else {
      // Pattern G (Solo alpine highlight): Glistening icy crevasse gap with 3-berry leap arc!
      berries.push(
        { id: berryId++, worldX: cursor - 110, altitude: 15, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'crevasse',
        worldX: cursor,
        halfWidth: 28,
        height: 16,
      });
      berries.push(
        { id: berryId++, worldX: cursor - 34, altitude: 52, radius: 13 },
        { id: berryId++, worldX: cursor + 8, altitude: 64, radius: 13 },
        { id: berryId++, worldX: cursor + 50, altitude: 52, radius: 13 },
      );
      cursor += rng.range(475, 545);
    }
  }

  return { obstacles, berries };
}

function spawnSnowSpray(
  state: SledDashState,
  x: number,
  y: number,
  count: number,
  color: string,
  rng: SeededRng,
): void {
  const slope = getSlopeAngle(state.isSolo);
  const cosS = Math.cos(slope);
  const sinS = Math.sin(slope);

  for (let i = 0; i < count; i++) {
    const backSpeed = rng.range(60, 155);
    const upSpeed = rng.range(20, 75);
    state.puffs.push({
      x: x + rng.range(-10, 8),
      y: y + rng.range(-5, 3),
      // Spray flies up-and-back along the downhill mountain grade!
      vx: -backSpeed * cosS + upSpeed * sinS,
      vy: -backSpeed * sinS - upSpeed * cosS,
      size: rng.range(3.5, 7.5),
      age: 0,
      maxAge: rng.range(0.28, 0.52),
      color,
    });
  }
}

function findNextObstacle(
  obstacles: readonly CourseObstacle[],
  distance: number,
  maxLookahead: number,
): CourseObstacle | null {
  for (let i = 0; i < obstacles.length; i++) {
    const obs = obstacles[i]!;
    const dx = obs.worldX - distance;
    if (dx < -obs.halfWidth) continue;
    if (dx > maxLookahead) break;
    return obs;
  }
  return null;
}

function hasHighBerryNear(
  berries: readonly CourseBerry[],
  worldX: number,
  minOffset: number,
  maxOffset: number,
): boolean {
  for (let i = 0; i < berries.length; i++) {
    const b = berries[i]!;
    const dx = b.worldX - worldX;
    if (dx < minOffset) continue;
    if (dx > maxOffset) break;
    if (b.altitude >= 52) return true;
  }
  return false;
}

function computeSledBotInput(
  state: SledDashState,
  seatIndex: number,
  profile: BotProfile,
  rng: SeededRng,
): SeatInput {
  const racer = state.racers[seatIndex];
  if (!racer) return createIdleSeatInput(seatIndex);

  // If bot is currently executing a planned hold-jump, maintain press until hold target completes
  if (racer.botHolding) {
    if (racer.z <= 0.5 && racer.vz <= 0 && racer.botHoldElapsedSec > 0.06) {
      racer.botHolding = false;
    } else if (racer.botHoldElapsedSec >= racer.botHoldTargetSec) {
      racer.botHolding = false;
      return {
        ...createIdleSeatInput(seatIndex),
        pressed: false,
        justReleased: true,
      };
    } else {
      return {
        ...createIdleSeatInput(seatIndex),
        pressed: true,
        holdSec: racer.botHoldElapsedSec,
      };
    }
  }

  // Only initiate new jumps when grounded or nearly landing
  if (racer.z > 14 && racer.vz > 0) {
    return createIdleSeatInput(seatIndex);
  }

  const nextObs = findNextObstacle(state.obstacles, racer.distance, 255);
  if (!nextObs) {
    return createIdleSeatInput(seatIndex);
  }

  // Decide ONCE per obstacle (eliminates tick-rate probability inflation!)
  if (racer.botDecidedObstacleId !== nextObs.id) {
    racer.botDecidedObstacleId = nextObs.id;
    if (nextObs.kind === 'ramp') {
      const trickChance =
        profile === 'expert' ? 0.94 : profile === 'casual' ? 0.58 : 0.22;
      racer.botWillJump = rng.chance(trickChance);
      racer.botPlannedLeadSec =
        profile === 'expert'
          ? rng.range(0.03, 0.08)
          : profile === 'casual'
            ? rng.range(0.01, 0.09)
            : rng.range(-0.02, 0.07);
      racer.botHoldTargetSec =
        profile === 'expert'
          ? rng.range(0.28, 0.36)
          : profile === 'casual'
            ? rng.range(0.16, 0.28)
            : rng.range(0.05, 0.14);
    } else {
      const clearChance =
        profile === 'expert' ? 0.95 : profile === 'casual' ? 0.68 : 0.38;
      racer.botWillJump = rng.chance(clearChance);
      racer.botPlannedLeadSec =
        profile === 'expert'
          ? rng.range(0.19, 0.23)
          : profile === 'casual'
            ? rng.range(0.16, 0.25)
            : rng.range(0.12, 0.27);
      const wantsHighArc = hasHighBerryNear(state.berries, nextObs.worldX, -20, 75);
      const secondObs = findNextObstacle(state.obstacles, nextObs.worldX + 45, 295);
      const tightFollowUp = secondObs !== null && secondObs.worldX - nextObs.worldX < 290;
      if (profile === 'expert') {
        racer.botHoldTargetSec = tightFollowUp
          ? rng.range(0.05, 0.09)
          : wantsHighArc
            ? rng.range(0.28, 0.35)
            : rng.range(0.11, 0.17);
      } else if (profile === 'casual') {
        racer.botHoldTargetSec = wantsHighArc ? rng.range(0.16, 0.26) : rng.range(0.08, 0.17);
      } else {
        racer.botHoldTargetSec = rng.range(0.04, 0.15);
      }
    }
  }

  if (!racer.botWillJump) {
    return createIdleSeatInput(seatIndex);
  }

  const dx = nextObs.worldX - racer.distance;
  const speed = Math.max(200, racer.speed);
  const timeToObs = dx / speed;

  if (timeToObs <= racer.botPlannedLeadSec && timeToObs >= -0.05) {
    racer.botWillJump = false;
    racer.botHolding = true;
    racer.botHoldElapsedSec = 0;
    return {
      ...createIdleSeatInput(seatIndex),
      pressed: true,
      justPressed: true,
      bufferedPress: true,
    };
  }

  return createIdleSeatInput(seatIndex);
}

export const sledDashGame = defineMiniGame<SledDashState>({
  id: 'sled-dash',
  titleKey: 'game_sled_dash_name',
  descKey: 'game_sled_dash_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: (humanCount, mode) => (humanCount === 1 && mode === 'quick' ? 1 : 4),
  inputMode: 'one-button',
  defaultDurationSec: SLED_DURATION_SEC,
  implemented: true,
  accentColor: '#38BDF8',
  soloHighScore: true,
  scoreBalanceVersion: 2,
  controlHint: {
    gesture: 'tap',
    hintKey: 'hintJump',
  },

  createInitialState(config: RoundConfig, rng: SeededRng): SledDashState {
    const durationSec = config.durationSec > 0 ? config.durationSec : SLED_DURATION_SEC;
    const humanCount = Math.max(
      1,
      config.seats.filter((s) => !s.isBot).length,
    );
    const isSolo = config.seats.length === 1;

    // Pre-generate ample alpine slope length for peak progressive-speed runs over 60s
    const courseLengthPx = Math.ceil((durationSec + 12) * 620);
    const { obstacles, berries } = generateAlpineCourse(rng, courseLengthPx, isSolo);

    const racers: SledRacerState[] = config.seats.map((seat) => ({
      seatIndex: seat.seatIndex,
      trackRow: isSolo ? 0 : getTrackRowForSeat(seat.seatIndex, humanCount),
      distance: 0,
      speed: SLED_CRUISE_SPEED,
      z: 0,
      vz: 0,
      jumpBufferTimer: 0,
      coyoteTimer: 0,
      holdingJump: false,
      rampTrickArmed: false,
      lastJumpDist: -1000,
      whooshCooldown: 0,
      stumbleTimer: 0,
      graceTimer: 0,
      rampBoostTimer: 0,
      flipTimer: 0,
      squashTimer: 0,
      squashKind: 'none',
      cheerTimer: 0,
      streak: 0,
      score: 0,
      resolvedObstacles: new Set<number>(),
      collectedBerries: new Set<number>(),
      botDecidedObstacleId: -1,
      botWillJump: false,
      botPlannedLeadSec: 0.2,
      botHoldTargetSec: 0,
      botHoldElapsedSec: 0,
      botHolding: false,
      trailTimer: 0,
      visualX: isSolo ? SLED_SOLO_SCREEN_X : SLED_BASE_SCREEN_X,
    }));

    return {
      seats: config.seats,
      humanCount,
      isSolo,
      durationSec,
      timeLeftSec: durationSec,
      elapsedSec: 0,
      frenzy: false,
      frenzyAnnounced: false,
      countdownLastAnnounced: 4,
      finishAnnounced: false,
      racers,
      obstacles,
      berries,
      puffs: [],
    };
  },

  step(
    state: SledDashState,
    dt: number,
    inputs: readonly SeatInput[],
    rng: SeededRng,
  ): StepResult<SledDashState> {
    const events: GameEvent[] = [];

    if (state.timeLeftSec <= 0) {
      return { state, events, finished: true };
    }

    state.elapsedSec += dt;
    state.timeLeftSec = Math.max(0, state.timeLeftSec - dt);

    // Final 10s Fjord Frenzy!
    if (!state.frenzy && state.timeLeftSec <= SLED_FRENZY_SEC && state.timeLeftSec > 0) {
      state.frenzy = true;
      if (!state.frenzyAnnounced) {
        state.frenzyAnnounced = true;
        events.push({ type: 'frenzy_start' });
      }
    }

    // Final 3-2-1 countdown chimes
    const secsCeil = Math.ceil(state.timeLeftSec);
    if (secsCeil >= 1 && secsCeil <= 3 && secsCeil < state.countdownLastAnnounced) {
      state.countdownLastAnnounced = secsCeil;
      events.push({ type: 'countdown', secondsLeft: secsCeil });
    }

    const pointMult = state.frenzy ? 2 : 1;
    const progressRatio = clamp(state.elapsedSec / Math.max(1, state.durationSec), 0, 1);
    const soloProgressiveBonus = state.isSolo
      ? progressRatio * SLED_SOLO_PROGRESSIVE_SPEED_MAX
      : 0;

    // Leader score & mean distance for subtle diegetic catch-up breeze and visual pack positioning
    let maxScore = 0;
    let totalDistance = 0;
    for (const r of state.racers) {
      if (r.score > maxScore) maxScore = r.score;
      totalDistance += r.distance;
    }
    const avgDistance =
      state.racers.length > 0 ? totalDistance / state.racers.length : 0;

    for (const racer of state.racers) {
      const inp = inputs[racer.seatIndex] ?? createIdleSeatInput(racer.seatIndex);

      // Update bot hold clock
      if (racer.botHolding) {
        racer.botHoldElapsedSec += dt;
      }

      // Tick timers
      racer.jumpBufferTimer = Math.max(0, racer.jumpBufferTimer - dt);
      racer.coyoteTimer = Math.max(0, racer.coyoteTimer - dt);
      racer.whooshCooldown = Math.max(0, racer.whooshCooldown - dt);
      racer.stumbleTimer = Math.max(0, racer.stumbleTimer - dt);
      racer.graceTimer = Math.max(0, racer.graceTimer - dt);
      racer.rampBoostTimer = Math.max(0, racer.rampBoostTimer - dt);
      racer.flipTimer = Math.max(0, racer.flipTimer - dt);
      racer.squashTimer = Math.max(0, racer.squashTimer - dt);
      racer.cheerTimer = Math.max(0, racer.cheerTimer - dt);

      if (inp.justPressed) {
        racer.jumpBufferTimer = SLED_JUMP_BUFFER_SEC;
      }

      // Target forward speed down the mountain slope
      const streakBonus = Math.min(SLED_STREAK_SPEED_MAX, racer.streak * SLED_STREAK_SPEED_STEP);
      const frenzyBonus = state.frenzy ? SLED_FRENZY_SPEED_BONUS : 0;
      const rampBonus = racer.rampBoostTimer > 0 ? SLED_RAMP_BOOST_SPEED : 0;
      const scoreGap = state.isSolo ? 0 : maxScore - racer.score;
      const catchupBonus =
        scoreGap >= 5
          ? Math.min(SLED_CATCHUP_SPEED_MAX, (scoreGap - 4) * 2.5)
          : 0;
      const stumblePenalty = racer.stumbleTimer > 0 ? SLED_STUMBLE_PENALTY_SPEED : 0;
      const targetSpeed = Math.max(
        175,
        SLED_CRUISE_SPEED +
          soloProgressiveBonus +
          streakBonus +
          frenzyBonus +
          rampBonus +
          catchupBonus -
          stumblePenalty,
      );

      // Smooth forward acceleration / deceleration
      const accelRate = targetSpeed < racer.speed ? 11 : 6.5;
      racer.speed += (targetSpeed - racer.speed) * Math.min(1, dt * accelRate);

      const prevDist = racer.distance;
      racer.distance += racer.speed * dt;

      // Smooth visual screen X offset (heroic centered downhill position in solo; pack surge in 4-seat)
      if (state.isSolo) {
        const speedSurge = clamp((racer.speed - SLED_CRUISE_SPEED) * 0.14, -18, 28);
        const desiredSoloX = SLED_SOLO_SCREEN_X + speedSurge;
        racer.visualX += (desiredSoloX - racer.visualX) * Math.min(1, dt * 5);
      } else {
        const desiredVisualX = clamp(
          SLED_BASE_SCREEN_X + (racer.distance - avgDistance) * 0.085,
          SLED_MIN_SCREEN_X,
          SLED_MAX_SCREEN_X,
        );
        racer.visualX += (desiredVisualX - racer.visualX) * Math.min(1, dt * 6);
      }

      const groundPt = projectTrackPoint(racer.trackRow, racer.visualX, 0, state.isSolo);

      // Detect if the sled is climbing an unresolved wooden ski-jump ramp (or within early-press approach distance)
      let activeRamp: CourseObstacle | null = null;
      let approachingRamp: CourseObstacle | null = null;
      for (let i = 0; i < state.obstacles.length; i++) {
        const obs = state.obstacles[i]!;
        if (obs.worldX + obs.halfWidth + 12 < prevDist) continue;
        if (obs.worldX - obs.halfWidth - 55 > racer.distance + 4) break;
        if (obs.kind !== 'ramp' || racer.resolvedObstacles.has(obs.id)) continue;
        if (
          racer.distance >= obs.worldX - obs.halfWidth &&
          racer.distance <= obs.worldX + obs.halfWidth + 12
        ) {
          activeRamp = obs;
          break;
        }
        if (
          racer.distance >= obs.worldX - obs.halfWidth - 55 &&
          racer.distance < obs.worldX - obs.halfWidth
        ) {
          approachingRamp = obs;
        }
      }

      // Grounded state & coyote time
      const isGrounded = racer.z <= 0.01 && racer.vz <= 0;
      if (isGrounded) {
        racer.coyoteTimer = SLED_COYOTE_SEC;
      }

      // When climbing (or right at the approach toe of) a wooden ramp, latch trick intent & ride the planks smoothly
      if (activeRamp) {
        if (inp.justPressed || inp.pressed || racer.jumpBufferTimer > 0) {
          racer.rampTrickArmed = true;
        }
        const rampProgress = clamp(
          (racer.distance - (activeRamp.worldX - activeRamp.halfWidth)) /
            (activeRamp.halfWidth * 1.4),
          0,
          1,
        );
        const rampSurfaceZ = activeRamp.height * rampProgress;
        if (racer.z <= rampSurfaceZ + 2 && racer.vz <= 60) {
          racer.z = Math.max(racer.z, rampSurfaceZ);
          if (racer.vz < 0) racer.vz = 0;
        }
      } else if (approachingRamp && (inp.justPressed || racer.jumpBufferTimer > 0)) {
        // Early human tap right before the ramp toe smoothly arms the ramp trick instead of hopping over the planks!
        racer.rampTrickArmed = true;
        racer.jumpBufferTimer = 0;
      } else if (!approachingRamp) {
        racer.rampTrickArmed = false;
      }

      // Check active jump initiation from flat snow (suppressed while climbing or entering a ramp so launch happens cleanly at lip)
      if (
        !activeRamp &&
        !approachingRamp &&
        racer.jumpBufferTimer > 0 &&
        (isGrounded || racer.coyoteTimer > 0)
      ) {
        racer.vz = SLED_JUMP_VY;
        racer.z = Math.max(racer.z, 0.5);
        racer.jumpBufferTimer = 0;
        racer.coyoteTimer = 0;
        racer.holdingJump = inp.pressed;
        racer.lastJumpDist = racer.distance;
        racer.squashTimer = 0.16;
        racer.squashKind = 'jump';

        spawnSnowSpray(state, groundPt.x - 18, groundPt.y - 2, 5, '#FFFFFF', rng);
        if (!state.seats[racer.seatIndex]?.isBot && racer.whooshCooldown <= 0) {
          racer.whooshCooldown = 0.24;
          events.push({ type: 'whoosh', pitch: 1.04 + racer.seatIndex * 0.05 });
        }
      }

      // Variable-height jump gravity integration (paused while riding smoothly along the ramp planks)
      const ridingRampPlanks =
        activeRamp !== null && racer.vz <= 0 && racer.z <= activeRamp.height + 2;
      if (!ridingRampPlanks && (racer.z > 0 || racer.vz > 0)) {
        if (!inp.pressed) {
          racer.holdingJump = false;
        }
        const gravity =
          racer.vz > 0
            ? racer.holdingJump
              ? SLED_GRAVITY_HOLD
              : SLED_GRAVITY_RELEASE
            : SLED_GRAVITY_FALL;

        racer.vz -= gravity * dt;
        racer.z += racer.vz * dt;

        if (racer.z > SLED_MAX_ALTITUDE) {
          racer.z = SLED_MAX_ALTITUDE;
          if (racer.vz > 0) racer.vz = 0;
        }

        if (racer.z <= 0) {
          racer.z = 0;
          racer.vz = 0;
          racer.holdingJump = false;
          racer.squashTimer = 0.14;
          racer.squashKind = 'land';
          spawnSnowSpray(state, groundPt.x - 10, groundPt.y - 2, 4, '#E8F6FC', rng);
        }
      }

      // Ambient powdery snow spray while carving downhill along snow
      if (racer.z <= 1) {
        racer.trailTimer += dt;
        const interval = racer.rampBoostTimer > 0 ? 0.038 : 0.075;
        if (racer.trailTimer >= interval) {
          racer.trailTimer = 0;
          const slope = getSlopeAngle(state.isSolo);
          const cosS = Math.cos(slope);
          const sinS = Math.sin(slope);
          const back = racer.speed * 0.34;
          const lift = rng.range(10, 30);
          state.puffs.push({
            x: groundPt.x - 22,
            y: groundPt.y - 3,
            vx: -back * cosS + lift * sinS + rng.range(-10, 10),
            vy: -back * sinS - lift * cosS,
            size: racer.rampBoostTimer > 0 ? rng.range(4.5, 7) : rng.range(2.8, 5.2),
            age: 0,
            maxAge: 0.32,
            color: racer.rampBoostTimer > 0 ? '#FFE89E' : '#FFFFFF',
          });
        }
      }

      // Resolve obstacles along [prevDist, racer.distance]
      for (let i = 0; i < state.obstacles.length; i++) {
        const obs = state.obstacles[i]!;
        if (obs.worldX + obs.halfWidth < prevDist - 40) continue;
        if (obs.worldX - obs.halfWidth > racer.distance + 40) break;
        if (racer.resolvedObstacles.has(obs.id)) continue;

        if (obs.kind === 'ramp') {
          // Launch cleanly at the ramp lip (only when the sled is actually near the plank height — never mid-air double-jumping!)
          const atRampLip =
            racer.distance >= obs.worldX + obs.halfWidth * 0.4 &&
            racer.distance <= obs.worldX + obs.halfWidth + 24;
          const jumpedOnApproach =
            racer.z > 0 &&
            racer.z <= obs.height + 16 &&
            obs.worldX - racer.lastJumpDist >= -obs.halfWidth &&
            obs.worldX - racer.lastJumpDist <= 95;
          if (atRampLip && (racer.z <= obs.height + 16 || jumpedOnApproach)) {
            racer.resolvedObstacles.add(obs.id);
            const isTrick =
              racer.rampTrickArmed ||
              jumpedOnApproach ||
              racer.jumpBufferTimer > 0 ||
              inp.justPressed ||
              inp.pressed;
            racer.rampTrickArmed = false;
            racer.z = Math.max(racer.z, obs.height);
            racer.vz = isTrick
              ? Math.max(racer.vz, SLED_RAMP_TRICK_VY)
              : SLED_RAMP_AUTO_VY;
            racer.holdingJump = inp.pressed;
            racer.jumpBufferTimer = 0;
            racer.coyoteTimer = 0;
            racer.squashTimer = 0.18;
            racer.squashKind = 'jump';

            // Ramps grant joyful air, 360° flip & turbo speed straight through the 4-berry sky arc
            // (zero phantom invisible points — every score popup comes visibly from berries!)
            racer.streak += 1;
            if (isTrick) {
              racer.flipTimer = 0.56;
              racer.rampBoostTimer = 1.75;
              racer.cheerTimer = 0.85;
            } else {
              racer.rampBoostTimer = 0.9;
            }

            const lipPt = projectTrackPoint(racer.trackRow, racer.visualX, obs.height, state.isSolo);
            const arenaFx = toArenaPoint(lipPt.x, lipPt.y - 18, state.isSolo);
            spawnSnowSpray(state, lipPt.x - 10, lipPt.y, 7, '#FFE89E', rng);
            if (isTrick) {
              events.push({
                type: 'sparkle',
                x: arenaFx.x,
                y: arenaFx.y,
                color: '#F6C343',
                count: 10,
              });
              if (!state.seats[racer.seatIndex]?.isBot && racer.whooshCooldown <= 0) {
                racer.whooshCooldown = 0.24;
                events.push({ type: 'whoosh', pitch: 1.24 });
              }
            }
          }
          continue;
        }

        // Sheep, Snowdrift, Pine, or Icy Crevasse hazard
        // Recessed crevasse uses an inset trench window matching its painted blue lips;
        // raised obstacles use the sled's ±16px nose/tail body span.
        const inZone =
          obs.kind === 'crevasse'
            ? racer.distance >= obs.worldX - obs.halfWidth + 4 &&
              racer.distance <= obs.worldX + obs.halfWidth - 4
            : racer.distance + 16 >= obs.worldX - obs.halfWidth &&
              racer.distance - 16 <= obs.worldX + obs.halfWidth;
        const passed =
          obs.kind === 'crevasse'
            ? racer.distance > obs.worldX + obs.halfWidth - 4
            : racer.distance - 16 > obs.worldX + obs.halfWidth;

        if (inZone) {
          // Generous clearance for sheep/snowdrift/pine; crevasse requires being airborne (> 7px)
          const minClearZ = obs.kind === 'crevasse' ? 7 : obs.height - 5;
          if (racer.z < minClearZ && racer.graceTimer <= 0) {
            racer.resolvedObstacles.add(obs.id);
            racer.stumbleTimer = 0.62;
            racer.graceTimer = 0.82;
            racer.streak = 0;
            // Playful tactile snow-bump bounce (zero negative score, zero instant death!)
            racer.vz = Math.max(racer.vz, 138);
            racer.z = Math.max(racer.z, 2);

            const bumpPt = projectTrackPoint(racer.trackRow, racer.visualX + 8, 18, state.isSolo);
            const arenaFx = toArenaPoint(bumpPt.x, bumpPt.y, state.isSolo);
            spawnSnowSpray(
              state,
              groundPt.x + 8,
              groundPt.y - 4,
              11,
              obs.kind === 'crevasse' ? '#BAE6FD' : '#FFFFFF',
              rng,
            );
            events.push({ type: 'snow', x: arenaFx.x, y: arenaFx.y, count: 10 });
            if (!state.seats[racer.seatIndex]?.isBot) {
              events.push({
                type: 'bonk',
                x: arenaFx.x,
                y: arenaFx.y,
                intensity: 0.78,
                seatIndex: racer.seatIndex,
              });
            }
          }
        } else if (passed) {
          // Cleanly cleared the hazard! Builds downhill momentum streak (zero phantom score popups!)
          racer.resolvedObstacles.add(obs.id);
          racer.streak += 1;
        }
      }

      // Resolve Golden Cloudberry pickups (ONE unmistakable scoring value: +1 normal, +2 Frenzy!)
      // Suppress pickups during the initial snow-poof tumble so crashing into a hazard never rewards overhead berries.
      const sledCenterZ = racer.z + 16;
      if (racer.stumbleTimer <= 0.35) {
        for (let i = 0; i < state.berries.length; i++) {
          const berry = state.berries[i]!;
          if (berry.worldX < prevDist - 52) continue;
          if (berry.worldX > racer.distance + 52) break;
          if (racer.collectedBerries.has(berry.id)) continue;

          const dx = berry.worldX - racer.distance;
          const dz = berry.altitude - sledCenterZ;
          const hitX = 33 + berry.radius;
          const hitZ = 18;
          if (Math.abs(dx) <= hitX && Math.abs(dz) <= hitZ) {
            racer.collectedBerries.add(berry.id);
            const pts = 1 * pointMult;
            racer.score += pts;
            if (berry.altitude >= 60) {
              racer.cheerTimer = 0.55;
            }
            const berryPt = projectTrackPoint(
              racer.trackRow,
              racer.visualX,
              berry.altitude + 12,
              state.isSolo,
            );
            const arenaFx = toArenaPoint(berryPt.x, berryPt.y, state.isSolo);
            events.push({
              type: 'score',
              seatIndex: racer.seatIndex,
              delta: pts,
              x: arenaFx.x,
              y: arenaFx.y,
              streak: racer.streak,
            });
            if (berry.altitude >= 64) {
              events.push({
                type: 'sparkle',
                x: arenaFx.x,
                y: arenaFx.y,
                color: '#F6C343',
                count: 6,
              });
            }
          }
        }
      }
    }

    // Update transient snow puffs
    for (let i = state.puffs.length - 1; i >= 0; i--) {
      const pf = state.puffs[i]!;
      pf.age += dt;
      pf.x += pf.vx * dt;
      pf.y += pf.vy * dt;
      pf.vy += 125 * dt;
      if (pf.age >= pf.maxAge) {
        state.puffs.splice(i, 1);
      }
    }

    const finished = state.timeLeftSec <= 0;
    if (finished && !state.finishAnnounced) {
      state.finishAnnounced = true;
      events.push({ type: 'horn', kind: 'finish' });
    }

    return { state, events, finished };
  },

  computeBotInput(
    state: SledDashState,
    seatIndex: number,
    profile: BotProfile,
    rng: SeededRng,
  ): SeatInput {
    return computeSledBotInput(state, seatIndex, profile, rng);
  },

  getHudState(state: SledDashState): GameHudState {
    return {
      scores: state.racers.map((r) => r.score),
      timeLeftSec: state.timeLeftSec,
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
    };
  },

  getResults(state: SledDashState): RoundResult {
    const scores = state.racers.map((r) => r.score);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        topDistance: Math.round(Math.max(...state.racers.map((r) => r.distance))),
        soloMode: state.isSolo,
      },
    };
  },

  render(ctx, state, view, art) {
    renderSledDash(ctx, state, view, art);
  },

  renderCardArt(ctx, width, height, art) {
    renderSledDashCardArt(ctx, width, height, art);
  },
});

export { ARENA_HEIGHT, ARENA_WIDTH };
