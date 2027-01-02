import { ARENA_HEIGHT, ARENA_WIDTH } from '../types.ts';

export const RUNE_ECHO_DURATION_SEC = 50;
export const RUNE_ECHO_FRENZY_SEC = 10;

export const RUNE_SOLO_STONE_R = 72;
export const RUNE_DUEL_STONE_R = 64;
/** Generous touch forgiveness multiplier without overlapping adjacent runestones. */
export const RUNE_TAP_HIT_MULT = 1.24;

export type RuneId = 0 | 1 | 2 | 3;

export type RuneGlyphKind = 'sun' | 'wave' | 'pine' | 'moon';

export interface RuneStoneSpec {
  readonly id: RuneId;
  readonly fill: string;
  readonly light: string;
  readonly dark: string;
  readonly glow: string;
  readonly glyphColor: string;
  readonly glyph: RuneGlyphKind;
}

/**
 * Four triple-redundant colorblind-safe Norse runestones matching the card art:
 * color + carved geometric glyph + spatial quadrant + distinct pentatonic pitch (C5, D5, E5, G5).
 */
export const RUNE_STONE_SPECS: readonly [
  RuneStoneSpec,
  RuneStoneSpec,
  RuneStoneSpec,
  RuneStoneSpec,
] = [
  {
    id: 0,
    fill: '#E5484D',
    light: '#FF9094',
    dark: '#9E2328',
    glow: 'rgba(255, 118, 122, 0.78)',
    glyphColor: '#FFF7E8',
    glyph: 'sun',
  },
  {
    id: 1,
    fill: '#2563EB',
    light: '#7EB4FF',
    dark: '#163D99',
    glow: 'rgba(92, 160, 255, 0.78)',
    glyphColor: '#F0F9FF',
    glyph: 'wave',
  },
  {
    id: 2,
    fill: '#EAB308',
    light: '#FFE57A',
    dark: '#9A6F00',
    glow: 'rgba(255, 220, 96, 0.82)',
    glyphColor: '#2C2230',
    glyph: 'pine',
  },
  {
    id: 3,
    fill: '#0D9488',
    light: '#6EE7D8',
    dark: '#075B54',
    glow: 'rgba(72, 235, 212, 0.78)',
    glyphColor: '#F0FDFA',
    glyph: 'moon',
  },
] as const;

export interface RuneStonePos {
  readonly id: RuneId;
  readonly x: number;
  readonly y: number;
  readonly radius: number;
}

export interface RuneCircleGeometry {
  readonly centerX: number;
  readonly centerY: number;
  readonly stones: readonly [RuneStonePos, RuneStonePos, RuneStonePos, RuneStonePos];
}

/**
 * Pure 1P Solo 2x2 runestone sanctuary centered cleanly inside canonical 1000x620
 * (fills CanvasStage's 580x590 portrait crop boldly while framing aurora fjords on landscape).
 */
export const SOLO_RUNE_CIRCLE: RuneCircleGeometry = {
  centerX: 500,
  centerY: 326,
  stones: [
    { id: 0, x: 364, y: 194, radius: RUNE_SOLO_STONE_R },
    { id: 1, x: 636, y: 194, radius: RUNE_SOLO_STONE_R },
    { id: 2, x: 364, y: 458, radius: RUNE_SOLO_STONE_R },
    { id: 3, x: 636, y: 458, radius: RUNE_SOLO_STONE_R },
  ],
};

/**
 * 2-Seat Mirrored Duel runestone circles.
 * - Landscape: Seat 0 occupies left half (x < 500), Seat 1 occupies right half (x > 500).
 * - Portrait (-90° rotated): Seat 0 sits upright in bottom half (P1) and Seat 1 sits mirrored
 *   across top half facing Player 2, so Stone 0..3 occupy the exact same top-left..bottom-right
 *   quadrants from each player's perspective.
 */
