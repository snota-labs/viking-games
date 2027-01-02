import { ARENA_HEIGHT, ARENA_WIDTH } from '../types.ts';

export const RINK_LEFT = 58;
export const RINK_RIGHT = ARENA_WIDTH - 58;
export const RINK_TOP = 44;
export const RINK_BOTTOM = ARENA_HEIGHT - 44;
export const RINK_CORNER_R = 56;

export const GOAL_HALF_H = 114;
export const GOAL_TOP = ARENA_HEIGHT / 2 - GOAL_HALF_H;
export const GOAL_BOTTOM = ARENA_HEIGHT / 2 + GOAL_HALF_H;
export const GOAL_DEPTH = 34;
export const GOAL_POST_R = 9;

export const PADDLE_R = 36;
export const PUCK_R = 22;
export const BUMPER_R = 15;

export const TARGET_SCORE = 5;
export const MAX_PADDLE_SPEED = 760;
export const MAX_PUCK_SPEED = 860;
export const MIN_HIT_SPEED = 340;
/** Multiplier on relative touch drag deltas so comfortable thumb swipes reach across the entire half without obscuring the shield. */
export const HOCKEY_RELATIVE_TOUCH_GAIN = 1.25;

export interface BumperStar {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  flash: number;
}

export interface PaddleEntity {
  readonly seatIndex: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  vx: number;
  vy: number;
  score: number;
  hits: number;
  saves: number;
  spin: number;
  hitFlash: number;
  hitCooldown: number;
}

export interface TrailSample {
  readonly x: number;
  readonly y: number;
}

export interface PuckEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  spin: number;
  lastTouchedBy: number | null;
  stuckTimer: number;
  trail: TrailSample[];
}

export interface FjordHockeyState {
  paddles: [PaddleEntity, PaddleEntity];
  puck: PuckEntity;
  bumpers: [BumperStar, BumperStar];
  kickoffTimer: number;
  kickoffSide: -1 | 0 | 1;
  goalFlashTimer: number;
  lastGoalSeat: number | null;
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  lastCountdownSec: number;
  totalGoals: number;
  finished: boolean;
}

export function clampPaddlePosition(
  seatIndex: number,
  x: number,
  y: number,
): { x: number; y: number } {
  const minX =
    seatIndex === 0 ? RINK_LEFT + PADDLE_R + 8 : ARENA_WIDTH / 2 + PADDLE_R + 8;
  const maxX =
    seatIndex === 0 ? ARENA_WIDTH / 2 - PADDLE_R - 8 : RINK_RIGHT - PADDLE_R - 8;
  const minY = RINK_TOP + PADDLE_R + 4;
  const maxY = RINK_BOTTOM - PADDLE_R - 4;

  let cx = Math.max(minX, Math.min(maxX, x));
  let cy = Math.max(minY, Math.min(maxY, y));

  // Smoothly keep paddles inside the rounded rink corners
  const innerCornerR = Math.max(6, RINK_CORNER_R - PADDLE_R - 2);
  const cornerCenters =
    seatIndex === 0
      ? [
          { x: RINK_LEFT + RINK_CORNER_R, y: RINK_TOP + RINK_CORNER_R, left: true, top: true },
          { x: RINK_LEFT + RINK_CORNER_R, y: RINK_BOTTOM - RINK_CORNER_R, left: true, top: false },
        ]
      : [
          { x: RINK_RIGHT - RINK_CORNER_R, y: RINK_TOP + RINK_CORNER_R, left: false, top: true },
          { x: RINK_RIGHT - RINK_CORNER_R, y: RINK_BOTTOM - RINK_CORNER_R, left: false, top: false },
        ];

  for (const c of cornerCenters) {
    const inCornerX = c.left ? cx < c.x : cx > c.x;
    const inCornerY = c.top ? cy < c.y : cy > c.y;
    if (inCornerX && inCornerY) {
      const dx = cx - c.x;
      const dy = cy - c.y;
      const dist = Math.hypot(dx, dy);
      if (dist > innerCornerR && dist > 1e-4) {
        cx = c.x + (dx / dist) * innerCornerR;
        cy = c.y + (dy / dist) * innerCornerR;
      }
    }
  }

  return { x: cx, y: cy };
}
