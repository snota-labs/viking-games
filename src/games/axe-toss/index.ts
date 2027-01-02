import type { SeededRng } from '../../engine/rng.ts';
import {
  computeRankings,
  createIdleSeatInput,
  defineMiniGame,
  type BotProfile,
  type GameEvent,
  type GameHudState,
  type RoundConfig,
  type RoundResult,
} from '../types.ts';
import { renderAxeToss, renderAxeTossCardArt } from './render.ts';
import {
  AXE_BAY_LEFT_X,
  AXE_BAY_RIGHT_X,
  AXE_BAY_TOP_Y,
  AXE_DURATION_SEC,
  AXE_FRENZY_WINDOW_SEC,
  AXE_HALF_SWEEP,
  AXE_PIER_Y,
  AXE_SEAT_LAYOUT,
  AXE_SPEED,
  AXE_THROW_COOLDOWN_SEC,
  type AxeSeatState,
  type AxeTossState,
  type TargetImpactFx,
  type ThrownAxe,
  type WaterSplashFx,
  type WoodenTarget,
} from './types.ts';

function segmentIntersectsCircle(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  cx: number,
  cy: number,
  r: number,
): boolean {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return Math.hypot(cx - x1, cy - y1) <= r;
  }
  const t = Math.max(0, Math.min(1, ((cx - x1) * dx + (cy - y1) * dy) / lenSq));
  const closestX = x1 + t * dx;
  const closestY = y1 + t * dy;
  return Math.hypot(cx - closestX, cy - closestY) <= r;
}

/**
 * Subtle, invisible diegetic aim-snap magnetism ONLY for Vikings trailing by >= 4 points
 * after the first 6s, gently nudging grazing taps onto a wooden target (never labeled!).
 */
function computeAssistedAimAngle(
  seat: AxeSeatState,
  targets: readonly WoodenTarget[],
  leaderScore: number,
  elapsedSec: number,
): number {
  const deficit = leaderScore - seat.score;
  if (elapsedSec < 6 || deficit < 4) {
    return seat.aimAngle;
  }
  const maxSnap = Math.min(0.085, 0.04 + (deficit - 4) * 0.008);
  const ox = seat.pierX;
  const oy = seat.pierY - 36;

  let bestAngle = seat.aimAngle;
  let bestErr = maxSnap;

  for (const t of targets) {
    if (!t.alive) continue;
    // Estimate intercept point using flight time
    const rawDist = Math.hypot(t.x - ox, t.y - oy);
    const flightTime = rawDist / AXE_SPEED;
    const predX = Math.max(105, Math.min(895, t.x + t.vx * flightTime * 0.75));
    const desiredAngle = Math.atan2(t.y - oy, predX - ox);
    const diff = Math.abs(desiredAngle - seat.aimAngle);
    if (diff < bestErr) {
      bestErr = diff;
      bestAngle = seat.aimAngle + (desiredAngle - seat.aimAngle) * 0.75;
    }
  }
  return bestAngle;
}

