import { ARENA_HEIGHT, ARENA_WIDTH } from '../types.ts';

export const PUFFIN_DURATION_SEC = 40;
export const PUFFIN_FRENZY_SEC = 10;

export const PUFFIN_SOLO_BURROW_R = 56;
export const PUFFIN_DUEL_BURROW_R = 52;
/** Generous tap forgiveness multiplier so 6yo fingers reliably catch peeking puffins. */
export const PUFFIN_TAP_HIT_MULT = 1.48;

export type PuffinKind = 'fish' | 'golden' | 'snowball';

export type BurrowPhase = 'empty' | 'rising' | 'up' | 'caught' | 'bonked' | 'hiding';

export interface PuffinBurrow {
  readonly index: number;
  readonly seatIndex: number;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  phase: BurrowPhase;
  kind: PuffinKind;
  /** Normalized pop height in [0, 1]. */
  popProgress: number;
  /** Seconds elapsed in current active phase. */
  phaseTimer: number;
  /** Seconds elapsed since puffin began rising (used for deterministic bot reaction timing). */
  visibleAge: number;
  /** Target dwell time while fully up. */
  dwellSec: number;
  /** Monotonically increasing per-spawn identifier. */
  waveId: number;
  /** Playful idle bob/wiggle phase offset. */
  wiggleOffset: number;
  /** Remaining snow-splat or catch-sparkle flash seconds. */
  fxTimer: number;
}

export interface PuffinTapRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  color: string;
  kind: 'catch' | 'golden' | 'bonk' | 'miss';
}

export interface PuffinSeatState {
  readonly seatIndex: number;
  score: number;
  streak: number;
  maxStreak: number;
  fishCaught: number;
  goldenCaught: number;
  snowballsBonked: number;
  streakBonuses: number;
  burrows: PuffinBurrow[];
}

export interface PuffinPopState {
  readonly seed: number;
  readonly isSolo: boolean;
  readonly seatCount: number;
  seats: PuffinSeatState[];
  ripples: PuffinTapRipple[];
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  lastCountdownSec: number;
  spawnTimer: number;
  waveCount: number;
  nextWaveId: number;
  finished: boolean;
}

export interface BurrowSlotPos {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

/**
 * Pure 1P Solo 3x3 snow-burrow meadow centered cleanly in canonical 1000x620
 * (fills portrait phones boldly under CanvasStage's 580x590 crop while framing
 * sunlit Nordic fjords and pine cliffs on landscape iPads).
 */
export const SOLO_BURROW_LAYOUT: readonly BurrowSlotPos[] = [
  { x: 320, y: 158, radius: PUFFIN_SOLO_BURROW_R },
  { x: 500, y: 158, radius: PUFFIN_SOLO_BURROW_R },
  { x: 680, y: 158, radius: PUFFIN_SOLO_BURROW_R },
  { x: 320, y: 326, radius: PUFFIN_SOLO_BURROW_R },
  { x: 500, y: 326, radius: PUFFIN_SOLO_BURROW_R },
  { x: 680, y: 326, radius: PUFFIN_SOLO_BURROW_R },
  { x: 320, y: 494, radius: PUFFIN_SOLO_BURROW_R },
  { x: 500, y: 494, radius: PUFFIN_SOLO_BURROW_R },
  { x: 680, y: 494, radius: PUFFIN_SOLO_BURROW_R },
] as const;

/**
 * 2-Seat Duel 2x3 mirrored snow-burrow halves.
 * - Landscape: Seat 0 occupies the left half (x < 500), Seat 1 occupies the right half (x > 500).
 * - Portrait (-90° rotated by CanvasStage): Seat 0 sits upright in the bottom half (3 across x 2 rows)
 *   and Seat 1 sits mirrored across the top half facing Player 2.
 */
export const DUEL_SEAT0_LAYOUT: readonly BurrowSlotPos[] = [
  { x: 348, y: 144, radius: PUFFIN_DUEL_BURROW_R },
  { x: 348, y: 310, radius: PUFFIN_DUEL_BURROW_R },
  { x: 348, y: 476, radius: PUFFIN_DUEL_BURROW_R },
  { x: 152, y: 144, radius: PUFFIN_DUEL_BURROW_R },
  { x: 152, y: 310, radius: PUFFIN_DUEL_BURROW_R },
  { x: 152, y: 476, radius: PUFFIN_DUEL_BURROW_R },
] as const;

export const DUEL_SEAT1_LAYOUT: readonly BurrowSlotPos[] = DUEL_SEAT0_LAYOUT.map((slot) => ({
  x: ARENA_WIDTH - slot.x,
  y: ARENA_HEIGHT - slot.y,
  radius: slot.radius,
}));

export function getBurrowLayoutForSeat(isSolo: boolean, seatIndex: number): readonly BurrowSlotPos[] {
  if (isSolo) return SOLO_BURROW_LAYOUT;
  return seatIndex === 0 ? DUEL_SEAT0_LAYOUT : DUEL_SEAT1_LAYOUT;
}
