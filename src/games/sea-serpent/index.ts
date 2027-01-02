import { PALETTE } from '../../art/index.ts';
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
  type SeatInput,
} from '../types.ts';
import {
  BASE_SPEED,
  BODY_RADIUS,
  BOOST_SPEED_BONUS,
  FJORD_ISLETS,
  FRENZY_SPEED,
  HEAD_RADIUS,
  JOY_MAX_RADIUS,
  MAX_SEGMENTS,
  MAX_TURN_RATE,
  MIN_SEGMENTS,
  SEG_SPACING,
  START_SEGMENTS,
  WATER_BOTTOM,
  WATER_LEFT,
  WATER_RIGHT,
  WATER_TOP,
  isOutsideWater,
  sampleSerpentSegments,
  type CollectibleItem,
  type CollectibleKind,
  type SeaSerpentState,
  type SerpentEntity,
  type SpinePoint,
} from './model.ts';
import { renderSeaSerpent, renderSeaSerpentCardArt } from './render.ts';

const FRENZY_WINDOW_SEC = 10;
const RESPAWN_DURATION_SEC = 1.1;
const INVULN_DURATION_SEC = 1.25;
const TARGET_SHELLS_NORMAL = 10;
const TARGET_SHELLS_FRENZY = 8;
const TARGET_FISH_NORMAL = 3;
const TARGET_FISH_FRENZY = 2;
const TARGET_GOLDEN_FISH_FRENZY = 3;

