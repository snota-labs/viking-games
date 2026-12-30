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

const TARGET_SCORE = 10;

interface VikingWarmupSeat {
  seatIndex: number;
  score: number;
  streak: number;
  bounce: number;
  cooldown: number;
  moodTimer: number;
  lastMiss: boolean;
}

interface WarmupState {
  seats: VikingWarmupSeat[];
  elapsedSec: number;
  durationSec: number;
  frenzy: boolean;
  frenzyTriggered: boolean;
  runeLit: boolean;
  runeTimer: number;
  runePulse: number;
  runeSeatBonus: number;
  finished: boolean;
}

const SEAT_POSITIONS = [
  { x: 230, y: 470 },
  { x: 770, y: 470 },
  { x: 230, y: 165 },
  { x: 770, y: 165 },
] as const;

function createStubState(config: RoundConfig, rng: SeededRng): WarmupState {
  return {
    seats: config.seats.map((s) => ({
      seatIndex: s.seatIndex,
      score: 0,
      streak: 0,
      bounce: 0,
      cooldown: 0,
      moodTimer: 0,
      lastMiss: false,
    })),
    elapsedSec: 0,
    durationSec: config.durationSec,
    frenzy: false,
    frenzyTriggered: false,
    runeLit: true,
    runeTimer: 1.15,
    runePulse: 0,
    runeSeatBonus: rng.int(0, Math.max(0, config.seats.length - 1)),
    finished: false,
  };
}

