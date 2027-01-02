import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import type { GameEvent } from '../games/types.ts';

export type HapticImpactKind = 'light' | 'medium' | 'heavy';
export type HapticNotifyKind = 'success' | 'warning' | 'error';

export interface HapticsDriver {
  impact(style: HapticImpactKind): Promise<void>;
  notification(type: HapticNotifyKind): Promise<void>;
  selectionStart?(): Promise<void>;
  selectionChanged(): Promise<void>;
}

const IMPACT_MAP: Readonly<Record<HapticImpactKind, ImpactStyle>> = {
  light: ImpactStyle.Light,
  medium: ImpactStyle.Medium,
  heavy: ImpactStyle.Heavy,
};

const NOTIFY_MAP: Readonly<Record<HapticNotifyKind, NotificationType>> = {
  success: NotificationType.Success,
  warning: NotificationType.Warning,
  error: NotificationType.Error,
};

function createCapacitorDriver(): HapticsDriver {
  return {
    impact: (style) => Haptics.impact({ style: IMPACT_MAP[style] }),
    notification: (type) => Haptics.notification({ type: NOTIFY_MAP[type] }),
    selectionStart: () => Haptics.selectionStart(),
    selectionChanged: () => Haptics.selectionChanged(),
  };
}

export interface NorseHapticsOptions {
  readonly isNative?: () => boolean;
  readonly driver?: HapticsDriver;
  readonly nowMs?: () => number;
}

const GLOBAL_MIN_INTERVAL_MS = 36;
const CATEGORY_COOLDOWN_MS = 65;

function involvesHuman(
  humanSeats: ReadonlySet<number> | undefined,
  seatIndex?: number,
  involvedSeats?: readonly number[],
): boolean {
  if (!humanSeats) return true;
  if (involvedSeats && involvedSeats.length > 0) {
    return involvedSeats.some((s) => humanSeats.has(s));
  }
  if (seatIndex !== undefined) {
    return humanSeats.has(seatIndex);
  }
  return true;
}

function eventHapticPriority(
  event: GameEvent,
  humanSeats?: ReadonlySet<number>,
): number {
  switch (event.type) {
    case 'horn':
      return 100;
    case 'frenzy_start':
      return 95;
    case 'oops':
      if (event.silentHaptics) return 0;
      return involvesHuman(humanSeats, event.seatIndex) ? 85 : 0;
    case 'score': {
      if (event.silentAudio) return 0;
      if (humanSeats && !humanSeats.has(event.seatIndex)) return 0;
      const isBig = (event.streak ?? 0) >= 3 || event.delta >= 3;
      return isBig ? 80 : 30;
    }
    case 'hit':
      if (event.silentHaptics) return 0;
      return involvesHuman(humanSeats, event.seatIndex, event.involvedSeats) ? 70 : 0;
    case 'drum':
      if (event.isBot || event.quality === 'miss') return 0;
      return event.quality === 'perfect' ? 62 : 55;
    case 'rune-note':
      if (event.isBot || event.phase !== 'echo') return 0;
      if (!involvesHuman(humanSeats, event.seatIndex)) return 0;
      return event.clearChord ? 80 : 48;
    case 'splash':
      if (event.silentHaptics) return 0;
      return involvesHuman(humanSeats, event.seatIndex, event.involvedSeats) ? 50 : 0;
    case 'bonk':
      if (event.silentHaptics) return 0;
      return involvesHuman(humanSeats, event.seatIndex, event.involvedSeats) ? 40 : 0;
    default:
      return 0;
  }
}

/**
 * Subtle native iOS/Android Taptic Engine feedback engine.
 * Strictly no-ops on Web, lazily initializes iOS UISelectionFeedbackGenerator,
 * prioritizes human-relevant events per tick, and throttles bursts cleanly.
 */
export class NorseHapticsEngine {
  private readonly isNative: () => boolean;
  private readonly driver: HapticsDriver;
  private readonly nowMs: () => number;

  private enabled = true;
  private paused = false;
  private selectionStarted = false;
  private lastGlobalMs = -1_000;
  private readonly lastByCategoryMs = new Map<string, number>();

