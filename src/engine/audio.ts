import type { GameEvent } from '../games/types.ts';

const MUTE_STORAGE_KEY = 'viking_games_muted_v1';

type WebKitAudioContextState = AudioContextState | 'interrupted';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

export class NorseAudioEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private paused = false;
  private listeners = new Set<(muted: boolean) => void>();

  constructor() {
    this.muted = this.loadMuted();
    this.configureAudioSession();
    this.attachLifecycleListeners();
  }

  private loadMuted(): boolean {
    try {
      if (typeof localStorage !== 'undefined') {
        return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
      }
    } catch {
      // Ignore storage errors.
    }
    return false;
  }

  private configureAudioSession(): void {
    try {
      const nav = navigator as NavigatorWithAudioSession;
      if (nav.audioSession) {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // Ignore unsupported audioSession environments.
    }
  }

  private attachLifecycleListeners(): void {
    if (typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) {
        void this.ctx.suspend().catch(() => {});
      } else if (!this.muted && !this.paused) {
        void this.ctx.resume().catch(() => {});
      }
    });
    window.addEventListener('pagehide', () => {
      if (this.ctx) {
        void this.ctx.suspend().catch(() => {});
      }
    });
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    if (this.muted === next) return;
    this.muted = next;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      }
    } catch {
      // Ignore storage errors.
    }
    if (this.ctx) {
      if (next) {
        void this.ctx.suspend().catch(() => {});
      } else if (!this.paused) {
        void this.ctx.resume().catch(() => {});
      }
    }
    for (const fn of this.listeners) fn(next);
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  onMuteChange(fn: (muted: boolean) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!this.ctx) return;
    if (paused) {
      void this.ctx.suspend().catch(() => {});
    } else if (!this.muted) {
      void this.ctx.resume().catch(() => {});
    }
  }

  /** Must be called synchronously inside a direct user gesture (pointerdown/keydown). */
  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtor =
      window.AudioContext ?? (window as WindowWithWebkitAudio).webkitAudioContext;
    if (!AudioCtor) return;

    if (!this.ctx) {
      try {
        this.ctx = new AudioCtor();
      } catch {
        return;
      }
    }

    const state = this.ctx.state as WebKitAudioContextState;
    if (!this.muted && !this.paused && (state === 'suspended' || state === 'interrupted')) {
      void this.ctx.resume().catch(() => {});
    }
  }

  private readyCtx(): AudioContext | null {
    if (this.muted || this.paused || !this.ctx) return null;
    const state = this.ctx.state as WebKitAudioContextState;
    if (state === 'suspended' || state === 'interrupted') {
      void this.ctx.resume().catch(() => {});
      return null;
    }
    if (state !== 'running') return null;
    return this.ctx;
  }

  playUiTap(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    this.tone(ctx, 520, 680, 0.055, 'triangle', 0.12);
  }

  playEvent(event: GameEvent): void {
    const ctx = this.readyCtx();
    if (!ctx) return;

    switch (event.type) {
      case 'score': {
        const streak = Math.min(8, Math.max(0, event.streak ?? 0));
        const baseFreq = 440 * Math.pow(1.06, streak);
        this.tone(ctx, baseFreq, baseFreq * 1.25, 0.14, 'triangle', 0.18);
        this.tone(ctx, baseFreq * 1.5, baseFreq * 1.5, 0.12, 'sine', 0.1, 0.045);
        break;
      }
      case 'hit': {
        this.tone(ctx, 190, 88, 0.1, 'triangle', 0.22);
        this.noiseBurst(ctx, 0.05, 900, 0.12);
        break;
      }
      case 'whoosh': {
        const pitch = event.pitch ?? 1;
        this.noiseBurst(ctx, 0.12, 1200 * pitch, 0.1);
        this.tone(ctx, 320 * pitch, 180 * pitch, 0.11, 'sine', 0.08);
        break;
      }
      case 'drum': {
        const base = event.hand === 'right' ? 148 : 118;
        const vol = event.quality === 'perfect' ? 0.26 : event.quality === 'good' ? 0.2 : 0.11;
        this.tone(ctx, base, base * 0.55, 0.13, 'sine', vol);
        if (event.quality === 'perfect') {
          this.tone(ctx, 640, 760, 0.08, 'triangle', 0.12);
        }
        break;
      }
      case 'bonk': {
        this.tone(ctx, 260, 140, 0.13, 'sine', 0.2);
        this.tone(ctx, 140, 310, 0.09, 'triangle', 0.12, 0.06);
        break;
      }
      case 'splash': {
        this.noiseBurst(ctx, 0.2, 650, 0.16);
        this.tone(ctx, 340, 150, 0.15, 'sine', 0.1);
        break;
      }
      case 'snow': {
        this.noiseBurst(ctx, 0.08, 2200, 0.07);
        break;
      }
      case 'sparkle': {
        this.tone(ctx, 784, 1046, 0.1, 'sine', 0.12);
        break;
      }
      case 'frenzy_start': {
        this.tone(ctx, 440, 440, 0.12, 'triangle', 0.18, 0);
        this.tone(ctx, 554, 554, 0.12, 'triangle', 0.18, 0.09);
        this.tone(ctx, 659, 880, 0.22, 'triangle', 0.2, 0.18);
        break;
      }
      case 'countdown': {
        const freq = event.secondsLeft <= 1 ? 740 : 520;
        this.tone(ctx, freq, freq, 0.09, 'triangle', 0.16);
        break;
      }
      case 'horn': {
        if (event.kind === 'finish') {
          this.tone(ctx, 392, 392, 0.16, 'sawtooth', 0.11, 0);
          this.tone(ctx, 494, 494, 0.16, 'sawtooth', 0.11, 0.12);
          this.tone(ctx, 587, 587, 0.34, 'sawtooth', 0.13, 0.24);
        } else {
          this.tone(ctx, 294, 392, 0.26, 'sawtooth', 0.12, 0);
        }
        break;
      }
      case 'oops': {
        this.tone(ctx, 300, 190, 0.15, 'triangle', 0.14);
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    type: OscillatorType,
    volume: number,
    delaySec = 0,
  ): void {
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(40, startFreq), now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + durationSec);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    durationSec: number,
    filterFreq: number,
    volume: number,
  ): void {
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.1;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + durationSec + 0.01);
  }
}
