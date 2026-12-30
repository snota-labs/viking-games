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
  type SeatInput,
} from '../types.ts';
import { renderFeastGrab, renderFeastGrabCardArt } from './render.ts';
import {
  FEAST_COOLDOWN_GRAB_SEC,
  FEAST_COOLDOWN_PENALTY_SEC,
  FEAST_DURATION_SEC,
  FEAST_FRENZY_WINDOW_SEC,
  FEAST_PLATTER_CX,
  FEAST_PLATTER_CY,
  FEAST_SEAT_POSITIONS,
  GOOD_ITEM_POINTS,
  type FeastGoodKind,
  type FeastGrabState,
  type FeastPlatterItem,
  type FeastSeatState,
  type FeastTrapKind,
} from './types.ts';

const NORMAL_GOOD_POOL: readonly FeastGoodKind[] = [
  'apple',
  'cheese',
  'fish',
  'honeycake',
  'berryjuice',
];

const TRAP_POOL: readonly FeastTrapKind[] = ['crab', 'pepper', 'fishbone', 'boot'];

function pickGoodKind(rng: SeededRng, frenzy: boolean): FeastGoodKind {
  const starChance = frenzy ? 0.34 : 0.14;
  if (rng.chance(starChance)) {
    return 'goldenstar';
  }
  return rng.pick(NORMAL_GOOD_POOL);
}

function generateWaveItems(
  state: FeastGrabState,
  rng: SeededRng,
): { items: FeastPlatterItem[]; isTrap: boolean; nextItemId: number } {
  let nextItemId = state.nextItemId;

  // Never serve a trap on wave 0, and never serve two traps back-to-back
  const trapChance = state.waveIndex === 0 || state.lastWaveWasTrap ? 0 : state.frenzy ? 0.18 : 0.24;
  if (rng.chance(trapChance)) {
    const trapKind = rng.pick(TRAP_POOL);
    return {
      isTrap: true,
      nextItemId: nextItemId + 1,
      items: [
        {
          id: nextItemId,
          kind: trapKind,
          isTrap: true,
          basePoints: 0,
          offsetX: 0,
          offsetY: -2,
          grabbedBySeat: null,
          grabAnim: 0,
        },
      ],
    };
  }

  // Mix single treats & multi-treat "Feast Platters" (2-4 treats) so mixed ages all score joyfully
  const platterRoll = rng.next();
  const count =
    platterRoll < 0.42 ? 1 : platterRoll < 0.64 ? 2 : platterRoll < 0.82 ? 3 : 4;
  const offsets: readonly (readonly [number, number])[] =
    count === 1
      ? [[0, -2]]
      : count === 2
        ? [
            [-56, 0],
            [56, 0],
          ]
        : count === 3
          ? [
              [-80, 10],
              [0, -16],
              [80, 10],
            ]
          : [
              [-86, -4],
              [-28, 18],
              [28, -18],
              [86, 4],
            ];

  const items: FeastPlatterItem[] = [];
  for (let i = 0; i < count; i++) {
    const kind = pickGoodKind(rng, state.frenzy);
    const [ox, oy] = offsets[i] ?? [0, 0];
    items.push({
      id: nextItemId++,
      kind,
      isTrap: false,
      basePoints: GOOD_ITEM_POINTS[kind],
      offsetX: ox,
      offsetY: oy,
      grabbedBySeat: null,
      grabAnim: 0,
    });
  }

  return { items, isTrap: false, nextItemId };
}

function createInitialFeastState(config: RoundConfig, rng: SeededRng): FeastGrabState {
  const durationSec = config.durationSec > 0 ? config.durationSec : FEAST_DURATION_SEC;
  const seats: FeastSeatState[] = config.seats.map((s) => ({
    seatIndex: s.seatIndex,
    score: 0,
    streak: 0,
    bestStreak: 0,
    treatsGrabbed: 0,
    trapsHit: 0,
    falseStarts: 0,
    cooldown: 0,
    dizzyTimer: 0,
    cheerTimer: 0,
    bounce: 0,
    grabbedThisWave: false,
    armActive: false,
    armTimer: 0,
    armDuration: 0.34,
    armTargetX: FEAST_PLATTER_CX,
    armTargetY: FEAST_PLATTER_CY,
    armCarryKind: null,
    armWasBonk: false,
  }));

  const firstWait = rng.range(0.62, 0.85);
  return {
    seats,
    elapsedSec: 0,
    durationSec,
    frenzy: false,
    frenzyTriggered: false,
    phase: 'anticipation',
    phaseTimer: firstWait,
    phaseDuration: firstWait,
    waveIndex: 0,
    lastWaveWasTrap: false,
    nextItemId: 1,
    items: [],
    clocheLift: 0,
    clocheBonkTimer: 0,
    countdownLastSent: 4,
    finished: false,
  };
}

