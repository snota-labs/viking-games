import { PALETTE, getVikingSpec } from '../../art/index.ts';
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
} from '../types.ts';

export const TARGET_WINS = 3;

const GLACIER_CX = ARENA_WIDTH / 2;
const GLACIER_CY = ARENA_HEIGHT / 2 - 4;
const GLACIER_START_RADIUS = 244;
const GLACIER_MIN_RADIUS = 104;
const GLACIER_SHRINK_RATE = 10.5;
const GLACIER_SHRINK_RATE_LATE = 14.5;
const LATE_BOUT_ACCEL_SEC = 5.5;

const VIKING_RADIUS = 27;
export const SPIN_SPEED_MIN = 2.4;
export const SPIN_SPEED_MAX = 6.4;
const MAX_CHARGE_SEC = 1.15;
const MIN_LUNGE_SPEED = 365;
const MAX_LUNGE_SPEED = 745;
const LUNGE_ACTIVE_SEC = 0.34;
const LUNGE_COOLDOWN_SEC = 0.22;
const ICE_DRAG_RATE = 3.2;
const BOUT_RESET_SEC = 1.9;
const DRAW_BOUT_RESET_SEC = 1.35;
const MATCH_WIN_CELEBRATE_SEC = 1.15;
const EDGE_FALL_INSET = 4;
const EDGE_SLIP_BAND = 12;
const EDGE_SLIP_ACCEL = 155;
const URGENT_CLOCK_SEC = 12;
const LAST_BUMP_CREDIT_SEC = 4.0;
const PAIR_HIT_COOLDOWN_SEC = 0.14;
const FLOE_VERTEX_COUNT = 12;
const CARD_FLOE_PROFILE: readonly number[] = [
  1.05, 0.96, 1.03, 1.06, 0.95, 1.02, 1.04, 0.96, 1.05, 1.01, 0.95, 1.04,
];

export interface ShieldViking {
  seatIndex: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  aimAngle: number;
  spinDir: 1 | -1;
  /** Current angular spin velocity (rad/s); 0 when stationary, accelerates while holding. */
  spinSpeed: number;
  spinSnowTimer: number;
  alive: boolean;
  charging: boolean;
  chargeSec: number;
  lungeTimer: number;
  lungePower: number;
  cooldown: number;
  score: number;
  streak: number;
  knockoffs: number;
  boutWins: number;
  lastBumpedBy: number | null;
  lastBumpedTimer: number;
  moodTimer: number;
  moodKind: 'cheer' | 'dizzy';
  squash: number;
  splashBobPhase: number;
  waterX: number;
  waterY: number;
  /** Seeded per-lunge bot target hold duration (seconds). */
  botDesiredHoldSec: number;
  /** Seeded per-lunge bot aim error offset (radians). */
  botAimOffsetRad: number;
  /** Seeded stationary wait timer before bot starts next spin-up (seconds). */
  botWaitTimer: number;
}