function createInitialTargets(rng: SeededRng): { targets: WoodenTarget[]; nextId: number } {
  const targets: WoodenTarget[] = [];
  let nextId = 1;

  // Front lane: 4 steady wooden shields on fjord posts (+1, generous 6yo hits!)
  const frontZones = [185, 395, 605, 815] as const;
  for (let i = 0; i < frontZones.length; i++) {
    const zx = frontZones[i]!;
    const offset = rng.range(-22, 22);
    targets.push({
      id: nextId++,
      kind: 'shield',
      laneIndex: 0,
      basePoints: 1,
      radius: 40,
      hitRadius: 46,
      baseY: 365,
      zoneCenterX: zx,
      x: zx + offset,
      y: 365,
      vx: 0,
      bobPhase: rng.range(0, Math.PI * 2),
      alive: true,
      respawnTimer: 0,
      popIn: 1,
    });
  }

  // Middle lane: 3 medium painted wooden bullseye targets gliding on wooden rafts (+2)
  const midStarts = [220, 500, 780] as const;
  for (let i = 0; i < midStarts.length; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const speed = rng.range(112, 142);
    targets.push({
      id: nextId++,
      kind: 'bullseye',
      laneIndex: 1,
      basePoints: 2,
      radius: 33,
      hitRadius: 39,
      baseY: 250,
      zoneCenterX: midStarts[i]!,
      x: midStarts[i]!,
      y: 250,
      vx: dir * speed,
      bobPhase: rng.range(0, Math.PI * 2),
      alive: true,
      respawnTimer: 0,
      popIn: 1,
    });
  }

  // Back lane: 1 fast-gliding golden floating wooden shield (+3 / +6 in Frenzy!)
  const goldDir = rng.chance(0.5) ? 1 : -1;
  targets.push({
    id: nextId++,
    kind: 'golden',
    laneIndex: 2,
    basePoints: 3,
    radius: 29,
    hitRadius: 35,
    baseY: 142,
    zoneCenterX: 500,
    x: goldDir > 0 ? 160 : 840,
    y: 142,
    vx: goldDir * rng.range(205, 238),
    bobPhase: rng.range(0, Math.PI * 2),
    alive: true,
    respawnTimer: 0,
    popIn: 1,
  });

  return { targets, nextId };
}

function createInitialAxeState(config: RoundConfig, rng: SeededRng): AxeTossState {
  const durationSec = config.durationSec > 0 ? config.durationSec : AXE_DURATION_SEC;
  const seats: AxeSeatState[] = config.seats.map((s, idx) => {
    const layout = AXE_SEAT_LAYOUT[idx] ?? AXE_SEAT_LAYOUT[0]!;
    const startPhase = rng.range(0, Math.PI * 2);
    const speed = 1.72;
    return {
      seatIndex: s.seatIndex,
      pierX: layout.x,
      pierY: AXE_PIER_Y,
      centerAngle: layout.centerAngle,
      halfSweep: AXE_HALF_SWEEP,
      aimPhase: startPhase,
      aimSpeed: speed,
      aimAngle: layout.centerAngle + Math.sin(startPhase) * AXE_HALF_SWEEP,
      cooldown: 0,
      throwAnim: 0,
      cheerTimer: 0,
      bounce: 0,
      score: 0,
      streak: 0,
      bestStreak: 0,
      throws: 0,
      hits: 0,
    };
  });

  const { targets, nextId } = createInitialTargets(rng);

  return {
    seats,
    targets,
    axes: [],
    impacts: [],
    splashes: [],
    elapsedSec: 0,
    durationSec,
    frenzy: false,
    frenzyTriggered: false,
    nextEntityId: nextId,
    countdownLastSent: 4,
    finished: false,
  };
}

