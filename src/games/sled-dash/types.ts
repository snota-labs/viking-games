import type { SeatConfig } from '../types.ts';

export const SLED_DURATION_SEC = 45;
export const SLED_FRENZY_SEC = 10;

export const SLED_BASE_SCREEN_X = 272;
export const SLED_MIN_SCREEN_X = 242;
export const SLED_MAX_SCREEN_X = 312;
export const SLED_SOLO_SCREEN_X = 312;

/** Downhill slope angle in radians (sloping upper-left -> lower-right). */
export const SLED_PARTY_SLOPE_RAD = 0.165;
export const SLED_SOLO_SLOPE_RAD = 0.205;

/** Solo heroic camera zoom centered near the downhill track middle. */
export const SLED_SOLO_ZOOM = 1.24;
export const SLED_SOLO_ANCHOR_X = 495;
export const SLED_SOLO_ANCHOR_Y = 355;

/** Center-screen (x = 500) Y baselines for the 4 party alpine tracks (top -> bottom). */
export const SLED_TRACK_Y: readonly [number, number, number, number] = [
  186,
  294,
  402,
  510,
];
export const SLED_SOLO_TRACK_Y = 364;

export const SLED_CRUISE_SPEED = 330;
export const SLED_SOLO_PROGRESSIVE_SPEED_MAX = 105;
export const SLED_FRENZY_SPEED_BONUS = 36;
export const SLED_STREAK_SPEED_STEP = 10;
export const SLED_STREAK_SPEED_MAX = 50;
export const SLED_RAMP_BOOST_SPEED = 74;
export const SLED_STUMBLE_PENALTY_SPEED = 128;
export const SLED_CATCHUP_SPEED_MAX = 24;

export const SLED_JUMP_VY = 395;
export const SLED_RAMP_AUTO_VY = 315;
export const SLED_RAMP_TRICK_VY = 368;
export const SLED_GRAVITY_HOLD = 1100;
export const SLED_GRAVITY_RELEASE = 2350;
export const SLED_GRAVITY_FALL = 1580;
export const SLED_MAX_ALTITUDE = 90;

export const SLED_JUMP_BUFFER_SEC = 0.14;
export const SLED_COYOTE_SEC = 0.1;

export type CourseObstacleKind = 'sheep' | 'snowdrift' | 'ramp' | 'pine' | 'crevasse';

export interface CourseObstacle {
  readonly id: number;
  readonly kind: CourseObstacleKind;
  /** World distance along the alpine slope in pixels. */
  readonly worldX: number;
  /** Half-width of collision footprint. */
  readonly halfWidth: number;
  /** Vertical clearance needed to hop over cleanly (or ramp lip height). */
  readonly height: number;
}

export interface CourseBerry {
  readonly id: number;
  readonly worldX: number;
  /** Altitude above the tilted snow track baseline in pixels. */
  readonly altitude: number;
  readonly radius: number;
}

export interface SledSnowPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  age: number;
  maxAge: number;
  color: string;
}

