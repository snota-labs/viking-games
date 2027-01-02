import type { SeatConfig } from '../types.ts';

export const SLED_DURATION_SEC = 45;
export const SLED_FRENZY_SEC = 10;

export const SLED_BASE_SCREEN_X = 272;
export const SLED_MIN_SCREEN_X = 242;
export const SLED_MAX_SCREEN_X = 312;

/** Baseline Y where sled runners meet snow for each of the 4 alpine tracks (top -> bottom). */
export const SLED_TRACK_Y: readonly [number, number, number, number] = [
  186,
  304,
  422,
  540,
];

export const SLED_CRUISE_SPEED = 325;
export const SLED_FRENZY_SPEED_BONUS = 36;
export const SLED_STREAK_SPEED_STEP = 9;
export const SLED_STREAK_SPEED_MAX = 45;
export const SLED_RAMP_BOOST_SPEED = 66;
export const SLED_STUMBLE_PENALTY_SPEED = 105;
export const SLED_CATCHUP_SPEED_MAX = 24;

export const SLED_JUMP_VY = 385;
export const SLED_RAMP_AUTO_VY = 310;
export const SLED_RAMP_TRICK_VY = 425;
export const SLED_GRAVITY_HOLD = 1120;
export const SLED_GRAVITY_RELEASE = 2350;
export const SLED_GRAVITY_FALL = 1580;
export const SLED_MAX_ALTITUDE = 78;

export const SLED_JUMP_BUFFER_SEC = 0.14;
export const SLED_COYOTE_SEC = 0.1;

export type CourseObstacleKind = 'sheep' | 'snowdrift' | 'ramp';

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

export type CourseBerryKind = 'berry' | 'golden';

export interface CourseBerry {
  readonly id: number;
  readonly kind: CourseBerryKind;
  readonly worldX: number;
  /** Altitude above the snow track baseline in pixels. */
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
  /** Brief stumble slowdown timer after bumping a sheep/snowdrift. */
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
  /** Cheerful celebration timer after golden berry or trick flip. */
  cheerTimer: number;
  /** Consecutive clean obstacle hops / ramp launches without stumbling. */
  streak: number;
  score: number;
  /** Bitset-free lookup of obstacle IDs already resolved by this racer. */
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
