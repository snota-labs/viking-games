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
import { renderRuneRun, renderRuneRunCardArt } from './render.ts';
import {
  projectTrailPoint,
  RUNE_BASE_SPEED,
  RUNE_BOOST_SPEED_BONUS,
  RUNE_CATCHUP_SPEED_MAX,
  RUNE_COYOTE_SEC,
  RUNE_DURATION_SEC,
  RUNE_FRENZY_SEC,
  RUNE_FRENZY_SPEED_BONUS,
  RUNE_GRAVITY,
  RUNE_JUMP_BUFFER_SEC,
  RUNE_JUMP_VY,
  RUNE_MAX_ALTITUDE,
  RUNE_PROGRESSIVE_SPEED_MAX,
  RUNE_STREAK_SPEED_MAX,
  RUNE_STREAK_SPEED_STEP,
  RUNE_STUMBLE_SPEED_PENALTY,
  type RuneRunState,
  type RunnerSeatState,
  type TrailArch,
  type TrailObstacle,
  type TrailObstacleKind,
  type TrailParticle,
  type TrailProp,
  type TrailRune,
} from './types.ts';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clampLane(lane: number): 0 | 1 | 2 {
  if (lane <= 0) return 0;
  if (lane >= 2) return 2;
  return 1;
}

interface GeneratedCourse {
  obstacles: TrailObstacle[];
  runes: TrailRune[];
  arches: TrailArch[];
  props: TrailProp[];
}

/**
 * Generates a deterministic, varied, rhythmically fair 3-lane Norse coastal trail.
 * Guarantees every single wave leaves at least one cleanly open or jumpable lane
 * and starts with a joyful opening rune line so a 6yo scores within 1 second.
 */
