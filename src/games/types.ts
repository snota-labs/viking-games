import type { NorseArt } from '../art/index.ts';
import type { SeededRng } from '../engine/rng.ts';
import type { I18nKey, Locale } from '../i18n/index.ts';

export const ARENA_WIDTH = 1000;
export const ARENA_HEIGHT = 620;

export type RealGameId =
  | 'sea-serpent'
  | 'fjord-hockey'
  | 'shield-bash'
  | 'longboat-drums'
  | 'feast-grab'
  | 'axe-toss'
  | 'sled-dash'
  | 'rune-run'
  | 'puffin-pop'
  | 'rune-echo';

export type GameId = RealGameId;

export type InputMode =
  | 'drag-free'
  | 'drag-halves'
  | 'one-button'
  | 'swipe-lanes'
  | 'tap-targets';

export type ControlGesture =
  | 'drag'
  | 'drag-paddle'
  | 'hold-release'
  | 'press-release'
  | 'tap'
  | 'swipe-lanes'
  | 'tap-targets';

export type BotProfile = 'clumsy' | 'casual' | 'expert';

export interface SeatConfig {
  readonly seatIndex: number;
  readonly isBot: boolean;
  readonly botProfile: BotProfile;
  readonly name: string;
  readonly color: string;
  readonly textOnColor: string;
  readonly emblemSymbol: string;
}

export interface SeatInput {
  readonly seatIndex: number;
  readonly pressed: boolean;
  readonly justPressed: boolean;
  readonly justReleased: boolean;
  readonly bufferedPress: boolean;
  readonly holdSec: number;
  readonly pointerActive: boolean;
  /** Canonical arena X in [0, ARENA_WIDTH]. */
  readonly x: number;
  /** Canonical arena Y in [0, ARENA_HEIGHT]. */
  readonly y: number;
  /** Canonical arena X where the current touch began. */
  readonly originX: number;
  /** Canonical arena Y where the current touch began. */
  readonly originY: number;
  /** Per-60Hz-step delta X (cleared when consumed by a simulation step). */
  readonly dx: number;
  /** Per-60Hz-step delta Y (cleared when consumed by a simulation step). */
  readonly dy: number;
  /** True when touch drag should apply relative deltas (dx/dy) instead of absolute (x/y) targeting. */
  readonly relativeDrag?: boolean;
  /** Discrete lane shift (-1 left, 0 none, +1 right) for swipe-lanes runner games, cleared when consumed. */
  readonly laneDelta?: -1 | 0 | 1;
  /** Queued direct-tap arena coordinates for multi-finger/rapid tap-targets games, cleared when consumed. */
  readonly tapPoints?: readonly { readonly x: number; readonly y: number }[];
}

export function createIdleSeatInput(seatIndex: number): SeatInput {
  return {
    seatIndex,
    pressed: false,
    justPressed: false,
    justReleased: false,
    bufferedPress: false,
    holdSec: 0,
    pointerActive: false,
    x: ARENA_WIDTH / 2,
    y: ARENA_HEIGHT / 2,
    originX: ARENA_WIDTH / 2,
    originY: ARENA_HEIGHT / 2,
    dx: 0,
    dy: 0,
    laneDelta: 0,
  };
}

export type GameEvent =
  | {
      type: 'score';
      seatIndex: number;
      delta: number;
      x?: number;
      y?: number;
      label?: string;
      streak?: number;
      /** Skip chime SFX when another primary cue (e.g. Nordic horn) already carries the moment. */
      silentAudio?: boolean;
    }
  | {
      type: 'hit';
      x: number;
      y: number;
      intensity?: number;
      color?: string;
      hitstopSec?: number;
      seatIndex?: number;
      involvedSeats?: readonly number[];
      silentHaptics?: boolean;
    }
  | { type: 'whoosh'; pitch?: number }
  | {
      type: 'drum';
      hand: 'left' | 'right';
      quality: 'perfect' | 'good' | 'miss';
      seatIndex?: number;
      isBot?: boolean;
    }
  | {
      type: 'bonk';
      x: number;
      y: number;
      intensity?: number;
      seatIndex?: number;
      involvedSeats?: readonly number[];
      silentHaptics?: boolean;
    }
  | {
      type: 'splash';
      x: number;
      y: number;
      color?: string;
      intensity?: number;
      seatIndex?: number;
      involvedSeats?: readonly number[];
      silentAudio?: boolean;
      silentHaptics?: boolean;
    }
  | { type: 'snow'; x: number; y: number; count?: number }
  | {
      type: 'sparkle';
      x: number;
      y: number;
      color?: string;
      count?: number;
      silentAudio?: boolean;
    }
  | {
      type: 'rune-note';
      noteIndex: 0 | 1 | 2 | 3;
      phase: 'watch' | 'echo';
      seatIndex?: number;
      isBot?: boolean;
      clearChord?: boolean;
    }
  | { type: 'frenzy_start' }
  | { type: 'countdown'; secondsLeft: number }
  | { type: 'horn'; kind: 'start' | 'finish' | 'goal' }
  | { type: 'oops'; x?: number; y?: number; seatIndex?: number; silentHaptics?: boolean };