export interface SledRacerState {
  readonly seatIndex: number;
  /** Visual track row index (0 = top track, 3 = bottom track). */
  readonly trackRow: number;
  /** Forward distance travelled down the alpine course. */
  distance: number;
  /** Current forward speed in px/s. */
  speed: number;
  /** Altitude above the snow baseline (0 = grounded). */
  z: number;
  /** Vertical velocity in px/s (positive = upward). */
  vz: number;
  /** Remaining jump input buffer window (seconds). */
  jumpBufferTimer: number;
  /** Remaining coyote grace window after leaving ground/ramp (seconds). */
  coyoteTimer: number;
  /** True while player is holding button through the current jump ascent. */
  holdingJump: boolean;
  /** Latched trick-jump intent while climbing an unresolved wooden ramp. */
  rampTrickArmed: boolean;
  /** World distance where the racer last initiated a flat-snow jump. */
  lastJumpDist: number;
  /** Short cooldown preventing duplicate jump/ramp whoosh audio on the same launch. */
  whooshCooldown: number;
  /** Brief stumble slowdown timer after bumping a hazard. */
  stumbleTimer: number;
  /** Post-bump immunity so a single bump never triggers twice. */
  graceTimer: number;
  /** Remaining speed boost timer after a ramp launch. */
  rampBoostTimer: number;
  /** Active trick-flip animation timer (>0 spins sled 360 degrees). */
  flipTimer: number;
  /** Squash/stretch animation feedback on jump & landing. */
  squashTimer: number;
  squashKind: 'jump' | 'land' | 'none';
  /** Cheerful celebration timer after trick flips or berry chains. */
  cheerTimer: number;
  /** Consecutive clean obstacle hops / ramp launches without stumbling. */
  streak: number;
  score: number;
  /** Lookup of obstacle IDs already resolved by this racer. */
  resolvedObstacles: Set<number>;
  /** Lookup of berry IDs already collected by this racer. */
  collectedBerries: Set<number>;
  /** Bot planning state: once-per-obstacle decision + active jump hold target. */
  botDecidedObstacleId: number;
  botWillJump: boolean;
  botPlannedLeadSec: number;
  botHoldTargetSec: number;
  botHoldElapsedSec: number;
  botHolding: boolean;
  /** Snow-trail emission cadence accumulator. */
  trailTimer: number;
  /** Visual screen X offset smoothed relative to pack average. */
  visualX: number;
}

export interface SledDashState {
  readonly seats: readonly SeatConfig[];
  readonly humanCount: number;
  /** True in 1P Quick Play heroic single-track solo downhill mode. */
  readonly isSolo: boolean;
  readonly durationSec: number;
  timeLeftSec: number;
  elapsedSec: number;
  frenzy: boolean;
  frenzyAnnounced: boolean;
  countdownLastAnnounced: number;
  finishAnnounced: boolean;
  readonly racers: SledRacerState[];
  readonly obstacles: readonly CourseObstacle[];
  readonly berries: readonly CourseBerry[];
  readonly puffs: SledSnowPuff[];
}

export function getSlopeAngle(isSolo: boolean): number {
  return isSolo ? SLED_SOLO_SLOPE_RAD : SLED_PARTY_SLOPE_RAD;
}

export function getSlopeTan(isSolo: boolean): number {
  return Math.tan(getSlopeAngle(isSolo));
}

/**
 * Computes the tilted snow surface Y at horizontal coordinate `sx` for a given track row.
 */
export function getTrackSurfaceY(trackRow: number, sx: number, isSolo: boolean): number {
  const baseY = isSolo ? SLED_SOLO_TRACK_Y : (SLED_TRACK_Y[trackRow] ?? 286);
  return baseY + (sx - 500) * getSlopeTan(isSolo);
}

/**
 * Projects a point along a tilted alpine track `(sx, altitude)` into local pre-zoom coordinates.
 * Altitude rises vertically above the snow surface so jump arcs read cleanly against gravity.
 */
export function projectTrackPoint(
  trackRow: number,
  sx: number,
  altitude: number,
  isSolo: boolean,
): { x: number; y: number } {
  return {
    x: sx,
    y: getTrackSurfaceY(trackRow, sx, isSolo) - altitude,
  };
}

/**
 * Converts local pre-zoom track coordinates into canonical 1000x620 arena coordinates
 * (used so FxSystem popups & sparkles land at the exact pixel of zoomed solo sprites).
 */
export function toArenaPoint(
  localX: number,
  localY: number,
  isSolo: boolean,
): { x: number; y: number } {
  if (!isSolo) {
    return { x: localX, y: localY };
  }
  return {
    x: SLED_SOLO_ANCHOR_X + (localX - SLED_SOLO_ANCHOR_X) * SLED_SOLO_ZOOM,
    y: SLED_SOLO_ANCHOR_Y + (localY - SLED_SOLO_ANCHOR_Y) * SLED_SOLO_ZOOM,
  };
}
