import { ARENA_HEIGHT, ARENA_WIDTH } from '../types.ts';

export const WATER_LEFT = 56;
export const WATER_RIGHT = ARENA_WIDTH - 56;
export const WATER_TOP = 18;
export const WATER_BOTTOM = ARENA_HEIGHT - 18;
export const WATER_CORNER_R = 46;

export const HEAD_RADIUS = 15.5;
export const BODY_RADIUS = 12.5;
export const SEG_SPACING = 12.5;
export const START_SEGMENTS = 8;
export const MIN_SEGMENTS = 6;
export const MAX_SEGMENTS = 30;

export const BASE_SPEED = 178;
export const FRENZY_SPEED = 198;
export const BOOST_SPEED_BONUS = 24;
export const MAX_TURN_RATE = 6.8;
export const JOY_MAX_RADIUS = 40;

export interface IsletSpec {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly variant: number;
}

/**
 * Two symmetric smooth rocky islets creating a classic figure-8 Nordic fjord
 * with wide safe margins from all shorelines and equal clearance for all 4 spawns.
 */
export const FJORD_ISLETS: readonly IsletSpec[] = [
  { x: 315, y: ARENA_HEIGHT / 2, r: 36, variant: 0 },
  { x: ARENA_WIDTH - 315, y: ARENA_HEIGHT / 2, r: 36, variant: 1 },
] as const;

export interface SpinePoint {
  readonly x: number;
  readonly y: number;
}

export interface SerpentEntity {
  readonly seatIndex: number;
  readonly isHuman: boolean;
  x: number;
  y: number;
  angle: number;
  segments: number;
  growthPoints: number;
  spine: SpinePoint[];
  score: number;
  streak: number;
  boostTimer: number;
  invulnTimer: number;
  respawnTimer: number;
  dizzyX: number;
  dizzyY: number;
  chompTimer: number;
  bumps: number;
  collected: number;
  // Floating relative joystick state for smooth 1-finger steering
  wasPointerActive: boolean;
  lastInputOriginX: number;
  lastInputOriginY: number;
  joyOriginX: number;
  joyOriginY: number;
  joyTipX: number;
  joyTipY: number;
  showJoyHint: boolean;
}

export type CollectibleKind = 'berry' | 'fish' | 'pearl' | 'golden-fish';

export interface CollectibleItem {
  readonly id: number;
  readonly kind: CollectibleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  points: number;
  growth: number;
  phase: number;
  lifeSec: number; // <= 0 means persistent until eaten
  variant: number;
}

export interface SplashRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  maxRadius: number;
  color: string;
}

export interface SeaSerpentState {
  serpents: SerpentEntity[];
  collectibles: CollectibleItem[];
  ripples: SplashRipple[];
  nextItemId: number;
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  lastCountdownSec: number;
  finished: boolean;
}

/**
 * Samples evenly spaced body segment centers along a serpent's spine polyline.
 * Index 0 is the head position; indices 1..segments are the body beads.
 */
export function sampleSerpentSegments(serpent: SerpentEntity): SpinePoint[] {
  const out: SpinePoint[] = [{ x: serpent.x, y: serpent.y }];
  const spine = serpent.spine;
  if (spine.length < 2) {
    for (let i = 1; i <= serpent.segments; i++) {
      out.push({
        x: serpent.x - Math.cos(serpent.angle) * i * SEG_SPACING,
        y: serpent.y - Math.sin(serpent.angle) * i * SEG_SPACING,
      });
    }
    return out;
  }

  let spineIdx = 0;
  let accDist = 0;
  let targetDist = SEG_SPACING;

  while (out.length <= serpent.segments && spineIdx < spine.length - 1) {
    const a = spine[spineIdx]!;
    const b = spine[spineIdx + 1]!;
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    if (segLen < 1e-4) {
      spineIdx++;
      continue;
    }
    while (out.length <= serpent.segments && accDist + segLen >= targetDist) {
      const t = (targetDist - accDist) / segLen;
      out.push({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
      });
      targetDist += SEG_SPACING;
    }
    accDist += segLen;
    spineIdx++;
  }

  const tail = spine[spine.length - 1] ?? { x: serpent.x, y: serpent.y };
  while (out.length <= serpent.segments) {
    out.push({ x: tail.x, y: tail.y });
  }
  return out;
}

export function isOutsideWater(x: number, y: number, pad: number): boolean {
  const left = WATER_LEFT + pad;
  const right = WATER_RIGHT - pad;
  const top = WATER_TOP + pad;
  const bottom = WATER_BOTTOM - pad;
  if (x < left || x > right || y < top || y > bottom) {
    return true;
  }
  const innerR = Math.max(4, WATER_CORNER_R - pad);
  const cxLeft = WATER_LEFT + WATER_CORNER_R;
  const cxRight = WATER_RIGHT - WATER_CORNER_R;
  const cyTop = WATER_TOP + WATER_CORNER_R;
  const cyBottom = WATER_BOTTOM - WATER_CORNER_R;

  if (x < cxLeft && y < cyTop) {
    return Math.hypot(x - cxLeft, y - cyTop) > innerR;
  }
  if (x > cxRight && y < cyTop) {
    return Math.hypot(x - cxRight, y - cyTop) > innerR;
  }
  if (x < cxLeft && y > cyBottom) {
    return Math.hypot(x - cxLeft, y - cyBottom) > innerR;
  }
  if (x > cxRight && y > cyBottom) {
    return Math.hypot(x - cxRight, y - cyBottom) > innerR;
  }
  return false;
}