export interface RoundConfig {
  readonly seats: readonly SeatConfig[];
  readonly seed: number;
  readonly durationSec: number;
  readonly arena: { readonly width: number; readonly height: number };
  readonly mode: 'quick' | 'cup';
}

export interface GameHudState {
  readonly scores: readonly number[];
  readonly timeLeftSec: number;
  readonly totalDurationSec: number;
  readonly frenzy: boolean;
  readonly frenzyKind?: 'points' | 'sprint';
  readonly targetScore?: number;
  readonly activeSeats?: readonly boolean[];
}

export interface StepResult<TState> {
  readonly state: TState;
  readonly events: readonly GameEvent[];
  readonly finished: boolean;
}

export interface RoundResult {
  readonly scores: readonly number[];
  /** Seat indices ordered from 1st place to last place. */
  readonly rankings: readonly number[];
  /** Seat indices tied for 1st place. */
  readonly winnerSeatIndices: readonly number[];
  readonly durationSec: number;
  readonly stats?: Readonly<Record<string, number | string | boolean>>;
}

export interface VisibleArenaBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface RenderView {
  readonly arenaWidth: number;
  readonly arenaHeight: number;
  readonly layout: 'landscape' | 'portrait';
  readonly rotatedArena: boolean;
  readonly timeSec: number;
  readonly alpha: number;
  readonly locale: Locale;
  readonly visibleArena?: VisibleArenaBounds;
}

export interface ControlHintSpec {
  readonly gesture: ControlGesture;
  readonly hintKey: I18nKey;
}

export interface MiniGameDefinition<TState> {
  readonly id: GameId;
  readonly titleKey: I18nKey;
  readonly descKey: I18nKey;
  readonly minHumanPlayers: 1;
  readonly maxHumanPlayers: 1 | 2 | 4;
  readonly seatCount: (humanCount: number, mode?: 'quick' | 'cup') => number;
  readonly inputMode: InputMode;
  readonly defaultDurationSec: number;
  readonly implemented: boolean;
  readonly accentColor: string;
  readonly scoreUnit?: 'points' | 'wins' | 'goals';
  /** Enables versioned 1P Quick Play personal-best tracking (for uncapped score games). */
  readonly soloHighScore?: boolean;
  /** Version tag for solo personal-best persistence; bump whenever scoring/pacing changes. */
  readonly scoreBalanceVersion?: number;
  readonly controlHint: ControlHintSpec;
  readonly strings?: Readonly<Partial<Record<Locale, Readonly<Record<string, string>>>>>;
  createInitialState(config: RoundConfig, rng: SeededRng): TState;
  step(
    state: TState,
    dt: number,
    inputs: readonly SeatInput[],
    rng: SeededRng,
  ): StepResult<TState>;
  computeBotInput(
    state: TState,
    seatIndex: number,
    profile: BotProfile,
    rng: SeededRng,
  ): SeatInput;
  getHudState(state: TState): GameHudState;
  getResults(state: TState): RoundResult;
  render(
    ctx: CanvasRenderingContext2D,
    state: TState,
    view: RenderView,
    art: NorseArt,
  ): void;
  renderCardArt?(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    art: NorseArt,
  ): void;
}

/**
 * Type-erased mini-game contract for registry storage without using `any`.
 */
export type AnyMiniGame = MiniGameDefinition<unknown>;

export function defineMiniGame<TState>(
  def: MiniGameDefinition<TState>,
): AnyMiniGame {
  return {
    id: def.id,
    titleKey: def.titleKey,
    descKey: def.descKey,
    minHumanPlayers: def.minHumanPlayers,
    maxHumanPlayers: def.maxHumanPlayers,
    seatCount: def.seatCount,
    inputMode: def.inputMode,
    defaultDurationSec: def.defaultDurationSec,
    implemented: def.implemented,
    accentColor: def.accentColor,
    scoreUnit: def.scoreUnit,
    soloHighScore: def.soloHighScore ?? false,
    scoreBalanceVersion: def.scoreBalanceVersion ?? 1,
    controlHint: def.controlHint,
    strings: def.strings,
    createInitialState: (config, rng) => def.createInitialState(config, rng),
    step: (state, dt, inputs, rng) => def.step(state as TState, dt, inputs, rng),
    computeBotInput: (state, seatIndex, profile, rng) =>
      def.computeBotInput(state as TState, seatIndex, profile, rng),
    getHudState: (state) => def.getHudState(state as TState),
    getResults: (state) => def.getResults(state as TState),
    render: (ctx, state, view, art) => def.render(ctx, state as TState, view, art),
    renderCardArt: def.renderCardArt
      ? (ctx, w, h, art) => def.renderCardArt!(ctx, w, h, art)
      : undefined,
  };
}

export function computeRankings(scores: readonly number[]): {
  rankings: number[];
  winnerSeatIndices: number[];
} {
  const indices = scores.map((_s, i) => i);
  indices.sort((a, b) => {
    const diff = (scores[b] ?? 0) - (scores[a] ?? 0);
    return diff !== 0 ? diff : a - b;
  });
  const topScore = indices.length > 0 ? (scores[indices[0]!] ?? 0) : 0;
  const winnerSeatIndices = indices.filter((i) => (scores[i] ?? 0) === topScore);
  return { rankings: indices, winnerSeatIndices };
}
