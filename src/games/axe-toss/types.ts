export type TargetKind = 'shield' | 'bullseye' | 'golden';

export interface WoodenTarget {
  readonly id: number;
  readonly kind: TargetKind;
  readonly laneIndex: number;
  readonly basePoints: number;
  readonly radius: number;
  readonly hitRadius: number;
  readonly baseY: number;
  readonly zoneCenterX: number;
  x: number;
  y: number;
  vx: number;
  bobPhase: number;
  alive: boolean;
  respawnTimer: number;
  popIn: number; // 0..1 pop-up animation when respawning
}

export interface ThrownAxe {
  readonly id: number;
  readonly seatIndex: number;
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  rotation: number;
  spinSpeed: number;
}

export interface TargetImpactFx {
  readonly x: number;
  readonly y: number;
  readonly seatIndex: number;
  readonly kind: TargetKind;
  readonly angle: number;
  timer: number;
  readonly maxTimer: number;
}

export interface WaterSplashFx {
  readonly x: number;
  readonly y: number;
  timer: number;
  readonly maxTimer: number;
}

export interface AxeSeatState {
  readonly seatIndex: number;
  readonly pierX: number;
  readonly pierY: number;
  readonly centerAngle: number;
  readonly halfSweep: number;
  aimPhase: number;
  aimSpeed: number;
  aimAngle: number;
  cooldown: number;
  throwAnim: number;
  cheerTimer: number;
  bounce: number;
  score: number;
  streak: number;
  bestStreak: number;
  throws: number;
  hits: number;
}

export interface AxeTossState {
  seats: AxeSeatState[];
  targets: WoodenTarget[];
  axes: ThrownAxe[];
  impacts: TargetImpactFx[];
  splashes: WaterSplashFx[];
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  nextEntityId: number;
  countdownLastSent: number;
  finished: boolean;
}

export const AXE_DURATION_SEC = 45;
export const AXE_FRENZY_WINDOW_SEC = 10;
export const AXE_PIER_Y = 545;
export const AXE_THROW_COOLDOWN_SEC = 0.62;
export const AXE_SPEED = 780;
export const AXE_BAY_TOP_Y = 72;
export const AXE_BAY_LEFT_X = 60;
export const AXE_BAY_RIGHT_X = 940;

export const AXE_SEAT_LAYOUT: readonly {
  readonly x: number;
  readonly centerAngle: number;
}[] = [
  { x: 185, centerAngle: -Math.PI / 2 + 0.24 },
  { x: 395, centerAngle: -Math.PI / 2 + 0.06 },
  { x: 605, centerAngle: -Math.PI / 2 - 0.06 },
  { x: 815, centerAngle: -Math.PI / 2 - 0.24 },
] as const;

export const AXE_HALF_SWEEP = 0.52;
