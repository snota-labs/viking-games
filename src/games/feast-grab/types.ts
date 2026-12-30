import type { FoodKind } from '../../art/index.ts';

export type FeastGoodKind = FoodKind | 'goldenstar';
export type FeastTrapKind = 'crab' | 'pepper' | 'fishbone' | 'boot';
export type FeastItemKind = FeastGoodKind | FeastTrapKind;

export type FeastPhase = 'anticipation' | 'reveal' | 'settle';

export interface FeastPlatterItem {
  readonly id: number;
  readonly kind: FeastItemKind;
  readonly isTrap: boolean;
  readonly basePoints: number;
  /** Offset relative to platter center (PLATTER_CX, PLATTER_CY). */
  readonly offsetX: number;
  readonly offsetY: number;
  grabbedBySeat: number | null;
  grabAnim: number;
}

export interface FeastSeatState {
  readonly seatIndex: number;
  score: number;
  streak: number;
  bestStreak: number;
  treatsGrabbed: number;
  trapsHit: number;
  falseStarts: number;
  cooldown: number;
  dizzyTimer: number;
  cheerTimer: number;
  bounce: number;
  grabbedThisWave: boolean;
  /** Stretchy arm lunge animation state */
  armActive: boolean;
  armTimer: number;
  armDuration: number;
  armTargetX: number;
  armTargetY: number;
  armCarryKind: FeastGoodKind | null;
  armWasBonk: boolean;
  penaltyPopupTimer: number;
}

export interface FeastGrabState {
  seats: FeastSeatState[];
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  phase: FeastPhase;
  phaseTimer: number;
  phaseDuration: number;
  waveIndex: number;
  lastWaveWasTrap: boolean;
  nextItemId: number;
  items: FeastPlatterItem[];
  clocheLift: number; // 0 = closed on platter, 1 = lifted up
  clocheBonkTimer: number;
  countdownLastSent: number;
  finished: boolean;
}

export const FEAST_DURATION_SEC = 42;
export const FEAST_FRENZY_WINDOW_SEC = 10;
export const FEAST_COOLDOWN_PENALTY_SEC = 0.9;
export const FEAST_COOLDOWN_GRAB_SEC = 0.34;
export const FEAST_PLATTER_CX = 500;
export const FEAST_PLATTER_CY = 315;

export const FEAST_SEAT_POSITIONS: readonly { readonly x: number; readonly y: number }[] = [
  { x: 185, y: 485 }, // Seat 0: Astrid (bottom-left)
  { x: 815, y: 485 }, // Seat 1: Bjorn (bottom-right)
  { x: 185, y: 140 }, // Seat 2: Freja (top-left)
  { x: 815, y: 140 }, // Seat 3: Olaf (top-right)
] as const;

export const GOOD_ITEM_POINTS: Readonly<Record<FeastGoodKind, number>> = {
  apple: 1,
  cheese: 1,
  fish: 2,
  honeycake: 2,
  berryjuice: 2,
  goldenstar: 3,
};