  constructor(options?: NorseHapticsOptions) {
    this.isNative = options?.isNative ?? (() => Capacitor.isNativePlatform());
    this.driver = options?.driver ?? createCapacitorDriver();
    this.nowMs = options?.nowMs ?? (() => performance.now());
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  setEnabled(next: boolean): void {
    this.enabled = next;
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  resetCooldowns(): void {
    this.lastGlobalMs = -1_000;
    this.lastByCategoryMs.clear();
  }

  private canFire(
    category: string,
    categoryCooldownMs = CATEGORY_COOLDOWN_MS,
    allowWhenPaused = false,
  ): boolean {
    if (!this.enabled) return false;
    if (this.paused && !allowWhenPaused) return false;
    if (!this.isNative()) return false;

    const now = this.nowMs();
    if (now - this.lastGlobalMs < GLOBAL_MIN_INTERVAL_MS) return false;

    const prevCat = this.lastByCategoryMs.get(category);
    if (prevCat !== undefined && now - prevCat < categoryCooldownMs) return false;

    this.lastGlobalMs = now;
    this.lastByCategoryMs.set(category, now);
    return true;
  }

  private safeCall(promise: Promise<void>): void {
    void promise.catch(() => {
      // Ignore unavailable Taptic Engine / simulator errors cleanly.
    });
  }

  private fireSelection(): void {
    if (!this.selectionStarted && this.driver.selectionStart) {
      this.selectionStarted = true;
      // Capacitor iOS HapticsPlugin allocates UISelectionFeedbackGenerator in selectionStart()
      // and dispatches serially on DispatchQueue.main, so calling selectionStart() before
      // selectionChanged() guarantees real Taptic Engine feedback on iPhone/iPad.
      this.safeCall(
        this.driver
          .selectionStart()
          .then(() => this.driver.selectionChanged()),
      );
      return;
    }
    this.safeCall(this.driver.selectionChanged());
  }

  playUiTap(): void {
    if (!this.canFire('ui', 40, true)) return;
    this.fireSelection();
  }

  playLaneShift(): void {
    if (!this.canFire('lane', 48, false)) return;
    this.fireSelection();
  }

  playPodiumCelebration(isCupFinal: boolean): void {
    if (!this.canFire('podium', 250, true)) return;
    this.safeCall(
      isCupFinal
        ? this.driver.notification('success')
        : this.driver.impact('medium'),
    );
  }

  /**
   * Processes a full simulation tick's events, picking the highest-priority
   * human-relevant cue so e.g. `oops` beats `bonk` and streak/bullseye `score` beats `hit`.
   */
  handleEvents(events: readonly GameEvent[], humanSeats?: ReadonlySet<number>): void {
    let bestEvent: GameEvent | null = null;
    let bestPriority = 0;
    for (const ev of events) {
      const p = eventHapticPriority(ev, humanSeats);
      if (p > bestPriority) {
        bestPriority = p;
        bestEvent = ev;
      }
    }
    if (bestEvent) {
      this.handleEvent(bestEvent, humanSeats);
    }
  }

  handleEvent(event: GameEvent, humanSeats?: ReadonlySet<number>): void {
    switch (event.type) {
      case 'hit': {
        if (event.silentHaptics) return;
        if (!involvesHuman(humanSeats, event.seatIndex, event.involvedSeats)) return;
        if (!this.canFire('hit', 55)) return;
        const intensity = event.intensity ?? 1;
        this.safeCall(this.driver.impact(intensity >= 1.15 ? 'heavy' : 'medium'));
        break;
      }
      case 'drum': {
        // Never fire haptics for AI bots drumming in the background
        if (event.isBot) return;
        if (event.quality === 'miss') return;
        if (!this.canFire('drum', 45)) return;
        this.safeCall(
          this.driver.impact(event.quality === 'perfect' ? 'medium' : 'light'),
        );
        break;
      }
      case 'rune-note': {
        if (event.isBot || event.phase !== 'echo') return;
        if (!involvesHuman(humanSeats, event.seatIndex)) return;
        if (event.clearChord) {
          if (!this.canFire('score', 75)) return;
          this.safeCall(this.driver.notification('success'));
          return;
        }
        if (!this.canFire('rune-note', 48)) return;
        this.fireSelection();
        break;
      }
      case 'score': {
        if (humanSeats && !humanSeats.has(event.seatIndex)) return;
        if (event.silentAudio) return;
        const isBig = (event.streak ?? 0) >= 3 || event.delta >= 3;
        if (!this.canFire('score', 75)) return;
        if (isBig) {
          this.safeCall(this.driver.notification('success'));
        } else {
          this.safeCall(this.driver.impact('light'));
        }
        break;
      }
      case 'bonk': {
        if (event.silentHaptics) return;
        if (!involvesHuman(humanSeats, event.seatIndex, event.involvedSeats)) return;
        if (!this.canFire('bonk', 85)) return;
        this.safeCall(this.driver.impact('light'));
        break;
      }
      case 'splash': {
        if (event.silentHaptics) return;
        if (!involvesHuman(humanSeats, event.seatIndex, event.involvedSeats)) return;
        if (!this.canFire('splash', 120)) return;
        this.safeCall(this.driver.impact('medium'));
        break;
      }
      case 'frenzy_start': {
        if (!this.canFire('frenzy', 300)) return;
        this.safeCall(this.driver.notification('warning'));
        break;
      }
      case 'horn': {
        if (event.kind === 'goal' || event.kind === 'finish') {
          if (!this.canFire('horn', 200)) return;
          this.safeCall(this.driver.notification('success'));
        } else if (event.kind === 'start') {
          if (!this.canFire('horn', 200)) return;
          this.safeCall(this.driver.impact('medium'));
        }
        break;
      }
      case 'oops': {
        if (event.silentHaptics) return;
        if (!involvesHuman(humanSeats, event.seatIndex)) return;
        if (!this.canFire('oops', 140)) return;
        this.safeCall(this.driver.notification('error'));
        break;
      }
      default:
        break;
    }
  }
}