function triggerArm(
  seat: FeastSeatState,
  targetX: number,
  targetY: number,
  carryKind: FeastGoodKind | null,
  wasBonk: boolean,
): void {
  seat.armActive = true;
  seat.armDuration = wasBonk ? 0.3 : 0.36;
  seat.armTimer = seat.armDuration;
  seat.armTargetX = targetX;
  seat.armTargetY = targetY;
  seat.armCarryKind = carryKind;
  seat.armWasBonk = wasBonk;
}

export const feastGrabGame = defineMiniGame<FeastGrabState>({
  id: 'feast-grab',
  titleKey: 'game_feast_grab_name',
  descKey: 'game_feast_grab_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: FEAST_DURATION_SEC,
  implemented: true,
  accentColor: '#E5484D',
  controlHint: {
    gesture: 'tap',
    hintKey: 'hintTap',
  },

  createInitialState(config, rng) {
    return createInitialFeastState(config, rng);
  },

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const frenzy = timeLeft <= FEAST_FRENZY_WINDOW_SEC;
    let frenzyTriggered = prev.frenzyTriggered;
    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
    }

    // Countdown ticks at 3, 2, 1 seconds remaining
    let countdownLastSent = prev.countdownLastSent;
    const ceilLeft = Math.ceil(timeLeft);
    if (ceilLeft <= 3 && ceilLeft >= 1 && ceilLeft < countdownLastSent) {
      countdownLastSent = ceilLeft;
      events.push({ type: 'countdown', secondsLeft: ceilLeft });
    }

    // Clone mutable collections cleanly
    const seats: FeastSeatState[] = prev.seats.map((s) => {
      const nextArmTimer = Math.max(0, s.armTimer - dt);
      return {
        ...s,
        cooldown: Math.max(0, s.cooldown - dt),
        dizzyTimer: Math.max(0, s.dizzyTimer - dt),
        cheerTimer: Math.max(0, s.cheerTimer - dt),
        bounce: Math.max(0, s.bounce - dt * 3.8),
        armTimer: nextArmTimer,
        armActive: s.armActive && nextArmTimer > 0,
      };
    });

    let items: FeastPlatterItem[] = prev.items.map((it) => ({ ...it }));
    let phase = prev.phase;
    let phaseTimer = prev.phaseTimer - dt;
    let phaseDuration = prev.phaseDuration;
    let waveIndex = prev.waveIndex;
    let lastWaveWasTrap = prev.lastWaveWasTrap;
    let nextItemId = prev.nextItemId;
    let clocheLift = prev.clocheLift;
    let clocheBonkTimer = Math.max(0, prev.clocheBonkTimer - dt);

    // Animate cloche smooth open/close
    const targetLift = phase === 'reveal' ? 1 : 0;
    const liftSpeed = phase === 'reveal' ? 8.5 : 6.2;
    if (clocheLift < targetLift) {
      clocheLift = Math.min(targetLift, clocheLift + dt * liftSpeed);
    } else if (clocheLift > targetLift) {
      clocheLift = Math.max(targetLift, clocheLift - dt * liftSpeed);
    }

    // Collect active seat presses & only randomize tie-break order when multiple seats act on the same tick
    const activePressSeats: number[] = [];
    for (let i = 0; i < seats.length; i++) {
      const inp = inputs[i];
      if (!inp) continue;
      if (phase === 'anticipation' ? inp.justPressed : inp.justPressed || inp.bufferedPress) {
        activePressSeats.push(i);
      }
    }
    const seatOrder =
      activePressSeats.length > 1 ? rng.shuffle(activePressSeats) : activePressSeats;

    if (phase === 'anticipation') {
      // False-start guard: ONLY trigger on fresh justPressed (never stale bufferedPress)
      for (const seatIdx of seatOrder) {
        const seat = seats[seatIdx];
        const inp: SeatInput | undefined = inputs[seatIdx];
        if (!seat || !inp) continue;
        if (inp.justPressed && seat.cooldown <= 0) {
          seat.falseStarts += 1;
          seat.streak = 0;
          seat.cooldown = FEAST_COOLDOWN_PENALTY_SEC;
          seat.dizzyTimer = FEAST_COOLDOWN_PENALTY_SEC;
          clocheBonkTimer = 0.25;

          const seatPos = FEAST_SEAT_POSITIONS[seatIdx] ?? FEAST_SEAT_POSITIONS[0]!;
          const dx = seatPos.x - FEAST_PLATTER_CX;
          const dy = seatPos.y - FEAST_PLATTER_CY;
          const dist = Math.max(1, Math.hypot(dx, dy));
          const bonkX = FEAST_PLATTER_CX + (dx / dist) * 105;
          const bonkY = FEAST_PLATTER_CY + (dy / dist) * 62;
          triggerArm(seat, bonkX, bonkY, null, true);

          if (seat.score > 0) {
            seat.score = Math.max(0, seat.score - 1);
            events.push({
              type: 'score',
              seatIndex: seatIdx,
              delta: -1,
              x: seatPos.x,
              y: seatPos.y - 42,
              label: '-1',
            });
          }
          events.push({ type: 'bonk', x: bonkX, y: bonkY, intensity: 0.9 });
        }
      }
    } else if (phase === 'reveal') {
      for (const seatIdx of seatOrder) {
        const seat = seats[seatIdx];
        const inp: SeatInput | undefined = inputs[seatIdx];
        if (!seat || !inp) continue;
        if (!(inp.justPressed || inp.bufferedPress)) continue;
        if (seat.cooldown > 0 || seat.grabbedThisWave) continue;

        const available = items.filter((it) => it.grabbedBySeat === null);
        if (available.length === 0) continue;

        // Check if this wave is a trap
        const trapItem = available.find((it) => it.isTrap);
        if (trapItem) {
          seat.grabbedThisWave = true;
          seat.trapsHit += 1;
          seat.streak = 0;
          seat.cooldown = FEAST_COOLDOWN_PENALTY_SEC;
          seat.dizzyTimer = FEAST_COOLDOWN_PENALTY_SEC;
          const tx = FEAST_PLATTER_CX + trapItem.offsetX;
          const ty = FEAST_PLATTER_CY + trapItem.offsetY;
          triggerArm(seat, tx, ty, null, true);

          const seatPos = FEAST_SEAT_POSITIONS[seatIdx] ?? FEAST_SEAT_POSITIONS[0]!;
          if (seat.score > 0) {
            seat.score = Math.max(0, seat.score - 1);
            events.push({
              type: 'score',
              seatIndex: seatIdx,
              delta: -1,
              x: seatPos.x,
              y: seatPos.y - 42,
              label: '-1',
            });
          }
          events.push({ type: 'bonk', x: tx, y: ty, intensity: 1.0 });
          continue;
        }

        // Pick highest-value available good treat (break ties by closest to this Viking's corner)
        const seatPos = FEAST_SEAT_POSITIONS[seatIdx] ?? FEAST_SEAT_POSITIONS[0]!;
        let chosen = available[0]!;
        let bestRank = -Infinity;
        for (const candidate of available) {
          const cx = FEAST_PLATTER_CX + candidate.offsetX;
          const cy = FEAST_PLATTER_CY + candidate.offsetY;
          const dist = Math.hypot(cx - seatPos.x, cy - seatPos.y);
          const rank = candidate.basePoints * 1000 - dist;
          if (rank > bestRank) {
            bestRank = rank;
            chosen = candidate;
          }
        }

        chosen.grabbedBySeat = seatIdx;
        seat.grabbedThisWave = true;
        seat.treatsGrabbed += 1;
        seat.streak += 1;
        if (seat.streak > seat.bestStreak) {
          seat.bestStreak = seat.streak;
        }
        seat.cooldown = FEAST_COOLDOWN_GRAB_SEC;
        seat.cheerTimer = 0.65;
        seat.bounce = 1;

        const base = frenzy ? chosen.basePoints * 2 : chosen.basePoints;
        const speedComboBonus = seat.streak >= 3 ? 1 : 0;
        const delta = base + speedComboBonus;
        seat.score += delta;

        const gx = FEAST_PLATTER_CX + chosen.offsetX;
        const gy = FEAST_PLATTER_CY + chosen.offsetY;
        triggerArm(seat, gx, gy, chosen.kind as FeastGoodKind, false);

        events.push({
          type: 'score',
          seatIndex: seatIdx,
          delta,
          x: gx,
          y: gy - 18,
          streak: seat.streak,
        });
        events.push({
          type: 'sparkle',
          x: gx,
          y: gy,
          count: chosen.kind === 'goldenstar' || frenzy ? 14 : 8,
        });
      }

      // If all good treats have been claimed, move smoothly into settle
      const remainingGood = items.some((it) => !it.isTrap && it.grabbedBySeat === null);
      const isTrapWave = items.some((it) => it.isTrap);
      if (!isTrapWave && !remainingGood) {
        phase = 'settle';
        phaseDuration = 0.36;
        phaseTimer = phaseDuration;
      }
    }

    // Phase timer transitions
    if (phaseTimer <= 0) {
      if (phase === 'anticipation') {
        const nextWave = generateWaveItems(
          {
            ...prev,
            frenzy,
            waveIndex,
            lastWaveWasTrap,
            nextItemId,
          },
          rng,
        );
        items = nextWave.items;
        lastWaveWasTrap = nextWave.isTrap;
        nextItemId = nextWave.nextItemId;
        waveIndex += 1;
        for (const s of seats) {
          s.grabbedThisWave = false;
        }

        phase = 'reveal';
        phaseDuration = nextWave.isTrap ? 1.15 : frenzy ? 1.32 : 1.48;
        phaseTimer = phaseDuration;

        if (nextWave.isTrap) {
          events.push({ type: 'whoosh', pitch: 0.72 });
        } else {
          events.push({ type: 'whoosh', pitch: 1.25 });
          events.push({
            type: 'sparkle',
            x: FEAST_PLATTER_CX,
            y: FEAST_PLATTER_CY - 12,
            count: frenzy ? 12 : 7,
          });
        }
      } else if (phase === 'reveal') {
        phase = 'settle';
        phaseDuration = 0.32;
        phaseTimer = phaseDuration;
      } else {
        phase = 'anticipation';
        phaseDuration = frenzy ? rng.range(0.46, 0.72) : rng.range(0.55, 0.88);
        phaseTimer = phaseDuration;
        items = [];
      }
    }

    const finished = elapsedSec >= prev.durationSec;
    if (finished) {
      events.push({ type: 'horn', kind: 'finish' });
    }

    return {
      state: {
        seats,
        elapsedSec: Math.min(prev.durationSec, elapsedSec),
        durationSec: prev.durationSec,
        frenzy,
        frenzyTriggered,
        phase,
        phaseTimer,
        phaseDuration,
        waveIndex,
        lastWaveWasTrap,
        nextItemId,
        items,
        clocheLift,
        clocheBonkTimer,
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

    if (state.phase === 'anticipation') {
      const falseStartProb =
        profile === 'expert' ? 0.0002 : profile === 'casual' ? 0.0009 : 0.0018;
      if (rng.chance(falseStartProb)) {
        return { ...base, pressed: true, justPressed: true, bufferedPress: true };
      }
      return base;
    }

    if (state.phase !== 'reveal' || seat.grabbedThisWave) {
      return base;
    }

    const revealElapsed = Math.max(0, state.phaseDuration - state.phaseTimer);
    const hasTrap = state.items.some((it) => it.isTrap);
    const hasAvailableGood = state.items.some((it) => !it.isTrap && it.grabbedBySeat === null);

    if (hasTrap) {
      // Bots might get baited into grabbing a trap based on skill profile
      const minWait = profile === 'expert' ? 0.24 : profile === 'casual' ? 0.26 : 0.24;
      if (revealElapsed < minWait) return base;
      const baitProb = profile === 'expert' ? 0.0008 : profile === 'casual' ? 0.003 : 0.0055;
      if (rng.chance(baitProb)) {
        return { ...base, pressed: true, justPressed: true, bufferedPress: true };
      }
      return base;
    }

    if (!hasAvailableGood) {
      return base;
    }

    const minReaction = profile === 'expert' ? 0.14 : profile === 'casual' ? 0.26 : 0.37;
    if (revealElapsed < minReaction) {
      return base;
    }

    const grabProbPerTick = profile === 'expert' ? 0.28 : profile === 'casual' ? 0.12 : 0.08;
    if (rng.chance(grabProbPerTick)) {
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
    const totalTreats = state.seats.reduce((acc, s) => acc + s.treatsGrabbed, 0);
    const totalTraps = state.seats.reduce((acc, s) => acc + s.trapsHit, 0);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
      stats: {
        wavesServed: state.waveIndex,
        totalTreatsGrabbed: totalTreats,
        totalTrapsTriggered: totalTraps,
      },
    };
  },

  render(ctx, state, view, art) {
    renderFeastGrab(ctx, state, view, art);
  },

  renderCardArt(ctx, w, h, art) {
    renderFeastGrabCardArt(ctx, w, h, art);
  },
});