export interface ImpactRing {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface FloatingIceChunk {
  angle: number;
  distOffset: number;
  size: number;
  driftSpeed: number;
  rot: number;
  variant: number;
  stretch: number;
}

export interface ShieldBashState {
  vikings: ShieldViking[];
  elapsedSec: number;
  durationSec: number;
  glacierRadius: number;
  /** Normalized per-vertex multipliers around 0..2π forming an organic faceted arctic ice floe. */
  floeProfile: readonly number[];
  /** Random orientation offset (radians) of the faceted ice floe. */
  floeRotation: number;
  boutNumber: number;
  boutElapsedSec: number;
  boutResetTimer: number;
  boutResetDuration: number;
  boutWinnerSeat: number | null;
  matchWinnerSeat: number | null;
  matchPoint: boolean;
  impactRings: ImpactRing[];
  iceChunks: FloatingIceChunk[];
  pairCooldowns: number[];
  finished: boolean;
}

const SPAWN_ANGLES = [
  (3 * Math.PI) / 4, // Seat 0: bottom-left
  Math.PI / 4, // Seat 1: bottom-right
  (-3 * Math.PI) / 4, // Seat 2: top-left
  -Math.PI / 4, // Seat 3: top-right
] as const;

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

/**
 * Generates a deterministic, slightly angular organic ice-floe polygon whose 4 quadrants
 * each average 1.02× baseRadius (compensating for chord flattening) so every spawn corner stays fair.
 */
function createOrganicFloeShape(rng: SeededRng): {
  profile: readonly number[];
  rotation: number;
} {
  const profile: number[] = [];
  const vertsPerQuad = FLOE_VERTEX_COUNT / 4;
  for (let q = 0; q < 4; q++) {
    const raw: number[] = [];
    for (let k = 0; k < vertsPerQuad; k++) {
      raw.push(rng.range(-0.07, 0.07));
    }
    const mean = raw.reduce((acc, v) => acc + v, 0) / vertsPerQuad;
    for (let k = 0; k < vertsPerQuad; k++) {
      const balanced = Math.max(-0.075, Math.min(0.075, (raw[k] ?? 0) - mean));
      profile.push(1.02 + balanced);
    }
  }
  return {
    profile,
    rotation: rng.range(0, Math.PI * 2),
  };
}

/**
 * Exact polar ray-to-segment distance from the glacier center to the polygonal ice floe rim
 * at a given angle, guaranteeing 1:1 visual/physics fidelity along every straight ice facet.
 */
export function getFloeEdgeRadius(
  angle: number,
  baseRadius: number,
  profile: readonly number[],
  rotation: number,
): number {
  const n = profile.length;
  if (n < 3) return baseRadius;
  const twoPi = Math.PI * 2;
  const rel = (((angle - rotation) % twoPi) + twoPi) % twoPi;
  const step = twoPi / n;
  const idx = Math.floor(rel / step) % n;
  const nextIdx = (idx + 1) % n;
  const localA = rel - idx * step;
  const r0 = (profile[idx] ?? 1) * baseRadius;
  const r1 = (profile[nextIdx] ?? 1) * baseRadius;
  const denom = r0 * Math.sin(localA) + r1 * Math.sin(step - localA);
  if (denom <= 1e-6) return baseRadius;
  return (r0 * r1 * Math.sin(step)) / denom;
}

function getSpinSpeed(chargeSec: number): number {
  const ratio = Math.max(0, Math.min(1, chargeSec / MAX_CHARGE_SEC));
  return SPIN_SPEED_MIN + (SPIN_SPEED_MAX - SPIN_SPEED_MIN) * ratio;
}

function sampleBotPlan(
  rng: SeededRng,
): { desiredHoldSec: number; aimOffsetRad: number; waitSec: number } {
  return {
    desiredHoldSec: rng.range(0.18, 0.95),
    aimOffsetRad: rng.range(-1, 1),
    waitSec: rng.range(0.08, 0.42),
  };
}

function spawnVikingForBout(
  seatIndex: number,
  prev: ShieldViking | null,
  glacierRadius: number,
  rng: SeededRng,
): ShieldViking {
  const angle = SPAWN_ANGLES[seatIndex % SPAWN_ANGLES.length] ?? 0;
  const dist = glacierRadius * 0.56;
  const x = GLACIER_CX + Math.cos(angle) * dist;
  const y = GLACIER_CY + Math.sin(angle) * dist;
  // Face directly inward toward glacier center for exact 4-way rotational symmetry
  const aimAngle = normalizeAngle(angle + Math.PI);
  const plan = sampleBotPlan(rng);

  return {
    seatIndex,
    x,
    y,
    vx: 0,
    vy: 0,
    aimAngle,
    spinDir: 1,
    spinSpeed: 0,
    spinSnowTimer: 0,
    alive: true,
    charging: false,
    chargeSec: 0,
    lungeTimer: 0,
    lungePower: 0,
    cooldown: 0.25,
    score: prev?.score ?? 0,
    streak: prev?.streak ?? 0,
    knockoffs: prev?.knockoffs ?? 0,
    boutWins: prev?.boutWins ?? 0,
    lastBumpedBy: null,
    lastBumpedTimer: 0,
    moodTimer: 0,
    moodKind: 'cheer',
    squash: 0,
    splashBobPhase: seatIndex * 1.4,
    waterX: x,
    waterY: y,
    botDesiredHoldSec: plan.desiredHoldSec,
    botAimOffsetRad: plan.aimOffsetRad,
    botWaitTimer: plan.waitSec,
  };
}

function createInitialIceChunks(rng: SeededRng): FloatingIceChunk[] {
  const chunks: FloatingIceChunk[] = [];
  // Inner ring of drifting glacial shards cleanly outside the playable rim
  for (let i = 0; i < 7; i++) {
    chunks.push({
      angle: (i * Math.PI * 2) / 7 + rng.range(-0.22, 0.22),
      distOffset: rng.range(64, 136),
      size: rng.range(11, 19),
      driftSpeed: rng.range(0.035, 0.085) * (i % 2 === 0 ? 1 : -1),
      rot: rng.range(0, Math.PI * 2),
      variant: i % 4,
      stretch: rng.range(0.84, 1.18),
    });
  }
  // Outer fjord ice floes giving scenic arctic atmosphere on tall portrait & wide screens
  for (let i = 0; i < 5; i++) {
    chunks.push({
      angle: ((i + 0.5) * Math.PI * 2) / 5 + rng.range(-0.28, 0.28),
      distOffset: rng.range(175, 340),
      size: rng.range(14, 24),
      driftSpeed: rng.range(0.018, 0.045) * (i % 2 === 0 ? -1 : 1),
      rot: rng.range(0, Math.PI * 2),
      variant: (i + 2) % 4,
      stretch: rng.range(0.82, 1.22),
    });
  }
  return chunks;
}

function createInitialState(config: RoundConfig, rng: SeededRng): ShieldBashState {
  const vikings = config.seats.map((seat) =>
    spawnVikingForBout(seat.seatIndex, null, GLACIER_START_RADIUS, rng),
  );
  const floe = createOrganicFloeShape(rng);
  return {
    vikings,
    elapsedSec: 0,
    durationSec: config.durationSec,
    glacierRadius: GLACIER_START_RADIUS,
    floeProfile: floe.profile,
    floeRotation: floe.rotation,
    boutNumber: 1,
    boutElapsedSec: 0,
    boutResetTimer: 0,
    boutResetDuration: BOUT_RESET_SEC,
    boutWinnerSeat: null,
    matchWinnerSeat: null,
    matchPoint: false,
    impactRings: [],
    iceChunks: createInitialIceChunks(rng),
    pairCooldowns: [0, 0, 0, 0, 0, 0],
    finished: false,
  };
}

function pairIndex(i: number, j: number): number {
  const a = Math.min(i, j);
  const b = Math.max(i, j);
  if (a === 0 && b === 1) return 0;
  if (a === 0 && b === 2) return 1;
  if (a === 0 && b === 3) return 2;
  if (a === 1 && b === 2) return 3;
  if (a === 1 && b === 3) return 4;
  return 5;
}

function launchLunge(
  v: ShieldViking,
  chargeRatio: number,
  events: GameEvent[],
  rng: SeededRng,
): void {
  const clamped = Math.max(0, Math.min(1, chargeRatio));
  const speed = MIN_LUNGE_SPEED + (MAX_LUNGE_SPEED - MIN_LUNGE_SPEED) * clamped;
  v.vx = v.vx * 0.25 + Math.cos(v.aimAngle) * speed;
  v.vy = v.vy * 0.25 + Math.sin(v.aimAngle) * speed;
  v.charging = false;
  v.chargeSec = 0;
  v.spinSpeed = 0;
  v.spinSnowTimer = 0;
  v.lungeTimer = LUNGE_ACTIVE_SEC;
  v.lungePower = clamped;
  v.cooldown = LUNGE_COOLDOWN_SEC;
  v.squash = 0.85;

  const plan = sampleBotPlan(rng);
  v.botDesiredHoldSec = plan.desiredHoldSec;
  v.botAimOffsetRad = plan.aimOffsetRad;
  v.botWaitTimer = plan.waitSec;

  events.push({ type: 'whoosh', pitch: 0.9 + clamped * 0.55 });
  events.push({ type: 'snow', x: v.x, y: v.y, count: 5 + Math.round(clamped * 5) });
}

export const shieldBashGame = defineMiniGame<ShieldBashState>({
  id: 'shield-bash',
  titleKey: 'game_shield_bash_name',
  descKey: 'game_shield_bash_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 60,
  implemented: true,
  accentColor: '#3B82C4',
  scoreUnit: 'wins',
  controlHint: {
    gesture: 'hold-release',
    hintKey: 'hintHoldRelease',
  },

  createInitialState,

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const matchPoint = prev.vikings.some((v) => v.boutWins >= TARGET_WINS - 1);

    const iceChunks = prev.iceChunks.map((c) => ({
      ...c,
      angle: c.angle + c.driftSpeed * dt,
      rot: c.rot + c.driftSpeed * 1.4 * dt,
    }));

    const impactRings: ImpactRing[] = [];
    for (const r of prev.impactRings) {
      const life = r.life - dt;
      if (life > 0) {
        const progress = 1 - life / r.maxLife;
        impactRings.push({
          ...r,
          life,
          radius: 14 + (r.maxRadius - 14) * progress,
        });
      }
    }

    const pairCooldowns = prev.pairCooldowns.map((cd) => Math.max(0, cd - dt));

    // Handle bout-end celebration & win-tally scoreboard beat before starting the next bout.
    // Keep glacierRadius completely steady while the bout winner celebrates so the ice
    // never jumps outward right as a bout or the round ends.
    if (prev.boutResetTimer > 0) {
      const nextReset = prev.boutResetTimer - dt;
      const vikings = prev.vikings.map((v) => ({
        ...v,
        splashBobPhase: v.splashBobPhase + dt * 4.2,
        squash: Math.max(0, v.squash - dt * 3.5),
        moodTimer: Math.max(0, v.moodTimer - dt),
      }));

      const targetWinDone = prev.matchWinnerSeat !== null && nextReset <= 0;
      const clockExpired = elapsedSec >= prev.durationSec;
      const finished = targetWinDone || clockExpired;
      if (finished) {
        events.push({ type: 'horn', kind: 'finish' });
        return {
          state: {
            ...prev,
            vikings,
            elapsedSec: Math.min(prev.durationSec, elapsedSec),
            glacierRadius: prev.glacierRadius,
            boutResetTimer: Math.max(0, nextReset),
            matchPoint,
            impactRings,
            iceChunks,
            pairCooldowns,
            finished: true,
          },
          events,
          finished: true,
        };
      }

      if (nextReset <= 0) {
        const freshVikings = vikings.map((v) =>
          spawnVikingForBout(v.seatIndex, v, GLACIER_START_RADIUS, rng),
        );
        const nextFloe = createOrganicFloeShape(rng);
        events.push({ type: 'snow', x: GLACIER_CX, y: GLACIER_CY, count: 18 });
        impactRings.push({
          x: GLACIER_CX,
          y: GLACIER_CY,
          radius: Math.max(40, prev.glacierRadius * 0.8),
          maxRadius: GLACIER_START_RADIUS + 24,
          life: 0.36,
          maxLife: 0.36,
          color: PALETTE.fjordFoam,
        });
        return {
          state: {
            vikings: freshVikings,
            elapsedSec,
            durationSec: prev.durationSec,
            glacierRadius: GLACIER_START_RADIUS,
            floeProfile: nextFloe.profile,
            floeRotation: nextFloe.rotation,
            boutNumber: prev.boutNumber + 1,
            boutElapsedSec: 0,
            boutResetTimer: 0,
            boutResetDuration: BOUT_RESET_SEC,
            boutWinnerSeat: null,
            matchWinnerSeat: null,
            matchPoint,
            impactRings,
            iceChunks,
            pairCooldowns: [0, 0, 0, 0, 0, 0],
            finished: false,
          },
          events,
          finished: false,
        };
      }

      return {
        state: {
          ...prev,
          vikings,
          elapsedSec,
          glacierRadius: prev.glacierRadius,
          boutResetTimer: nextReset,
          matchPoint,
          impactRings,
          iceChunks,
          pairCooldowns,
          finished: false,
        },
        events,
        finished: false,
      };
    }

    // Active bout: shrink glacier briskly so every bout reaches an exciting climax
    const boutElapsedSec = prev.boutElapsedSec + dt;
    const rapidMelt =
      boutElapsedSec >= LATE_BOUT_ACCEL_SEC || matchPoint || timeLeft <= URGENT_CLOCK_SEC;
    const shrinkRate = rapidMelt ? GLACIER_SHRINK_RATE_LATE : GLACIER_SHRINK_RATE;
    const glacierRadius = Math.max(GLACIER_MIN_RADIUS, prev.glacierRadius - shrinkRate * dt);

    const vikings = prev.vikings.map((v) => ({
      ...v,
      cooldown: Math.max(0, v.cooldown - dt),
      lungeTimer: Math.max(0, v.lungeTimer - dt),
      lastBumpedTimer: Math.max(0, v.lastBumpedTimer - dt),
      moodTimer: Math.max(0, v.moodTimer - dt),
      squash: Math.max(0, v.squash - dt * 4.2),
      splashBobPhase: v.splashBobPhase + dt * 4.2,
    }));

    // Process 1-button stationary -> hold-to-spin-faster -> release-to-lunge inputs
    for (let i = 0; i < vikings.length; i++) {
      const v = vikings[i]!;
      const inp = inputs[i];
      if (!v.alive || !inp) continue;

      if (v.charging) {
        if (inp.justReleased || !inp.pressed) {
          launchLunge(v, v.chargeSec / MAX_CHARGE_SEC, events, rng);
        } else {
          v.chargeSec += dt;
          const omega = getSpinSpeed(v.chargeSec);
          v.spinSpeed = omega;
          v.aimAngle = normalizeAngle(v.aimAngle + v.spinDir * omega * dt);
          if (v.chargeSec >= MAX_CHARGE_SEC * 0.45) {
            v.spinSnowTimer -= dt;
            if (v.spinSnowTimer <= 0) {
              v.spinSnowTimer = 0.16;
              events.push({ type: 'snow', x: v.x, y: v.y + 4, count: 2 });
            }
          }
        }
      } else if (v.cooldown <= 0 && (inp.justPressed || inp.bufferedPress || inp.pressed)) {
        if (!inp.pressed) {
          // Sub-tick or buffered quick tap: snappy forward jab in current facing direction
          launchLunge(v, 0.16, events, rng);
        } else {
          // Begin spinning clockwise from stationary poise, accelerating as hold continues
          v.charging = true;
          v.chargeSec = dt;
          const omega = getSpinSpeed(v.chargeSec);
          v.spinSpeed = omega;
          v.spinSnowTimer = 0.14;
          v.aimAngle = normalizeAngle(v.aimAngle + v.spinDir * omega * dt);
        }
      } else {
        // Stationary on the ice until player holds to spin up
        v.spinSpeed = 0;
        v.spinSnowTimer = 0;
        if (v.cooldown <= 0) {
          v.botWaitTimer = Math.max(0, v.botWaitTimer - dt);
        }
      }
    }

    // Integrate positions, icy friction, and gentle slippery outer rim bevel along exact faceted rim
    const drag = Math.exp(-ICE_DRAG_RATE * dt);
    const slipSpan = Math.max(1, EDGE_SLIP_BAND - EDGE_FALL_INSET);
    for (const v of vikings) {
      if (!v.alive) continue;
      v.x += v.vx * dt;
      v.y += v.vy * dt;
      v.vx *= drag;
      v.vy *= drag;

      const rdx = v.x - GLACIER_CX;
      const rdy = v.y - GLACIER_CY;
      const rDist = Math.hypot(rdx, rdy);
      const localEdgeR = getFloeEdgeRadius(
        Math.atan2(rdy, rdx),
        glacierRadius,
        prev.floeProfile,
        prev.floeRotation,
      );
      const slipInnerR = localEdgeR - EDGE_SLIP_BAND;
      if (rDist > slipInnerR && rDist > 0.001 && v.lungeTimer <= 0) {
        // Gentle outward bevel slide on the outer snowy lip so Vikings never park half-off the rim
        const slipT = Math.min(1, (rDist - slipInnerR) / slipSpan);
        const slipDv = EDGE_SLIP_ACCEL * (0.35 + 0.65 * slipT) * dt;
        v.vx += (rdx / rDist) * slipDv;
        v.vy += (rdy / rDist) * slipDv;
      } else if (Math.hypot(v.vx, v.vy) < 4) {
        v.vx = 0;
        v.vy = 0;
      }
    }

    // Elastic non-violent shield bumping collisions
    const minDist = VIKING_RADIUS * 2;
    for (let i = 0; i < vikings.length; i++) {
      const a = vikings[i]!;
      if (!a.alive) continue;
      for (let j = i + 1; j < vikings.length; j++) {
        const b = vikings[j]!;
        if (!b.alive) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);
        if (dist >= minDist) continue;

        const nx = dist > 0.001 ? dx / dist : Math.cos(a.aimAngle);
        const ny = dist > 0.001 ? dy / dist : Math.sin(a.aimAngle);

        // Separate overlap cleanly
        const overlap = minDist - dist;
        a.x -= nx * (overlap * 0.52);
        a.y -= ny * (overlap * 0.52);
        b.x += nx * (overlap * 0.52);
        b.y += ny * (overlap * 0.52);

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;

        const aLunging = a.lungeTimer > 0;
        const bLunging = b.lungeTimer > 0;

        if (velAlongNormal < 0 || aLunging || bLunging) {
          const aForward = Math.cos(a.aimAngle) * nx + Math.sin(a.aimAngle) * ny;
          const bForward = Math.cos(b.aimAngle) * -nx + Math.sin(b.aimAngle) * -ny;

          const aPush = aLunging
            ? 390 + 360 * a.lungePower + Math.max(0, aForward) * 140
            : Math.max(0, -velAlongNormal) * 0.72 + 95;
          const bPush = bLunging
            ? 390 + 360 * b.lungePower + Math.max(0, bForward) * 140
            : Math.max(0, -velAlongNormal) * 0.72 + 95;

          // Elastic bounce impulse: stronger lunger blasts rival further & recoils less
          const bImpulse = Math.max(150, aPush - (bLunging ? bPush * 0.25 : 0));
          const aImpulse = Math.max(150, bPush - (aLunging ? aPush * 0.25 : 0));

          // Preserve tangential slide while reversing & boosting normal velocity
          const aTanX = a.vx - (a.vx * nx + a.vy * ny) * nx;
          const aTanY = a.vy - (a.vx * nx + a.vy * ny) * ny;
          const bTanX = b.vx - (b.vx * nx + b.vy * ny) * nx;
          const bTanY = b.vy - (b.vx * nx + b.vy * ny) * ny;

          a.vx = aTanX * 0.85 - nx * aImpulse;
          a.vy = aTanY * 0.85 - ny * aImpulse;
          b.vx = bTanX * 0.85 + nx * bImpulse;
          b.vy = bTanY * 0.85 + ny * bImpulse;

          // Cancel active charge on heavy stagger if hit by a lunger
          if (aLunging && !bLunging) {
            b.moodKind = 'dizzy';
            b.moodTimer = 0.45;
          }
          if (bLunging && !aLunging) {
            a.moodKind = 'dizzy';
            a.moodTimer = 0.45;
          }

          a.lastBumpedBy = b.seatIndex;
          a.lastBumpedTimer = LAST_BUMP_CREDIT_SEC;
          b.lastBumpedBy = a.seatIndex;
          b.lastBumpedTimer = LAST_BUMP_CREDIT_SEC;
          a.squash = 1;
          b.squash = 1;
          a.lungeTimer = 0;
          b.lungeTimer = 0;

          const pIdx = pairIndex(i, j);
          if ((pairCooldowns[pIdx] ?? 0) <= 0) {
            pairCooldowns[pIdx] = PAIR_HIT_COOLDOWN_SEC;
            const midX = (a.x + b.x) / 2;
            const midY = (a.y + b.y) / 2;
            const power = Math.min(1.3, Math.max(aImpulse, bImpulse) / 560);
            if (aLunging || bLunging) {
              events.push({
                type: 'hit',
                x: midX,
                y: midY,
                intensity: power,
                hitstopSec: 0.028,
                involvedSeats: [a.seatIndex, b.seatIndex],
              });
            } else {
              events.push({
                type: 'bonk',
                x: midX,
                y: midY,
                intensity: power * 0.8,
                involvedSeats: [a.seatIndex, b.seatIndex],
              });
            }
            events.push({ type: 'snow', x: midX, y: midY, count: 6 });
            impactRings.push({
              x: midX,
              y: midY,
              radius: 16,
              maxRadius: 58 + power * 28,
              life: 0.28,
              maxLife: 0.28,
              color: aLunging || bLunging ? PALETTE.gold : PALETTE.snow,
            });
          }
        }
      }
    }

    // Check glacier edge splash-offs (matches the true visual faceted polygon rim cleanly)
    for (const v of vikings) {
      if (!v.alive) continue;
      const dx = v.x - GLACIER_CX;
      const dy = v.y - GLACIER_CY;
      const dist = Math.hypot(dx, dy);
      const outAngle = Math.atan2(dy, dx);
      const localEdgeR = getFloeEdgeRadius(
        outAngle,
        glacierRadius,
        prev.floeProfile,
        prev.floeRotation,
      );
      if (dist > localEdgeR - EDGE_FALL_INSET) {
        v.alive = false;
        v.charging = false;
        v.chargeSec = 0;
        v.spinSpeed = 0;
        v.spinSnowTimer = 0;
        v.lungeTimer = 0;
        v.streak = 0;
        v.moodKind = 'cheer';
        v.moodTimer = 1.4;

        const floatDist = Math.min(295, Math.max(localEdgeR + 46, dist + 16));
        v.waterX = Math.max(60, Math.min(ARENA_WIDTH - 60, GLACIER_CX + Math.cos(outAngle) * floatDist));
        v.waterY = Math.max(58, Math.min(ARENA_HEIGHT - 44, GLACIER_CY + Math.sin(outAngle) * floatDist));

        events.push({
          type: 'splash',
          x: v.x,
          y: v.y,
          intensity: 1.5,
          involvedSeats:
            v.lastBumpedBy !== null && v.lastBumpedTimer > 0
              ? [v.seatIndex, v.lastBumpedBy]
              : [v.seatIndex],
        });
        impactRings.push({
          x: v.x,
          y: v.y,
          radius: 18,
          maxRadius: 72,
          life: 0.42,
          maxLife: 0.42,
          color: PALETTE.fjordFoam,
        });

        // Track knockoff stat & cheerful reaction for the rival who bumped this Viking off
        if (
          v.lastBumpedBy !== null &&
          v.lastBumpedBy !== v.seatIndex &&
          v.lastBumpedTimer > 0
        ) {
          const bumper = vikings[v.lastBumpedBy];
          if (bumper) {
            bumper.knockoffs += 1;
            bumper.moodKind = 'cheer';
            bumper.moodTimer = 0.7;
          }
        }
      }
    }

    // Check bout end (<= 1 Viking standing): last Viking on the ice wins 1 bout (first to 3 wins!)
    const aliveVikings = vikings.filter((v) => v.alive);
    let boutResetTimer = 0;
    let boutResetDuration = BOUT_RESET_SEC;
    let boutWinnerSeat: number | null = null;
    let matchWinnerSeat: number | null = null;
    if (aliveVikings.length <= 1) {
      if (aliveVikings.length === 1) {
        const winner = aliveVikings[0]!;
        winner.boutWins += 1;
        winner.score = winner.boutWins;
        winner.streak += 1;
        winner.charging = false;
        winner.chargeSec = 0;
        winner.spinSpeed = 0;
        winner.spinSnowTimer = 0;
        winner.moodKind = 'cheer';
        boutWinnerSeat = winner.seatIndex;
        const clinchedMatch = winner.boutWins >= TARGET_WINS;
        matchWinnerSeat = clinchedMatch ? winner.seatIndex : null;
        boutResetDuration = clinchedMatch ? MATCH_WIN_CELEBRATE_SEC : BOUT_RESET_SEC;
        boutResetTimer = boutResetDuration;
        winner.moodTimer = boutResetDuration;
        events.push({
          type: 'score',
          seatIndex: winner.seatIndex,
          delta: 1,
          x: winner.x,
          y: winner.y - 44,
          label: '👑 +1',
          streak: winner.streak,
          silentAudio: true,
        });
        events.push({ type: 'horn', kind: 'goal' });
      } else {
        // Simultaneous splash draw: show current win standings briefly and start fresh bout
        boutResetDuration = DRAW_BOUT_RESET_SEC;
        boutResetTimer = boutResetDuration;
      }
    }

    const nextMatchPoint = vikings.some((v) => v.boutWins >= TARGET_WINS - 1);
    const finished = elapsedSec >= prev.durationSec && matchWinnerSeat === null;
    if (finished) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        vikings,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        glacierRadius,
        floeProfile: prev.floeProfile,
        floeRotation: prev.floeRotation,
        boutNumber: prev.boutNumber,
        boutElapsedSec,
        boutResetTimer,
        boutResetDuration,
        boutWinnerSeat,
        matchWinnerSeat,
        matchPoint: nextMatchPoint,
        impactRings,
        iceChunks,
        pairCooldowns,
        finished,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile: BotProfile, _rng) {
    const base = createIdleSeatInput(seatIndex);
    const v = state.vikings[seatIndex];
    if (!v || !v.alive || state.boutResetTimer > 0 || state.finished) {
      return base;
    }

    const dxCenter = GLACIER_CX - v.x;
    const dyCenter = GLACIER_CY - v.y;
    const distFromCenter = Math.hypot(dxCenter, dyCenter);
    const localEdgeR = getFloeEdgeRadius(
      Math.atan2(v.y - GLACIER_CY, v.x - GLACIER_CX),
      state.glacierRadius,
      state.floeProfile,
      state.floeRotation,
    );
    const nearEdgeRatio = distFromCenter / Math.max(1, localEdgeR);
    const outwardSpeed =
      distFromCenter > 1
        ? (v.vx * -dxCenter + v.vy * -dyCenter) / distFromCenter
        : 0;

    // Choose target angle: rescue inward if near edge or sliding outward, else pick best rival
    const inwardAngle = Math.atan2(dyCenter, dxCenter);
    const edgeRescueThreshold =
      profile === 'expert'
        ? outwardSpeed > 110
          ? 0.44
          : 0.6
        : profile === 'casual'
          ? outwardSpeed > 120
            ? 0.62
            : 0.76
          : 0.86;
    const isRescuing = nearEdgeRatio >= edgeRescueThreshold;

    const twoPi = Math.PI * 2;
    let desiredAngle = inwardAngle;
    let targetNearEdge = false;
    if (!isRescuing) {
      let bestScore = -Infinity;
      for (const other of state.vikings) {
        if (!other.alive || other.seatIndex === seatIndex) continue;
        const leadSec = profile === 'expert' ? 0.14 : profile === 'casual' ? 0.04 : 0;
        const tx = other.x + other.vx * leadSec;
        const ty = other.y + other.vy * leadSec;
        const distToOther = Math.hypot(tx - v.x, ty - v.y);
        const angleToOther = Math.atan2(ty - v.y, tx - v.x);
        const cwSweep = (((angleToOther - v.aimAngle) % twoPi) + twoPi) % twoPi;
        const otherEdgeRatio =
          Math.hypot(tx - GLACIER_CX, ty - GLACIER_CY) /
          Math.max(1, state.glacierRadius);
        const candidateScore =
          (profile === 'expert' ? otherEdgeRatio * 240 : otherEdgeRatio * 95) -
          distToOther * 0.52 -
          cwSweep * 16;
        if (candidateScore > bestScore) {
          bestScore = candidateScore;
          desiredAngle = angleToOther;
          targetNearEdge = otherEdgeRatio > 0.6;
        }
      }
    }

    // While spinning up (charging), release when aim aligns with target and sufficient power is built
    if (v.charging) {
      const aimJitter =
        profile === 'expert'
          ? v.botAimOffsetRad * 0.05
          : profile === 'casual'
            ? v.botAimOffsetRad * 0.3
            : v.botAimOffsetRad * 0.68;
      const angleDiff = Math.abs(normalizeAngle(v.aimAngle - (desiredAngle + aimJitter)));
      const tolerance =
        profile === 'expert' ? 0.17 : profile === 'casual' ? 0.36 : 0.68;

      let minHold: number;
      if (isRescuing) {
        minHold = profile === 'expert' ? 0.04 : profile === 'casual' ? 0.08 : 0.12;
      } else if (profile === 'expert') {
        minHold = targetNearEdge ? 0.14 : Math.max(0.24, v.botDesiredHoldSec * 0.56);
      } else if (profile === 'casual') {
        minHold = Math.max(0.14, v.botDesiredHoldSec * 0.44);
      } else {
        minHold = Math.max(0.08, v.botDesiredHoldSec * 0.32);
      }

      let wantsRelease = angleDiff <= tolerance && v.chargeSec >= minHold;

      // Expert avoids launching off the far cliff if missing rivals at high charge
      if (wantsRelease && profile === 'expert' && !isRescuing && v.chargeSec < 1.8) {
        const ax = Math.cos(v.aimAngle);
        const ay = Math.sin(v.aimAngle);
        const hasRivalInLine = state.vikings.some((other) => {
          if (!other.alive || other.seatIndex === seatIndex) return false;
          const rx = other.x - v.x;
          const ry = other.y - v.y;
          const proj = rx * ax + ry * ay;
          if (proj <= 10 || proj > 260) return false;
          const perp = Math.abs(rx * -ay + ry * ax);
          return perp < VIKING_RADIUS * 1.7;
        });
        const powerRatio = Math.min(1, v.chargeSec / MAX_CHARGE_SEC);
        const projectedDist = 110 + powerRatio * 100;
        const safeLandingDist = Math.hypot(
          v.x + ax * projectedDist - GLACIER_CX,
          v.y + ay * projectedDist - GLACIER_CY,
        );
        if (!hasRivalInLine && safeLandingDist > state.glacierRadius * 0.88) {
          wantsRelease = false;
        }
      }

      // Failsafe so no bot ever spins indefinitely
      const inwardDiff = Math.abs(normalizeAngle(v.aimAngle - inwardAngle));
      const failsafeRelease =
        (v.chargeSec >= 2.2 && inwardDiff < 1.1) || v.chargeSec >= 2.8;

      if (wantsRelease || failsafeRelease) {
        return {
          ...base,
          pressed: false,
          justReleased: true,
          holdSec: v.chargeSec,
        };
      }
      return {
        ...base,
        pressed: true,
        holdSec: v.chargeSec + 1 / 60,
      };
    }

    if (v.cooldown > 0) {
      return base;
    }

    // Stationary on ice: press & hold to spin up once wait beat finishes (deterministic for delayed proxies)
    const waitThreshold =
      profile === 'expert' ? 0.34 : profile === 'casual' ? 0.16 : 0;
    const waitReady = isRescuing || v.botWaitTimer <= waitThreshold;
    if (!waitReady) {
      return base;
    }

    return {
      ...base,
      pressed: true,
      justPressed: true,
      bufferedPress: true,
    };
  },

