import { PALETTE } from '../../art/index.ts';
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
} from '../types.ts';
import {
  BUMPER_R,
  GOAL_BOTTOM,
  GOAL_POST_R,
  GOAL_TOP,
  HOCKEY_RELATIVE_TOUCH_GAIN,
  MAX_PADDLE_SPEED,
  MAX_PUCK_SPEED,
  MIN_HIT_SPEED,
  PADDLE_R,
  PUCK_R,
  RINK_BOTTOM,
  RINK_CORNER_R,
  RINK_LEFT,
  RINK_RIGHT,
  RINK_TOP,
  TARGET_SCORE,
  clampPaddlePosition,
  type FjordHockeyState,
  type PaddleEntity,
  type PuckEntity,
} from './model.ts';
import { renderFjordHockey, renderFjordHockeyCardArt } from './render.ts';

const FRENZY_WINDOW_SEC = 10;
const PHYSICS_SUBSTEPS = 6;
const OPENING_KICKOFF_SEC = 0.45;
const GOAL_KICKOFF_SEC = 1.05;
const MAX_TRAIL_LEN = 12;
const PADDLE_HIT_COOLDOWN_SEC = 0.085;

const GOAL_POSTS = [
  { x: RINK_LEFT, y: GOAL_TOP },
  { x: RINK_LEFT, y: GOAL_BOTTOM },
  { x: RINK_RIGHT, y: GOAL_TOP },
  { x: RINK_RIGHT, y: GOAL_BOTTOM },
] as const;

const RINK_CORNERS = [
  { cx: RINK_LEFT + RINK_CORNER_R, cy: RINK_TOP + RINK_CORNER_R, left: true, top: true },
  { cx: RINK_LEFT + RINK_CORNER_R, cy: RINK_BOTTOM - RINK_CORNER_R, left: true, top: false },
  { cx: RINK_RIGHT - RINK_CORNER_R, cy: RINK_TOP + RINK_CORNER_R, left: false, top: true },
  { cx: RINK_RIGHT - RINK_CORNER_R, cy: RINK_BOTTOM - RINK_CORNER_R, left: false, top: false },
] as const;

function createPaddle(seatIndex: number): PaddleEntity {
  const startX = seatIndex === 0 ? 200 : ARENA_WIDTH - 200;
  const startY = ARENA_HEIGHT / 2;
  return {
    seatIndex,
    x: startX,
    y: startY,
    targetX: startX,
    targetY: startY,
    vx: 0,
    vy: 0,
    score: 0,
    hits: 0,
    saves: 0,
    spin: 0,
    hitFlash: 0,
    hitCooldown: 0,
  };
}

function createInitialHockeyState(config: RoundConfig): FjordHockeyState {
  return {
    paddles: [createPaddle(0), createPaddle(1)],
    puck: {
      x: ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2,
      vx: 0,
      vy: 0,
      spin: 0,
      lastTouchedBy: null,
      stuckTimer: 0,
      trail: [],
    },
    bumpers: [
      { x: ARENA_WIDTH / 2, y: RINK_TOP + 76, r: BUMPER_R, flash: 0 },
      { x: ARENA_WIDTH / 2, y: RINK_BOTTOM - 76, r: BUMPER_R, flash: 0 },
    ],
    kickoffTimer: OPENING_KICKOFF_SEC,
    kickoffSide: 0,
    goalFlashTimer: 0,
    lastGoalSeat: null,
    elapsedSec: 0,
    durationSec: config.durationSec,
    frenzy: false,
    frenzyTriggered: false,
    lastCountdownSec: 4,
    totalGoals: 0,
    finished: false,
  };
}

function clampPuckSpeed(puck: PuckEntity, minSpeed = 0): void {
  const spd = Math.hypot(puck.vx, puck.vy);
  if (spd > MAX_PUCK_SPEED) {
    const scale = MAX_PUCK_SPEED / spd;
    puck.vx *= scale;
    puck.vy *= scale;
  } else if (minSpeed > 0 && spd < minSpeed && spd > 1e-4) {
    const scale = minSpeed / spd;
    puck.vx *= scale;
    puck.vy *= scale;
  }
}

