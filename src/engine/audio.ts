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

  /**
   * Plays a celebratory Nordic horn & bell fanfare when the Podium or Cup Champion screen appears.
   */
  playPodiumFanfare(opts: { isCupFinal: boolean; isTie: boolean }): void {
    const ctx = this.readyCtx();
    if (!ctx) return;

    if (opts.isCupFinal) {
      // Grand Nordic horn + octave chime victory fanfare (C4 -> G4 -> C5 -> E5 -> G5 + C6 shimmer)
      this.tone(ctx, 261.6, 261.6, 0.14, 'triangle', 0.18, 0.0);
      this.tone(ctx, 392.0, 392.0, 0.14, 'triangle', 0.18, 0.11);
      this.tone(ctx, 523.3, 523.3, 0.16, 'triangle', 0.2, 0.22);
      this.tone(ctx, 659.3, 659.3, 0.16, 'triangle', 0.2, 0.34);
      this.tone(ctx, 784.0, 784.0, 0.42, 'triangle', 0.22, 0.46);
      // Warm fifth brass harmonic layer
      this.tone(ctx, 392.0, 392.0, 0.42, 'sawtooth', 0.06, 0.46);
      this.tone(ctx, 523.3, 523.3, 0.4, 'sawtooth', 0.05, 0.46);
      // Joyful golden bell sparkle on top
      this.tone(ctx, 1046.5, 1046.5, 0.32, 'sine', 0.11, 0.52);
      this.tone(ctx, 1318.5, 1318.5, 0.26, 'sine', 0.08, 0.62);
      return;
    }

    if (opts.isTie) {
      // Bright cheerful shared-victory chime
      this.tone(ctx, 523.3, 523.3, 0.14, 'triangle', 0.16, 0.0);
      this.tone(ctx, 659.3, 659.3, 0.16, 'triangle', 0.16, 0.1);
      this.tone(ctx, 784.0, 784.0, 0.28, 'sine', 0.16, 0.2);
      this.tone(ctx, 1046.5, 1046.5, 0.24, 'sine', 0.1, 0.24);
      return;
    }

    // Standard round victory Nordic triad
    this.tone(ctx, 392.0, 392.0, 0.12, 'triangle', 0.16, 0.0);
    this.tone(ctx, 493.9, 493.9, 0.13, 'triangle', 0.17, 0.1);
    this.tone(ctx, 587.3, 587.3, 0.3, 'triangle', 0.19, 0.2);
    this.tone(ctx, 880.0, 880.0, 0.22, 'sine', 0.1, 0.25);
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
        if (streak >= 3) {
          this.tone(ctx, baseFreq * 2, baseFreq * 2, 0.1, 'sine', 0.07, 0.07);
        }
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
        this.playNorseDrum(ctx, event.hand, event.quality, Boolean(event.isBot));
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

  private playNorseDrum(
    ctx: AudioContext,
    hand: 'left' | 'right',
    quality: 'perfect' | 'good' | 'miss',
    isBot: boolean,
  ): void {
    const now = ctx.currentTime;
    // Distinct musical fifth tuning: Left (press) = deep resonant bass "DUM", Right (release) = crisp taut "TAK"
    const isLeft = hand === 'left';
    const bodyFreq = isLeft ? 112 : 168;
    const attackFreq = isLeft ? 182 : 268;
    const tailFreq = isLeft ? 96 : 150;
    const botScale = isBot ? 0.22 : 1;

    if (quality === 'miss') {
      // Muted, damped edge thud
      const vol = 0.11 * botScale;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(bodyFreq * 0.85, now);
      osc.frequency.exponentialRampToValueAtTime(Math.max(48, bodyFreq * 0.52), now + 0.085);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(vol, now + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
      this.noiseBurst(ctx, 0.022, isLeft ? 520 : 880, vol * 0.45);
      return;
    }

    const isPerfect = quality === 'perfect';
    const vol = (isPerfect ? 0.28 : 0.21) * botScale;
    const bodyDecay = (isLeft ? 0.22 : 0.175) * (isPerfect ? 1.08 : 0.88);

    // 1. Primary taut rawhide drumhead body with fast 2ms strike & realistic skin pitch settle
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(attackFreq, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(bodyFreq, now + (isLeft ? 0.032 : 0.024));
    bodyOsc.frequency.exponentialRampToValueAtTime(tailFreq, now + bodyDecay);

    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(vol, now + 0.0025);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + bodyDecay);

    bodyOsc.connect(bodyGain);
    bodyGain.connect(ctx.destination);
    bodyOsc.start(now);
    bodyOsc.stop(now + bodyDecay + 0.02);

    // 2. Authentic circular-membrane (1,1) mode overtone (~1.59x fundamental, warm acoustic resonance)
    const modeOsc = ctx.createOscillator();
    const modeGain = ctx.createGain();
    const modeDecay = isLeft ? 0.085 : 0.075;
    modeOsc.type = 'triangle';
    modeOsc.frequency.setValueAtTime(bodyFreq * 1.72, now);
    modeOsc.frequency.exponentialRampToValueAtTime(bodyFreq * 1.59, now + modeDecay);

    modeGain.gain.setValueAtTime(0.0001, now);
    modeGain.gain.linearRampToValueAtTime(vol * (isLeft ? 0.34 : 0.42), now + 0.002);
    modeGain.gain.exponentialRampToValueAtTime(0.0001, now + modeDecay);

    modeOsc.connect(modeGain);
    modeGain.connect(ctx.destination);
    modeOsc.start(now);
    modeOsc.stop(now + modeDecay + 0.015);

    // 3. Tactile drumstick beater / carved oak rim attack transient
    this.noiseBurst(
      ctx,
      isLeft ? 0.024 : 0.018,
      isLeft ? 780 : 1950,
      vol * (isLeft ? 0.32 : 0.38),
    );

    // 4. Subtle crisp oak hoop knock on Perfect hits (preserves distinct left/right drum pitch!)
    if (isPerfect && !isBot) {
      const rimOsc = ctx.createOscillator();
      const rimGain = ctx.createGain();
      const rimFreq = isLeft ? 336 : 504;
      rimOsc.type = 'triangle';
      rimOsc.frequency.setValueAtTime(rimFreq, now);
      rimOsc.frequency.exponentialRampToValueAtTime(rimFreq * 0.86, now + 0.048);
      rimGain.gain.setValueAtTime(0.0001, now);
      rimGain.gain.linearRampToValueAtTime(0.075, now + 0.002);
      rimGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
      rimOsc.connect(rimGain);
      rimGain.connect(ctx.destination);
      rimOsc.start(now);
      rimOsc.stop(now + 0.06);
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
