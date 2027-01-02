import bonk1Url from '../assets/audio/bonk-1.wav';
import chimeC6Url from '../assets/audio/chime-c6.wav';
import crash1Url from '../assets/audio/crash-1.wav';
import crash2Url from '../assets/audio/crash-2.wav';
import drumLeft1Url from '../assets/audio/drum-left-1.wav';
import drumLeft2Url from '../assets/audio/drum-left-2.wav';
import drumMissLeftUrl from '../assets/audio/drum-miss-left.wav';
import drumMissRightUrl from '../assets/audio/drum-miss-right.wav';
import drumRight1Url from '../assets/audio/drum-right-1.wav';
import drumRight2Url from '../assets/audio/drum-right-2.wav';
import splash1Url from '../assets/audio/splash-1.wav';
import splash2Url from '../assets/audio/splash-2.wav';
import whoosh1Url from '../assets/audio/whoosh-1.wav';
import whoosh2Url from '../assets/audio/whoosh-2.wav';
import type { GameEvent, GameId } from '../games/types.ts';

const MUTE_STORAGE_KEY = 'viking_games_muted_v1';
const CHIME_BASE_HZ = 1046.5; // VCSL Glockenspiel C6 reference pitch

type WebKitAudioContextState = AudioContextState | 'interrupted';

interface NavigatorWithAudioSession extends Navigator {
  audioSession?: { type: string };
}

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

export type AmbientScene = 'none' | 'fjord' | 'alpine' | 'hearth';

interface AmbientGraph {
  scene: Exclude<AmbientScene, 'none'>;
  source: AudioBufferSourceNode;
  lfo: OscillatorNode;
  masterGain: GainNode;
  nodes: AudioNode[];
}

export interface AcousticDrumBuffers {
  left: AudioBuffer[];
  right: AudioBuffer[];
  missLeft: AudioBuffer | null;
  missRight: AudioBuffer | null;
}

export interface AcousticSfxBuffers {
  splash: AudioBuffer[];
  whoosh: AudioBuffer[];
  crash: AudioBuffer[];
  bonk: AudioBuffer | null;
  chime: AudioBuffer | null;
}

const DRUM_SAMPLE_URLS = {
  left: [drumLeft1Url, drumLeft2Url] as const,
  right: [drumRight1Url, drumRight2Url] as const,
  missLeft: drumMissLeftUrl,
  missRight: drumMissRightUrl,
} as const;

const SFX_SAMPLE_URLS = {
  splash: [splash1Url, splash2Url] as const,
  whoosh: [whoosh1Url, whoosh2Url] as const,
  crash: [crash1Url, crash2Url] as const,
  bonk: bonk1Url,
  chime: chimeC6Url,
} as const;

/** Subtle repeating playback-rate micro-variation so rapid hits sound organic. */
const HUMANIZE_RATES = [1.0, 1.014, 0.988, 1.007, 0.993] as const;