function resolveCircleObstacle(
  puck: PuckEntity,
  ox: number,
  oy: number,
  orad: number,
  restitution: number,
): boolean {
  const dx = puck.x - ox;
  const dy = puck.y - oy;
  const dist = Math.hypot(dx, dy);
  const minDist = PUCK_R + orad;
  if (dist >= minDist || dist < 1e-5) {
    return false;
  }
  const nx = dx / dist;
  const ny = dy / dist;
  puck.x = ox + nx * minDist;
  puck.y = oy + ny * minDist;
  const vn = puck.vx * nx + puck.vy * ny;
  if (vn < 0) {
    puck.vx -= (1 + restitution) * vn * nx;
    puck.vy -= (1 + restitution) * vn * ny;
  }
  return true;
}

function puckBoardClearance(x: number, y: number): number {
  let clearance = Math.min(
    x - (RINK_LEFT + PUCK_R),
    RINK_RIGHT - PUCK_R - x,
    y - (RINK_TOP + PUCK_R),
    RINK_BOTTOM - PUCK_R - y,
  );
  const maxCornerDist = RINK_CORNER_R - PUCK_R;
  for (const c of RINK_CORNERS) {
    const inX = c.left ? x < c.cx : x > c.cx;
    const inY = c.top ? y < c.cy : y > c.cy;
    if (inX && inY) {
      clearance = Math.min(clearance, maxCornerDist - Math.hypot(x - c.cx, y - c.cy));
    }
  }
  return clearance;
}

/**
 * If a fast shield slams the puck into a board or corner so the wall pushes the puck back
 * inside the shield radius, pop the puck cleanly out along the best open escape vector
 * (parallel to the rail or toward center ice) so it never traps or jitters.
 */
function resolveWallPinchEscape(puck: PuckEntity, pad: PaddleEntity): void {
  const dx = puck.x - pad.x;
  const dy = puck.y - pad.y;
  const dist = Math.hypot(dx, dy);
  const minDist = PADDLE_R + PUCK_R;
  if (dist >= minDist - 0.25) {
    return;
  }

  const nx = dist > 1e-4 ? dx / dist : pad.seatIndex === 0 ? 1 : -1;
  const ny = dist > 1e-4 ? dy / dist : 0;
  const toCenterX = ARENA_WIDTH / 2 - pad.x;
  const toCenterY = ARENA_HEIGHT / 2 - pad.y;
  const toCenterLen = Math.hypot(toCenterX, toCenterY) || 1;
  const cx = toCenterX / toCenterLen;
  const cy = toCenterY / toCenterLen;

  const candidates: Array<{ x: number; y: number }> = [
    { x: -ny, y: nx },
    { x: ny, y: -nx },
    { x: cx, y: cy },
  ];
  for (let k = 0; k < 8; k++) {
    const ang = (k * Math.PI) / 4;
    candidates.push({ x: Math.cos(ang), y: Math.sin(ang) });
  }

  const spd = Math.hypot(puck.vx, puck.vy);
  const vxDir = spd > 1e-4 ? puck.vx / spd : cx;
  const vyDir = spd > 1e-4 ? puck.vy / spd : cy;

  let bestDir = { x: cx, y: cy };
  let bestScore = -Infinity;
  const placeR = minDist + 1.5;

  for (const cand of candidates) {
    const px = pad.x + cand.x * placeR;
    const py = pad.y + cand.y * placeR;
    const clearance = puckBoardClearance(px, py);
    const velAlign = cand.x * vxDir + cand.y * vyDir;
    const centerAlign = cand.x * cx + cand.y * cy;
    // Strongly prefer valid in-bounds placement; break ties by natural glide & open center ice
    const score =
      (clearance >= 0 ? 1000 : clearance * 40) +
      Math.min(clearance, 60) +
      velAlign * 14 +
      centerAlign * 18;
    if (score > bestScore) {
      bestScore = score;
      bestDir = cand;
    }
  }

  puck.x = pad.x + bestDir.x * placeR;
  puck.y = pad.y + bestDir.y * placeR;
  const padAlongEscape = Math.max(0, pad.vx * bestDir.x + pad.vy * bestDir.y);
  const escapeSpeed = Math.min(MAX_PUCK_SPEED, Math.max(380, spd, padAlongEscape + 180));
  puck.vx = bestDir.x * escapeSpeed;
  puck.vy = bestDir.y * escapeSpeed;
  puck.stuckTimer = 0;
}

