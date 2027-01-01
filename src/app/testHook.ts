import type { GameId, RoundResult } from '../games/types.ts';
import type { Locale } from '../i18n/index.ts';

export type AppScreen = 'hub' | 'hint' | 'playing' | 'paused' | 'podium';

export interface TestStateSnapshot {
  readonly screen: AppScreen;
  readonly feedbackOpen: boolean;
  readonly feedbackOrigin: 'hub' | 'paused' | 'podium' | null;
  readonly locale: Locale;
  readonly muted: boolean;
  readonly selectedHumans: number;
  readonly activeGameId: GameId | null;
  readonly activeHumans: number;
  readonly scores: readonly number[];
  readonly timeLeftSec: number;
  readonly totalDurationSec: number;
  readonly frenzy: boolean;
  readonly seed: number;
  readonly cup: {
    readonly active: boolean;
    readonly currentRound: number;
    readonly totalRounds: number;
    readonly totals: readonly number[];
    readonly leaders: readonly number[];
    readonly completedRounds: number;
  } | null;
  readonly lastResult: RoundResult | null;
}

export interface VikingTestHook {
  getState(): TestStateSnapshot;
  setSeed(seed: number): void;
  skipHint(): void;
  setLocale(locale: Locale): void;
  stepFrames(frames: number): void;
}

declare global {
  interface Window {
    __VIKING_TEST__?: VikingTestHook;
  }
}

export function installTestHook(hook: VikingTestHook): void {
  if (typeof window !== 'undefined') {
    window.__VIKING_TEST__ = hook;
  }
}