export class NorseAudioEngine {
  private ctx: AudioContext | null = null;
  private muted: boolean;
  private paused = false;
  private listeners = new Set<(muted: boolean) => void>();
  private drumBuffers: AcousticDrumBuffers = {
    left: [],
    right: [],
    missLeft: null,
    missRight: null,
  };
  private sfxBuffers: AcousticSfxBuffers = {
    splash: [],
    whoosh: [],
    crash: [],
    bonk: null,
    chime: null,
  };
  private samplesLoadStarted = false;
  private drumRoundRobin = { left: 0, right: 0 };
  private sfxRoundRobin = { splash: 0, whoosh: 0, crash: 0 };
  private hitCounter = 0;
  private lastScoreCueSec = -1;
  private activeGameId: GameId | null = null;
  private desiredAmbientScene: AmbientScene = 'none';
  private ambientNoiseBuffer: AudioBuffer | null = null;
  private ambientGraph: AmbientGraph | null = null;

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
        this.stopAmbient();
        void this.ctx.suspend().catch(() => {});
      } else if (!this.muted && !this.paused) {
        void this.ctx
          .resume()
          .then(() => this.syncAmbient())
          .catch(() => {});
      }
    });
    window.addEventListener('pagehide', () => {
      this.stopAmbient();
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
        this.stopAmbient();
        void this.ctx.suspend().catch(() => {});
      } else if (!this.paused) {
        void this.ctx
          .resume()
          .then(() => this.syncAmbient())
          .catch(() => {});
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
      this.stopAmbient();
      void this.ctx.suspend().catch(() => {});
    } else if (!this.muted) {
      void this.ctx
        .resume()
        .then(() => this.syncAmbient())
        .catch(() => {});
    }
  }

  /**
   * Sets the active mini-game so scoring and gameplay cues use a tailored, non-fatiguing
   * sound palette per game instead of repeating one generic bell everywhere.
   */
  setActiveGame(gameId: GameId | null): void {
    this.activeGameId = gameId;
  }

  /**
   * Sets the subtle procedural Nordic ambient soundbed for the current arena
   * ('fjord' wave hush, 'alpine' snow breeze, 'hearth' feast-hall murmur, or 'none').
   */
  setAmbientScene(scene: AmbientScene): void {
    this.desiredAmbientScene = scene;
    this.syncAmbient();
  }

  getActiveAmbientScene(): AmbientScene {
    return this.ambientGraph?.scene ?? 'none';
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
      void this.ctx
        .resume()
        .then(() => this.syncAmbient())
        .catch(() => {});
    } else {
      this.syncAmbient();
    }

    this.preloadDrumSamples();
  }

  /**
   * Fetches and decodes CC0 acoustic frame-drum and gameplay SFX one-shots into Web Audio buffers.
   * Safe to call repeatedly; falls back seamlessly to procedural synth if unavailable.
   */
  preloadDrumSamples(): void {
    if (this.samplesLoadStarted || !this.ctx || typeof fetch !== 'function') return;
    this.samplesLoadStarted = true;
    const ctx = this.ctx;

    const loadOne = async (url: string): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const raw = await res.arrayBuffer();
        return await ctx.decodeAudioData(raw.slice(0));
      } catch {
        return null;
      }
    };

    void Promise.all([
      Promise.all(DRUM_SAMPLE_URLS.left.map((u) => loadOne(u))),
      Promise.all(DRUM_SAMPLE_URLS.right.map((u) => loadOne(u))),
      loadOne(DRUM_SAMPLE_URLS.missLeft),
      loadOne(DRUM_SAMPLE_URLS.missRight),
      Promise.all(SFX_SAMPLE_URLS.splash.map((u) => loadOne(u))),
      Promise.all(SFX_SAMPLE_URLS.whoosh.map((u) => loadOne(u))),
      Promise.all(SFX_SAMPLE_URLS.crash.map((u) => loadOne(u))),
      loadOne(SFX_SAMPLE_URLS.bonk),
      loadOne(SFX_SAMPLE_URLS.chime),
    ]).then(([leftList, rightList, missLeft, missRight, splashList, whooshList, crashList, bonk, chime]) => {
      const validLeft = leftList.filter((b): b is AudioBuffer => b !== null);
      const validRight = rightList.filter((b): b is AudioBuffer => b !== null);
      const validSplash = splashList.filter((b): b is AudioBuffer => b !== null);
      const validWhoosh = whooshList.filter((b): b is AudioBuffer => b !== null);
      const validCrash = crashList.filter((b): b is AudioBuffer => b !== null);

      if (validLeft.length > 0) this.drumBuffers.left = validLeft;
      if (validRight.length > 0) this.drumBuffers.right = validRight;
      if (missLeft) this.drumBuffers.missLeft = missLeft;
      if (missRight) this.drumBuffers.missRight = missRight;

      if (validSplash.length > 0) this.sfxBuffers.splash = validSplash;
      if (validWhoosh.length > 0) this.sfxBuffers.whoosh = validWhoosh;
      if (validCrash.length > 0) this.sfxBuffers.crash = validCrash;
      if (bonk) this.sfxBuffers.bonk = bonk;
      if (chime) this.sfxBuffers.chime = chime;
    });
  }

  /** Allows deterministic unit tests to inject pre-decoded drum AudioBuffers without network I/O. */
  setDrumBuffersForTest(buffers: Partial<AcousticDrumBuffers>, ctx?: AudioContext): void {
    if (ctx) {
      this.ctx = ctx;
      this.samplesLoadStarted = true;
    }
    if (buffers.left) this.drumBuffers.left = [...buffers.left];
    if (buffers.right) this.drumBuffers.right = [...buffers.right];
    if (buffers.missLeft !== undefined) this.drumBuffers.missLeft = buffers.missLeft;
    if (buffers.missRight !== undefined) this.drumBuffers.missRight = buffers.missRight;
  }

  /** Allows deterministic unit tests to inject pre-decoded SFX AudioBuffers without network I/O. */
  setSfxBuffersForTest(buffers: Partial<AcousticSfxBuffers>, ctx?: AudioContext): void {
    if (ctx) {
      this.ctx = ctx;
      this.samplesLoadStarted = true;
    }
    if (buffers.splash) this.sfxBuffers.splash = [...buffers.splash];
    if (buffers.whoosh) this.sfxBuffers.whoosh = [...buffers.whoosh];
    if (buffers.crash) this.sfxBuffers.crash = [...buffers.crash];
    if (buffers.bonk !== undefined) this.sfxBuffers.bonk = buffers.bonk;
    if (buffers.chime !== undefined) this.sfxBuffers.chime = buffers.chime;
  }

  hasAcousticDrumSamples(): boolean {
    return this.drumBuffers.left.length > 0 && this.drumBuffers.right.length > 0;
  }

  hasAcousticSfxSamples(): boolean {
    return (
      this.sfxBuffers.splash.length > 0 &&
      this.sfxBuffers.whoosh.length > 0 &&
      this.sfxBuffers.crash.length > 0 &&
      this.sfxBuffers.bonk !== null &&
      this.sfxBuffers.chime !== null
    );
  }

  private nextHumanizeRate(): number {
    const rate = HUMANIZE_RATES[this.hitCounter % HUMANIZE_RATES.length] ?? 1.0;
    this.hitCounter += 1;
    return rate;
  }

  private ensureAmbientNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.ambientNoiseBuffer) {
      return this.ambientNoiseBuffer;
    }
    const durationSec = 3.2;
    const length = Math.max(4096, Math.floor(ctx.sampleRate * durationSec));
    const fadeLen = Math.min(Math.floor(length * 0.08), Math.floor(ctx.sampleRate * 0.16));
    const raw = new Float32Array(length + fadeLen);

    // Deterministic warm pink-weighted noise (zero harsh high-frequency hiss)
    let seed = 0x51a7f3c9;
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < raw.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      raw[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.015) * 2.2));
    }

    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    data.set(raw.subarray(fadeLen, fadeLen + length));

    // Crossfade ONLY the tail smoothly into raw[0..fadeLen-1] so the loop wrap
    // data[length - 1] -> data[0] (raw[fadeLen - 1] -> raw[fadeLen]) is 100% continuous
    for (let i = 0; i < fadeLen; i++) {
      const t = (i + 1) / (fadeLen + 1);
      const tailIdx = length - fadeLen + i;
      data[tailIdx] = raw[fadeLen + tailIdx]! * (1 - t) + raw[i]! * t;
    }

    this.ambientNoiseBuffer = buffer;
    return buffer;
  }

  private stopAmbient(): void {
    const graph = this.ambientGraph;
    if (!graph) return;
    this.ambientGraph = null;
    try {
      graph.source.stop();
    } catch {
      // Ignore already-stopped source.
    }
    try {
      graph.lfo.stop();
    } catch {
      // Ignore already-stopped oscillator.
    }
    for (const node of graph.nodes) {
      try {
        node.disconnect();
      } catch {
        // Ignore disconnect errors in minimal audio contexts.
      }
    }
  }

  private syncAmbient(): void {
    if (
      this.muted ||
      this.paused ||
      this.desiredAmbientScene === 'none' ||
      (typeof document !== 'undefined' && document.hidden)
    ) {
      this.stopAmbient();
      return;
    }
    const ctx = this.readyCtx();
    if (!ctx) {
      return;
    }
    if (this.ambientGraph?.scene === this.desiredAmbientScene) {
      return;
    }

    this.stopAmbient();
    const scene = this.desiredAmbientScene;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.ensureAmbientNoiseBuffer(ctx);
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    const lfoFilterGain = ctx.createGain();
    const masterGain = ctx.createGain();

    let targetVol: number;
    if (scene === 'fjord') {
      // Soft rhythmic fjord ocean-wave hush breathing every ~6.2s
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(360, now);
      filter.Q.setValueAtTime(0.65, now);
      lfo.frequency.setValueAtTime(0.16, now);
      lfoFilterGain.gain.setValueAtTime(140, now);
      targetVol = 0.038;
    } else if (scene === 'alpine') {
      // Gentle snowy mountain breeze whisper
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(660, now);
      filter.Q.setValueAtTime(0.9, now);
      lfo.frequency.setValueAtTime(0.12, now);
      lfoFilterGain.gain.setValueAtTime(180, now);
      targetVol = 0.026;
    } else {
      // Cozy Norse feast-hall hearth murmur
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(250, now);
      filter.Q.setValueAtTime(0.75, now);
      lfo.frequency.setValueAtTime(0.34, now);
      lfoFilterGain.gain.setValueAtTime(80, now);
      targetVol = 0.034;
    }

    masterGain.gain.setValueAtTime(0.0001, now);
    masterGain.gain.linearRampToValueAtTime(targetVol, now + 0.45);

    source.connect(filter);
    filter.connect(masterGain);
    masterGain.connect(ctx.destination);
    lfo.connect(lfoFilterGain);
    lfoFilterGain.connect(filter.frequency);

    source.start(now);
    lfo.start(now);

    this.ambientGraph = {
      scene,
      source,
      lfo,
      masterGain,
      nodes: [source, filter, lfo, lfoFilterGain, masterGain],
    };
  }

  private readyCtx(): AudioContext | null {
    if (this.muted || this.paused || !this.ctx) return null;
    const state = this.ctx.state as WebKitAudioContextState;
    if (state === 'suspended' || state === 'interrupted') {
      void this.ctx
        .resume()
        .then(() => this.syncAmbient())
        .catch(() => {});
      return null;
    }
    if (state !== 'running') return null;
    return this.ctx;
  }

  playUiTap(): void {
    const ctx = this.readyCtx();
    if (!ctx) return;
    if (this.sfxBuffers.bonk) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.sfxBuffers.bonk;
      src.playbackRate.setValueAtTime(1.65 * this.nextHumanizeRate(), now);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1350, now);
      filter.Q.setValueAtTime(0.9, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.24, now);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      return;
    }
    this.tone(ctx, 520, 680, 0.055, 'triangle', 0.12);
  }

  /**
   * Plays a warm celebratory Nordic brass horn & acoustic glockenspiel fanfare on Podium / Cup Champion.
   */
  playPodiumFanfare(opts: { isCupFinal: boolean; isTie: boolean }): void {
    const ctx = this.readyCtx();
    if (!ctx) return;

    if (opts.isCupFinal) {
      // Celebratory war-drum pulse + warm Nordic brass horn chord + sparkling glockenspiel arpeggio
      const drumSample = this.pickDrumSample('left', 'perfect');
      if (drumSample) {
        this.playAcousticDrumSample(ctx, drumSample, 'left', 'perfect', false);
      }
      this.playNordicHornNote(ctx, 261.6, 0.22, 0.17, 0.0);
      this.playNordicHornNote(ctx, 392.0, 0.22, 0.17, 0.13);
      this.playNordicHornNote(ctx, 523.3, 0.56, 0.2, 0.27);
      this.playNordicHornNote(ctx, 392.0, 0.54, 0.12, 0.27);

      this.playChimeNote(ctx, 523.3, 0.34, 0.27);
      this.playChimeNote(ctx, 659.3, 0.34, 0.38);
      this.playChimeNote(ctx, 784.0, 0.38, 0.49);
      this.playChimeNote(ctx, 1046.5, 0.42, 0.6);
      return;
    }

    if (opts.isTie) {
      // Bright cheerful shared-victory acoustic chime arpeggio
      this.playChimeNote(ctx, 523.3, 0.34, 0.0);
      this.playChimeNote(ctx, 659.3, 0.36, 0.1);
      this.playChimeNote(ctx, 784.0, 0.38, 0.2);
      this.playChimeNote(ctx, 1046.5, 0.36, 0.31);
      return;
    }

    // Standard round victory: warm Nordic horn fifth + bright glockenspiel cadence
    this.playNordicHornNote(ctx, 392.0, 0.18, 0.15, 0.0);
    this.playNordicHornNote(ctx, 493.9, 0.18, 0.15, 0.11);
    this.playNordicHornNote(ctx, 587.3, 0.38, 0.18, 0.22);
    this.playChimeNote(ctx, 784.0, 0.32, 0.22);
    this.playChimeNote(ctx, 1174.7, 0.28, 0.31);
  }

  playEvent(event: GameEvent, humanSeats?: ReadonlySet<number>): void {
    const ctx = this.readyCtx();
    if (!ctx) return;

    const isBotSeat = (seatIndex: number | undefined): boolean =>
      seatIndex !== undefined &&
      humanSeats !== undefined &&
      humanSeats.size > 0 &&
      !humanSeats.has(seatIndex);

    switch (event.type) {
      case 'score': {
        if (event.silentAudio) break;
        const botEvent = isBotSeat(event.seatIndex);
        // Keep busy multi-seat arenas clean: only Feast Grab plays a soft rival grab pop for bots;
        // other games silence bot pickup spam so the human player hears crisp, meaningful feedback.
        if (botEvent && this.activeGameId !== 'feast-grab') {
          break;
        }
        const now = ctx.currentTime;
        // Coalesce simultaneous pickups so rapid scoring stays crisp and musical
        if (now - this.lastScoreCueSec < 0.065) break;
        this.lastScoreCueSec = now;
        const streak = Math.min(6, Math.max(0, event.streak ?? 0));
        const delta = Math.max(1, event.delta);
        const volScale = botEvent ? 0.36 : 1;
        this.playGameScoreCue(ctx, streak, delta, volScale);
        break;
      }
      case 'hit': {
        const botOnly =
          isBotSeat(event.seatIndex) &&
          this.activeGameId === 'axe-toss';
        this.playShieldCrash(ctx, (event.intensity ?? 1) * (botOnly ? 0.42 : 1));
        break;
      }
      case 'whoosh': {
        this.playWhoosh(ctx, event.pitch ?? 1);
        break;
      }
      case 'drum': {
        this.playNorseDrum(ctx, event.hand, event.quality, Boolean(event.isBot));
        break;
      }
      case 'rune-note': {
        this.playRuneNote(
          ctx,
          event.noteIndex,
          event.phase,
          Boolean(event.isBot),
          Boolean(event.clearChord),
        );
        break;
      }
      case 'bonk': {
        const botOnly =
          isBotSeat(event.seatIndex) &&
          this.activeGameId !== 'shield-bash' &&
          this.activeGameId !== 'fjord-hockey';
        if (botOnly && this.activeGameId !== 'feast-grab') break;
        this.playBonk(ctx, (event.intensity ?? 1) * (botOnly ? 0.45 : 1));
        break;
      }
      case 'splash': {
        if (event.silentAudio) break;
        const botOnly =
          isBotSeat(event.seatIndex) &&
          (this.activeGameId === 'longboat-drums' || this.activeGameId === 'axe-toss');
        if (botOnly) break;
        this.playWaterSplash(ctx, event.intensity ?? 1);
        break;
      }
      case 'snow': {
        this.playSnowScuff(ctx);
        break;
      }
      case 'sparkle': {
        // Purely visual FX — never auto-ring repetitive glockenspiel bells across games
        break;
      }
      case 'frenzy_start': {
        // Energetic Nordic war-drum hit + warm rising brass horn swell (no fatiguing bell arpeggio)
        const drumSample = this.pickDrumSample('left', 'perfect');
        if (drumSample) {
          this.playAcousticDrumSample(ctx, drumSample, 'left', 'perfect', false);
        } else {
          this.playNorseDrumSynth(ctx, 'left', 'perfect', false);
        }
        this.playNordicHornNote(ctx, 349.2, 0.14, 0.13, 0.04);
        this.playNordicHornNote(ctx, 440.0, 0.24, 0.15, 0.14);
        break;
      }
      case 'countdown': {
        // Crisp, tactile wooden Norse rim-click tick (zero repetitive bell fatigue!)
        this.playWoodCountdownTick(ctx, event.secondsLeft <= 1);
        break;
      }
      case 'horn': {
        if (event.kind === 'finish') {
          this.playNordicHornNote(ctx, 392.0, 0.2, 0.16, 0.0);
          this.playNordicHornNote(ctx, 493.9, 0.2, 0.16, 0.14);
          this.playNordicHornNote(ctx, 587.3, 0.42, 0.19, 0.28);
        } else if (event.kind === 'goal') {
          this.playNordicHornNote(ctx, 392.0, 0.16, 0.15, 0.0);
          this.playNordicHornNote(ctx, 523.3, 0.28, 0.18, 0.11);
        } else {
          // Warm inviting Viking horn blast to kick off the round
          this.playNordicHornNote(ctx, 293.7, 0.18, 0.15, 0.0);
          this.playNordicHornNote(ctx, 440.0, 0.32, 0.18, 0.12);
        }
        break;
      }
      case 'oops': {
        if (isBotSeat(event.seatIndex) && this.activeGameId !== 'feast-grab') break;
        const vol = isBotSeat(event.seatIndex) ? 0.06 : 0.12;
        this.tone(ctx, 295, 185, 0.14, 'triangle', vol);
        break;
      }
    }
  }

  private pickSfxRoundRobin(kind: 'splash' | 'whoosh' | 'crash'): AudioBuffer | null {
    const pool = this.sfxBuffers[kind];
    if (pool.length === 0) return null;
    const idx = this.sfxRoundRobin[kind] % pool.length;
    this.sfxRoundRobin[kind] = idx + 1;
    return pool[idx] ?? null;
  }

  private playWhoosh(ctx: AudioContext, pitch: number): void {
    const clampedPitch = Math.max(0.75, Math.min(1.5, pitch));
    const sample = this.pickSfxRoundRobin('whoosh');
    if (sample) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.setValueAtTime(
        (0.88 + (clampedPitch - 0.85) * 0.45) * this.nextHumanizeRate(),
        now,
      );

      const filter = ctx.createBiquadFilter();
      filter.type = 'highshelf';
      filter.frequency.setValueAtTime(1600, now);
      filter.gain.setValueAtTime(2.0, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.62, now);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      return;
    }

    // Filtered air-rush wind sweep fallback
    const now = ctx.currentTime;
    const dur = 0.2;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.setValueAtTime(1.6, now);
    bp.frequency.setValueAtTime(420 * clampedPitch, now);
    bp.frequency.exponentialRampToValueAtTime(1450 * clampedPitch, now + dur * 0.42);
    bp.frequency.exponentialRampToValueAtTime(520 * clampedPitch, now + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.18, now + dur * 0.35);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  private playShieldCrash(ctx: AudioContext, intensity: number): void {
    const power = Math.max(0.55, Math.min(1.35, intensity));
    const sample = this.pickSfxRoundRobin('crash');
    if (sample) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.setValueAtTime(
        (0.94 + (power - 0.8) * 0.16) * this.nextHumanizeRate(),
        now,
      );

      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.setValueAtTime(180, now);
      lowShelf.gain.setValueAtTime(3.2, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.min(0.86, 0.58 * power), now);

      src.connect(lowShelf);
      lowShelf.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);

      // Tight chest-thump body reinforcement for satisfying shield bash weight
      this.tone(ctx, 138, 62, 0.085, 'sine', Math.min(0.2, 0.14 * power));
      return;
    }

    // Layered wood + iron boss clash synth fallback
    this.tone(ctx, 185, 74, 0.11, 'triangle', Math.min(0.24, 0.19 * power));
    this.tone(ctx, 640, 480, 0.06, 'triangle', 0.08 * power);
    this.noiseBurst(ctx, 0.075, 1100, 0.14 * power);
  }

  private playBonk(ctx: AudioContext, intensity: number): void {
    const power = Math.max(0.55, Math.min(1.3, intensity));
    if (this.sfxBuffers.bonk) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.sfxBuffers.bonk;
      src.playbackRate.setValueAtTime(1.02 * this.nextHumanizeRate(), now);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(3200, now);
      filter.Q.setValueAtTime(0.7, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.min(0.84, 0.68 * power), now);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);

      // Warm tactile low-end thud so obstacle/bumper bonks feel crisp and unmistakable
      this.tone(ctx, 155, 76, 0.072, 'sine', Math.min(0.16, 0.11 * power));
      return;
    }

    this.tone(ctx, 250, 135, 0.11, 'sine', 0.18 * power);
    this.tone(ctx, 155, 290, 0.07, 'triangle', 0.1 * power, 0.045);
  }

  /**
   * Plays a tailored, organic, non-fatiguing score/collectible cue matched to the active mini-game
   * (water bloop, wooden marimba pop, crisp xylophone berry pluck, Nordic lyre string, puffin pop)
   * so each game has its own sonic identity without tiring repetitive glockenspiel bells.
   */
  private playGameScoreCue(
    ctx: AudioContext,
    streak: number,
    delta: number,
    volScale: number,
  ): void {
    const pentatonic = [0, 2, 4, 7, 9, 12, 14] as const;
    const semi = pentatonic[Math.min(6, streak)] ?? 0;
    const pitchMult = Math.pow(2, semi / 12);

    switch (this.activeGameId) {
      case 'sea-serpent': {
        // Aquatic bubbly water-drop bloop rising gently with combo streak
        const startHz = 310 * pitchMult;
        const endHz = 540 * pitchMult;
        this.tone(ctx, startHz, endHz, 0.095, 'sine', 0.17 * volScale);
        if (delta >= 3) {
          this.tone(ctx, endHz * 0.95, endHz * 1.4, 0.11, 'sine', 0.14 * volScale, 0.055);
        }
        break;
      }
      case 'feast-grab': {
        // Warm hollow carved-wood marimba pop (festive banquet hall feel)
        const baseHz = 330 * pitchMult;
        this.tone(ctx, baseHz, baseHz * 0.98, 0.11, 'triangle', 0.18 * volScale);
        this.tone(ctx, baseHz * 2, baseHz * 1.96, 0.045, 'sine', 0.06 * volScale);
        if (delta >= 3) {
          this.tone(ctx, baseHz * 1.5, baseHz * 1.49, 0.12, 'triangle', 0.15 * volScale, 0.055);
        }
        break;
      }
      case 'axe-toss': {
        // Hit already provides the crisp wooden shield chop; add only a warm subtle carved-wood resonance
        const baseHz = 294 * pitchMult;
        this.tone(ctx, baseHz, baseHz * 0.96, 0.09, 'triangle', 0.13 * volScale, 0.02);
        if (delta >= 2) {
          this.tone(ctx, baseHz * 1.5, baseHz * 1.48, 0.11, 'triangle', 0.12 * volScale, 0.065);
        }
        break;
      }
      case 'sled-dash': {
        // Short, light, airy alpine xylophone berry pluck (zero lingering metallic ring)
        const baseHz = 392 * pitchMult;
        this.tone(ctx, baseHz, baseHz * 1.01, 0.085, 'triangle', 0.14 * volScale);
        if (delta >= 2) {
          this.tone(ctx, baseHz * 1.25, baseHz * 1.26, 0.085, 'sine', 0.11 * volScale, 0.042);
        }
        break;
      }
      case 'puffin-pop': {
        // Cheerful bouncy puffin "pop!" with a playful upward snap
        const startHz = 260 * pitchMult;
        const endHz = 490 * pitchMult;
        this.tone(ctx, startHz, endHz, 0.075, 'triangle', 0.17 * volScale);
        if (delta >= 3) {
          this.tone(ctx, endHz, endHz * 1.35, 0.09, 'triangle', 0.15 * volScale, 0.05);
        }
        break;
      }
      case 'rune-run': {
        // Warm plucked Nordic lyre/tagelharpa string ascending pentatonically
        const baseHz = 349.2 * pitchMult;
        this.playLyrePluck(ctx, baseHz, 0.16 * volScale, 0);
        if (delta >= 2) {
          this.playLyrePluck(ctx, baseHz * 1.5, 0.11 * volScale, 0.045);
        }
        break;
      }
      default: {
        // Default warm woody marimba pluck
        const baseHz = 349.2 * pitchMult;
        this.tone(ctx, baseHz, baseHz * 0.99, 0.11, 'triangle', 0.16 * volScale);
        if (streak >= 2) {
          this.tone(ctx, baseHz * 1.25, baseHz * 1.24, 0.1, 'sine', 0.1 * volScale, 0.05);
        }
        break;
      }
    }
  }

  private playLyrePluck(
    ctx: AudioContext,
    freqHz: number,
    volume: number,
    delaySec = 0,
  ): void {
    const now = ctx.currentTime + delaySec;
    const clampedHz = Math.max(160, Math.min(1200, freqHz));
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(clampedHz, now);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(2600, clampedHz * 4.2), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(420, clampedHz * 1.4), now + 0.16);
    filter.Q.setValueAtTime(0.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  private playWoodCountdownTick(ctx: AudioContext, finalSecond: boolean): void {
    const now = ctx.currentTime;
    if (this.sfxBuffers.bonk) {
      const src = ctx.createBufferSource();
      src.buffer = this.sfxBuffers.bonk;
      src.playbackRate.setValueAtTime(finalSecond ? 1.72 : 1.38, now);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(finalSecond ? 1500 : 1080, now);
      filter.Q.setValueAtTime(1.4, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(finalSecond ? 0.34 : 0.24, now);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      return;
    }
    const base = finalSecond ? 740 : 540;
    this.tone(ctx, base, base * 0.88, 0.055, 'triangle', finalSecond ? 0.15 : 0.11);
  }

  private playWaterSplash(ctx: AudioContext, intensity = 1): void {
    const power = Math.max(0.55, Math.min(1.8, intensity));
    const isHeavyPlunge = power >= 1.25;
    const sample = this.pickSfxRoundRobin('splash');

    if (isHeavyPlunge) {
      // Big weighty Viking cannonball plunge into deep fjord water:
      // 1) Low resonant body-meets-water plunge thump
      this.tone(ctx, 168, 48, 0.22, 'sine', 0.28);
      this.tone(ctx, 118, 56, 0.18, 'triangle', 0.16, 0.02);

      // 2) Pitch-lowered, fuller-bodied acoustic water splash burst
      if (sample) {
        const now = ctx.currentTime;
        const src = ctx.createBufferSource();
        src.buffer = sample;
        src.playbackRate.setValueAtTime(0.72 * this.nextHumanizeRate(), now);

        const lowBody = ctx.createBiquadFilter();
        lowBody.type = 'lowshelf';
        lowBody.frequency.setValueAtTime(320, now);
        lowBody.gain.setValueAtTime(4.8, now);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.92, now);

        src.connect(lowBody);
        lowBody.connect(gain);
        gain.connect(ctx.destination);
        src.start(now);
      }

      // 3) Secondary surging foam-spray wash so it reads unmistakably huge & comedic!
      this.noiseBurst(ctx, 0.34, 480, 0.24);
      this.noiseBurst(ctx, 0.28, 1280, 0.16);
      return;
    }

    if (sample) {
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = sample;
      src.playbackRate.setValueAtTime(
        (0.94 + (1.05 - power) * 0.18) * this.nextHumanizeRate(),
        now,
      );

      const shelf = ctx.createBiquadFilter();
      shelf.type = 'highshelf';
      shelf.frequency.setValueAtTime(2400, now);
      shelf.gain.setValueAtTime(1.4, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.min(0.75, 0.56 * power), now);

      src.connect(shelf);
      shelf.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      return;
    }

    // Dual-band foaming splash + plunk fallback
    this.tone(ctx, 270, 110, 0.13, 'sine', 0.12 * power);
    this.noiseBurst(ctx, 0.24, 620, 0.15 * power);
    this.noiseBurst(ctx, 0.18, 1750, 0.1 * power);
  }

  private playSnowScuff(ctx: AudioContext): void {
    const now = ctx.currentTime;
    const dur = 0.095;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + dur);
    filter.Q.setValueAtTime(1.2, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + dur + 0.01);
  }

  /**
   * Plays a pitched acoustic glockenspiel chime (VCSL CC0) when loaded, falling back to
   * a warm bell-envelope harmonic tone so scores, sparkles, and fanfares always shine cleanly.
   */
  private playChimeNote(
    ctx: AudioContext,
    freqHz: number,
    volume: number,
    delaySec = 0,
  ): void {
    const clampedHz = Math.max(220, Math.min(1320, freqHz));
    if (this.sfxBuffers.chime) {
      const when = ctx.currentTime + delaySec;
      const src = ctx.createBufferSource();
      src.buffer = this.sfxBuffers.chime;
      src.playbackRate.setValueAtTime(clampedHz / CHIME_BASE_HZ, when);

      // Gently roll off harsh metallic upper overtones so the glockenspiel sounds warm & cozy
      const warmFilter = ctx.createBiquadFilter();
      warmFilter.type = 'lowpass';
      warmFilter.frequency.setValueAtTime(2400, when);
      warmFilter.Q.setValueAtTime(0.65, when);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(Math.min(0.45, volume), when);

      src.connect(warmFilter);
      warmFilter.connect(gain);
      gain.connect(ctx.destination);
      src.start(when);
      return;
    }

    // Warm bell synth fallback
    this.tone(ctx, clampedHz, clampedHz, 0.19, 'sine', volume * 0.38, delaySec);
    this.tone(ctx, clampedHz * 2, clampedHz * 2, 0.09, 'triangle', volume * 0.08, delaySec);
  }

  /**
   * Plays one of four unmistakable warm pentatonic Nordic runestone pitches
   * (C5, D5, E5, G5) layering acoustic glockenspiel shimmer with a woody harp body.
   */
  private playRuneNote(
    ctx: AudioContext,
    noteIndex: 0 | 1 | 2 | 3,
    phase: 'watch' | 'echo',
    isBot: boolean,
    clearChord = false,
  ): void {
    // Keep bot echo taps silent so human melody recall stays crystal-clear in 1P Cup duels
    if (isBot && phase === 'echo') return;
    const RUNE_FREQS_HZ = [523.25, 587.33, 659.25, 783.99] as const;
    const freqHz = RUNE_FREQS_HZ[noteIndex] ?? 523.25;
    const chimeVol = phase === 'watch' ? 0.28 : 0.34;
    const bodyVol = phase === 'watch' ? 0.11 : 0.13;

    this.playChimeNote(ctx, freqHz, chimeVol, 0);
    // Warm sub-octave wooden harp/marimba resonance so every stone feels deep & musical
    this.tone(ctx, freqHz * 0.5, freqHz * 0.5, 0.24, 'triangle', bodyVol, 0);

    // On full sequence clear, follow the final pure note with a staggered C-major pentatonic harmony chord
    if (clearChord) {
      this.lastScoreCueSec = ctx.currentTime;
      this.playChimeNote(ctx, 523.25, 0.22, 0.11);
      this.playChimeNote(ctx, 659.25, 0.24, 0.18);
      this.playChimeNote(ctx, 783.99, 0.26, 0.25);
      this.playChimeNote(ctx, 1046.5, 0.24, 0.32);
    }
  }

  /**
   * Warm, formant-filtered Nordic brass / lur horn voice (replaces harsh unfiltered sawtooth).
   */
  private playNordicHornNote(
    ctx: AudioContext,
    freqHz: number,
    durationSec: number,
    volume: number,
    delaySec = 0,
  ): void {
    const now = ctx.currentTime + delaySec;
    const clampedHz = Math.max(80, freqHz);

    const leadOsc = ctx.createOscillator();
    leadOsc.type = 'sawtooth';
    leadOsc.frequency.setValueAtTime(clampedHz, now);

    const bodyOsc = ctx.createOscillator();
    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(clampedHz * 0.5, now);

    // Brass-bell resonant lowpass envelope removes harsh high-frequency buzz
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(1.4, now);
    filter.frequency.setValueAtTime(Math.max(320, clampedHz * 1.4), now);
    filter.frequency.exponentialRampToValueAtTime(
      Math.min(1850, clampedHz * 3.1),
      now + Math.min(0.06, durationSec * 0.3),
    );
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(360, clampedHz * 1.7),
      now + durationSec,
    );

    const leadGain = ctx.createGain();
    leadGain.gain.setValueAtTime(0.68, now);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.45, now);

    const env = ctx.createGain();
    const attack = Math.min(0.028, durationSec * 0.2);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(volume, now + attack);
    env.gain.setValueAtTime(volume * 0.88, now + Math.max(attack, durationSec * 0.72));
    env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec + 0.04);

    leadOsc.connect(leadGain);
    bodyOsc.connect(bodyGain);
    leadGain.connect(filter);
    bodyGain.connect(filter);
    filter.connect(env);
    env.connect(ctx.destination);

    leadOsc.start(now);
    bodyOsc.start(now);
    leadOsc.stop(now + durationSec + 0.06);
    bodyOsc.stop(now + durationSec + 0.06);
  }

  private pickDrumSample(
    hand: 'left' | 'right',
    quality: 'perfect' | 'good' | 'miss',
  ): AudioBuffer | null {
    if (quality === 'miss') {
      return hand === 'left' ? this.drumBuffers.missLeft : this.drumBuffers.missRight;
    }
    const pool = hand === 'left' ? this.drumBuffers.left : this.drumBuffers.right;
    if (pool.length === 0) return null;
    const idx = this.drumRoundRobin[hand] % pool.length;
    this.drumRoundRobin[hand] = idx + 1;
    return pool[idx] ?? null;
  }

  private playNorseDrum(
    ctx: AudioContext,
    hand: 'left' | 'right',
    quality: 'perfect' | 'good' | 'miss',
    isBot: boolean,
  ): void {
    const sample = this.pickDrumSample(hand, quality);
    if (sample) {
      this.playAcousticDrumSample(ctx, sample, hand, quality, isBot);
      return;
    }
    this.playNorseDrumSynth(ctx, hand, quality, isBot);
  }

  private playAcousticDrumSample(
    ctx: AudioContext,
    buffer: AudioBuffer,
    hand: 'left' | 'right',
    quality: 'perfect' | 'good' | 'miss',
    isBot: boolean,
  ): void {
    const now = ctx.currentTime;
    const isLeft = hand === 'left';
    const isPerfect = quality === 'perfect';
    const isMiss = quality === 'miss';
    const botScale = isBot ? 0.22 : 1;

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    // Subtle organic playback-rate variation + distinct warm low Left vs crisp Right tuning
    const humanize = this.nextHumanizeRate();
    const baseRate = isLeft ? 0.96 : 1.05;
    src.playbackRate.setValueAtTime(baseRate * (isMiss ? 0.94 : humanize), now);

    // Shape acoustic tone in Web Audio to preserve natural drum skin & wood body
    const toneFilter = ctx.createBiquadFilter();
    if (isMiss) {
      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(isLeft ? 820 : 1250, now);
      toneFilter.Q.setValueAtTime(0.7, now);
    } else if (isBot) {
      toneFilter.type = 'lowpass';
      toneFilter.frequency.setValueAtTime(1650, now);
      toneFilter.Q.setValueAtTime(0.6, now);
    } else if (isPerfect) {
      toneFilter.type = 'highshelf';
      toneFilter.frequency.setValueAtTime(isLeft ? 1400 : 2100, now);
      toneFilter.gain.setValueAtTime(2.6, now);
    } else {
      toneFilter.type = 'highshelf';
      toneFilter.frequency.setValueAtTime(1800, now);
      toneFilter.gain.setValueAtTime(-1.2, now);
    }

    const gain = ctx.createGain();
    const baseVol = isMiss ? 0.4 : isPerfect ? 0.78 : 0.62;
    const vol = baseVol * botScale;
    gain.gain.setValueAtTime(vol, now);

    // Optional warm chest-thump low-shelf boost on Left perfect war-drum hits
    if (isLeft && isPerfect && !isBot) {
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.setValueAtTime(135, now);
      lowShelf.gain.setValueAtTime(2.4, now);
      src.connect(lowShelf);
      lowShelf.connect(toneFilter);
    } else {
      src.connect(toneFilter);
    }

    toneFilter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  private playNorseDrumSynth(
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