function predictPuckYAtX(puck: PuckEntity, targetX: number): number {
  if (Math.abs(puck.vx) < 25) return puck.y;
  const time = (targetX - puck.x) / puck.vx;
  if (time <= 0 || time > 1.8) return puck.y;

  const minY = RINK_TOP + PUCK_R;
  const maxY = RINK_BOTTOM - PUCK_R;
  const span = maxY - minY;
  let py = puck.y + puck.vy * time - minY;
  // Reflect cleanly inside top/bottom ice boards (triangle wave)
  const period = span * 2;
  py = ((py % period) + period) % period;
  if (py > span) {
    py = period - py;
  }
  return minY + py;
}

function computeHockeyBotInput(
  state: FjordHockeyState,
  seatIndex: number,
  profile: BotProfile,
  rng: SeededRng,
): SeatInput {
  const base = createIdleSeatInput(seatIndex);
  if (state.finished) return base;

  const paddle = state.paddles[seatIndex];
  const rival = state.paddles[seatIndex === 0 ? 1 : 0];
  if (!paddle || !rival) return base;

  const isLeft = seatIndex === 0;
  const puck = state.puck;
  const ownGoalX = isLeft ? RINK_LEFT : RINK_RIGHT;
  const oppGoalX = isLeft ? RINK_RIGHT : RINK_LEFT;
  const dir = isLeft ? 1 : -1; // +1 attacks right, -1 attacks left
  const halfCenter = ARENA_WIDTH / 2;

  const puckOnMyHalf = isLeft ? puck.x <= halfCenter + 32 : puck.x >= halfCenter - 32;
  const puckComingAtMe = isLeft ? puck.vx < -25 : puck.vx > 25;

  // Mirror-symmetric low-frequency human-like drift (zero left/right seat bias!)
  const driftWave = Math.sin(state.elapsedSec * 1.85) * (isLeft ? 1 : -1);
  const driftMag = profile === 'expert' ? 26 : profile === 'casual' ? 60 : 78;
  // Cap per-tick relative drag velocity to match natural human hand speed per profile
  // (using relativeDrag avoids artificial speed collapse under 2-tick reaction delay).
  const botStepPx =
    profile === 'expert'
      ? puckOnMyHalf
        ? 9.4
        : 7.0
      : profile === 'casual'
        ? 4.4
        : 3.85;

  const defendX = ownGoalX + dir * (profile === 'expert' ? 92 : 106);
  let targetX: number;
  let targetY: number;

  if (state.kickoffTimer > 0) {
    targetX = ownGoalX + dir * 150;
    targetY = ARENA_HEIGHT / 2 + driftWave * (driftMag * 0.3);
  } else if (puckOnMyHalf) {
    const puckBehindPaddle = isLeft
      ? puck.x < paddle.x - 14
      : puck.x > paddle.x + 14;

    if (puckBehindPaddle && profile !== 'clumsy') {
      // Circle smoothly around the open side of the puck to clear safely
      targetX = ownGoalX + dir * 52;
      const dodgeOffset = puck.y < ARENA_HEIGHT / 2 ? 84 : -84;
      targetY = Math.max(RINK_TOP + 58, Math.min(RINK_BOTTOM - 58, puck.y + dodgeOffset));
    } else {
      // Aim through the puck toward the opponent's open goal corner
      const openCornerY =
        rival.y > ARENA_HEIGHT / 2 ? GOAL_TOP + 30 : GOAL_BOTTOM - 30;
      const openGoalY =
        profile === 'expert'
          ? openCornerY
          : profile === 'casual'
            ? ARENA_HEIGHT / 2 + driftWave * 70
            : ARENA_HEIGHT / 2 + driftWave * 110;

      const leadSec = profile === 'expert' ? 0.08 : profile === 'casual' ? 0.02 : 0;
      const px = puck.x + puck.vx * leadSec;
      const py = puck.y + puck.vy * leadSec;

      const shotDx = oppGoalX - px;
      const shotDy = openGoalY - py;
      const shotLen = Math.hypot(shotDx, shotDy) || 1;
      const sx = shotDx / shotLen;
      const sy = shotDy / shotLen;

      // Strike briskly through the puck so paddle transfers full velocity!
      const strikeReach = profile === 'expert' ? 95 : profile === 'casual' ? 58 : 48;
      targetX = px + sx * strikeReach;
      targetY = py + sy * strikeReach + driftWave * (driftMag * 0.3) + rng.range(-5, 5);
    }
  } else {
    // Puck is on opponent's half: guard goal crease with natural imperfect reaction
    targetX = defendX + dir * (profile === 'expert' ? 16 : 22);
    const predictedY =
      puckComingAtMe && profile === 'expert'
        ? predictPuckYAtX(puck, targetX)
        : ARENA_HEIGHT / 2 + (puck.y - ARENA_HEIGHT / 2) * (puckComingAtMe ? 0.65 : 0.45);
    const clampedCreaseY = Math.max(GOAL_TOP + 22, Math.min(GOAL_BOTTOM - 22, predictedY));
    targetY = clampedCreaseY + driftWave * driftMag + rng.range(-8, 8);
  }

  const clampedGoal = clampPaddlePosition(seatIndex, targetX, targetY);
  const dx = clampedGoal.x - paddle.targetX;
  const dy = clampedGoal.y - paddle.targetY;
  const dist = Math.hypot(dx, dy);
  const stepDist = Math.min(dist, botStepPx);
  const moveX = dist > 0.1 ? (dx / dist) * stepDist : 0;
  const moveY = dist > 0.1 ? (dy / dist) * stepDist : 0;

  return {
    ...base,
    pointerActive: true,
    relativeDrag: true,
    x: paddle.targetX + moveX,
    y: paddle.targetY + moveY,
    originX: paddle.x,
    originY: paddle.y,
    dx: moveX / HOCKEY_RELATIVE_TOUCH_GAIN,
    dy: moveY / HOCKEY_RELATIVE_TOUCH_GAIN,
  };
}

