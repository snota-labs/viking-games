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
  SLED_STREAK_SPEED_MAX,
  SLED_STREAK_SPEED_STEP,
  SLED_STUMBLE_PENALTY_SPEED,
  SLED_TRACK_Y,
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
 * Generates a deterministic, varied, rhythmically fair alpine course shared identically
 * across all 4 sled tracks so every seat faces the exact same set-pieces.
 */
function generateAlpineCourse(
  rng: SeededRng,
  totalLengthPx: number,
): { obstacles: CourseObstacle[]; berries: CourseBerry[] } {
  const obstacles: CourseObstacle[] = [];
  const berries: CourseBerry[] = [];
  let obsId = 1;
  let berryId = 1;

  // Welcoming opening ground berry pair so even a 6yo scores within the first 1.5 seconds
  berries.push(
    { id: berryId++, kind: 'berry', worldX: 350, altitude: 14, radius: 13 },
    { id: berryId++, kind: 'berry', worldX: 425, altitude: 14, radius: 13 },
  );

  let cursor = 680;
  let patternIndex = 0;

  while (cursor < totalLengthPx) {
    // Pick varied set-piece templates with comfortable spacing so even 6yos have a calm sightline
    const roll = patternIndex === 0 ? 0 : rng.int(0, 4);
    patternIndex += 1;

    if (roll === 0) {
      // Pattern A: Cozy napping sheep with a berry hop-arc overhead
      obstacles.push({
        id: obsId++,
        kind: 'sheep',
        worldX: cursor,
        halfWidth: 18,
        height: 25,
      });
      berries.push(
        { id: berryId++, kind: 'berry', worldX: cursor - 34, altitude: 38, radius: 13 },
        { id: berryId++, kind: 'berry', worldX: cursor + 20, altitude: 48, radius: 13 },
      );
      cursor += rng.range(430, 505);
    } else if (roll === 1) {
      // Pattern B: Wooden ski-jump ramp leading into a soaring golden star-berry apex!
      obstacles.push({
        id: obsId++,
        kind: 'ramp',
        worldX: cursor,
        halfWidth: 34,
        height: 22,
      });
      berries.push(
        { id: berryId++, kind: 'golden', worldX: cursor + 140, altitude: 76, radius: 15 },
        { id: berryId++, kind: 'berry', worldX: cursor + 205, altitude: 42, radius: 13 },
      );
      cursor += rng.range(490, 560);
    } else if (roll === 2) {
      // Pattern C: Snowdrift mound with a low ground berry lead-in + high golden reward for long hold
      berries.push(
        { id: berryId++, kind: 'berry', worldX: cursor - 115, altitude: 14, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'snowdrift',
        worldX: cursor,
        halfWidth: 20,
        height: 24,
      });
      berries.push(
        { id: berryId++, kind: 'golden', worldX: cursor + 14, altitude: 72, radius: 15 },
      );
      cursor += rng.range(435, 505);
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
        { id: berryId++, kind: 'berry', worldX: cursor, altitude: 44, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'snowdrift',
        worldX: cursor + 255,
        halfWidth: 20,
        height: 24,
      });
      berries.push(
        { id: berryId++, kind: 'berry', worldX: cursor + 255, altitude: 46, radius: 13 },
      );
      cursor += rng.range(615, 690);
    } else {
      // Pattern E: Joyful ground berry sprint into a wooden ramp + soaring golden star-berry
      berries.push(
        { id: berryId++, kind: 'berry', worldX: cursor - 86, altitude: 14, radius: 13 },
      );
      obstacles.push({
        id: obsId++,
        kind: 'ramp',
        worldX: cursor + 34,
        halfWidth: 34,
        height: 22,
      });
      berries.push(
        { id: berryId++, kind: 'golden', worldX: cursor + 162, altitude: 76, radius: 15 },
      );
      cursor += rng.range(515, 585);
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
  for (let i = 0; i < count; i++) {
    state.puffs.push({
      x: x + rng.range(-10, 8),
      y: y + rng.range(-5, 3),
      vx: rng.range(-145, -45),
      vy: rng.range(-70, -15),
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
    if (b.altitude >= 48) return true;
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

  const nextObs = findNextObstacle(state.obstacles, racer.distance, 240);
  if (!nextObs) {
    return createIdleSeatInput(seatIndex);
  }

  // Decide ONCE per obstacle (eliminates tick-rate probability inflation!)
  if (racer.botDecidedObstacleId !== nextObs.id) {
    racer.botDecidedObstacleId = nextObs.id;
    if (nextObs.kind === 'ramp') {
      const trickChance =
        profile === 'expert' ? 0.94 : profile === 'casual' ? 0.56 : 0.2;
      racer.botWillJump = rng.chance(trickChance);
      racer.botPlannedLeadSec =
        profile === 'expert'
          ? rng.range(0.03, 0.08)
          : profile === 'casual'
            ? rng.range(0.01, 0.09)
            : rng.range(-0.02, 0.07);
      racer.botHoldTargetSec =
        profile === 'expert'
          ? rng.range(0.28, 0.35)
          : profile === 'casual'
            ? rng.range(0.16, 0.27)
            : rng.range(0.05, 0.14);
    } else {
      const clearChance =
        profile === 'expert' ? 0.94 : profile === 'casual' ? 0.68 : 0.38;
      racer.botWillJump = rng.chance(clearChance);
      racer.botPlannedLeadSec =
        profile === 'expert'
          ? rng.range(0.19, 0.23)
          : profile === 'casual'
            ? rng.range(0.16, 0.25)
            : rng.range(0.12, 0.27);
      const wantsHighArc = hasHighBerryNear(state.berries, nextObs.worldX, -15, 70);
      const secondObs = findNextObstacle(state.obstacles, nextObs.worldX + 45, 290);
      const tightFollowUp = secondObs !== null && secondObs.worldX - nextObs.worldX < 285;
      if (profile === 'expert') {
        racer.botHoldTargetSec = tightFollowUp
          ? rng.range(0.05, 0.09)
          : wantsHighArc
            ? rng.range(0.27, 0.34)
            : rng.range(0.1, 0.16);
      } else if (profile === 'casual') {
        racer.botHoldTargetSec = wantsHighArc ? rng.range(0.15, 0.25) : rng.range(0.08, 0.17);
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
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: SLED_DURATION_SEC,
  implemented: true,
  accentColor: '#38BDF8',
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

    // Pre-generate enough alpine slope length for even max-speed streaks over 60s
    const courseLengthPx = Math.ceil((durationSec + 10) * 520);
    const { obstacles, berries } = generateAlpineCourse(rng, courseLengthPx);

    const racers: SledRacerState[] = config.seats.map((seat) => ({
      seatIndex: seat.seatIndex,
      trackRow: getTrackRowForSeat(seat.seatIndex, humanCount),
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
      visualX: SLED_BASE_SCREEN_X,
    }));

    return {
      seats: config.seats,
      humanCount,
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
      const trackY = SLED_TRACK_Y[racer.trackRow] ?? 304;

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

      // Target forward speed
      const streakBonus = Math.min(SLED_STREAK_SPEED_MAX, racer.streak * SLED_STREAK_SPEED_STEP);
      const frenzyBonus = state.frenzy ? SLED_FRENZY_SPEED_BONUS : 0;
      const rampBonus = racer.rampBoostTimer > 0 ? SLED_RAMP_BOOST_SPEED : 0;
      const scoreGap = maxScore - racer.score;
      const catchupBonus =
        scoreGap >= 6
          ? Math.min(SLED_CATCHUP_SPEED_MAX, (scoreGap - 5) * 2.4)
          : 0;
      const stumblePenalty = racer.stumbleTimer > 0 ? SLED_STUMBLE_PENALTY_SPEED : 0;
      const targetSpeed = Math.max(
        180,
        SLED_CRUISE_SPEED + streakBonus + frenzyBonus + rampBonus + catchupBonus - stumblePenalty,
      );

      // Smooth forward acceleration / deceleration
      const accelRate = targetSpeed < racer.speed ? 10 : 6.5;
      racer.speed += (targetSpeed - racer.speed) * Math.min(1, dt * accelRate);

      const prevDist = racer.distance;
      racer.distance += racer.speed * dt;

      // Smooth visual screen X offset so leading sleds surge visibly forward
      const desiredVisualX = clamp(
        SLED_BASE_SCREEN_X + (racer.distance - avgDistance) * 0.085,
        SLED_MIN_SCREEN_X,
        SLED_MAX_SCREEN_X,
      );
      racer.visualX += (desiredVisualX - racer.visualX) * Math.min(1, dt * 6);

      // Detect if the sled is currently climbing an unresolved wooden ski-jump ramp
      let activeRamp: CourseObstacle | null = null;
      for (let i = 0; i < state.obstacles.length; i++) {
        const obs = state.obstacles[i]!;
        if (obs.worldX + obs.halfWidth + 12 < prevDist) continue;
        if (obs.worldX - obs.halfWidth > racer.distance + 4) break;
        if (obs.kind !== 'ramp' || racer.resolvedObstacles.has(obs.id)) continue;
        if (
          racer.distance >= obs.worldX - obs.halfWidth &&
          racer.distance <= obs.worldX + obs.halfWidth + 12
        ) {
          activeRamp = obs;
          break;
        }
      }

      // Grounded state & coyote time
      const isGrounded = racer.z <= 0.01 && racer.vz <= 0;
      if (isGrounded) {
        racer.coyoteTimer = SLED_COYOTE_SEC;
      }

      // When climbing a wooden ramp, latch trick intent & smoothly ride up the slope to launch at the lip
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
      } else {
        racer.rampTrickArmed = false;
      }

      // Check active jump initiation from flat snow (suppressed while climbing a ramp so launch happens cleanly at lip)
      if (!activeRamp && racer.jumpBufferTimer > 0 && (isGrounded || racer.coyoteTimer > 0)) {
        racer.vz = SLED_JUMP_VY;
        racer.z = Math.max(racer.z, 0.5);
        racer.jumpBufferTimer = 0;
        racer.coyoteTimer = 0;
        racer.holdingJump = inp.pressed;
        racer.lastJumpDist = racer.distance;
        racer.squashTimer = 0.16;
        racer.squashKind = 'jump';

        spawnSnowSpray(state, racer.visualX - 18, trackY - 2, 5, '#FFFFFF', rng);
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
          spawnSnowSpray(state, racer.visualX - 10, trackY - 2, 4, '#E8F6FC', rng);
        }
      }

      // Ambient powdery snow spray while gliding along ground
      if (racer.z <= 1) {
        racer.trailTimer += dt;
        const interval = racer.rampBoostTimer > 0 ? 0.04 : 0.085;
        if (racer.trailTimer >= interval) {
          racer.trailTimer = 0;
          state.puffs.push({
            x: racer.visualX - 24,
            y: trackY - 2,
            vx: -racer.speed * 0.35 + rng.range(-15, 15),
            vy: rng.range(-26, -6),
            size: racer.rampBoostTimer > 0 ? rng.range(4.5, 7) : rng.range(2.8, 5),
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
          // Launch cleanly at the ramp lip! Also catch normal human early jump approaches (~95px before ramp)
          // so pressing jump slightly early never flies over and whiffs the ramp & golden berry arc.
          const atRampLip =
            racer.distance >= obs.worldX + obs.halfWidth * 0.4 &&
            racer.distance <= obs.worldX + obs.halfWidth + 24;
          const jumpedOnApproach =
            racer.z > 0 &&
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

            const pts = (isTrick ? 3 : 1) * pointMult;
            racer.score += pts;
            racer.streak += 1;
            if (isTrick) {
              racer.flipTimer = 0.56;
              racer.rampBoostTimer = 1.65;
              racer.cheerTimer = 0.8;
            } else {
              racer.rampBoostTimer = 0.85;
            }

            const fxY = trackY - racer.z - 22;
            spawnSnowSpray(state, racer.visualX - 12, trackY - obs.height, 7, '#FFE89E', rng);
            events.push({
              type: 'score',
              seatIndex: racer.seatIndex,
              delta: pts,
              x: racer.visualX,
              y: fxY,
              streak: racer.streak,
            });
            if (isTrick) {
              events.push({
                type: 'sparkle',
                x: racer.visualX,
                y: fxY,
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

        // Sheep or Snowdrift obstacle
        const inZone =
          racer.distance + 16 >= obs.worldX - obs.halfWidth &&
          racer.distance - 16 <= obs.worldX + obs.halfWidth;
        const passed = racer.distance - 16 > obs.worldX + obs.halfWidth;

        if (inZone) {
          // Generous vertical clearance so kids feel awesome hopping over sheep!
          if (racer.z < obs.height - 5 && racer.graceTimer <= 0) {
            racer.resolvedObstacles.add(obs.id);
            racer.stumbleTimer = 0.55;
            racer.graceTimer = 0.78;
            racer.streak = 0;
            // Playful little snow-poof hop (zero score lost, zero harm!)
            racer.vz = Math.max(racer.vz, 125);
            racer.z = Math.max(racer.z, 2);

            const fxY = trackY - 22;
            spawnSnowSpray(state, racer.visualX + 8, trackY - 6, 10, '#FFFFFF', rng);
            events.push({ type: 'snow', x: racer.visualX + 8, y: fxY, count: 9 });
            if (!state.seats[racer.seatIndex]?.isBot) {
              events.push({ type: 'bonk', x: racer.visualX, y: fxY, intensity: 0.75 });
            }
          }
        } else if (passed) {
          // Cleanly hopped over the sheep / snowdrift!
          racer.resolvedObstacles.add(obs.id);
          const pts = 1 * pointMult;
          racer.score += pts;
          racer.streak += 1;
          const fxY = trackY - racer.z - 26;
          events.push({
            type: 'score',
            seatIndex: racer.seatIndex,
            delta: pts,
            x: racer.visualX,
            y: fxY,
            streak: racer.streak,
          });
        }
      }

      // Resolve berry pickups (visual center of seated Viking kid is z + 16)
      const sledCenterZ = racer.z + 16;
      for (let i = 0; i < state.berries.length; i++) {
        const berry = state.berries[i]!;
        if (berry.worldX < prevDist - 50) continue;
        if (berry.worldX > racer.distance + 50) break;
        if (racer.collectedBerries.has(berry.id)) continue;

        const dx = berry.worldX - racer.distance;
        const dz = berry.altitude - sledCenterZ;
        // Forgiving horizontal scoop, honest vertical reach so high golden berries truly reward soaring jumps
        const hitX = 32 + berry.radius;
        const hitZ = berry.kind === 'golden' ? 18 : 22;
        if (Math.abs(dx) <= hitX && Math.abs(dz) <= hitZ) {
          racer.collectedBerries.add(berry.id);
          const basePts = berry.kind === 'golden' ? 3 : 1;
          const pts = basePts * pointMult;
          racer.score += pts;
          if (berry.kind === 'golden') {
            racer.cheerTimer = 0.7;
          }
          const fxY = trackY - berry.altitude - 14;
          events.push({
            type: 'score',
            seatIndex: racer.seatIndex,
            delta: pts,
            x: racer.visualX,
            y: fxY,
            streak: racer.streak,
          });
          if (berry.kind === 'golden') {
            events.push({
              type: 'sparkle',
              x: racer.visualX,
              y: fxY,
              color: '#F6C343',
              count: 10,
            });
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
      pf.vy += 120 * dt;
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