  getHudState(state): GameHudState {
    return {
      scores: state.vikings.map((v) => v.boutWins),
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: false,
      targetScore: TARGET_WINS,
      activeSeats: state.vikings.map((v) => v.alive),
    };
  },

  getResults(state): RoundResult {
    const scores = state.vikings.map((v) => v.boutWins);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    const totalKnockoffs = state.vikings.reduce((acc, v) => acc + v.knockoffs, 0);
    const totalBoutWins = state.vikings.reduce((acc, v) => acc + v.boutWins, 0);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        bouts: state.boutNumber,
        knockoffs: totalKnockoffs,
        boutWins: totalBoutWins,
        targetWins: TARGET_WINS,
      },
    };
  },

  render(ctx, state, view, art) {
    const r = state.glacierRadius;

    // 1. Full-viewport top-down sunlit arctic fjord water backdrop
    drawTopDownArcticWater(
      ctx,
      GLACIER_CX,
      GLACIER_CY,
      r,
      state.floeProfile,
      state.floeRotation,
      view.timeSec,
      state.matchPoint,
    );

    // 2. Scenic faceted drifting fjord ice shards (soft translucent ice, no dark collidable outline)
    for (const chunk of state.iceChunks) {
      const dist = r + chunk.distOffset;
      const cx = GLACIER_CX + Math.cos(chunk.angle) * dist;
      const cy = GLACIER_CY + Math.sin(chunk.angle) * dist;
      drawFacetedIceShard(ctx, cx, cy, chunk.size, chunk.rot, chunk.variant, chunk.stretch);
    }

    // 3. Main shrinking organic faceted glacier floe (exact polygonal physics boundary)
    art.drawGlacierPlatform(
      ctx,
      GLACIER_CX,
      GLACIER_CY,
      r,
      r,
      view.timeSec,
      state.floeProfile,
      state.floeRotation,
    );

    // Subtle ice crack lines growing inward from actual polygon rim facets as floe shrinks
    const shrinkProgress = Math.max(
      0,
      Math.min(1, (GLACIER_START_RADIUS - r) / (GLACIER_START_RADIUS - GLACIER_MIN_RADIUS)),
    );
    ctx.save();
    if (shrinkProgress > 0.08) {
      ctx.strokeStyle = `rgba(59, 130, 196, ${0.22 + shrinkProgress * 0.4})`;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      const crackCount = 6;
      for (let i = 0; i < crackCount; i++) {
        const a = state.floeRotation + (i * Math.PI * 2) / crackCount + 0.26;
        const rimR = getFloeEdgeRadius(a, r, state.floeProfile, state.floeRotation);
        const outerX = GLACIER_CX + Math.cos(a) * (rimR - 3);
        const outerY = GLACIER_CY + Math.sin(a) * (rimR - 3);
        const midLen = 14 + shrinkProgress * 30;
        const midX = GLACIER_CX + Math.cos(a + 0.06) * (rimR - midLen);
        const midY = GLACIER_CY + Math.sin(a + 0.06) * (rimR - midLen);
        const tipX = GLACIER_CX + Math.cos(a - 0.05) * (rimR - midLen * 1.65);
        const tipY = GLACIER_CY + Math.sin(a - 0.05) * (rimR - midLen * 1.65);
        ctx.beginPath();
        ctx.moveTo(outerX, outerY);
        ctx.lineTo(midX, midY);
        ctx.lineTo(tipX, tipY);
        ctx.stroke();
      }
    }

    // Subtle Nordic frost crystal etching at glacier center (pure natural ice texture)
    const motifR = Math.max(18, Math.min(34, r * 0.16));
    ctx.strokeStyle = 'rgba(59, 130, 196, 0.14)';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const ex = GLACIER_CX + Math.cos(a) * motifR;
      const ey = GLACIER_CY + Math.sin(a) * motifR;
      ctx.beginPath();
      ctx.moveTo(GLACIER_CX + Math.cos(a) * (motifR * 0.28), GLACIER_CY + Math.sin(a) * (motifR * 0.28));
      ctx.lineTo(ex, ey);
      ctx.stroke();
    }

    // Soft celebratory golden exterior shimmer when any Viking is on Match Point (2/3 wins)
    if (state.matchPoint) {
      const auraAlpha = 0.2 + Math.sin(view.timeSec * 6.0) * 0.07;
      const verts = state.floeProfile.length;
      ctx.beginPath();
      for (let i = 0; i < verts; i++) {
        const a = state.floeRotation + (i / verts) * Math.PI * 2;
        const rad = (state.floeProfile[i] ?? 1) * r + 7;
        const px = GLACIER_CX + Math.cos(a) * rad;
        const py = GLACIER_CY + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.strokeStyle = `rgba(255, 224, 124, ${auraAlpha.toFixed(3)})`;
      ctx.lineWidth = 3.8;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    ctx.restore();

    // 4. Splashed Vikings bobbing cheerfully in rubber ducky swim rings in the fjord!
    for (const v of state.vikings) {
      if (v.alive) continue;
      drawDuckySwimmer(ctx, v, art);
    }

    // 5. Active Vikings on the glacier
    for (const v of state.vikings) {
      if (!v.alive) continue;
      drawGlacierViking(ctx, v, state.matchPoint, view.timeSec, art);
    }

    // 6. Comic elastic bounce impact rings
    ctx.save();
    for (const ring of state.impactRings) {
      const t = Math.max(0, Math.min(1, ring.life / ring.maxLife));
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, ring.radius, 0, Math.PI * 2);
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = t * 0.85;
      ctx.lineWidth = 3 + t * 4;
      ctx.stroke();
    }
    ctx.restore();

    // 7. Between-bout Win Count Scoreboard (shows every Viking's wins out of 3 after each bout)
    if (state.boutResetTimer > 0 && !state.finished) {
      drawBoutScoreboard(ctx, state, view.timeSec, art);
    }
  },

  renderCardArt(ctx, w, h, art) {
    const cx = w * 0.5;
    const cy = h * 0.52;
    const r = Math.min(w, h) * 0.36;

    // Matching top-down arctic fjord water for Hub card consistency
    const waterGrad = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, Math.max(w, h) * 0.78);
    waterGrad.addColorStop(0, '#44B8DB');
    waterGrad.addColorStop(0.55, '#2A84BD');
    waterGrad.addColorStop(1, '#184D82');
    ctx.fillStyle = waterGrad;
    ctx.fillRect(0, 0, w, h);

    // Subtle curved water ripples
    ctx.save();
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.24)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (const [rx, ry, len] of [
      [w * 0.08, h * 0.2, 22],
      [w * 0.78, h * 0.22, 20],
      [w * 0.1, h * 0.82, 24],
      [w * 0.76, h * 0.8, 22],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.quadraticCurveTo(rx + len * 0.5, ry - 4, rx + len, ry);
      ctx.stroke();
    }
    ctx.restore();

    // Small scenic faceted ice shards
    drawFacetedIceShard(ctx, w * 0.14, h * 0.36, 9, 0.4, 0, 1.05);
    drawFacetedIceShard(ctx, w * 0.86, h * 0.68, 10, 1.9, 1, 0.92);
    drawFacetedIceShard(ctx, w * 0.82, h * 0.24, 7, 2.7, 2, 1.1);

    art.drawGlacierPlatform(ctx, cx, cy, r, r, 0, CARD_FLOE_PROFILE, 0.22);

    // Golden comic clash starburst between shields
    art.drawEmblem(ctx, 'star', cx, cy, Math.min(w, h) * 0.14, PALETTE.goldLight, PALETTE.outline);

    // Two cheerful Vikings clashing shields
    art.drawVikingAvatar(ctx, { x: w * 0.34, y: cy, radius: 19, seatIndex: 0, mood: 'focused' });
    art.drawWoodenShield(ctx, w * 0.44, cy + 2, 13, getVikingSpec(0).color, PALETTE.parchment, -0.2);

    art.drawVikingAvatar(ctx, { x: w * 0.66, y: cy, radius: 19, seatIndex: 1, mood: 'cheer' });
    art.drawWoodenShield(ctx, w * 0.56, cy + 2, 13, getVikingSpec(1).color, PALETTE.parchment, 0.2);
  },
});