interface SpawnPoint {
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

const INITIAL_SPAWNS: readonly SpawnPoint[] = [
  { x: 185, y: 155, angle: 0.35 },
  { x: ARENA_WIDTH - 185, y: 155, angle: Math.PI - 0.35 },
  { x: 185, y: ARENA_HEIGHT - 155, angle: -0.35 },
  { x: ARENA_WIDTH - 185, y: ARENA_HEIGHT - 155, angle: -Math.PI + 0.35 },
] as const;

const RESPAWN_CANDIDATES: readonly SpawnPoint[] = [
  ...INITIAL_SPAWNS,
  { x: ARENA_WIDTH / 2, y: 130, angle: Math.PI / 2 },
  { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT - 130, angle: -Math.PI / 2 },
  { x: 165, y: ARENA_HEIGHT / 2, angle: 0 },
  { x: ARENA_WIDTH - 165, y: ARENA_HEIGHT / 2, angle: Math.PI },
] as const;

function normalizeAngle(a: number): number {
  let out = a;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

function buildStraightSpine(x: number, y: number, angle: number, segCount: number): SpinePoint[] {
  const spine: SpinePoint[] = [];
  const totalLen = (segCount + 2) * SEG_SPACING;
  const step = 4;
  const count = Math.ceil(totalLen / step);
  for (let i = 0; i <= count; i++) {
    const d = i * step;
    spine.push({
      x: x - Math.cos(angle) * d,
      y: y - Math.sin(angle) * d,
    });
  }
  return spine;
}

function trimSpine(spine: SpinePoint[], maxLen: number): SpinePoint[] {
  let acc = 0;
  for (let i = 0; i < spine.length - 1; i++) {
    const a = spine[i]!;
    const b = spine[i + 1]!;
    acc += Math.hypot(b.x - a.x, b.y - a.y);
    if (acc >= maxLen) {
      return spine.slice(0, i + 2);
    }
  }
  return spine;
}

function isSafeItemPos(
  x: number,
  y: number,
  existing: readonly CollectibleItem[],
): boolean {
  if (isOutsideWater(x, y, 36)) return false;
  for (const islet of FJORD_ISLETS) {
    if (Math.hypot(x - islet.x, y - islet.y) < islet.r + 34) {
      return false;
    }
  }
  for (const item of existing) {
    if (Math.hypot(x - item.x, y - item.y) < 34) {
      return false;
    }
  }
  return true;
}

function spawnCollectible(
  kind: CollectibleKind,
  nextId: number,
  existing: readonly CollectibleItem[],
  rng: SeededRng,
): CollectibleItem {
  let x = ARENA_WIDTH / 2;
  let y = ARENA_HEIGHT / 2;
  for (let attempt = 0; attempt < 28; attempt++) {
    const cx = rng.range(WATER_LEFT + 54, WATER_RIGHT - 54);
    const cy = rng.range(WATER_TOP + 54, WATER_BOTTOM - 54);
    if (isSafeItemPos(cx, cy, existing)) {
      x = cx;
      y = cy;
      break;
    }
  }

  const isFish = kind === 'fish' || kind === 'golden-fish';
  const swimAngle = rng.range(0, Math.PI * 2);
  const swimSpeed = kind === 'golden-fish' ? 76 : kind === 'fish' ? 56 : 0;

  return {
    id: nextId,
    kind,
    x,
    y,
    vx: isFish ? Math.cos(swimAngle) * swimSpeed : 0,
    vy: isFish ? Math.sin(swimAngle) * swimSpeed : 0,
    radius: kind === 'golden-fish' ? 16 : kind === 'fish' ? 14 : kind === 'pearl' ? 11 : 10,
    points: kind === 'golden-fish' ? 4 : kind === 'fish' ? 3 : kind === 'pearl' ? 2 : 1,
    growth: kind === 'golden-fish' || kind === 'fish' ? 2 : 1,
    phase: rng.range(0, Math.PI * 2),
    lifeSec: kind === 'pearl' ? 12 : 0,
    variant: rng.int(0, 1),
  };
}

function clampSafeWaterPoint(x: number, y: number): { x: number; y: number } {
  let cx = Math.max(WATER_LEFT + 44, Math.min(WATER_RIGHT - 44, x));
  let cy = Math.max(WATER_TOP + 44, Math.min(WATER_BOTTOM - 44, y));
  for (const islet of FJORD_ISLETS) {
    const dx = cx - islet.x;
    const dy = cy - islet.y;
    const d = Math.hypot(dx, dy);
    const minDist = islet.r + 28;
    if (d < minDist) {
      const nx = d > 0.01 ? dx / d : 1;
      const ny = d > 0.01 ? dy / d : 0;
      cx = islet.x + nx * minDist;
      cy = islet.y + ny * minDist;
    }
  }
  return { x: cx, y: cy };
}

function pickSafestRespawn(
  seatIndex: number,
  serpents: readonly SerpentEntity[],
): SpawnPoint {
  let best = RESPAWN_CANDIDATES[seatIndex % RESPAWN_CANDIDATES.length]!;
  let bestScore = -1;

  for (const cand of RESPAWN_CANDIDATES) {
    let minEnemyDist = 9999;
    for (const other of serpents) {
      if (other.seatIndex === seatIndex || other.respawnTimer > 0) continue;
      const dHead = Math.hypot(cand.x - other.x, cand.y - other.y);
      if (dHead < minEnemyDist) minEnemyDist = dHead;
      const pts = sampleSerpentSegments(other);
      for (let i = 1; i < pts.length; i += 2) {
        const pt = pts[i]!;
        const d = Math.hypot(cand.x - pt.x, cand.y - pt.y);
        if (d < minEnemyDist) minEnemyDist = d;
      }
    }
    if (minEnemyDist > bestScore) {
      bestScore = minEnemyDist;
      best = cand;
    }
  }
  return best;
}

function createInitialSeaSerpentState(
  config: RoundConfig,
  rng: SeededRng,
): SeaSerpentState {
  const serpents: SerpentEntity[] = config.seats.map((seat, idx) => {
    const sp = INITIAL_SPAWNS[idx % INITIAL_SPAWNS.length]!;
    return {
      seatIndex: seat.seatIndex,
      isHuman: !seat.isBot,
      x: sp.x,
      y: sp.y,
      angle: sp.angle,
      segments: START_SEGMENTS,
      growthPoints: 0,
      spine: buildStraightSpine(sp.x, sp.y, sp.angle, START_SEGMENTS),
      score: 0,
      streak: 0,
      boostTimer: 0,
      invulnTimer: 1.0,
      respawnTimer: 0,
      dizzyX: sp.x,
      dizzyY: sp.y,
      chompTimer: 0,
      bumps: 0,
      collected: 0,
      wasPointerActive: false,
      lastInputOriginX: sp.x,
      lastInputOriginY: sp.y,
      joyOriginX: sp.x,
      joyOriginY: sp.y,
      joyTipX: sp.x,
      joyTipY: sp.y,
      showJoyHint: false,
    };
  });

  const collectibles: CollectibleItem[] = [];
  let nextItemId = 1;

  for (let i = 0; i < TARGET_SHELLS_NORMAL; i++) {
    collectibles.push(spawnCollectible('shell', nextItemId++, collectibles, rng));
  }
  for (let i = 0; i < TARGET_FISH_NORMAL; i++) {
    collectibles.push(spawnCollectible('fish', nextItemId++, collectibles, rng));
  }

  return {
    serpents,
    collectibles,
    ripples: [],
    nextItemId,
    elapsedSec: 0,
    durationSec: config.durationSec,
    frenzy: false,
    frenzyTriggered: false,
    lastCountdownSec: 4,
    finished: false,
  };
}

function resolveDesiredAngle(serpent: SerpentEntity, input: SeatInput | undefined): number | null {
  if (!input || !input.pointerActive) {
    serpent.wasPointerActive = false;
    serpent.showJoyHint = false;
    return null;
  }

  // Keyboard WASD/Arrows and AI bots pass centered direction vectors with pressed=false:
  // use direct origin->tip vector (or dx/dy fallback) so key rollovers never retain stale anchor offset.
  if (!input.pressed) {
    serpent.wasPointerActive = false;
    serpent.showJoyHint = false;
    const rawRx = input.x - input.originX;
    const rawRy = input.y - input.originY;
    if (Math.hypot(rawRx, rawRy) >= 8) {
      return Math.atan2(rawRy, rawRx);
    }
    if (Math.hypot(input.dx, input.dy) >= 1.2) {
      return Math.atan2(input.dy, input.dx);
    }
    return null;
  }

  const originChanged =
    Math.abs(input.originX - serpent.lastInputOriginX) > 0.5 ||
    Math.abs(input.originY - serpent.lastInputOriginY) > 0.5;

  if (!serpent.wasPointerActive || input.justPressed || originChanged) {
    serpent.joyOriginX = input.originX;
    serpent.joyOriginY = input.originY;
    serpent.lastInputOriginX = input.originX;
    serpent.lastInputOriginY = input.originY;
  }

  serpent.wasPointerActive = true;
  serpent.joyTipX = input.x;
  serpent.joyTipY = input.y;
  // Show the canvas floating joystick ring only when touching directly on/near the water board
  // (external DOM joystick pads already render a live movable knob).
  serpent.showJoyHint =
    serpent.isHuman &&
    input.originX >= WATER_LEFT - 20 &&
    input.originX <= WATER_RIGHT + 20 &&
    input.originY >= WATER_TOP - 20 &&
    input.originY <= WATER_BOTTOM + 20;

  const rx = input.x - serpent.joyOriginX;
  const ry = input.y - serpent.joyOriginY;
  const dist = Math.hypot(rx, ry);

  if (dist >= 8) {
    // Floating joystick: smoothly trail the anchor behind the finger beyond JOY_MAX_RADIUS
    // so reversing direction feels immediate without lifting the finger.
    if (dist > JOY_MAX_RADIUS) {
      serpent.joyOriginX = input.x - (rx / dist) * JOY_MAX_RADIUS;
      serpent.joyOriginY = input.y - (ry / dist) * JOY_MAX_RADIUS;
    }
    return Math.atan2(ry, rx);
  }

  const dMag = Math.hypot(input.dx, input.dy);
  if (dMag >= 1.2) {
    return Math.atan2(input.dy, input.dx);
  }

  return null;
}

function isHazardPoint(
  x: number,
  y: number,
  selfSeatIndex: number,
  serpents: readonly SerpentEntity[],
  margin: number,
  predictRivalHeads: boolean,
): boolean {
  if (isOutsideWater(x, y, HEAD_RADIUS + margin)) {
    return true;
  }
  for (const islet of FJORD_ISLETS) {
    const dx = x - islet.x;
    const dy = y - islet.y;
    const r = islet.r + HEAD_RADIUS + margin;
    if (dx * dx + dy * dy < r * r) {
      return true;
    }
  }
  const headR = HEAD_RADIUS * 2.1 + margin;
  const headRSq = headR * headR;
  const predR = HEAD_RADIUS * 2.2 + margin;
  const predRSq = predR * predR;
  const bodyR = HEAD_RADIUS + BODY_RADIUS + margin;
  const bodyRSq = bodyR * bodyR;

  for (let i = 0; i < serpents.length; i++) {
    const other = serpents[i]!;
    if (other.seatIndex === selfSeatIndex || other.respawnTimer > 0 || other.invulnTimer > 0) {
      continue;
    }
    const hdx = x - other.x;
    const hdy = y - other.y;
    if (hdx * hdx + hdy * hdy < headRSq) {
      return true;
    }
    if (predictRivalHeads) {
      const fx = other.x + Math.cos(other.angle) * 46;
      const fy = other.y + Math.sin(other.angle) * 46;
      const pdx = x - fx;
      const pdy = y - fy;
      if (pdx * pdx + pdy * pdy < predRSq) {
        return true;
      }
    }
    const spine = other.spine;
    for (let k = 2; k < spine.length; k += 4) {
      const pt = spine[k]!;
      const dx = x - pt.x;
      const dy = y - pt.y;
      if (dx * dx + dy * dy < bodyRSq) {
        return true;
      }
    }
  }
  return false;
}

function measureArcClearance(
  x: number,
  y: number,
  currentAngle: number,
  desiredAngle: number,
  maxDist: number,
  selfSeatIndex: number,
  serpents: readonly SerpentEntity[],
  margin: number,
  predictRivalHeads: boolean,
): number {
  const steps = 4;
  const stepDist = maxDist / steps;
  const stepDt = stepDist / BASE_SPEED;
  let px = x;
  let py = y;
  let ang = currentAngle;

  for (let s = 1; s <= steps; s++) {
    const diff = normalizeAngle(desiredAngle - ang);
    const maxTurn = MAX_TURN_RATE * stepDt;
    ang = normalizeAngle(ang + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    px += Math.cos(ang) * stepDist;
    py += Math.sin(ang) * stepDist;
    if (isHazardPoint(px, py, selfSeatIndex, serpents, margin, predictRivalHeads)) {
      return ((s - 1) / steps) * maxDist;
    }
  }
  return maxDist;
}

function computeSeaSerpentBotInput(
  state: SeaSerpentState,
  seatIndex: number,
  profile: BotProfile,
  rng: SeededRng,
): SeatInput {
  const base = createIdleSeatInput(seatIndex);
  const self = state.serpents[seatIndex];
  if (!self || self.respawnTimer > 0 || state.finished) {
    return base;
  }

  // Symmetric low-frequency wander for casual/clumsy profiles
  const phaseShift = (seatIndex % 2) * Math.PI + Math.floor(seatIndex / 2) * (Math.PI / 2);
  const wanderWave = Math.sin(state.elapsedSec * 1.15 + phaseShift);
  const wanderWave2 = Math.cos(state.elapsedSec * 0.65 + phaseShift * 1.3);

  // Clumsy bots spend ~40% of time cruising/looping playfully before noticing a nearby treat
  let bestTarget: CollectibleItem | null = null;
  let bestValue = -Infinity;
  const clumsyCruising = profile === 'clumsy' && Math.sin(state.elapsedSec * 0.9 + phaseShift) > 0.25;

  if (!clumsyCruising) {
    for (const item of state.collectibles) {
      const dx = item.x - self.x;
      const dy = item.y - self.y;
      const dist = Math.hypot(dx, dy);

      if (profile === 'clumsy' && (dist > 145 || item.kind !== 'shell')) {
        continue;
      }
      if (profile === 'casual' && dist > 280) {
        continue;
      }

      const angToItem = Math.atan2(dy, dx);
      const turnDiff = Math.abs(normalizeAngle(angToItem - self.angle));
      const turnPenalty =
        profile === 'expert' ? turnDiff * 36 : profile === 'casual' ? turnDiff * 12 : 0;

      // Exact points-per-travel-time efficiency for expert; simpler heuristic for casual/clumsy
      const valWeight =
        profile === 'expert'
          ? item.points * (item.kind === 'pearl' ? 1.25 : 1.1)
          : profile === 'casual'
            ? Math.sqrt(item.points)
            : 1;

      const score = (valWeight * 180) / (dist + turnPenalty + 22);
      if (score > bestValue) {
        bestValue = score;
        bestTarget = item;
      }
    }
  }

  let desiredAngle = self.angle;
  if (bestTarget) {
    const leadSec = profile === 'expert' ? 0.22 : 0;
    const tx = bestTarget.x + bestTarget.vx * leadSec;
    const ty = bestTarget.y + bestTarget.vy * leadSec;
    desiredAngle = Math.atan2(ty - self.y, tx - self.x);
  } else if (profile === 'clumsy') {
    desiredAngle = normalizeAngle(self.angle + wanderWave * 0.75);
  }

  if (profile === 'clumsy') {
    desiredAngle = normalizeAngle(desiredAngle + wanderWave * 0.72 + wanderWave2 * 0.42);
  } else if (profile === 'casual') {
    desiredAngle = normalizeAngle(desiredAngle + wanderWave * 0.58 + wanderWave2 * 0.3);
  }

  // Simulate actual curved turning arc for hazard avoidance (nimble & non-cowardly!)
  const lookAhead = profile === 'expert' ? 74 : profile === 'casual' ? 40 : 24;
  const safetyMargin = profile === 'expert' ? 6 : profile === 'casual' ? 2 : -2;
  const predictRivals = profile === 'expert';

  const directClear = measureArcClearance(
    self.x,
    self.y,
    self.angle,
    desiredAngle,
    lookAhead,
    seatIndex,
    state.serpents,
    safetyMargin,
    predictRivals,
  );

  if (directClear < lookAhead) {
    const candidateOffsets = [
      0, 0.5, -0.5, 1.05, -1.05, 1.65, -1.65, 2.35, -2.35, Math.PI,
    ];
    let bestAngle = desiredAngle;
    let bestCandScore = -Infinity;
    const tinyTieBreak = rng.range(-0.001, 0.001);

    for (const off of candidateOffsets) {
      const testAng = normalizeAngle(self.angle + off);
      const clear = measureArcClearance(
        self.x,
        self.y,
        self.angle,
        testAng,
        lookAhead,
        seatIndex,
        state.serpents,
        safetyMargin,
        predictRivals,
      );
      const alignTarget = Math.cos(normalizeAngle(testAng - desiredAngle));
      const alignHeading = Math.cos(off);
      const candScore = clear * 2.8 + alignTarget * 24 + alignHeading * 16 + tinyTieBreak;
      if (candScore > bestCandScore) {
        bestCandScore = candScore;
        bestAngle = testAng;
      }
    }
    desiredAngle = bestAngle;
  }

  return {
    ...base,
    pointerActive: true,
    originX: self.x,
    originY: self.y,
    x: self.x + Math.cos(desiredAngle) * 100,
    y: self.y + Math.sin(desiredAngle) * 100,
  };
}

export const seaSerpentGame = defineMiniGame<SeaSerpentState>({
  id: 'sea-serpent',
  titleKey: 'game_sea_serpent_name',
  descKey: 'game_sea_serpent_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'drag-free',
  defaultDurationSec: 45,
  implemented: true,
  accentColor: '#0D9488',
  soloHighScore: true,
  controlHint: {
    gesture: 'drag',
    hintKey: 'hintDrag',
  },

  createInitialState(config, rng) {
    return createInitialSeaSerpentState(config, rng);
  },

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const frenzy = timeLeft <= FRENZY_WINDOW_SEC;
    let frenzyTriggered = prev.frenzyTriggered;
    let lastCountdownSec = prev.lastCountdownSec;

    // Clone mutable arrays for clean immutable step semantics
    const serpents: SerpentEntity[] = prev.serpents.map((s) => ({
      ...s,
      spine: s.spine.slice(),
    }));
    const collectibles: CollectibleItem[] = prev.collectibles.map((c) => ({ ...c }));
    const ripples = prev.ripples
      .map((r) => ({ ...r, age: r.age + dt }))
      .filter((r) => r.age < r.maxAge);
    let nextItemId = prev.nextItemId;

    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
      for (let i = 0; i < TARGET_GOLDEN_FISH_FRENZY; i++) {
        const gf = spawnCollectible('golden-fish', nextItemId++, collectibles, rng);
        collectibles.push(gf);
        ripples.push({
          x: gf.x,
          y: gf.y,
          age: 0,
          maxAge: 0.7,
          maxRadius: 34,
          color: PALETTE.goldLight,
        });
      }
    }

    const ceilLeft = Math.ceil(timeLeft);
    if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < lastCountdownSec) {
      lastCountdownSec = ceilLeft;
      events.push({ type: 'countdown', secondsLeft: ceilLeft });
    }

    // 1. Update swimming fish & timed pearls
    for (let i = collectibles.length - 1; i >= 0; i--) {
      const item = collectibles[i]!;
      if (item.lifeSec > 0) {
        item.lifeSec -= dt;
        if (item.lifeSec <= 0) {
          collectibles.splice(i, 1);
          continue;
        }
      }

      if (item.kind === 'fish' || item.kind === 'golden-fish') {
        // Gentle curved swimming
        const turn = Math.sin(elapsedSec * 1.9 + item.phase) * 0.9 * dt;
        const speed = Math.hypot(item.vx, item.vy) || (item.kind === 'golden-fish' ? 76 : 56);
        const ang = Math.atan2(item.vy, item.vx) + turn;
        item.vx = Math.cos(ang) * speed;
        item.vy = Math.sin(ang) * speed;
        item.x += item.vx * dt;
        item.y += item.vy * dt;

        // Bounce gently off shoreline walls
        if (item.x < WATER_LEFT + 34) {
          item.x = WATER_LEFT + 34;
          item.vx = Math.abs(item.vx);
        } else if (item.x > WATER_RIGHT - 34) {
          item.x = WATER_RIGHT - 34;
          item.vx = -Math.abs(item.vx);
        }
        if (item.y < WATER_TOP + 34) {
          item.y = WATER_TOP + 34;
          item.vy = Math.abs(item.vy);
        } else if (item.y > WATER_BOTTOM - 34) {
          item.y = WATER_BOTTOM - 34;
          item.vy = -Math.abs(item.vy);
        }

        // Bounce gently off rocky islets
        for (const islet of FJORD_ISLETS) {
          const dx = item.x - islet.x;
          const dy = item.y - islet.y;
          const dist = Math.hypot(dx, dy);
          const minDist = islet.r + item.radius + 14;
          if (dist < minDist && dist > 0.01) {
            const nx = dx / dist;
            const ny = dy / dist;
            item.x = islet.x + nx * minDist;
            item.y = islet.y + ny * minDist;
            const dot = item.vx * nx + item.vy * ny;
            if (dot < 0) {
              item.vx -= 2 * dot * nx;
              item.vy -= 2 * dot * ny;
            }
          }
        }
      }
    }

    // 2. Steer & move serpents (and handle respawns)
    for (let i = 0; i < serpents.length; i++) {
      const s = serpents[i]!;
      s.boostTimer = Math.max(0, s.boostTimer - dt);
      s.chompTimer = Math.max(0, s.chompTimer - dt);
      s.invulnTimer = Math.max(0, s.invulnTimer - dt);

      if (s.respawnTimer > 0) {
        s.respawnTimer = Math.max(0, s.respawnTimer - dt);
        s.showJoyHint = false;
        if (s.respawnTimer <= 0) {
          const sp = pickSafestRespawn(s.seatIndex, serpents);
          s.x = sp.x;
          s.y = sp.y;
          s.angle = sp.angle;
          s.spine = buildStraightSpine(sp.x, sp.y, sp.angle, s.segments);
          s.invulnTimer = INVULN_DURATION_SEC;
          events.push({ type: 'sparkle', x: s.x, y: s.y, count: 6, color: PALETTE.glacierLight });
          ripples.push({
            x: s.x,
            y: s.y,
            age: 0,
            maxAge: 0.55,
            maxRadius: 30,
            color: PALETTE.glacierLight,
          });
        }
        continue;
      }

      const desiredAngle = resolveDesiredAngle(s, inputs[i]);
      if (desiredAngle !== null) {
        const diff = normalizeAngle(desiredAngle - s.angle);
        const maxDelta = MAX_TURN_RATE * dt;
        const clamped = Math.max(-maxDelta, Math.min(maxDelta, diff));
        s.angle = normalizeAngle(s.angle + clamped);
      }

      const baseSpd = frenzy ? FRENZY_SPEED : BASE_SPEED;
      const spd = baseSpd + (s.boostTimer > 0 ? BOOST_SPEED_BONUS : 0);
      s.x += Math.cos(s.angle) * spd * dt;
      s.y += Math.sin(s.angle) * spd * dt;

      // While invulnerable, keep serpent smoothly inside shoreline and outside islets
      if (s.invulnTimer > 0) {
        if (isOutsideWater(s.x, s.y, HEAD_RADIUS + 4)) {
          const clamped = clampSafeWaterPoint(s.x, s.y);
          s.x = clamped.x;
          s.y = clamped.y;
          s.angle = Math.atan2(ARENA_HEIGHT / 2 - s.y, ARENA_WIDTH / 2 - s.x);
        }
        for (const islet of FJORD_ISLETS) {
          const dx = s.x - islet.x;
          const dy = s.y - islet.y;
          const dist = Math.hypot(dx, dy);
          const minDist = islet.r + HEAD_RADIUS + 2;
          if (dist < minDist && dist > 0.01) {
            s.x = islet.x + (dx / dist) * minDist;
            s.y = islet.y + (dy / dist) * minDist;
          }
        }
      }

      // Record spine trail (O(1) bounded length)
      const headPt = s.spine[0];
      if (!headPt || (s.x - headPt.x) * (s.x - headPt.x) + (s.y - headPt.y) * (s.y - headPt.y) >= 6.25) {
        s.spine.unshift({ x: s.x, y: s.y });
        const maxPts = Math.ceil(((s.segments + 3) * SEG_SPACING) / 2.4);
        if (s.spine.length > maxPts + 16) {
          s.spine = trimSpine(s.spine, (s.segments + 3) * SEG_SPACING);
        }
      }
    }

    // 3. Collectible magnetism (mixed-age delight: gentle trailing boost) & pickups
    const leaderScore = serpents.reduce((m, s) => Math.max(m, s.score), 0);
    for (let cIdx = collectibles.length - 1; cIdx >= 0; cIdx--) {
      const item = collectibles[cIdx]!;

      // Gentle magnetism toward nearest alive serpent (extra friendly pull when trailing)
      let pullSerpent: SerpentEntity | null = null;
      let bestPullDist = Infinity;
      for (const s of serpents) {
        if (s.respawnTimer > 0) continue;
        const trailing = leaderScore - s.score >= 8;
        const magnetRange =
          item.kind === 'shell' || item.kind === 'pearl'
            ? trailing
              ? 48
              : 32
            : trailing
              ? 36
              : 24;
        const d = Math.hypot(s.x - item.x, s.y - item.y);
        if (d < magnetRange && d < bestPullDist) {
          bestPullDist = d;
          pullSerpent = s;
        }
      }
      if (pullSerpent && bestPullDist > 1) {
        const pullSpeed = leaderScore - pullSerpent.score >= 8 ? 105 : 65;
        item.x += ((pullSerpent.x - item.x) / bestPullDist) * pullSpeed * dt;
        item.y += ((pullSerpent.y - item.y) / bestPullDist) * pullSpeed * dt;
      }

      // Check pickup (find closest eligible serpent for tie-free fairness)
      let eater: SerpentEntity | null = null;
      let eatDist = Infinity;
      for (const s of serpents) {
        if (s.respawnTimer > 0) continue;
        const d = Math.hypot(s.x - item.x, s.y - item.y);
        if (d <= HEAD_RADIUS + item.radius + 7 && d < eatDist) {
          eatDist = d;
          eater = s;
        }
      }

      if (eater) {
        const pts = item.points * (frenzy ? 2 : 1);
        eater.score += pts;
        eater.streak += 1;
        eater.collected += 1;
        eater.chompTimer = 0.22;
        eater.growthPoints += item.growth;
        while (eater.growthPoints >= 2) {
          eater.growthPoints -= 2;
          if (eater.segments < MAX_SEGMENTS) {
            eater.segments += 1;
          }
        }
        if (item.kind !== 'shell') {
          eater.boostTimer = 0.4;
        }

        events.push({
          type: 'score',
          seatIndex: eater.seatIndex,
          delta: pts,
          x: item.x,
          y: item.y - 12,
          streak: eater.streak,
        });
        if (item.kind === 'fish' || item.kind === 'golden-fish' || item.kind === 'pearl') {
          events.push({
            type: 'sparkle',
            x: item.x,
            y: item.y,
            count: item.kind === 'golden-fish' ? 12 : 7,
            color: item.kind === 'fish' ? PALETTE.fjordFoam : PALETTE.gold,
          });
          ripples.push({
            x: item.x,
            y: item.y,
            age: 0,
            maxAge: 0.48,
            maxRadius: 24,
            color: item.kind === 'fish' ? PALETTE.fjordFoam : PALETTE.goldLight,
          });
        }
        collectibles.splice(cIdx, 1);
      }
    }

    // 4. Non-violent 4+ bump checks (shoreline, islets, other serpents' bodies)
    const bumpedIndices: number[] = [];
    const bodyHitDist = HEAD_RADIUS + BODY_RADIUS - 3.5;
    const bodyHitDistSq = bodyHitDist * bodyHitDist;
    const headHitDistSq = (HEAD_RADIUS * 1.72) * (HEAD_RADIUS * 1.72);

    for (let i = 0; i < serpents.length; i++) {
      const s = serpents[i]!;
      if (s.respawnTimer > 0 || s.invulnTimer > 0) continue;

      let bumped = isOutsideWater(s.x, s.y, HEAD_RADIUS);

      if (!bumped) {
        for (const islet of FJORD_ISLETS) {
          if (Math.hypot(s.x - islet.x, s.y - islet.y) < islet.r + HEAD_RADIUS - 2) {
            bumped = true;
            break;
          }
        }
      }

      if (!bumped) {
        for (let j = 0; j < serpents.length; j++) {
          if (i === j) continue;
          const other = serpents[j]!;
          if (other.respawnTimer > 0 || other.invulnTimer > 0) continue;
          const hdx = s.x - other.x;
          const hdy = s.y - other.y;
          // Head-to-head bonk
          if (hdx * hdx + hdy * hdy < headHitDistSq) {
            bumped = true;
            break;
          }
          // Head-to-body cutoff bump checked directly against spine samples
          const spine = other.spine;
          const maxSpineIdx = Math.min(spine.length, (other.segments + 1) * 4);
          for (let k = 3; k < maxSpineIdx; k += 2) {
            const pt = spine[k]!;
            const dx = s.x - pt.x;
            const dy = s.y - pt.y;
            if (dx * dx + dy * dy < bodyHitDistSq) {
              bumped = true;
              break;
            }
          }
          if (bumped) break;
        }
      }

      if (bumped) {
        bumpedIndices.push(i);
      }
    }

    // Apply comical dizzy poof & drop glowing pearls along former body
    const crashAudioSites: Array<{ x: number; y: number; eventIndex: number }> = [];
    for (const idx of bumpedIndices) {
      const s = serpents[idx]!;
      const pts = sampleSerpentSegments(s);
      s.dizzyX = s.x;
      s.dizzyY = s.y;
      s.respawnTimer = RESPAWN_DURATION_SEC;
      s.streak = 0;
      s.bumps += 1;

      const pearlCount = Math.min(4, Math.max(2, Math.floor(s.segments / 4)));
      for (let p = 0; p < pearlCount; p++) {
        const sampleIdx = Math.min(
          pts.length - 1,
          Math.max(1, Math.floor(((p + 1) / (pearlCount + 1)) * pts.length)),
        );
        const basePt = pts[sampleIdx] ?? { x: s.x, y: s.y };
        const jitterX = rng.range(-12, 12);
        const jitterY = rng.range(-12, 12);
        const safe = clampSafeWaterPoint(basePt.x + jitterX, basePt.y + jitterY);
        collectibles.push({
          id: nextItemId++,
          kind: 'pearl',
          x: safe.x,
          y: safe.y,
          vx: 0,
          vy: 0,
          radius: 11,
          points: 2,
          growth: 1,
          phase: rng.range(0, Math.PI * 2),
          lifeSec: 12,
          variant: 0,
        });
      }

      s.segments = Math.max(MIN_SEGMENTS, Math.floor(s.segments * 0.55));

      // Emit crisp crash impact + water splash SFX, coalescing simultaneous head-on collisions
      // on the same tick into one punchier crash so audio never double-stacks.
      const nearbySite = crashAudioSites.find(
        (site) => Math.hypot(site.x - s.dizzyX, site.y - s.dizzyY) < 75,
      );
      if (nearbySite) {
        const existing = events[nearbySite.eventIndex];
        if (existing && existing.type === 'hit') {
          const mergedSeats = Array.from(
            new Set([...(existing.involvedSeats ?? []), s.seatIndex]),
          );
          events[nearbySite.eventIndex] = {
            ...existing,
            intensity: Math.max(existing.intensity ?? 1, 1.15),
            hitstopSec: Math.max(existing.hitstopSec ?? 0.02, s.isHuman ? 0.036 : 0.024),
            involvedSeats: mergedSeats,
          };
        }
      } else {
        const hitIdx = events.length;
        events.push({
          type: 'hit',
          x: s.dizzyX,
          y: s.dizzyY,
          intensity: s.isHuman ? 1.05 : 0.88,
          color: PALETTE.goldLight,
          hitstopSec: s.isHuman ? 0.032 : 0.016,
          involvedSeats: [s.seatIndex],
        });
        events.push({
          type: 'splash',
          x: s.dizzyX,
          y: s.dizzyY,
          color: PALETTE.fjordFoam,
          seatIndex: s.seatIndex,
        });
        crashAudioSites.push({ x: s.dizzyX, y: s.dizzyY, eventIndex: hitIdx });
      }
      ripples.push({
        x: s.dizzyX,
        y: s.dizzyY,
        age: 0,
        maxAge: 0.65,
        maxRadius: 42,
        color: PALETTE.fjordFoam,
      });
    }

    // 5. Replenish collectibles cleanly
    let shellCount = 0;
    let fishCount = 0;
    let goldenFishCount = 0;
    for (const c of collectibles) {
      if (c.kind === 'shell') shellCount++;
      else if (c.kind === 'fish') fishCount++;
      else if (c.kind === 'golden-fish') goldenFishCount++;
    }

    const wantShells = frenzy ? TARGET_SHELLS_FRENZY : TARGET_SHELLS_NORMAL;
    const wantFish = frenzy ? TARGET_FISH_FRENZY : TARGET_FISH_NORMAL;
    const wantGolden = frenzy ? TARGET_GOLDEN_FISH_FRENZY : 0;

    while (shellCount < wantShells) {
      collectibles.push(spawnCollectible('shell', nextItemId++, collectibles, rng));
      shellCount++;
    }
    while (fishCount < wantFish) {
      collectibles.push(spawnCollectible('fish', nextItemId++, collectibles, rng));
      fishCount++;
    }
    while (goldenFishCount < wantGolden) {
      collectibles.push(spawnCollectible('golden-fish', nextItemId++, collectibles, rng));
      goldenFishCount++;
    }

    const finished = elapsedSec >= prev.durationSec;
    if (finished) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        serpents,
        collectibles,
        ripples,
        nextItemId,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        frenzy,
        frenzyTriggered,
        lastCountdownSec,
        finished,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile, rng) {
    return computeSeaSerpentBotInput(state, seatIndex, profile, rng);
  },

  getHudState(state): GameHudState {
    return {
      scores: state.serpents.map((s) => s.score),
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
      activeSeats: state.serpents.map((s) => s.respawnTimer <= 0),
    };
  },

  getResults(state): RoundResult {
    const scores = state.serpents.map((s) => s.score);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    const totalBumps = state.serpents.reduce((sum, s) => sum + s.bumps, 0);
    const totalCollected = state.serpents.reduce((sum, s) => sum + s.collected, 0);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        totalBumps,
        totalCollected,
      },
    };
  },

  render(ctx, state, view, art) {
    renderSeaSerpent(ctx, state, view, art);
  },

  renderCardArt(ctx, w, h, art) {
    renderSeaSerpentCardArt(ctx, w, h, art);
  },
});