function generateTrailCourse(rng: SeededRng, totalLengthU: number): GeneratedCourse {
  const obstacles: TrailObstacle[] = [];
  const runes: TrailRune[] = [];
  const arches: TrailArch[] = [];
  const props: TrailProp[] = [];

  let obsId = 1;
  let runeId = 1;
  let archId = 1;

  // Welcoming opening center-lane golden runes (immediate joy on first run!)
  for (let i = 0; i < 4; i++) {
    runes.push({
      id: runeId++,
      lane: 1,
      worldZ: 280 + i * 95,
      altitude: 16,
      glyphIndex: i % 5,
      collectedByMask: 0,
    });
  }

  let cursor = 820;
  let waveIndex = 0;
  let nextArchZ = 1950;
  let lastPreferredLane: 0 | 1 | 2 = 1;

  const pushObstacle = (kind: TrailObstacleKind, lane: 0 | 1 | 2, worldZ: number): void => {
    const isTall = kind === 'boulder' || kind === 'cart';
    obstacles.push({
      id: obsId++,
      kind,
      lane,
      worldZ,
      halfDepth: kind === 'cart' ? 28 : kind === 'boulder' ? 26 : 24,
      clearAltitude: isTall ? 999 : 28,
      hitByMask: 0,
    });
  };

  while (cursor < totalLengthU) {
    // Periodic sculpted Dragon Rune Arch with a glowing boost lane
    if (cursor >= nextArchZ) {
      const boostLane = clampLane(rng.int(0, 2));
      arches.push({
        id: archId++,
        worldZ: cursor,
        boostLane,
        triggeredByMask: 0,
      });
      // Rewarding rune streak straight through the glowing boost lane
      for (let i = 0; i < 4; i++) {
        runes.push({
          id: runeId++,
          lane: boostLane,
          worldZ: cursor + 85 + i * 85,
          altitude: 16,
          glyphIndex: (runeId + i) % 5,
          collectedByMask: 0,
        });
      }
      lastPreferredLane = boostLane;
      nextArchZ = cursor + rng.range(1650, 2150);
      cursor += 540;
      waveIndex += 1;
      continue;
    }

    // Gentle onboarding on first two waves: cozy sheep hop -> easy single boulder weave
    let pattern: number;
    if (waveIndex === 0) {
      pattern = 0;
    } else if (waveIndex === 1) {
      pattern = 1;
    } else {
      pattern = rng.int(0, 6);
    }
    waveIndex += 1;

    if (pattern === 0) {
      // Pattern A: Cozy napping sheep in one lane with a glowing 3-rune jump arc overhead!
      const lane = waveIndex === 1 ? 1 : clampLane(rng.int(0, 2));
      pushObstacle('sheep', lane, cursor);
      runes.push(
        { id: runeId++, lane, worldZ: cursor - 70, altitude: 44, glyphIndex: 0, collectedByMask: 0 },
        { id: runeId++, lane, worldZ: cursor, altitude: 68, glyphIndex: 1, collectedByMask: 0 },
        { id: runeId++, lane, worldZ: cursor + 70, altitude: 44, glyphIndex: 2, collectedByMask: 0 },
      );
      lastPreferredLane = lane;
      cursor += rng.range(360, 420);
    } else if (pattern === 1) {
      // Pattern B: Single tall boulder/cart blocker + inviting 3-rune weave line in an adjacent open lane
      const blockLane = waveIndex === 2 ? 1 : clampLane(rng.int(0, 2));
      const kind: TrailObstacleKind = rng.chance(0.55) ? 'boulder' : 'cart';
      pushObstacle(kind, blockLane, cursor);
      const openLane: 0 | 1 | 2 =
        blockLane === 1 ? (rng.chance(0.5) ? 0 : 2) : 1;
      for (let i = 0; i < 3; i++) {
        runes.push({
          id: runeId++,
          lane: openLane,
          worldZ: cursor - 65 + i * 75,
          altitude: 16,
          glyphIndex: (i + 1) % 5,
          collectedByMask: 0,
        });
      }
      lastPreferredLane = openLane;
      cursor += rng.range(360, 420);
    } else if (pattern === 2) {
      // Pattern C: Two tall blockers leaving one clear corridor filled with glowing runes
      const openLane = clampLane(rng.int(0, 2));
      for (let lane = 0; lane < 3; lane++) {
        if (lane !== openLane) {
          pushObstacle(rng.chance(0.5) ? 'boulder' : 'cart', lane as 0 | 1 | 2, cursor);
        }
      }
      for (let i = 0; i < 3; i++) {
        runes.push({
          id: runeId++,
          lane: openLane,
          worldZ: cursor - 55 + i * 72,
          altitude: 16,
          glyphIndex: (i + 2) % 5,
          collectedByMask: 0,
        });
      }
      lastPreferredLane = openLane;
      cursor += rng.range(390, 450);
    } else if (pattern === 3) {
      // Pattern D: Low wooden hurdle spanning 2 lanes (jump over for sky runes OR dodge into open lane!)
      const openLane = clampLane(rng.int(0, 2));
      const jumpBonusLane: 0 | 1 | 2 = openLane === 1 ? (rng.chance(0.5) ? 0 : 2) : 1;
      for (let lane = 0; lane < 3; lane++) {
        if (lane !== openLane) {
          pushObstacle('fence', lane as 0 | 1 | 2, cursor);
        }
      }
      // Reward jumping over the fence with a golden 3-rune arc
      runes.push(
        { id: runeId++, lane: jumpBonusLane, worldZ: cursor - 65, altitude: 46, glyphIndex: 3, collectedByMask: 0 },
        { id: runeId++, lane: jumpBonusLane, worldZ: cursor, altitude: 72, glyphIndex: 4, collectedByMask: 0 },
        { id: runeId++, lane: jumpBonusLane, worldZ: cursor + 65, altitude: 46, glyphIndex: 0, collectedByMask: 0 },
      );
      lastPreferredLane = jumpBonusLane;
      cursor += rng.range(380, 440);
    } else if (pattern === 4) {
      // Pattern E: Diagonal 3-lane slalom rune ribbon (pure flow joy!)
      const startLeft = lastPreferredLane <= 1 && rng.chance(0.55);
      const seq: readonly (0 | 1 | 2)[] = startLeft ? [0, 1, 2] : [2, 1, 0];
      for (let i = 0; i < 3; i++) {
        const lane = seq[i]!;
        runes.push({
          id: runeId++,
          lane,
          worldZ: cursor + i * 115,
          altitude: 16,
          glyphIndex: i % 5,
          collectedByMask: 0,
        });
      }
      // Place a gentle tall blocker out of the diagonal path
      pushObstacle('boulder', seq[2]!, cursor);
      lastPreferredLane = seq[2]!;
      cursor += rng.range(430, 490);
    } else if (pattern === 5) {
      // Pattern F: Mixed tall blocker + low sheep hurdle + open lane (choice: jump OR weave!)
      const lanes: (0 | 1 | 2)[] = [0, 1, 2];
      rng.shuffle(lanes);
      const tallLane = lanes[0]!;
      const sheepLane = lanes[1]!;
      const freeLane = lanes[2]!;
      pushObstacle(rng.chance(0.5) ? 'cart' : 'boulder', tallLane, cursor);
      pushObstacle('sheep', sheepLane, cursor + 35);
      // Higher reward for jumping the sheep, steady reward in open lane (pushed in monotonic worldZ order)
      runes.push(
        { id: runeId++, lane: freeLane, worldZ: cursor + 20, altitude: 16, glyphIndex: 4, collectedByMask: 0 },
        { id: runeId++, lane: sheepLane, worldZ: cursor + 35, altitude: 66, glyphIndex: 2, collectedByMask: 0 },
        { id: runeId++, lane: sheepLane, worldZ: cursor + 100, altitude: 42, glyphIndex: 3, collectedByMask: 0 },
      );
      lastPreferredLane = freeLane;
      cursor += rng.range(400, 460);
    } else {
      // Pattern G: Double staggered fence + boulder rhythm combo
      const firstBlock = clampLane(rng.int(0, 2));
      const hopLane: 0 | 1 | 2 = firstBlock === 1 ? (rng.chance(0.5) ? 0 : 2) : 1;
      pushObstacle('cart', firstBlock, cursor);
      pushObstacle('fence', hopLane, cursor + 175);
      runes.push(
        { id: runeId++, lane: hopLane, worldZ: cursor, altitude: 16, glyphIndex: 1, collectedByMask: 0 },
        { id: runeId++, lane: hopLane, worldZ: cursor + 175, altitude: 68, glyphIndex: 2, collectedByMask: 0 },
        { id: runeId++, lane: hopLane, worldZ: cursor + 245, altitude: 42, glyphIndex: 3, collectedByMask: 0 },
      );
      lastPreferredLane = hopLane;
      cursor += rng.range(470, 530);
    }
  }

  // Deterministic coastal cliffside scenery props (pines, wildflowers, mossy rocks, rune mileposts)
  let propZ = 140;
  const propKinds: readonly TrailProp['kind'][] = ['pine', 'flowers', 'rock', 'post'];
  while (propZ < totalLengthU + 1400) {
    for (const side of [-1, 1] as const) {
      const kind = propKinds[rng.int(0, propKinds.length - 1)]!;
      props.push({
        worldZ: propZ + rng.range(-35, 35),
        side,
        offset: kind === 'post' ? rng.range(1.18, 1.26) : rng.range(1.28, 2.05),
        kind,
        scale: rng.range(0.84, 1.22),
      });
    }
    propZ += rng.range(190, 270);
  }

  obstacles.sort((a, b) => a.worldZ - b.worldZ || a.id - b.id);
  runes.sort((a, b) => a.worldZ - b.worldZ || a.id - b.id);
  arches.sort((a, b) => a.worldZ - b.worldZ || a.id - b.id);

  return { obstacles, runes, arches, props };
}