const ICE_SHARD_SHAPES: readonly (readonly (readonly [number, number])[])[] = [
  // Irregular 5-sided glacial wedge
  [
    [-1.0, -0.22],
    [-0.25, -0.82],
    [0.78, -0.45],
    [0.98, 0.32],
    [-0.18, 0.72],
  ],
  // Tapered 6-sided crystalline floe
  [
    [-0.95, 0.08],
    [-0.48, -0.68],
    [0.36, -0.78],
    [1.02, -0.12],
    [0.44, 0.68],
    [-0.42, 0.58],
  ],
  // Sharp fractured ice shard
  [
    [-1.05, -0.1],
    [-0.12, -0.76],
    [0.92, -0.24],
    [0.54, 0.64],
    [-0.58, 0.52],
  ],
  // Faceted arctic brash ice chunk
  [
    [-0.86, -0.46],
    [0.14, -0.84],
    [0.88, -0.34],
    [0.74, 0.48],
    [-0.08, 0.78],
    [-0.92, 0.28],
  ],
];

function drawTopDownArcticWater(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  glacierR: number,
  floeProfile: readonly number[],
  floeRotation: number,
  timeSec: number,
  frenzy: boolean,
): void {
  ctx.save();

  // Seamless full-viewport radial glacial fjord water gradient (covers portrait, landscape & ultrawide)
  const waterGrad = ctx.createRadialGradient(
    cx,
    cy,
    Math.max(60, glacierR * 0.72),
    cx,
    cy,
    1080,
  );
  if (frenzy) {
    waterGrad.addColorStop(0, '#54C9E6');
    waterGrad.addColorStop(0.36, '#3294CE');
    waterGrad.addColorStop(0.72, '#216AA6');
    waterGrad.addColorStop(1, '#164A7E');
  } else {
    waterGrad.addColorStop(0, '#45B8DC');
    waterGrad.addColorStop(0.36, '#2B85BE');
    waterGrad.addColorStop(0.72, '#1E5E97');
    waterGrad.addColorStop(1, '#144372');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2000, -2400, 5000, 5400);

  // Organic curved top-down sunlit water caustic ripples across the fjord expanse
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 236, 174, 0.24)'
    : 'rgba(216, 241, 252, 0.20)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const skipInnerR = Math.max(20, glacierR - 22);
  for (let row = -11; row <= 19; row++) {
    const baseY = cy + row * 78;
    const shift = Math.sin(timeSec * 1.15 + row * 0.85) * 26;
    for (let col = -5; col <= 6; col++) {
      const x = cx + col * 172 + ((row & 1) * 86) + shift - 20;
      const dx = x + 22 - cx;
      const dy = baseY - cy;
      if (dx * dx + dy * dy < skipInnerR * skipInnerR) continue;
      const waveLen = 36 + (((row * 7 + col * 3) & 3) * 11);
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + waveLen * 0.5, baseY - 6.5, x + waveLen, baseY);
      ctx.stroke();
    }
  }

  // Two staggered concentric water ripples gently pulsing outward along the faceted ice floe contour
  const verts = floeProfile.length;
  for (let k = 0; k < 2; k++) {
    const pulse = (timeSec * 0.42 + k * 0.5) % 1;
    const alpha = Math.sin(pulse * Math.PI) * 0.34;
    if (alpha <= 0.01) continue;
    const rippleOffset = 12 + pulse * 38;
    ctx.beginPath();
    if (verts >= 3) {
      for (let i = 0; i < verts; i++) {
        const a = floeRotation + (i / verts) * Math.PI * 2;
        const rad = (floeProfile[i] ?? 1) * glacierR + rippleOffset;
        const px = cx + Math.cos(a) * rad;
        const py = cy + 2 + Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.lineJoin = 'round';
    } else {
      ctx.arc(cx, cy + 2, glacierR + rippleOffset, 0, Math.PI * 2);
    }
    ctx.strokeStyle = `rgba(220, 245, 255, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  ctx.restore();
}

function drawFacetedIceShard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  rot: number,
  variant: number,
  stretch: number,
): void {
  const shape = ICE_SHARD_SHAPES[Math.abs(variant) % ICE_SHARD_SHAPES.length]!;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);

  const tracePoly = (scaleX: number, scaleY: number, ox: number, oy: number): void => {
    ctx.beginPath();
    for (let i = 0; i < shape.length; i++) {
      const [vx, vy] = shape[i]!;
      const px = ox + vx * size * stretch * scaleX;
      const py = oy + vy * size * scaleY;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  // Soft translucent submerged underwater ice skirt (grounds shard into water)
  tracePoly(1.16, 1.16, 1.2, 3.2);
  ctx.fillStyle = 'rgba(104, 202, 234, 0.34)';
  ctx.fill();

  // Frosted glacial ice body
  tracePoly(1, 1, 0, 0);
  ctx.fillStyle = 'rgba(220, 245, 255, 0.80)';
  ctx.fill();

  // Sunlit bright crystalline top-left facet
  ctx.beginPath();
  const [x0, y0] = shape[0]!;
  const [x1, y1] = shape[1]!;
  const [x2, y2] = shape[2]!;
  ctx.moveTo(x0 * size * stretch * 0.86, y0 * size * 0.86);
  ctx.lineTo(x1 * size * stretch * 0.86, y1 * size * 0.86);
  ctx.lineTo(x2 * size * stretch * 0.86, y2 * size * 0.86);
  ctx.lineTo(0, 0);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.50)';
  ctx.fill();

  // Soft frosty contour (intentionally NO dark PALETTE.outline so it reads as scenic non-collidable ice)
  tracePoly(1, 1, 0, 0);
  ctx.strokeStyle = 'rgba(92, 168, 208, 0.56)';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'miter';
  ctx.stroke();

  ctx.restore();
}

function drawGlacierViking(
  ctx: CanvasRenderingContext2D,
  v: ShieldViking,
  frenzy: boolean,
  timeSec: number,
  art: Parameters<NonNullable<typeof shieldBashGame.render>>[3],
): void {
  const spec = getVikingSpec(v.seatIndex);
  const chargeRatio = v.charging ? Math.min(1, v.chargeSec / MAX_CHARGE_SEC) : 0;
  const isLunging = v.lungeTimer > 0;
  const isSpinning = v.charging;
  const isDizzy = v.moodTimer > 0 && v.moodKind === 'dizzy';
  const cosA = Math.cos(v.aimAngle);
  const sinA = Math.sin(v.aimAngle);
  const perpX = -sinA;
  const perpY = cosA;

  // Stationary poise -> hammer-thrower counterbalance lean growing with spin speed -> lunge surge!
  const idleBreathe = !isSpinning && !isLunging ? Math.sin(timeSec * 3.2 + v.seatIndex * 1.5) * 0.9 : 0;
  const leanDist = isLunging
    ? 5.5
    : isSpinning
      ? -4.5 - chargeRatio * 5.0
      : -2.2 + idleBreathe * 0.4;
  const bodyX = v.x + cosA * leanDist;
  const bodyY = v.y + sinA * leanDist;

  // Shield rests poised when stationary, swings further outward from centrifugal force as spin accelerates!
  const shieldDist = isLunging
    ? VIKING_RADIUS + 8
    : isSpinning
      ? VIKING_RADIUS + 8 + chargeRatio * 5.5
      : VIKING_RADIUS + 6.5 + idleBreathe * 0.6;
  const shieldX = v.x + cosA * shieldDist;
  const shieldY = v.y + sinA * shieldDist;
  const shieldR = 15.5 + (chargeRatio > 0.8 ? Math.sin(timeSec * 22) * 1.4 : 0);

  // 1. Accelerating hammer-thrower circular swing swoosh trail while holding & spinning!
  if (isSpinning) {
    const trailArc = 0.78 + chargeRatio * 1.85; // ~45° gentle turn growing to ~150° full-power whirl!
    const startA = v.aimAngle - v.spinDir * trailArc;
    const endA = v.aimAngle - v.spinDir * 0.14;
    const anticlockwise = v.spinDir < 0;
    const swingR = shieldDist;

    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = 0.22 + chargeRatio * 0.28;
    ctx.lineWidth = 8 + chargeRatio * 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(v.x, v.y, swingR, startA, endA, anticlockwise);
    ctx.stroke();

    ctx.strokeStyle = chargeRatio > 0.75 ? PALETTE.goldLight : 'rgba(255, 255, 255, 0.86)';
    ctx.globalAlpha = 0.55 + chargeRatio * 0.4;
    ctx.lineWidth = 2.6 + chargeRatio * 2.6;
    ctx.beginPath();
    ctx.arc(v.x, v.y, swingR + 2, v.aimAngle - v.spinDir * (trailArc * 0.68), endA, anticlockwise);
    ctx.stroke();
    ctx.restore();
  }

  // 2. Crisp icy speed streaks trailing behind a lunging Viking kid
  if (isLunging) {
    const speed = Math.hypot(v.vx, v.vy);
    const dirX = speed > 10 ? v.vx / speed : cosA;
    const dirY = speed > 10 ? v.vy / speed : sinA;
    const sideX = -dirY;
    const sideY = dirX;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineCap = 'round';
    for (const [lat, len, width] of [
      [-16, 36, 3.4],
      [0, 48, 4.5],
      [16, 36, 3.4],
    ] as const) {
      const sx = v.x - dirX * 18 + sideX * lat;
      const sy = v.y - dirY * 18 + sideY * lat;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx - dirX * len, sy - dirY * len);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 3. Dotted aim trajectory + arrowhead chevron cleanly beyond the swinging shield
  ctx.save();
  ctx.translate(v.x, v.y);
  ctx.rotate(v.aimAngle);

  const arrowStart = shieldDist + shieldR + 4;
  const arrowLen = arrowStart + 18 + chargeRatio * 46;
  ctx.strokeStyle = v.charging ? PALETTE.gold : spec.color;
  ctx.lineWidth = v.charging ? 5.2 : 3.6;
  ctx.lineCap = 'round';
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(arrowStart, 0);
  ctx.lineTo(arrowLen, 0);
  ctx.stroke();
  ctx.setLineDash([]);

  // Arrowhead chevron
  ctx.fillStyle = v.charging ? PALETTE.goldLight : spec.color;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(arrowLen + 11, 0);
  ctx.lineTo(arrowLen - 2, -8.5);
  ctx.lineTo(arrowLen - 2, 8.5);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // 4. Glowing charge power ring snugly framing the spinning Viking body (never cutting across shield)
  if (v.charging) {
    const ringR = VIKING_RADIUS * 1.06;
    ctx.save();
    ctx.beginPath();
    ctx.arc(bodyX, bodyY, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(44, 34, 48, 0.22)';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(
      bodyX,
      bodyY,
      ringR,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * Math.max(0.08, chargeRatio),
    );
    ctx.strokeStyle = chargeRatio > 0.82 ? PALETTE.goldLight : PALETTE.gold;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  // 5. Ground contact shadow (elongated along body-to-shield axis)
  ctx.save();
  ctx.translate(v.x, v.y + 8);
  ctx.rotate(v.aimAngle);
  ctx.beginPath();
  ctx.ellipse(2, 0, VIKING_RADIUS * 1.15, VIKING_RADIUS * 0.72, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();
  ctx.restore();

  // 6. Subtle boot ice-scuff arcs while spinning faster on the ice
  if (isSpinning) {
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${(0.45 + chargeRatio * 0.45).toFixed(3)})`;
    ctx.lineWidth = 2.0 + chargeRatio * 1.4;
    ctx.lineCap = 'round';
    const scuffA = v.aimAngle + Math.PI;
    ctx.beginPath();
    ctx.arc(v.x, v.y + 5, 16, scuffA - 0.5 - chargeRatio * 0.35, scuffA + 0.5 + chargeRatio * 0.35);
    ctx.stroke();
    ctx.restore();
  }

  // 7. Fluttering Viking kid cape / scarf: gentle breeze when poised, sweeping out as spin speeds up!
  ctx.save();
  const flutterFreq = isSpinning ? 12 + chargeRatio * 14 : isLunging ? 18 : 6.5;
  const flutterAmp = isSpinning ? 3.5 + chargeRatio * 3.5 : isLunging ? 4.5 : 2.2;
  const flutter = Math.sin(timeSec * flutterFreq + v.seatIndex * 2.1) * flutterAmp;
  const capeDirAngle = isSpinning
    ? v.aimAngle + Math.PI - v.spinDir * (0.34 + chargeRatio * 0.48)
    : v.aimAngle + Math.PI;
  const cdx = Math.cos(capeDirAngle);
  const cdy = Math.sin(capeDirAngle);
  const cpx = -cdy;
  const cpy = cdx;
  const capeLen = isLunging ? 27 : isSpinning ? 21 + chargeRatio * 7 : 19;
  ctx.beginPath();
  ctx.moveTo(bodyX + cpx * 9, bodyY + cpy * 9);
  ctx.quadraticCurveTo(
    bodyX + cdx * (capeLen * 0.55) + cpx * (11 + flutter * 0.5),
    bodyY + cdy * (capeLen * 0.55) + cpy * (11 + flutter * 0.5),
    bodyX + cdx * capeLen + cpx * (7 + flutter),
    bodyY + cdy * capeLen + cpy * (7 + flutter),
  );
  ctx.lineTo(
    bodyX + cdx * (capeLen - 4) - cpx * (7 - flutter),
    bodyY + cdy * (capeLen - 4) - cpy * (7 - flutter),
  );
  ctx.quadraticCurveTo(
    bodyX + cdx * (capeLen * 0.55) - cpx * (11 - flutter * 0.5),
    bodyY + cdy * (capeLen * 0.55) - cpy * (11 - flutter * 0.5),
    bodyX - cpx * 9,
    bodyY - cpy * 9,
  );
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();

  // 8. Pivoting little Viking boots planted on the glacier
  ctx.save();
  const strideWave = isSpinning ? Math.sin(v.aimAngle * 2) * 3.5 : isLunging ? 4.5 : 0;
  const stanceWide = v.charging ? 11.5 : 9.5;
  const bootOffsets = [
    { side: -1, fwd: -4 + strideWave },
    { side: 1, fwd: -4 - strideWave },
  ] as const;
  for (const boot of bootOffsets) {
    const bx = bodyX + perpX * (boot.side * stanceWide) + cosA * boot.fwd;
    const by = bodyY + perpY * (boot.side * stanceWide) + sinA * boot.fwd + 4;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(v.aimAngle + boot.side * 0.25);
    ctx.beginPath();
    ctx.ellipse(0, 0, 7.5, 4.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodDark;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    // Cozy cream fur boot cuff
    ctx.beginPath();
    ctx.arc(-2.5, 0, 3.2, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();

  // 9. Outstretched hammer-thrower arms gripping the wooden shield!
  ctx.save();
  const shoulderSpan = 13;
  const gripSpan = 9.5;
  for (const side of [-1, 1] as const) {
    const shX = bodyX + perpX * (side * shoulderSpan) + cosA * 2;
    const shY = bodyY + perpY * (side * shoulderSpan) + sinA * 2;
    const handX = shieldX + perpX * (side * gripSpan) - cosA * 4;
    const handY = shieldY + perpY * (side * gripSpan) - sinA * 4;
    const midX = (shX + handX) * 0.5 + perpX * (side * 3.5);
    const midY = (shY + handY) * 0.5 + perpY * (side * 3.5);

    // Dark outline sleeve
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 10.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.quadraticCurveTo(midX, midY, handX, handY);
    ctx.stroke();

    // Seat-colored tunic sleeve
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(shX, shY);
    ctx.quadraticCurveTo(midX, midY, handX, handY);
    ctx.stroke();

    // Warm mitten / glove gripping shield rim
    ctx.beginPath();
    ctx.arc(handX, handY, 5.2, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }
  ctx.restore();

  // 10. Top-down rotating Viking kid head, shoulders, helmet silhouette & emblem (turns with body!)
  const mood =
    v.moodTimer > 0
      ? v.moodKind
      : v.charging || isLunging
        ? 'focused'
        : 'happy';

  const sx = 1 + v.squash * 0.18 - chargeRatio * 0.08;
  const sy = 1 - v.squash * 0.14 + chargeRatio * 0.07;

  drawTopDownGlacierVikingHead(ctx, {
    x: bodyX,
    y: bodyY,
    radius: VIKING_RADIUS * 0.86,
    seatIndex: v.seatIndex,
    aimAngle: v.aimAngle,
    mood,
    squashX: sx,
    squashY: sy,
    glow: frenzy || v.streak >= 2 || chargeRatio > 0.8,
    art,
  });

  // 11. Quartered wooden Nordic shield gripped cleanly out front (with golden charge sheen when coiled!)
  if (chargeRatio > 0.35 || isLunging) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(shieldX, shieldY, shieldR + 5, 0, Math.PI * 2);
    ctx.fillStyle = isLunging
      ? 'rgba(255, 240, 170, 0.38)'
      : `rgba(246, 195, 67, ${(0.18 + chargeRatio * 0.32).toFixed(3)})`;
    ctx.fill();
    ctx.restore();
  }

  art.drawWoodenShield(
    ctx,
    shieldX,
    shieldY,
    shieldR,
    spec.color,
    PALETTE.parchment,
    v.aimAngle + (isSpinning ? timeSec * 1.4 * v.spinDir : 0),
  );

  // 12. Playful orbiting dizzy stars when staggered by a big shield bash
  if (isDizzy) {
    ctx.save();
    for (let k = 0; k < 3; k++) {
      const a = timeSec * 7.5 + (k * Math.PI * 2) / 3;
      const sxStar = bodyX + Math.cos(a) * 16;
      const syStar = bodyY - 19 + Math.sin(a) * 5;
      art.drawEmblem(ctx, 'star', sxStar, syStar, 5.5, PALETTE.goldLight, PALETTE.outline);
    }
    ctx.restore();
  }
}

interface TopDownVikingHeadOptions {
  x: number;
  y: number;
  radius: number;
  seatIndex: number;
  aimAngle: number;
  mood: 'happy' | 'focused' | 'dizzy' | 'cheer';
  squashX: number;
  squashY: number;
  glow: boolean;
  art: Parameters<NonNullable<typeof shieldBashGame.render>>[3];
}

function drawTopDownGlacierVikingHead(
  ctx: CanvasRenderingContext2D,
  opts: TopDownVikingHeadOptions,
): void {
  const { x, y, radius: r, seatIndex, aimAngle, mood, squashX, squashY, glow, art } = opts;
  const spec = getVikingSpec(seatIndex);
  const lineW = Math.max(2.2, r * 0.092);

  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(aimAngle);

  // Optional streak / frenzy / full-charge aura
  if (glow) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.globalAlpha = 0.72;
    ctx.stroke();
    ctx.restore();
  }

  ctx.scale(squashX, squashY);

  // Overhead cozy Norse tunic shoulders (connects arms seamlessly across ±Y)
  ctx.beginPath();
  ctx.ellipse(-r * 0.1, 0, r * 0.54, r * 0.86, 0, 0, Math.PI * 2);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Warm cream fur shoulder trim collar
  ctx.beginPath();
  ctx.ellipse(-r * 0.04, 0, r * 0.42, r * 0.72, 0, Math.PI * 0.35, Math.PI * 1.65);
  ctx.strokeStyle = PALETTE.parchment;
  ctx.lineWidth = Math.max(3.2, r * 0.16);
  ctx.lineCap = 'round';
  ctx.stroke();

  // Round head base shifted slightly forward (+X) so face peeks out beneath the helmet brow
  ctx.beginPath();
  ctx.arc(r * 0.14, 0, r * 0.66, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.skinWarm;
  ctx.fill();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Rosy cheeks facing forward (+X)
  ctx.fillStyle = PALETTE.skinBlush;
  ctx.globalAlpha = 0.58;
  ctx.beginPath();
  ctx.ellipse(r * 0.48, -r * 0.38, r * 0.09, r * 0.13, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.48, r * 0.38, r * 0.09, r * 0.13, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Expressive forward-looking eyes (+X) rotating in lockstep with the Viking's aim!
  ctx.strokeStyle = PALETTE.outline;
  ctx.fillStyle = PALETTE.outline;
  ctx.lineWidth = Math.max(2, r * 0.085);
  ctx.lineCap = 'round';
  const eyeX = r * 0.49;
  const eyeSpread = r * 0.23;

  if (mood === 'dizzy') {
    for (const side of [-1, 1] as const) {
      const cy = side * eyeSpread;
      ctx.beginPath();
      ctx.moveTo(eyeX - r * 0.08, cy - r * 0.08);
      ctx.lineTo(eyeX + r * 0.08, cy + r * 0.08);
      ctx.moveTo(eyeX + r * 0.08, cy - r * 0.08);
      ctx.lineTo(eyeX - r * 0.08, cy + r * 0.08);
      ctx.stroke();
    }
  } else if (mood === 'cheer') {
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.arc(eyeX - r * 0.02, side * eyeSpread, r * 0.1, -Math.PI * 0.4, Math.PI * 0.4);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1] as const) {
      const cy = side * eyeSpread;
      ctx.beginPath();
      ctx.arc(eyeX, cy, r * 0.095, 0, Math.PI * 2);
      ctx.fill();
      // Catchlight oriented toward the shield/forward gaze
      ctx.beginPath();
      ctx.arc(eyeX + r * 0.03, cy - r * 0.025, r * 0.035, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = PALETTE.outline;
    }
    if (mood === 'focused') {
      // Determined brows angled forward toward the shield
      ctx.beginPath();
      ctx.moveTo(eyeX - r * 0.11, -eyeSpread - r * 0.11);
      ctx.lineTo(eyeX + r * 0.06, -eyeSpread + r * 0.05);
      ctx.moveTo(eyeX - r * 0.11, eyeSpread + r * 0.11);
      ctx.lineTo(eyeX + r * 0.06, eyeSpread - r * 0.05);
      ctx.stroke();
    }
  }

  // Tiny cheerful nose nub at very front (+X) for instant directional readability
  ctx.beginPath();
  ctx.arc(r * 0.74, 0, r * 0.075, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.skinBlush;
  ctx.fill();

  // Seat-distinct helmet crests rotating 360° with the head (colorblind silhouette!)
  ctx.save();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const drawHelmetDome = (fillColor: string): void => {
    ctx.beginPath();
    ctx.arc(-r * 0.08, 0, r * 0.7, Math.PI * 0.34, Math.PI * 1.66);
    ctx.quadraticCurveTo(r * 0.42, 0, -r * 0.08 + Math.cos(Math.PI * 0.34) * r * 0.7, Math.sin(Math.PI * 0.34) * r * 0.7);
    ctx.closePath();
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.stroke();
  };

  if (spec.helmet === 'horns') {
    // Curved cream Viking horns sweeping out from ±Y and curving forward (+X)
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.14, side * r * 0.56);
      ctx.quadraticCurveTo(-r * 0.18, side * r * 1.18, r * 0.44, side * r * 0.98);
      ctx.quadraticCurveTo(r * 0.14, side * r * 0.78, r * 0.16, side * r * 0.56);
      ctx.closePath();
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.stroke();
    }
    drawHelmetDome(spec.color);
  } else if (spec.helmet === 'wings') {
    // Feathered white Valkyrie wings fanning outward (±Y) and sweeping back (-X)
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(r * 0.12, side * r * 0.58);
      ctx.lineTo(-r * 0.52, side * r * 1.18);
      ctx.lineTo(-r * 0.34, side * r * 0.84);
      ctx.lineTo(-r * 0.66, side * r * 0.82);
      ctx.lineTo(-r * 0.28, side * r * 0.52);
      ctx.closePath();
      ctx.fillStyle = PALETTE.snow;
      ctx.fill();
      ctx.stroke();
    }
    drawHelmetDome(spec.color);
  } else if (spec.helmet === 'beanie') {
    // Cozy amber wool beanie with cream cuffed front brow and fluffy back pom-pom
    drawHelmetDome(spec.color);
    // Knit brow cuff curving across front (+X)
    ctx.beginPath();
    ctx.moveTo(r * 0.22, -r * 0.64);
    ctx.quadraticCurveTo(r * 0.48, 0, r * 0.22, r * 0.64);
    ctx.lineTo(r * 0.06, r * 0.62);
    ctx.quadraticCurveTo(r * 0.28, 0, r * 0.06, -r * 0.62);
    ctx.closePath();
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();
    // Big fluffy cream pom-pom at back crown (-X)
    ctx.beginPath();
    ctx.arc(-r * 0.72, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();
  } else {
    // Seat 3: wooden reindeer antlers branching symmetrically outward (±Y)
    for (const side of [-1, 1] as const) {
      const traceAntler = (): void => {
        ctx.beginPath();
        ctx.moveTo(-r * 0.14, side * r * 0.54);
        ctx.lineTo(-r * 0.42, side * r * 1.12);
        ctx.moveTo(-r * 0.28, side * r * 0.84);
        ctx.lineTo(r * 0.08, side * r * 1.04);
        ctx.moveTo(-r * 0.34, side * r * 0.94);
        ctx.lineTo(-r * 0.64, side * r * 0.92);
      };
      // Crisp dark contour beneath warm pine wood fill
      traceAntler();
      ctx.lineWidth = lineW * 2.2;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
      traceAntler();
      ctx.lineWidth = lineW * 1.15;
      ctx.strokeStyle = PALETTE.woodPine;
      ctx.stroke();
    }
    ctx.lineWidth = lineW;
    ctx.strokeStyle = PALETTE.outline;
    drawHelmetDome(spec.color);
  }

  // Helmet crown specular highlight arc
  ctx.beginPath();
  ctx.arc(-r * 0.2, -r * 0.16, r * 0.26, Math.PI * 0.95, Math.PI * 1.55);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.44)';
  ctx.lineWidth = Math.max(1.6, r * 0.09);
  ctx.stroke();
  ctx.restore();

  // Geometric colorblind emblem on the helmet crown
  art.drawEmblem(
    ctx,
    spec.emblem,
    -r * 0.18,
    0,
    r * 0.22,
    spec.textOnColor,
    PALETTE.outline,
  );

  ctx.restore();
}

function drawDuckySwimmer(
  ctx: CanvasRenderingContext2D,
  v: ShieldViking,
  art: Parameters<NonNullable<typeof shieldBashGame.render>>[3],
): void {
  const bobY = Math.sin(v.splashBobPhase) * 4.5;
  const x = v.waterX;
  const y = v.waterY + bobY;

  ctx.save();
  // Water ripple ring
  ctx.beginPath();
  ctx.ellipse(x, y + 14, 30 + Math.sin(v.splashBobPhase * 1.3) * 3, 12, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Back half of yellow inflatable ducky swim ring
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 26, 12, 0, Math.PI, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.restore();

  // Cheering Viking popping up from the waves!
  art.drawVikingAvatar(ctx, {
    x,
    y: y - 4,
    radius: 20,
    seatIndex: v.seatIndex,
    mood: 'cheer',
    showShadow: false,
  });

  // Front half of cute inflatable ducky swim ring + little rubber duck head!
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y + 10, 26, 11, 0, 0, Math.PI);
  ctx.lineWidth = 8.5;
  ctx.strokeStyle = PALETTE.gold;
  ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.beginPath();
  ctx.ellipse(x, y + 13.5, 27, 11.5, 0, 0.05 * Math.PI, 0.95 * Math.PI);
  ctx.stroke();

  // Cute little ducky head on front-right of ring
  const dx = x + 22;
  const dy = y + 3;
  ctx.beginPath();
  ctx.arc(dx, dy, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  // Orange duck beak
  ctx.beginPath();
  ctx.ellipse(dx + 8, dy + 1, 5, 3, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F97316';
  ctx.fill();
  ctx.stroke();
  // Tiny duck eye
  ctx.beginPath();
  ctx.arc(dx + 2.5, dy - 2, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.outline;
  ctx.fill();
  ctx.restore();
}

/**
 * Renders a crisp, zero-text Nordic win-tally card over the arena between bouts
 * so every player sees who won the bout and each Viking's progress toward 3 wins.
 */
function drawBoutScoreboard(
  ctx: CanvasRenderingContext2D,
  state: ShieldBashState,
  timeSec: number,
  art: Parameters<NonNullable<typeof shieldBashGame.render>>[3],
): void {
  const totalDur = Math.max(0.2, state.boutResetDuration);
  const elapsed = Math.max(0, totalDur - state.boutResetTimer);
  const enterT = Math.min(1, elapsed / 0.22);
  // Subtle overshoot bounce on entry
  const popScale = enterT < 1 ? 0.86 + Math.sin(enterT * Math.PI * 0.72) * 0.16 : 1;
  const exitAlpha =
    state.matchWinnerSeat !== null ? 1 : Math.min(1, state.boutResetTimer / 0.16);
  const alpha = Math.max(0, Math.min(1, enterT * 2.2, exitAlpha));

  const panelW = 456;
  const panelH = 166;
  const cx = GLACIER_CX;
  const cy = GLACIER_CY + 8;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.scale(popScale, popScale);

  // Soft drop shadow beneath carved Nordic board
  ctx.fillStyle = 'rgba(20, 32, 54, 0.34)';
  ctx.beginPath();
  ctx.roundRect(-panelW / 2, -panelH / 2 + 8, panelW, panelH, 24);
  ctx.fill();

  // Warm carved oak outer frame
  const woodGrad = ctx.createLinearGradient(0, -panelH / 2, 0, panelH / 2);
  woodGrad.addColorStop(0, PALETTE.woodBirch);
  woodGrad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = woodGrad;
  ctx.beginPath();
  ctx.roundRect(-panelW / 2, -panelH / 2, panelW, panelH, 22);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Warm parchment inner tray
  ctx.fillStyle = PALETTE.parchment;
  ctx.beginPath();
  ctx.roundRect(-panelW / 2 + 8, -panelH / 2 + 8, panelW - 16, panelH - 16, 16);
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = 'rgba(44, 34, 48, 0.32)';
  ctx.stroke();

  // Top floating winner crest pill (warm parchment with seat badge so crown & tally pop for all 4 Vikings)
  const crestW = 160;
  const crestH = 38;
  const crestY = -panelH / 2 - 4;
  const winnerSeat = state.boutWinnerSeat;
  const winnerSpec = winnerSeat !== null ? getVikingSpec(winnerSeat) : null;
  const winnerWins =
    winnerSeat !== null ? (state.vikings[winnerSeat]?.boutWins ?? 0) : 0;

  ctx.fillStyle = PALETTE.parchment;
  ctx.beginPath();
  ctx.roundRect(-crestW / 2, crestY - crestH / 2, crestW, crestH, 19);
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  if (winnerSpec) {
    // Crisp seat-colored badge dot on left of crest
    const badgeX = -crestW / 2 + 24;
    ctx.beginPath();
    ctx.arc(badgeX, crestY, 13, 0, Math.PI * 2);
    ctx.fillStyle = winnerSpec.color;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.fillStyle = winnerSpec.textOnColor;
    ctx.font = '900 14px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(winnerSpec.emblemSymbol, badgeX, crestY + 0.5);

    const icon = state.matchWinnerSeat !== null ? '🏆' : '👑';
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 20px system-ui, -apple-system, sans-serif';
    ctx.fillText(`${icon} ${winnerWins}/${TARGET_WINS}`, 14, crestY + 1);
  } else {
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🌊  —  🌊', 0, crestY + 1);
  }

  // 4 Viking mini win-count cards across the tray
  const cardW = 96;
  const cardH = 114;
  const gap = 10;
  const totalCardsW = state.vikings.length * cardW + Math.max(0, state.vikings.length - 1) * gap;
  const startX = -totalCardsW / 2;
  const cardTop = -panelH / 2 + 30;

  for (let i = 0; i < state.vikings.length; i++) {
    const v = state.vikings[i]!;
    const spec = getVikingSpec(v.seatIndex);
    const isWinner = winnerSeat === v.seatIndex;
    const isMatchPoint = v.boutWins === TARGET_WINS - 1 && state.matchWinnerSeat === null;
    const cardCx = startX + i * (cardW + gap) + cardW / 2;
    const liftY = isWinner ? -5 : 0;
    const cardY = cardTop + liftY;

    ctx.save();
    // Card background (golden highlight for the bout winner)
    if (isWinner) {
      const glowGrad = ctx.createLinearGradient(0, cardY, 0, cardY + cardH);
      glowGrad.addColorStop(0, '#FFFDF0');
      glowGrad.addColorStop(1, '#FEF08A');
      ctx.fillStyle = glowGrad;
    } else {
      ctx.fillStyle = '#FFFFFF';
    }
    ctx.beginPath();
    ctx.roundRect(cardCx - cardW / 2, cardY, cardW, cardH, 14);
    ctx.fill();
    ctx.lineWidth = isWinner ? 3.2 : 2.2;
    ctx.strokeStyle = isWinner ? '#B45309' : PALETTE.outline;
    ctx.stroke();

    // Seat color top ribbon bar
    ctx.fillStyle = spec.color;
    ctx.beginPath();
    ctx.roundRect(cardCx - cardW / 2 + 3, cardY + 3, cardW - 6, 12, [10, 10, 3, 3]);
    ctx.fill();

    // Cheerful Viking portrait
    art.drawVikingAvatar(ctx, {
      x: cardCx,
      y: cardY + 40,
      radius: 19,
      seatIndex: v.seatIndex,
      mood: isWinner ? 'cheer' : 'happy',
      showShadow: false,
    });

    // 3 tactile golden win pips (filled for each bout won, empty recessed slots for remaining)
    const pipY = cardY + 76;
    const pipSpacing = 24;
    for (let k = 0; k < TARGET_WINS; k++) {
      const px = cardCx + (k - (TARGET_WINS - 1) / 2) * pipSpacing;
      const earned = k < v.boutWins;
      const isNewlyEarned = isWinner && k === v.boutWins - 1;
      const pipPop = isNewlyEarned
        ? 1 + Math.max(0, Math.sin(Math.min(1, elapsed / 0.35) * Math.PI)) * 0.42
        : 1;

      ctx.save();
      ctx.translate(px, pipY);
      ctx.scale(pipPop, pipPop);

      if (earned) {
        art.drawEmblem(ctx, 'star', 0, 0, 9.5, PALETTE.gold, PALETTE.outline);
      } else {
        // Recessed empty slot (pulses softly in gold when on Match Point!)
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = '#E2ECF5';
        ctx.fill();
        ctx.lineWidth = isMatchPoint && k === TARGET_WINS - 1 ? 2.4 : 1.8;
        ctx.strokeStyle =
          isMatchPoint && k === TARGET_WINS - 1
            ? `rgba(217, 119, 6, ${(0.55 + Math.sin(timeSec * 9) * 0.35).toFixed(2)})`
            : 'rgba(44, 34, 48, 0.34)';
        ctx.stroke();
      }
      ctx.restore();
    }

    // Exact numeric tally (`0/3` .. `3/3`) right below the win pips
    ctx.fillStyle = isWinner ? '#92400E' : PALETTE.outline;
    ctx.font = '900 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${v.boutWins}/${TARGET_WINS}`, cardCx, cardY + 100);

    ctx.restore();
  }

  ctx.restore();
}