export const DUEL_SEAT0_CIRCLE: RuneCircleGeometry = {
  centerX: 250,
  centerY: 310,
  stones: [
    { id: 0, x: 356, y: 190, radius: RUNE_DUEL_STONE_R },
    { id: 1, x: 356, y: 430, radius: RUNE_DUEL_STONE_R },
    { id: 2, x: 144, y: 190, radius: RUNE_DUEL_STONE_R },
    { id: 3, x: 144, y: 430, radius: RUNE_DUEL_STONE_R },
  ],
};

export const DUEL_SEAT1_CIRCLE: RuneCircleGeometry = {
  centerX: ARENA_WIDTH - DUEL_SEAT0_CIRCLE.centerX,
  centerY: ARENA_HEIGHT - DUEL_SEAT0_CIRCLE.centerY,
  stones: [
    {
      id: 0,
      x: ARENA_WIDTH - DUEL_SEAT0_CIRCLE.stones[0].x,
      y: ARENA_HEIGHT - DUEL_SEAT0_CIRCLE.stones[0].y,
      radius: RUNE_DUEL_STONE_R,
    },
    {
      id: 1,
      x: ARENA_WIDTH - DUEL_SEAT0_CIRCLE.stones[1].x,
      y: ARENA_HEIGHT - DUEL_SEAT0_CIRCLE.stones[1].y,
      radius: RUNE_DUEL_STONE_R,
    },
    {
      id: 2,
      x: ARENA_WIDTH - DUEL_SEAT0_CIRCLE.stones[2].x,
      y: ARENA_HEIGHT - DUEL_SEAT0_CIRCLE.stones[2].y,
      radius: RUNE_DUEL_STONE_R,
    },
    {
      id: 3,
      x: ARENA_WIDTH - DUEL_SEAT0_CIRCLE.stones[3].x,
      y: ARENA_HEIGHT - DUEL_SEAT0_CIRCLE.stones[3].y,
      radius: RUNE_DUEL_STONE_R,
    },
  ],
};

export function getRuneCircleForSeat(isSolo: boolean, seatIndex: number): RuneCircleGeometry {
  if (isSolo) return SOLO_RUNE_CIRCLE;
  return seatIndex === 0 ? DUEL_SEAT0_CIRCLE : DUEL_SEAT1_CIRCLE;
}

export type RuneEchoPhase = 'watch' | 'echo' | 'celebrate';
export type SeatWaveAttempt = 'echoing' | 'cleared' | 'missed';

export interface RuneTapRipple {
  x: number;
  y: number;
  age: number;
  maxAge: number;
  color: string;
  kind: 'watch' | 'correct' | 'clear' | 'miss' | 'early';
}

export interface RuneEchoSeatState {
  readonly seatIndex: number;
  readonly isBot: boolean;
  score: number;
  streak: number;
  maxStreak: number;
  wavesCleared: number;
  notesMatched: number;
  swiftBonuses: number;
  attempt: SeatWaveAttempt;
  echoProgress: number;
  echoStepTimer: number;
  lastMatchedStone: RuneId | null;
  stoneFlash: [number, number, number, number];
  wrongStoneIndex: RuneId | null;
  wrongFlashTimer: number;
  hintStoneIndex: RuneId | null;
  clearedFlashTimer: number;
  swiftAwarded: boolean;
}

export interface RuneEchoState {
  readonly seed: number;
  readonly isSolo: boolean;
  readonly seatCount: number;
  seats: RuneEchoSeatState[];
  ripples: RuneTapRipple[];
  phase: RuneEchoPhase;
  waveNumber: number;
  targetLength: number;
  sequence: RuneId[];
  /** Watch-phase step cursor and timing. */
  watchIndex: number;
  watchTimer: number;
  watchStepOnSec: number;
  watchStepGapSec: number;
  watchLeadInSec: number;
  watchActive: boolean;
  /** Echo-phase window tracking. */
  echoElapsedSec: number;
  echoLimitSec: number;
  echoBaseLimitSec: number;
  echoRingAnchorFrac: number;
  echoRingAnchorElapsed: number;
  swiftClaimed: boolean;
  maxWaveLength: number;
  /** Celebrate/intermission timer before next wave. */
  celebrateTimer: number;
  celebrateDurationSec: number;
  /** Round clock & Frenzy. */
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  lastCountdownSec: number;
  finished: boolean;
}