function movePaddleTowardTarget(
  paddle: PaddleEntity,
  input: SeatInput | undefined,
  dt: number,
): void {
  const prevX = paddle.x;
  const prevY = paddle.y;

  if (input?.relativeDrag) {
    if (input.justPressed) {
      paddle.targetX = paddle.x;
      paddle.targetY = paddle.y;
    }
    if (Math.abs(input.dx) > 1e-4 || Math.abs(input.dy) > 1e-4) {
      const nextTarget = clampPaddlePosition(
        paddle.seatIndex,
        paddle.targetX + input.dx * HOCKEY_RELATIVE_TOUCH_GAIN,
        paddle.targetY + input.dy * HOCKEY_RELATIVE_TOUCH_GAIN,
      );
      paddle.targetX = nextTarget.x;
      paddle.targetY = nextTarget.y;
    }
  } else if (input && (input.pointerActive || Math.hypot(input.dx, input.dy) > 0.1)) {
    const desired = clampPaddlePosition(paddle.seatIndex, input.x, input.y);
    paddle.targetX = desired.x;
    paddle.targetY = desired.y;
  }

  const dx = paddle.targetX - paddle.x;
  const dy = paddle.targetY - paddle.y;
  const dist = Math.hypot(dx, dy);
  if (dist > 0.2) {
    const smoothFrac = 1 - Math.exp(-26 * dt);
    const stepDist = Math.min(dist * smoothFrac, MAX_PADDLE_SPEED * dt);
    paddle.x += (dx / dist) * stepDist;
    paddle.y += (dy / dist) * stepDist;
  }

  const clamped = clampPaddlePosition(paddle.seatIndex, paddle.x, paddle.y);
  paddle.x = clamped.x;
  paddle.y = clamped.y;

  paddle.vx = dt > 1e-6 ? (paddle.x - prevX) / dt : 0;
  paddle.vy = dt > 1e-6 ? (paddle.y - prevY) / dt : 0;
  paddle.spin += Math.hypot(paddle.vx, paddle.vy) * dt * 0.004 * (paddle.seatIndex === 0 ? 1 : -1);
}