export const axeTossGame = defineMiniGame<AxeTossState>({
  id: 'axe-toss',
  titleKey: 'game_axe_toss_name',
  descKey: 'game_axe_toss_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: AXE_DURATION_SEC,
  implemented: true,
  accentColor: '#9C5E2B',
  soloHighScore: true,
  controlHint: {
    gesture: 'tap',
    hintKey: 'hintTap',
  },

  createInitialState(config, rng) {
    return createInitialAxeState(config, rng);
  },

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const frenzy = timeLeft <= AXE_FRENZY_WINDOW_SEC;
    let frenzyTriggered = prev.frenzyTriggered;
    let nextEntityId = prev.nextEntityId;

    const targets: WoodenTarget[] = prev.targets.map((t) => ({ ...t }));
    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
      // Spawn a 2nd fast-gliding golden floating wooden shield for Fjord Frenzy!
      const dir = rng.chance(0.5) ? 1 : -1;
      targets.push({
        id: nextEntityId++,
        kind: 'golden',
        laneIndex: 2,
        basePoints: 3,
        radius: 29,
        hitRadius: 35,
        baseY: 142,
        zoneCenterX: 500,
        x: dir > 0 ? 120 : 880,
        y: 142,
        vx: dir * rng.range(215, 250),
        bobPhase: rng.range(0, Math.PI * 2),
        alive: true,
        respawnTimer: 0,
        popIn: 0,
      });
    }

    // Countdown ticks at 3, 2, 1 seconds remaining
    let countdownLastSent = prev.countdownLastSent;
    const ceilLeft = Math.ceil(timeLeft);
    if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < countdownLastSent) {
      countdownLastSent = ceilLeft;
      events.push({ type: 'countdown', secondsLeft: ceilLeft });
    }

    // Update targets (bobbing, gliding, respawning)
    for (const t of targets) {
      t.bobPhase += dt * (t.kind === 'golden' ? 5.2 : 3.2);
      if (!t.alive) {
        t.respawnTimer -= dt;
        if (t.respawnTimer <= 0) {
          t.alive = true;
          t.popIn = 0;
          if (t.kind === 'shield') {
            t.x = t.zoneCenterX + rng.range(-28, 28);
            t.y = t.baseY;
          } else {
            const fromLeft = rng.chance(0.5);
            t.x = fromLeft ? 105 : 895;
            const speed =
              t.kind === 'golden' ? rng.range(205, 245) : rng.range(115, 148);
            t.vx = fromLeft ? speed : -speed;
            t.y = t.baseY;
          }
        }
        continue;
      }

      if (t.popIn < 1) {
        t.popIn = Math.min(1, t.popIn + dt * 5.2);
      }

      t.x += t.vx * dt;
      t.y = t.baseY + Math.sin(t.bobPhase) * (t.kind === 'shield' ? 4 : 6);

      // Bounce gliding wooden rafts smoothly within the target bay
      if (t.vx < 0 && t.x < 105) {
        t.x = 105;
        t.vx = Math.abs(t.vx);
      } else if (t.vx > 0 && t.x > 895) {
        t.x = 895;
        t.vx = -Math.abs(t.vx);
      }
    }

    // Update seats & oscillating aim fans
    const leaderScore = prev.seats.reduce((mx, s) => Math.max(mx, s.score), 0);
    const seats: AxeSeatState[] = prev.seats.map((s) => {
      const nextPhase = s.aimPhase + s.aimSpeed * dt;
      return {
        ...s,
        aimPhase: nextPhase,
        aimAngle: s.centerAngle + Math.sin(nextPhase) * s.halfSweep,
        cooldown: Math.max(0, s.cooldown - dt),
        throwAnim: Math.max(0, s.throwAnim - dt * 4.5),
        cheerTimer: Math.max(0, s.cheerTimer - dt),
        bounce: Math.max(0, s.bounce - dt * 4),
      };
    });

    const axes: ThrownAxe[] = prev.axes.map((a) => ({ ...a }));
    const impacts: TargetImpactFx[] = [];
    for (const imp of prev.impacts) {
      const nt = imp.timer - dt;
      if (nt > 0) {
        impacts.push({ ...imp, timer: nt });
      }
    }
    const splashes: WaterSplashFx[] = [];
    for (const sp of prev.splashes) {
      const nt = sp.timer - dt;
      if (nt > 0) {
        splashes.push({ ...sp, timer: nt });
      }
    }

    // Process taps to throw spinning wooden-handled axes upward at targets
    const tappers: number[] = [];
    for (let i = 0; i < seats.length; i++) {
      const inp = inputs[i];
      if (inp && (inp.justPressed || inp.bufferedPress) && seats[i]!.cooldown <= 0) {
        tappers.push(i);
      }
    }
    const seatOrder = tappers.length > 1 ? rng.shuffle(tappers) : tappers;
    for (const seatIdx of seatOrder) {
      const seat = seats[seatIdx];
      if (!seat) continue;
      {
        const launchAngle = computeAssistedAimAngle(seat, targets, leaderScore, elapsedSec);
        const ox = seat.pierX;
        const oy = seat.pierY - 36;

        axes.push({
          id: nextEntityId++,
          seatIndex: seatIdx,
          x: ox,
          y: oy,
          prevX: ox,
          prevY: oy,
          vx: Math.cos(launchAngle) * AXE_SPEED,
          vy: Math.sin(launchAngle) * AXE_SPEED,
          rotation: launchAngle + Math.PI / 2,
          spinSpeed: launchAngle >= -Math.PI / 2 ? 17 : -17,
        });

        seat.cooldown = AXE_THROW_COOLDOWN_SEC;
        seat.throwAnim = 1;
        seat.throws += 1;
        events.push({ type: 'whoosh', pitch: 0.92 + seatIdx * 0.06 });
      }
    }

    // Advance axes & check continuous swept collision against wooden targets (randomized tie-break)
    const axeIndices =
      axes.length > 1 ? rng.shuffle(axes.map((_a, idx) => idx)) : axes.map((_a, idx) => idx);
    const removedAxes = new Set<number>();

    for (const idx of axeIndices) {
      const axe = axes[idx]!;
      axe.prevX = axe.x;
      axe.prevY = axe.y;
      axe.x += axe.vx * dt;
      axe.y += axe.vy * dt;
      axe.rotation += axe.spinSpeed * dt;

      // Check collision with active wooden targets (prefer highest-value overlapping target)
      let hitTarget: WoodenTarget | null = null;
      for (const target of targets) {
        if (!target.alive) continue;
        if (
          segmentIntersectsCircle(
            axe.prevX,
            axe.prevY,
            axe.x,
            axe.y,
            target.x,
            target.y,
            target.hitRadius,
          )
        ) {
          if (!hitTarget || target.basePoints > hitTarget.basePoints) {
            hitTarget = target;
          }
        }
      }

      if (hitTarget) {
        removedAxes.add(idx);
        hitTarget.alive = false;
        hitTarget.respawnTimer =
          hitTarget.kind === 'shield'
            ? 1.55
            : hitTarget.kind === 'bullseye'
              ? 1.35
              : frenzy
                ? 1.1
                : 1.5;

        const seat = seats[axe.seatIndex];
        if (seat) {
          seat.hits += 1;
          seat.streak += 1;
          if (seat.streak > seat.bestStreak) {
            seat.bestStreak = seat.streak;
          }
          seat.cheerTimer = 0.55;
          seat.bounce = 1;

          const base = frenzy ? hitTarget.basePoints * 2 : hitTarget.basePoints;
          const streakBonus = seat.streak >= 3 ? 1 : 0;
          const delta = base + streakBonus;
          seat.score += delta;

          events.push({
            type: 'hit',
            x: hitTarget.x,
            y: hitTarget.y,
            intensity: hitTarget.kind === 'golden' ? 1.15 : 0.85,
            hitstopSec: 0.018,
            seatIndex: seat.seatIndex,
          });
          events.push({
            type: 'score',
            seatIndex: seat.seatIndex,
            delta,
            x: hitTarget.x,
            y: hitTarget.y - 24,
            streak: seat.streak,
          });
          if (hitTarget.kind === 'golden' || seat.streak >= 3) {
            events.push({
              type: 'sparkle',
              x: hitTarget.x,
              y: hitTarget.y,
              count: hitTarget.kind === 'golden' ? 14 : 9,
            });
          }
        }

        impacts.push({
          x: hitTarget.x,
          y: hitTarget.y,
          seatIndex: axe.seatIndex,
          kind: hitTarget.kind,
          angle: axe.rotation,
          timer: 0.34,
          maxTimer: 0.34,
        });
        continue;
      }

      // Check harmless fjord splash if axe exits top/sides of target bay
      if (axe.y <= AXE_BAY_TOP_Y || axe.x <= AXE_BAY_LEFT_X || axe.x >= AXE_BAY_RIGHT_X) {
        removedAxes.add(idx);
        const splashX = Math.max(AXE_BAY_LEFT_X + 12, Math.min(AXE_BAY_RIGHT_X - 12, axe.x));
        const splashY = Math.max(AXE_BAY_TOP_Y + 8, axe.y);
        splashes.push({
          x: splashX,
          y: splashY,
          timer: 0.45,
          maxTimer: 0.45,
        });
        events.push({
          type: 'splash',
          x: splashX,
          y: splashY,
          intensity: 0.7,
          seatIndex: axe.seatIndex,
        });

        const seat = seats[axe.seatIndex];
        if (seat) {
          seat.streak = 0;
        }
      }
    }

    const survivingAxes = axes.filter((_a, idx) => !removedAxes.has(idx));

    const finished = elapsedSec >= prev.durationSec;
    if (finished) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        seats,
        targets,
        axes: survivingAxes,
        impacts,
        splashes,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        frenzy,
        frenzyTriggered,
        nextEntityId,
        countdownLastSent,
        finished,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile: BotProfile, rng) {
    const base = createIdleSeatInput(seatIndex);
    const seat = state.seats[seatIndex];
    if (!seat || state.finished || seat.cooldown > 0) {
      return base;
    }

    const ox = seat.pierX;
    const oy = seat.pierY - 36;
    const dx = Math.cos(seat.aimAngle);
    const dy = Math.sin(seat.aimAngle);

    const leadFactor = profile === 'expert' ? 0.94 : profile === 'casual' ? 0.18 : 0.0;
    const toleranceScale = profile === 'expert' ? 0.78 : profile === 'casual' ? 1.35 : 1.9;

    let bestTargetValue = 0;

    for (const t of state.targets) {
      if (!t.alive) continue;
      const approxDist = Math.hypot(t.x - ox, t.y - oy);
      const flightTime = approxDist / AXE_SPEED;
      const predX = Math.max(105, Math.min(895, t.x + t.vx * flightTime * leadFactor));
      const rx = predX - ox;
      const ry = t.y - oy;
      const proj = rx * dx + ry * dy;
      if (proj <= 0) continue;
      const perp = Math.abs(rx * dy - ry * dx);
      if (perp <= t.hitRadius * toleranceScale) {
        if (t.basePoints > bestTargetValue) {
          bestTargetValue = t.basePoints;
        }
      }
    }

    if (bestTargetValue > 0) {
      // Expert prioritizes high-value bullseye/golden targets; casual/clumsy throw at realistic human cadence
      let fireProb: number;
      if (profile === 'expert') {
        fireProb = bestTargetValue >= 2 ? 0.92 : 0.38;
      } else if (profile === 'casual') {
        fireProb = bestTargetValue >= 2 ? 0.068 : 0.052;
      } else {
        fireProb = 0.028;
      }
      if (rng.chance(fireProb)) {
        return { ...base, pressed: true, justPressed: true, bufferedPress: true };
      }
      return base;
    }

    // Impatient occasional off-target throws for casual/clumsy bots
    const wildProb = profile === 'expert' ? 0.0 : profile === 'casual' ? 0.012 : 0.015;
    if (rng.chance(wildProb)) {
      return { ...base, pressed: true, justPressed: true, bufferedPress: true };
    }
    return base;
  },

  getHudState(state): GameHudState {
    return {
      scores: state.seats.map((s) => s.score),
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
    };
  },

  getResults(state): RoundResult {
    const scores = state.seats.map((s) => s.score);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    const totalThrows = state.seats.reduce((acc, s) => acc + s.throws, 0);
    const totalHits = state.seats.reduce((acc, s) => acc + s.hits, 0);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        totalThrows,
        totalHits,
        accuracyPct: totalThrows > 0 ? Math.round((totalHits / totalThrows) * 100) : 0,
      },
    };
  },

  render(ctx, state, view, art) {
    renderAxeToss(ctx, state, view, art);
  },

  renderCardArt(ctx, w, h, art) {
    renderAxeTossCardArt(ctx, w, h, art);
  },
});