function spawnTrailDust(
  particles: TrailParticle[],
  lanePos: number,
  worldZ: number,
  altitude: number,
  color: string,
  count: number,
  rng: SeededRng,
): void {
  for (let i = 0; i < count; i++) {
    if (particles.length >= 96) {
      particles.shift();
    }
    particles.push({
      lanePos: lanePos + rng.range(-0.12, 0.12),
      worldZ: worldZ + rng.range(-10, 10),
      altitude: Math.max(0, altitude + rng.range(0, 10)),
      vLane: rng.range(-0.75, 0.75),
      vZ: rng.range(-70, 30),
      vAlt: rng.range(35, 110),
      life: 0,
      maxLife: rng.range(0.24, 0.44),
      size: rng.range(4.5, 8.5),
      color,
    });
  }
}

export const runeRunGame = defineMiniGame<RuneRunState>({
  id: 'rune-run',
  titleKey: 'game_rune_run_name',
  descKey: 'game_rune_run_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 1,
  seatCount: (_humanCount, mode) => (mode === 'quick' ? 1 : 4),
  inputMode: 'swipe-lanes',
  defaultDurationSec: RUNE_DURATION_SEC,
  implemented: true,
  accentColor: '#2E9E6B',
  scoreUnit: 'points',
  soloHighScore: true,
  scoreBalanceVersion: 1,
  controlHint: {
    gesture: 'swipe-lanes',
    hintKey: 'hintSwipeLanes',
  },

  createInitialState(config: RoundConfig, rng: SeededRng): RuneRunState {
    const durationSec = config.durationSec || RUNE_DURATION_SEC;
    const isSolo = config.seats.length === 1;
    const totalLengthU = Math.ceil(durationSec * 660 + 2600);
    const course = generateTrailCourse(rng, totalLengthU);

    const runners: RunnerSeatState[] = config.seats.map((seat) => ({
      seatIndex: seat.seatIndex,
      isBot: seat.isBot,
      targetLane: 1,
      lanePos: 1,
      laneLean: 0,
      worldZ: 0,
      speed: RUNE_BASE_SPEED,
      altitude: 0,
      vy: 0,
      grounded: true,
      coyoteTimer: 0,
      jumpBufferTimer: 0,
      stumbleTimer: 0,
      invulnTimer: 0,
      boostTimer: 0,
      score: 0,
      streak: 0,
      bestStreak: 0,
      runesCollected: 0,
      bumps: 0,
      stridePhase: seat.seatIndex * 1.3,
      botLaneCooldown: 0,
    }));

    return {
      seats: config.seats,
      runners,
      obstacles: course.obstacles,
      runes: course.runes,
      arches: course.arches,
      props: course.props,
      particles: [],
      durationSec,
      isSolo,
      elapsedSec: 0,
      frenzyTriggered: false,
      lastCountdownSec: -1,
      finished: false,
    };
  },

  step(
    state: RuneRunState,
    dt: number,
    inputs: readonly SeatInput[],
    rng: SeededRng,
  ): StepResult<RuneRunState> {
    if (state.finished) {
      return { state, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    state.elapsedSec += dt;
    const timeLeft = Math.max(0, state.durationSec - state.elapsedSec);
    const frenzy = timeLeft <= RUNE_FRENZY_SEC && timeLeft > 0;

    if (frenzy && !state.frenzyTriggered) {
      state.frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
    }

    const countdownSec = Math.ceil(timeLeft);
    if (countdownSec <= 5 && countdownSec >= 1 && countdownSec !== state.lastCountdownSec) {
      state.lastCountdownSec = countdownSec;
      events.push({ type: 'countdown', secondsLeft: countdownSec });
    }

    // Track leader distance for gentle invisible catch-up in 4-seat Cup mode
    let maxWorldZ = 0;
    for (const r of state.runners) {
      if (r.worldZ > maxWorldZ) maxWorldZ = r.worldZ;
    }

    const progressRatio = clamp(state.elapsedSec / Math.max(1, state.durationSec), 0, 1);
    const progressiveBonus = RUNE_PROGRESSIVE_SPEED_MAX * Math.pow(progressRatio, 1.05);

    for (let i = 0; i < state.runners.length; i++) {
      const r = state.runners[i]!;
      const inp = inputs[i] ?? createIdleSeatInput(i);
      const isPrimarySeat = i === 0;
      const seatBit = 1 << i;

      if (r.stumbleTimer > 0) r.stumbleTimer = Math.max(0, r.stumbleTimer - dt);
      if (r.invulnTimer > 0) r.invulnTimer = Math.max(0, r.invulnTimer - dt);
      if (r.boostTimer > 0) r.boostTimer = Math.max(0, r.boostTimer - dt);
      if (r.botLaneCooldown > 0) r.botLaneCooldown = Math.max(0, r.botLaneCooldown - dt);

      // 1. Discrete lane switch (-1 left, +1 right)
      const delta = inp.laneDelta ?? 0;
      if (delta !== 0) {
        const nextLane = clampLane(r.targetLane + delta);
        if (nextLane !== r.targetLane) {
          r.targetLane = nextLane;
          r.laneLean = delta;
          if (r.isBot) {
            r.botLaneCooldown = 0.22;
          }
          if (isPrimarySeat) {
            events.push({ type: 'whoosh', pitch: delta < 0 ? 1.08 : 1.18 });
            spawnTrailDust(state.particles, r.lanePos, r.worldZ, r.altitude, '#F4E6C8', 5, rng);
          }
        }
      }

      // Smooth exponential glide toward target lane
      const prevLanePos = r.lanePos;
      const laneLerp = 1 - Math.exp(-18 * dt);
      r.lanePos += (r.targetLane - r.lanePos) * laneLerp;
      if (Math.abs(r.targetLane - r.lanePos) < 0.004) {
        r.lanePos = r.targetLane;
      }
      const laneVel = (r.lanePos - prevLanePos) / Math.max(dt, 0.001);
      r.laneLean += (clamp(laneVel * 0.14, -1, 1) - r.laneLean) * Math.min(1, dt * 16);

      // 2. Jump buffer + coyote time + crisp hop arc
      if (inp.justPressed || inp.bufferedPress) {
        r.jumpBufferTimer = RUNE_JUMP_BUFFER_SEC;
      } else if (r.jumpBufferTimer > 0) {
        r.jumpBufferTimer = Math.max(0, r.jumpBufferTimer - dt);
      }

      if (r.grounded) {
        r.coyoteTimer = RUNE_COYOTE_SEC;
      } else if (r.coyoteTimer > 0) {
        r.coyoteTimer = Math.max(0, r.coyoteTimer - dt);
      }

      if (r.jumpBufferTimer > 0 && (r.grounded || r.coyoteTimer > 0)) {
        r.vy = RUNE_JUMP_VY;
        r.grounded = false;
        r.coyoteTimer = 0;
        r.jumpBufferTimer = 0;
        if (isPrimarySeat) {
          events.push({ type: 'whoosh', pitch: 1.32 });
          spawnTrailDust(state.particles, r.lanePos, r.worldZ, 2, '#FFF7E6', 6, rng);
        }
      }

      if (!r.grounded) {
        r.vy -= RUNE_GRAVITY * dt;
        r.altitude += r.vy * dt;
        if (r.altitude > RUNE_MAX_ALTITUDE) {
          r.altitude = RUNE_MAX_ALTITUDE;
          if (r.vy > 0) r.vy = 0;
        }
        if (r.altitude <= 0) {
          r.altitude = 0;
          r.vy = 0;
          r.grounded = true;
          if (isPrimarySeat) {
            spawnTrailDust(state.particles, r.lanePos, r.worldZ, 1, '#E7D5B0', 5, rng);
          }
        }
      }

      // 3. Forward speed & progress
      const streakBonus = Math.min(RUNE_STREAK_SPEED_MAX, r.streak * RUNE_STREAK_SPEED_STEP);
      const frenzyBonus = frenzy ? RUNE_FRENZY_SPEED_BONUS : 0;
      const boostBonus = r.boostTimer > 0 ? RUNE_BOOST_SPEED_BONUS : 0;
      const stumblePenalty = r.stumbleTimer > 0 ? RUNE_STUMBLE_SPEED_PENALTY : 0;
      const behindGap = state.isSolo ? 0 : Math.max(0, maxWorldZ - r.worldZ);
      const catchupBonus = state.isSolo
        ? 0
        : clamp((behindGap / 260) * RUNE_CATCHUP_SPEED_MAX, 0, RUNE_CATCHUP_SPEED_MAX);

      const targetSpeed = Math.max(
        210,
        RUNE_BASE_SPEED +
          progressiveBonus +
          streakBonus +
          frenzyBonus +
          boostBonus +
          catchupBonus -
          stumblePenalty,
      );
      r.speed += (targetSpeed - r.speed) * Math.min(1, dt * 6.5);
      const prevZ = r.worldZ;
      r.worldZ += r.speed * dt;
      r.stridePhase += (r.speed / 58) * dt;

      // 4. Dragon Rune Arch boost lane check
      for (const arch of state.arches) {
        if ((arch.triggeredByMask & seatBit) !== 0) continue;
        if (prevZ <= arch.worldZ + 12 && r.worldZ >= arch.worldZ - 16) {
          if (Math.abs(r.lanePos - arch.boostLane) <= 0.48) {
            arch.triggeredByMask |= seatBit;
            r.boostTimer = 1.35;
            if (isPrimarySeat) {
              const proj = projectTrailPoint(r.lanePos, 0, r.altitude + 26);
              events.push({ type: 'whoosh', pitch: 1.45 });
              events.push({
                type: 'sparkle',
                x: proj.x,
                y: proj.y,
                color: '#7CE4C4',
                count: 14,
              });
              spawnTrailDust(state.particles, r.lanePos, r.worldZ, r.altitude + 22, '#F6C343', 10, rng);
            }
          }
        }
      }

      // 5. Golden Rune collection (+1 normal, +2 Fjord Frenzy)
      for (const rune of state.runes) {
        if ((rune.collectedByMask & seatBit) !== 0) continue;
        const dz = rune.worldZ - r.worldZ;
        if (dz < -40) continue;
        if (dz > 46) break;
        if (Math.abs(r.lanePos - rune.lane) <= 0.46) {
          // Ground runes (alt 16) collect cleanly while running; sky runes (42..72) require hopping and stay reachable through apex (~97)
          if (r.altitude >= rune.altitude - 30 && r.altitude <= rune.altitude + 48) {
            rune.collectedByMask |= seatBit;
            const pts = frenzy ? 2 : 1;
            r.score += pts;
            r.runesCollected += 1;
            r.streak += 1;
            if (r.streak > r.bestStreak) r.bestStreak = r.streak;

            if (isPrimarySeat) {
              const proj = projectTrailPoint(rune.lane, Math.max(0, dz), rune.altitude);
              events.push({
                type: 'score',
                seatIndex: i,
                delta: pts,
                x: proj.x,
                y: proj.y - 58,
                streak: r.streak,
              });
              events.push({
                type: 'sparkle',
                x: proj.x,
                y: proj.y,
                color: frenzy ? '#7CE4C4' : '#F6C343',
                count: frenzy ? 10 : 7,
              });
            }
          }
        }
      }

      // 6. Forgiving obstacle bumps (brief stumble, zero negative score, zero instant death)
      if (r.invulnTimer <= 0) {
        for (const obs of state.obstacles) {
          if ((obs.hitByMask & seatBit) !== 0) continue;
          const dz = obs.worldZ - r.worldZ;
          if (dz < -obs.halfDepth - 6) continue;
          if (dz > obs.halfDepth + 12) break;
          if (Math.abs(r.lanePos - obs.lane) <= 0.36 && r.altitude < obs.clearAltitude) {
            obs.hitByMask |= seatBit;
            r.stumbleTimer = 0.78;
            r.invulnTimer = 1.15;
            r.boostTimer = 0;
            r.streak = 0;
            r.bumps += 1;
            if (isPrimarySeat) {
              const proj = projectTrailPoint(obs.lane, 0, 22);
              events.push({ type: 'bonk', x: proj.x, y: proj.y, intensity: 0.7, seatIndex: r.seatIndex });
              events.push({ type: 'oops', x: proj.x, y: proj.y - 16, seatIndex: r.seatIndex });
              spawnTrailDust(
                state.particles,
                r.lanePos,
                r.worldZ,
                16,
                obs.kind === 'sheep' ? '#FFFDF8' : '#E7C58B',
                10,
                rng,
              );
            }
            break;
          }
        }
      }
    }

    // Update trail particles
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const p = state.particles[i]!;
      p.life += dt;
      if (p.life >= p.maxLife) {
        state.particles.splice(i, 1);
        continue;
      }
      p.lanePos += p.vLane * dt;
      p.worldZ += p.vZ * dt;
      p.altitude = Math.max(0, p.altitude + p.vAlt * dt);
      p.vAlt -= 320 * dt;
    }

    if (state.elapsedSec >= state.durationSec) {
      state.finished = true;
      events.push({ type: 'horn', kind: 'finish' });
    }

    return { state, events, finished: state.finished };
  },

  computeBotInput(
    state: RuneRunState,
    seatIndex: number,
    profile: BotProfile,
    rng: SeededRng,
  ): SeatInput {
    const r = state.runners[seatIndex];
    if (!r) return createIdleSeatInput(seatIndex);

    const seatBit = 1 << seatIndex;
    const lookahead =
      profile === 'expert' ? 370 : profile === 'casual' ? 215 : 145;
    const jumpMinZ = profile === 'expert' ? 48 : profile === 'casual' ? 38 : 26;
    const jumpMaxZ = profile === 'expert' ? 142 : profile === 'casual' ? 112 : 84;
    // Per-60Hz-tick reaction probability calibrated to realistic human vs expert cadence
    const dodgeChancePerTick =
      profile === 'expert' ? 0.65 : profile === 'casual' ? 0.11 : 0.042;
    const runeSeekChancePerTick =
      profile === 'expert' ? 0.28 : profile === 'casual' ? 0.045 : 0.012;

    // Score each lane 0, 1, 2 for safety + rune reward
    const laneThreat = [0, 0, 0];
    const laneJumpableThreat = [false, false, false];
    let immediateJumpHere = false;

    for (const obs of state.obstacles) {
      if ((obs.hitByMask & seatBit) !== 0) continue;
      const dz = obs.worldZ - r.worldZ;
      if (dz < -10) continue;
      if (dz > lookahead) break;
      const isJumpable = obs.clearAltitude < 200;
      const urgency = 1 - dz / lookahead;
      if (obs.lane === r.targetLane && isJumpable && dz >= jumpMinZ && dz <= jumpMaxZ) {
        if (rng.chance(profile === 'expert' ? 0.92 : profile === 'casual' ? 0.14 : 0.035)) {
          immediateJumpHere = true;
        }
      }
      const jumpableWeight = profile === 'expert' ? 0.12 : 0.55;
      laneThreat[obs.lane]! += (isJumpable ? jumpableWeight : 1.45) * (0.4 + urgency);
      if (isJumpable) {
        laneJumpableThreat[obs.lane] = true;
      }
    }

    // If a jumpable hurdle is right in front of us and we're grounded, hop!
    if (immediateJumpHere && r.grounded) {
      return {
        ...createIdleSeatInput(seatIndex),
        pressed: true,
        justPressed: true,
        bufferedPress: true,
        laneDelta: 0,
      };
    }

    // Avoid jittering lane decisions mid-glide
    const settledInLane = Math.abs(r.lanePos - r.targetLane) < 0.22;
    let laneDelta: -1 | 0 | 1 = 0;

    if (settledInLane && r.botLaneCooldown <= 0) {
      const laneReward = [0, 0, 0];
      const runeSight = profile === 'expert' ? 520 : profile === 'casual' ? 230 : 140;
      for (const rune of state.runes) {
        if ((rune.collectedByMask & seatBit) !== 0) continue;
        const dz = rune.worldZ - r.worldZ;
        if (dz < 15) continue;
        if (dz > runeSight) break;
        const skyMult = rune.altitude > 30 ? (profile === 'expert' ? 1.4 : 0.7) : 1.0;
        laneReward[rune.lane]! += skyMult / (1 + dz / 210);
      }
      for (const arch of state.arches) {
        if ((arch.triggeredByMask & seatBit) !== 0) continue;
        const dz = arch.worldZ - r.worldZ;
        if (dz >= 20 && dz <= runeSight) {
          laneReward[arch.boostLane]! += profile === 'expert' ? 2.6 : profile === 'casual' ? 0.9 : 0.2;
        }
      }

      const currentThreat = laneThreat[r.targetLane] ?? 0;
      const shouldSeekBetterLane =
        (currentThreat > 0.35 && rng.chance(dodgeChancePerTick)) ||
        (currentThreat <= 0.05 && rng.chance(runeSeekChancePerTick));

      if (shouldSeekBetterLane) {
        let bestLane = r.targetLane;
        let bestUtility = -Infinity;
        for (let lane = 0; lane < 3; lane++) {
          const threatPenalty =
            (laneThreat[lane] ?? 0) *
            (profile === 'expert' ? 12.0 : profile === 'casual' ? 7.5 : 3.2);
          const reward =
            (laneReward[lane] ?? 0) *
            (profile === 'expert' ? 2.4 : profile === 'casual' ? 0.95 : 0.3);
          const moveCost = Math.abs(lane - r.targetLane) * (profile === 'expert' ? 0.42 : 0.65);
          const util = reward - threatPenalty - moveCost;
          if (util > bestUtility) {
            bestUtility = util;
            bestLane = lane as 0 | 1 | 2;
          }
        }
        if (bestLane !== r.targetLane) {
          laneDelta = bestLane < r.targetLane ? -1 : 1;
        } else if (
          currentThreat > 0.45 &&
          laneJumpableThreat[r.targetLane] &&
          r.grounded &&
          rng.chance(dodgeChancePerTick)
        ) {
          return {
            ...createIdleSeatInput(seatIndex),
            pressed: true,
            justPressed: true,
            bufferedPress: true,
            laneDelta: 0,
          };
        }
      }
    }

    return {
      ...createIdleSeatInput(seatIndex),
      laneDelta,
    };
  },

  getHudState(state: RuneRunState): GameHudState {
    const timeLeft = Math.max(0, state.durationSec - state.elapsedSec);
    return {
      scores: state.runners.map((r) => r.score),
      timeLeftSec: timeLeft,
      totalDurationSec: state.durationSec,
      frenzy: timeLeft <= RUNE_FRENZY_SEC && timeLeft > 0,
    };
  },

  getResults(state: RuneRunState): RoundResult {
    const scores = state.runners.map((r) => r.score);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    const p1 = state.runners[0];
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: Math.min(state.durationSec, state.elapsedSec),
      stats: {
        runesCollected: p1?.runesCollected ?? 0,
        bestStreak: p1?.bestStreak ?? 0,
        bumps: p1?.bumps ?? 0,
      },
    };
  },

  render(ctx, state, view, art): void {
    renderRuneRun(ctx, state, view, art);
  },

  renderCardArt(ctx, width, height, art): void {
    renderRuneRunCardArt(ctx, width, height, art);
  },
});

export { ARENA_HEIGHT, ARENA_WIDTH };