export const warmupGame = defineMiniGame<WarmupState>({
  id: 'warmup',
  titleKey: 'game_warmup_name',
  descKey: 'game_warmup_desc',
  minHumanPlayers: 1,
  maxHumanPlayers: 4,
  seatCount: () => 4,
  inputMode: 'one-button',
  defaultDurationSec: 15,
  implemented: true,
  isWarmup: true,
  accentColor: '#F6C343',
  controlHint: {
    gesture: 'tap',
    hintKey: 'hintTap',
  },

  createInitialState(config, rng) {
    return createStubState(config, rng);
  },

  step(prev, dt, inputs, rng) {
    if (prev.finished) {
      return { state: prev, events: [], finished: true };
    }

    const events: GameEvent[] = [];
    const elapsedSec = prev.elapsedSec + dt;
    const timeLeft = Math.max(0, prev.durationSec - elapsedSec);
    const frenzy = timeLeft <= 4;
    let frenzyTriggered = prev.frenzyTriggered;
    if (frenzy && !frenzyTriggered) {
      frenzyTriggered = true;
      events.push({ type: 'frenzy_start' });
    }

    let runeLit = prev.runeLit;
    let runeTimer = prev.runeTimer - dt;
    let runeSeatBonus = prev.runeSeatBonus;
    if (runeTimer <= 0) {
      runeLit = !runeLit;
      runeTimer = runeLit ? rng.range(0.95, 1.35) : rng.range(0.45, 0.8);
      if (runeLit) {
        runeSeatBonus = rng.int(0, Math.max(0, prev.seats.length - 1));
        events.push({ type: 'sparkle', x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2, count: 6 });
      }
    }

    const seats = prev.seats.map((s) => ({
      ...s,
      bounce: Math.max(0, s.bounce - dt * 4.5),
      cooldown: Math.max(0, s.cooldown - dt),
      moodTimer: Math.max(0, s.moodTimer - dt),
    }));

    const pointsPerHit = frenzy ? 2 : 1;
    let hitTarget = false;

    for (let i = 0; i < seats.length; i++) {
      const seat = seats[i]!;
      const inp = inputs[i];
      if (!inp) continue;
      if ((inp.justPressed || inp.bufferedPress) && seat.cooldown <= 0) {
        const pos = SEAT_POSITIONS[i] ?? SEAT_POSITIONS[0]!;
        if (runeLit) {
          seat.score += pointsPerHit;
          seat.streak += 1;
          seat.bounce = 1;
          seat.cooldown = 0.28;
          seat.moodTimer = 0.55;
          seat.lastMiss = false;
          events.push({
            type: 'score',
            seatIndex: i,
            delta: pointsPerHit,
            x: pos.x,
            y: pos.y - 45,
            streak: seat.streak,
          });
          events.push({
            type: 'hit',
            x: ARENA_WIDTH / 2,
            y: ARENA_HEIGHT / 2,
            intensity: 0.7,
            hitstopSec: 0.02,
          });
          if (seat.score >= TARGET_SCORE) {
            hitTarget = true;
          }
        } else {
          seat.streak = 0;
          seat.cooldown = 0.35;
          seat.moodTimer = 0.4;
          seat.lastMiss = true;
          events.push({ type: 'oops', x: pos.x, y: pos.y });
        }
      }
    }

    const finished = hitTarget || elapsedSec >= prev.durationSec;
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
        runeLit,
        runeTimer,
        runePulse: prev.runePulse + dt * 5,
        runeSeatBonus,
        finished,
      },
      events,
      finished,
    };
  },

  computeBotInput(state, seatIndex, profile: BotProfile, rng) {
    const base = createIdleSeatInput(seatIndex);
    const seat = state.seats[seatIndex];
    if (!seat || seat.cooldown > 0 || state.finished) return base;

    // Smooth imperfection per profile so bots feel lively and fair
    const litChance = profile === 'expert' ? 0.1 : profile === 'casual' ? 0.048 : 0.025;
    const missChance = profile === 'expert' ? 0.002 : profile === 'casual' ? 0.008 : 0.015;
    const trigger = state.runeLit ? rng.chance(litChance) : rng.chance(missChance);
    if (!trigger) return base;
    return {
      ...base,
      pressed: true,
      justPressed: true,
      bufferedPress: true,
    };
  },

  getHudState(state): GameHudState {
    return {
      scores: state.seats.map((s) => s.score),
      timeLeftSec: Math.max(0, state.durationSec - state.elapsedSec),
      totalDurationSec: state.durationSec,
      frenzy: state.frenzy,
      targetScore: TARGET_SCORE,
    };
  },

  getResults(state): RoundResult {
    const scores = state.seats.map((s) => s.score);
    const { rankings, winnerSeatIndices } = computeRankings(scores);
    return {
      scores,
      rankings,
      winnerSeatIndices,
      durationSec: state.elapsedSec,
    };
  },

  render(ctx, state, _view, art) {
    // Ice island arena
    art.drawGlacierPlatform(ctx, ARENA_WIDTH / 2, ARENA_HEIGHT / 2 + 10, 445, 255);

    // Center glowing rune shield
    const cx = ARENA_WIDTH / 2;
    const cy = ARENA_HEIGHT / 2;
    const pulse = state.runeLit ? 1 + Math.sin(state.runePulse) * 0.08 : 0.92;

    ctx.save();
    ctx.translate(cx, cy);
    if (state.runeLit) {
      ctx.beginPath();
      ctx.arc(0, 0, 108 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = state.frenzy ? 'rgba(246, 195, 67, 0.42)' : 'rgba(255, 232, 158, 0.36)';
      ctx.fill();
    }
    ctx.scale(pulse, pulse);
    art.drawWoodenShield(
      ctx,
      0,
      0,
      78,
      state.runeLit ? PALETTE.gold : PALETTE.woodPine,
      state.runeLit ? PALETTE.parchment : PALETTE.woodBirch,
      state.runeLit ? Math.sin(state.runePulse * 0.5) * 0.14 : 0,
    );
    // Star rune in center
    art.drawEmblem(
      ctx,
      'star',
      0,
      0,
      26,
      state.runeLit ? PALETTE.goldLight : PALETTE.woodDark,
      PALETTE.outline,
    );
    ctx.restore();

    // 4 Vikings cheering around the shield
    for (let i = 0; i < state.seats.length; i++) {
      const seat = state.seats[i]!;
      const pos = SEAT_POSITIONS[i] ?? SEAT_POSITIONS[0]!;
      const spec = getVikingSpec(i);
      const jump = Math.sin(seat.bounce * Math.PI) * 26;
      const sx = 1 + seat.bounce * 0.14;
      const sy = 1 - seat.bounce * 0.1;
      const mood =
        seat.moodTimer > 0 ? (seat.lastMiss ? 'dizzy' : 'cheer') : state.runeLit ? 'focused' : 'happy';

      // Mini seat score pill below Viking
      art.drawVikingAvatar(ctx, {
        x: pos.x,
        y: pos.y - jump,
        radius: 44,
        seatIndex: i,
        mood,
        squashX: sx,
        squashY: sy,
        glow: state.frenzy || seat.streak >= 3,
      });

      ctx.save();
      ctx.fillStyle = spec.color;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(pos.x - 36, pos.y + 42, 72, 28, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = spec.textOnColor;
      ctx.font = '800 18px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${spec.emblemSymbol} ${seat.score}`, pos.x, pos.y + 56);
      ctx.restore();
    }
  },

  renderCardArt(ctx, w, h, art) {
    art.drawFjordBackdrop(ctx, w, h, 0.4);
    art.drawWoodenShield(ctx, w * 0.5, h * 0.52, Math.min(w, h) * 0.3, PALETTE.gold, PALETTE.parchment);
    art.drawEmblem(ctx, 'star', w * 0.5, h * 0.52, Math.min(w, h) * 0.12, PALETTE.goldLight);
  },
});