export const fjordHockeyGame = defineMiniGame<FjordHockeyState>({
  id: 'fjord-hockey',
  titleKey: 'game_fjord_hockey_name',
  descKey: 'game_fjord_hockey_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 2,
  seatCount: () => 2,
  inputMode: 'drag-halves',
  defaultDurationSec: 50,
  implemented: true,
  accentColor: '#2563EB',
  scoreUnit: 'goals',
  controlHint: {
    gesture: 'drag-paddle',
    hintKey: 'hintDragPaddle',
  },

  createInitialState(config) {
    return createInitialHockeyState(config);
  },

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const frenzy = timeLeft <= FRENZY_WINDOW_SEC;
    let frenzyTriggered = prev.frenzyTriggered;
    let lastCountdownSec = prev.lastCountdownSec;

    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
    }

    const ceilLeft = Math.ceil(timeLeft);
    if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < lastCountdownSec) {
      lastCountdownSec = ceilLeft;
      events.push({ type: 'countdown', secondsLeft: ceilLeft });
    }

    const paddles: [PaddleEntity, PaddleEntity] = [
      {
        ...prev.paddles[0],
        hitFlash: Math.max(0, prev.paddles[0].hitFlash - dt * 4),
        hitCooldown: Math.max(0, prev.paddles[0].hitCooldown - dt),
      },
      {
        ...prev.paddles[1],
        hitFlash: Math.max(0, prev.paddles[1].hitFlash - dt * 4),
        hitCooldown: Math.max(0, prev.paddles[1].hitCooldown - dt),
      },
    ];
    const puck: PuckEntity = {
      ...prev.puck,
      trail: prev.puck.trail.slice(),
    };
    const bumpers: [typeof prev.bumpers[0], typeof prev.bumpers[1]] = [
      { ...prev.bumpers[0], flash: Math.max(0, prev.bumpers[0].flash - dt * 2.8) },
      { ...prev.bumpers[1], flash: Math.max(0, prev.bumpers[1].flash - dt * 2.8) },
    ];

    const wasKickoff = prev.kickoffTimer > 0;
    let kickoffTimer = Math.max(0, prev.kickoffTimer - dt);
    let kickoffSide = prev.kickoffSide;
    if (wasKickoff && kickoffTimer <= 0 && kickoffSide === 0 && Math.hypot(puck.vx, puck.vy) < 1) {
      // Lively symmetric opening face-off glide (coin-flip side)
      puck.vx = (rng.chance(0.5) ? 1 : -1) * 145;
      puck.vy = rng.range(-115, 115);
    }
    let goalFlashTimer = Math.max(0, prev.goalFlashTimer - dt);
    let lastGoalSeat = prev.lastGoalSeat;
    let totalGoals = prev.totalGoals;
    let hitTarget = false;

    // Move paddles smoothly every step (even during kickoff pause so hands feel responsive)
    const startPos: [ { x: number; y: number }, { x: number; y: number } ] = [
      { x: paddles[0].x, y: paddles[0].y },
      { x: paddles[1].x, y: paddles[1].y },
    ];
    movePaddleTowardTarget(paddles[0], inputs[0], dt);
    movePaddleTowardTarget(paddles[1], inputs[1], dt);

    const endPos: [ { x: number; y: number }, { x: number; y: number } ] = [
      { x: paddles[0].x, y: paddles[0].y },
      { x: paddles[1].x, y: paddles[1].y },
    ];

    if (kickoffTimer <= 0) {
      const subDt = dt / PHYSICS_SUBSTEPS;
      const tickFirstIdx = rng.chance(0.5) ? 0 : 1;
      let hitEmittedThisTick = false;
      let scoredSeat: number | null = null;

      for (let sub = 0; sub < PHYSICS_SUBSTEPS; sub++) {
        const frac = (sub + 1) / PHYSICS_SUBSTEPS;
        for (let i = 0; i < 2; i++) {
          const p = paddles[i]!;
          const sp = startPos[i]!;
          const ep = endPos[i]!;
          p.x = sp.x + (ep.x - sp.x) * frac;
          p.y = sp.y + (ep.y - sp.y) * frac;
        }

        // Advance puck with light ice glide friction above comfortable pace
        const speedBefore = Math.hypot(puck.vx, puck.vy);
        if (speedBefore > 210) {
          const drag = Math.pow(0.84, subDt);
          puck.vx *= drag;
          puck.vy *= drag;
        }
        puck.x += puck.vx * subDt;
        puck.y += puck.vy * subDt;
        puck.spin += speedBefore * subDt * 0.012;

        // Paddle-puck elastic strikes (symmetric alternating check order prevents any pinch bias)
        const firstIdx = (tickFirstIdx + sub) & 1;
        const order: [number, number] = firstIdx === 0 ? [0, 1] : [1, 0];
        for (const i of order) {
          const pad = paddles[i]!;
          const dx = puck.x - pad.x;
          const dy = puck.y - pad.y;
          const dist = Math.hypot(dx, dy);
          const minDist = PADDLE_R + PUCK_R;

          if (dist < minDist) {
            const nx = dist > 1e-4 ? dx / dist : i === 0 ? 1 : -1;
            const ny = dist > 1e-4 ? dy / dist : 0;
            const tx = -ny;
            const ty = nx;

            puck.x = pad.x + nx * (minDist + 1.0);
            puck.y = pad.y + ny * (minDist + 1.0);

            const prevRvx = puck.vx - pad.vx;
            const padVn = pad.vx * nx + pad.vy * ny;
            const padVt = pad.vx * tx + pad.vy * ty;
            const puckVn = puck.vx * nx + puck.vy * ny;
            const puckVt = puck.vx * tx + puck.vy * ty;
            const relNorm = puckVn - padVn;

            // Launch puck cleanly along the natural reflection + shield strike vector,
            // scaling proportionally to MAX_PUCK_SPEED while guaranteeing normal separation
            // strictly faster than the advancing shield so rapid swipes never trap or jitter it.
            const restitution = 0.94;
            const minSeparatingVn = Math.min(MAX_PUCK_SPEED, Math.max(0, padVn) + 100);
            let rawVn =
              relNorm < 0
                ? puckVn - (1 + restitution) * relNorm + padVn * 0.72 + 130
                : Math.max(puckVn + padVn * 0.72 + 130, minSeparatingVn);
            if (rawVn < minSeparatingVn) {
              rawVn = minSeparatingVn;
            }
            const rawVt = puckVt + padVt * 0.72;

            let outVn = rawVn;
            let outVt = rawVt;
            const rawSpd = Math.hypot(rawVn, rawVt);
            if (rawSpd > MAX_PUCK_SPEED) {
              const scale = MAX_PUCK_SPEED / rawSpd;
              outVn = rawVn * scale;
              outVt = rawVt * scale;
              if (outVn < minSeparatingVn) {
                outVn = minSeparatingVn;
                const remVt = Math.sqrt(
                  Math.max(0, MAX_PUCK_SPEED * MAX_PUCK_SPEED - outVn * outVn),
                );
                outVt = Math.sign(rawVt) * Math.min(Math.abs(rawVt), remVt);
              }
            }

            puck.vx = nx * outVn + tx * outVt;
            puck.vy = ny * outVn + ty * outVt;
            clampPuckSpeed(puck, MIN_HIT_SPEED);

            puck.lastTouchedBy = i;
            puck.stuckTimer = 0;

            if (pad.hitCooldown <= 0) {
              // Detect a save when deflecting a fast shot headed toward own goal
              const wasHeadingToOwnGoal = i === 0 ? prevRvx < -220 : prevRvx > 220;
              if (wasHeadingToOwnGoal) {
                pad.saves += 1;
              }
              pad.hits += 1;
              pad.hitFlash = 1;
              pad.hitCooldown = PADDLE_HIT_COOLDOWN_SEC;

              if (!hitEmittedThisTick) {
                hitEmittedThisTick = true;
                const hitSpd = Math.hypot(puck.vx, puck.vy);
                const intensity = Math.min(1.2, Math.max(0.35, hitSpd / MAX_PUCK_SPEED));
                events.push({
                  type: 'hit',
                  x: pad.x + nx * PADDLE_R,
                  y: pad.y + ny * PADDLE_R,
                  intensity,
                  color: PALETTE.glacierLight,
                  hitstopSec: hitSpd >= 660 ? 0.014 : 0,
                  seatIndex: pad.seatIndex,
                });
                events.push({
                  type: 'snow',
                  x: puck.x,
                  y: puck.y,
                  count: 6,
                });
              }
            }
          }
        }

        // Center-ice rune bumper stars
        for (const bumper of bumpers) {
          if (resolveCircleObstacle(puck, bumper.x, bumper.y, bumper.r, 1.06)) {
            clampPuckSpeed(puck, 260);
            bumper.flash = 1;
            puck.stuckTimer = 0;
            events.push({ type: 'sparkle', x: bumper.x, y: bumper.y, count: 8, color: PALETTE.gold });
            events.push({ type: 'bonk', x: bumper.x, y: bumper.y, intensity: 0.45 });
          }
        }

        // Goal post bounces
        for (const post of GOAL_POSTS) {
          if (resolveCircleObstacle(puck, post.x, post.y, GOAL_POST_R, 0.94)) {
            clampPuckSpeed(puck, 190);
            events.push({ type: 'bonk', x: post.x, y: post.y, intensity: 0.5 });
          }
        }

        // Rounded corner bounces
        const maxCornerDist = RINK_CORNER_R - PUCK_R;
        for (const c of RINK_CORNERS) {
          const inX = c.left ? puck.x < c.cx : puck.x > c.cx;
          const inY = c.top ? puck.y < c.cy : puck.y > c.cy;
          if (inX && inY) {
            const dx = puck.x - c.cx;
            const dy = puck.y - c.cy;
            const dist = Math.hypot(dx, dy);
            if (dist > maxCornerDist && dist > 1e-4) {
              const nx = -dx / dist; // inward normal
              const ny = -dy / dist;
              puck.x = c.cx - nx * maxCornerDist;
              puck.y = c.cy - ny * maxCornerDist;
              const vn = puck.vx * nx + puck.vy * ny;
              if (vn < 0) {
                puck.vx -= 1.92 * vn * nx;
                puck.vy -= 1.92 * vn * ny;
              }
            }
          }
        }

        // Top & bottom ice boards
        if (puck.y < RINK_TOP + PUCK_R) {
          puck.y = RINK_TOP + PUCK_R;
          puck.vy = Math.abs(puck.vy) * 0.94;
        } else if (puck.y > RINK_BOTTOM - PUCK_R) {
          puck.y = RINK_BOTTOM - PUCK_R;
          puck.vy = -Math.abs(puck.vy) * 0.94;
        }

        // Left & right boards outside goal opening
        const inGoalMouth = puck.y > GOAL_TOP + PUCK_R * 0.35 && puck.y < GOAL_BOTTOM - PUCK_R * 0.35;
        if (!inGoalMouth) {
          if (puck.x < RINK_LEFT + PUCK_R) {
            puck.x = RINK_LEFT + PUCK_R;
            puck.vx = Math.abs(puck.vx) * 0.94;
          } else if (puck.x > RINK_RIGHT - PUCK_R) {
            puck.x = RINK_RIGHT - PUCK_R;
            puck.vx = -Math.abs(puck.vx) * 0.94;
          }
        } else {
          // Goal scored!
          if (puck.x < RINK_LEFT - PUCK_R * 0.45) {
            scoredSeat = 1;
            break;
          }
          if (puck.x > RINK_RIGHT + PUCK_R * 0.45) {
            scoredSeat = 0;
            break;
          }
        }

        // Pop puck cleanly out if a fast shield pinched it against a board or corner
        for (const i of order) {
          resolveWallPinchEscape(puck, paddles[i]!);
        }
      }

      // Restore exact end-of-tick paddle positions
      paddles[0].x = endPos[0].x;
      paddles[0].y = endPos[0].y;
      paddles[1].x = endPos[1].x;
      paddles[1].y = endPos[1].y;

      if (scoredSeat !== null) {
        const goalPts = frenzy ? 2 : 1;
        const scorer = paddles[scoredSeat]!;
        scorer.score += goalPts;
        totalGoals += 1;
        lastGoalSeat = scoredSeat;
        goalFlashTimer = 0.95;

        const goalX = scoredSeat === 0 ? RINK_RIGHT - 28 : RINK_LEFT + 28;
        events.push({ type: 'horn', kind: 'goal' });
        events.push({
          type: 'score',
          seatIndex: scoredSeat,
          delta: goalPts,
          x: goalX,
          y: ARENA_HEIGHT / 2 - 24,
          streak: scorer.score,
          silentAudio: true,
        });
        events.push({
          type: 'sparkle',
          x: goalX,
          y: ARENA_HEIGHT / 2,
          count: 16,
          color: PALETTE.gold,
        });

        if (scorer.score >= TARGET_SCORE) {
          hitTarget = true;
        } else {
          // Serve kickoff toward the player who conceded for fair comeback rhythm
          kickoffSide = scoredSeat === 0 ? 1 : -1;
          kickoffTimer = GOAL_KICKOFF_SEC;
          puck.x = ARENA_WIDTH / 2 + kickoffSide * 78;
          puck.y = ARENA_HEIGHT / 2;
          puck.vx = 0;
          puck.vy = 0;
          puck.stuckTimer = 0;
          puck.trail = [];
        }
      } else {
        // Anti-stuck puck nudge if puck stalls near a corner or dead center
        const curSpd = Math.hypot(puck.vx, puck.vy);
        const nearCorner =
          (puck.x < RINK_LEFT + 95 || puck.x > RINK_RIGHT - 95) &&
          (puck.y < RINK_TOP + 95 || puck.y > RINK_BOTTOM - 95);

        if (curSpd < 95 || (nearCorner && curSpd < 165)) {
          puck.stuckTimer += dt;
          if (puck.stuckTimer >= 1.05) {
            puck.stuckTimer = 0;
            const toCenterX = ARENA_WIDTH / 2 - puck.x;
            const toCenterY = ARENA_HEIGHT / 2 - puck.y;
            const len = Math.hypot(toCenterX, toCenterY);
            if (len > 20) {
              puck.vx = (toCenterX / len) * 260 + rng.range(-45, 45);
              puck.vy = (toCenterY / len) * 260 + rng.range(-45, 45);
            } else {
              // Stalled at center ice: gentle serve toward random side
              const dir = rng.chance(0.5) ? 1 : -1;
              puck.vx = dir * 240;
              puck.vy = rng.range(-120, 120);
            }
            events.push({ type: 'whoosh', pitch: 1.1 });
            events.push({ type: 'sparkle', x: puck.x, y: puck.y, count: 6, color: PALETTE.glacierLight });
          }
        } else {
          puck.stuckTimer = Math.max(0, puck.stuckTimer - dt * 2);
        }

        // Record smooth icy trail
        puck.trail.push({ x: puck.x, y: puck.y });
        if (puck.trail.length > MAX_TRAIL_LEN) {
          puck.trail.shift();
        }
      }
    }

    const finished = hitTarget || elapsedSec >= prev.durationSec;
    if (finished) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        paddles,
        puck,
        bumpers,
        kickoffTimer,
        kickoffSide,
        goalFlashTimer,
        lastGoalSeat,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        frenzy,
        frenzyTriggered,
        lastCountdownSec,
        totalGoals,
        finished,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile, rng) {
    return computeHockeyBotInput(state, seatIndex, profile, rng);
  },

  getHudState(state): GameHudState {
    return {
      scores: [state.paddles[0].score, state.paddles[1].score],
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
      targetScore: TARGET_SCORE,
    };
  },

  getResults(state): RoundResult {
    const scores = [state.paddles[0].score, state.paddles[1].score];
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        totalGoals: state.totalGoals,
        totalHits: state.paddles[0].hits + state.paddles[1].hits,
        totalSaves: state.paddles[0].saves + state.paddles[1].saves,
      },
    };
  },

  render(ctx, state, view, art) {
    renderFjordHockey(ctx, state, view, art);
  },

  renderCardArt(ctx, w, h, art) {
    renderFjordHockeyCardArt(ctx, w, h, art);
  },
});
