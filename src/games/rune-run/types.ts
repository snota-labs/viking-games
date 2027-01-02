import { ARENA_WIDTH, type SeatConfig } from '../types.ts';

export const RUNE_DURATION_SEC = 45;
export const RUNE_FRENZY_SEC = 10;

export const RUNE_LANE_COUNT = 3;
export const RUNE_BASE_SPEED = 355;
export const RUNE_PROGRESSIVE_SPEED_MAX = 135;
export const RUNE_STREAK_SPEED_STEP = 6.5;
export const RUNE_STREAK_SPEED_MAX = 65;
export const RUNE_FRENZY_SPEED_BONUS = 48;
export const RUNE_BOOST_SPEED_BONUS = 115;
export const RUNE_STUMBLE_SPEED_PENALTY = 135;
export const RUNE_CATCHUP_SPEED_MAX = 42;

export const RUNE_JUMP_VY = 560;
export const RUNE_GRAVITY = 1620;
export const RUNE_MAX_ALTITUDE = 115;
export const RUNE_JUMP_BUFFER_SEC = 0.12;
export const RUNE_COYOTE_SEC = 0.06;

export const RUNE_VISIBLE_DEPTH = 1240;
export const RUNE_HORIZON_Y = 96;
export const RUNE_PLAYER_Y = 568;
export const RUNE_ROAD_HALF_W_BOTTOM = 228;
export const RUNE_PERSPECTIVE_K = 1.56;

export type TrailObstacleKind = 'boulder' | 'cart' | 'sheep' | 'fence';

export interface TrailObstacle {
  readonly id: number;
  readonly kind: TrailObstacleKind;
  readonly lane: 0 | 1 | 2;
  readonly worldZ: number;
  readonly halfDepth: number;
  /** Minimum runner altitude to leap cleanly over this obstacle (>= 900 means tall blocker). */
  readonly clearAltitude: number;
  /** Bitmask of seats that already bumped this obstacle. */
  hitByMask: number;
}

export interface TrailRune {
  readonly id: number;
  readonly lane: 0 | 1 | 2;
  readonly worldZ: number;
  readonly altitude: number;
  readonly glyphIndex: number;
  /** Bitmask of seats that have collected this rune. */
  collectedByMask: number;
}

export interface TrailArch {
  readonly id: number;
  readonly worldZ: number;
  readonly boostLane: 0 | 1 | 2;
  /** Bitmask of seats that already triggered this arch's boost lane. */
  triggeredByMask: number;
}

export interface TrailProp {
  readonly worldZ: number;
  readonly side: -1 | 1;
  readonly offset: number;
  readonly kind: 'pine' | 'rock' | 'flowers' | 'post';
  readonly scale: number;
}

export interface RunnerSeatState {
  readonly seatIndex: number;
  readonly isBot: boolean;
  /** Discrete target lane (0 = left, 1 = center, 2 = right). */
  targetLane: 0 | 1 | 2;
  /** Smoothly interpolated visual lane position in [0, 2]. */
  lanePos: number;
  /** Horizontal lean velocity indicator for tilted running animation. */
  laneLean: number;
  worldZ: number;
  speed: number;
  altitude: number;
  vy: number;
  grounded: boolean;
  coyoteTimer: number;
  jumpBufferTimer: number;
  stumbleTimer: number;
  invulnTimer: number;
  boostTimer: number;
  score: number;
  streak: number;
  bestStreak: number;
  runesCollected: number;
  bumps: number;
  stridePhase: number;
  /** Internal cooldown so Cup bots don't oscillate rapidly between lanes. */
  botLaneCooldown: number;
}

export interface TrailParticle {
  lanePos: number;
  worldZ: number;
  altitude: number;
  vLane: number;
  vZ: number;
  vAlt: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export interface RuneRunState {
  readonly seats: readonly SeatConfig[];
  readonly runners: RunnerSeatState[];
  readonly obstacles: TrailObstacle[];
  readonly runes: TrailRune[];
  readonly arches: TrailArch[];
  readonly props: TrailProp[];
  readonly particles: TrailParticle[];
  readonly durationSec: number;
  readonly isSolo: boolean;
  elapsedSec: number;
  frenzyTriggered: boolean;
  lastCountdownSec: number;
  finished: boolean;
}

/**
 * Projects a trail coordinate `(lanePos in [0, 2], zRel in [-120, RUNE_VISIBLE_DEPTH], altitude)`
 * into canonical `1000×620` arena coordinates with foreshortened 2.5D perspective.
 */
export function projectTrailPoint(
  lanePos: number,
  zRel: number,
  altitude = 0,
): { x: number; y: number; scale: number; roadHalfW: number } {
  const pFar = 1 / (1 + RUNE_PERSPECTIVE_K);
  const depth = Math.max(-0.28, zRel / RUNE_VISIBLE_DEPTH);
  const p = 1 / (1 + depth * RUNE_PERSPECTIVE_K);
  const groundT = (p - pFar) / (1 - pFar);
  const roadHalfW = RUNE_ROAD_HALF_W_BOTTOM * p;
  const laneCentered = lanePos - 1; // -1 (left), 0 (center), +1 (right)
  const x = ARENA_WIDTH * 0.5 + laneCentered * (roadHalfW * 0.65);
  const groundY = RUNE_HORIZON_Y + (RUNE_PLAYER_Y - RUNE_HORIZON_Y) * groundT;
  const y = groundY - altitude * p * 0.92;
  return { x, y, scale: p, roadHalfW };
}
