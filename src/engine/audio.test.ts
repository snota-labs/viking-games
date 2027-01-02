import { describe, expect, it } from 'vitest';
import { NorseAudioEngine } from './audio.ts';

interface FakeAudioParam {
  value: number;
  setValueAtTime(value: number, time: number): void;
  linearRampToValueAtTime(value: number, time: number): void;
  exponentialRampToValueAtTime(value: number, time: number): void;
}

interface RecordedBufferPlay {
  buffer: AudioBuffer | null;
  playbackRate: number;
  startedAt: number | null;
  loop: boolean;
  stopped: boolean;
  disconnected: boolean;
}

interface RecordedFilter {
  type: BiquadFilterType;
  frequency: number;
  gain: number;
}

interface RecordedGain {
  value: number;
}

function makeParam(initial = 0): FakeAudioParam {
  const param: FakeAudioParam = {
    value: initial,
    setValueAtTime(v: number) {
      param.value = v;
    },
    linearRampToValueAtTime(v: number) {
      param.value = v;
    },
    exponentialRampToValueAtTime(v: number) {
      param.value = v;
    },
  };
  return param;
}

function createMockAudioContext() {
  const bufferPlays: RecordedBufferPlay[] = [];
  const filters: RecordedFilter[] = [];
  const gains: RecordedGain[] = [];
  let oscillatorCount = 0;

  const destination = {} as AudioDestinationNode;

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 1.0,
    sampleRate: 44100,
    destination,
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
    createBuffer(_channels: number, length: number, _sr: number) {
      const data = new Float32Array(length);
      return {
        getChannelData: () => data,
      } as unknown as AudioBuffer;
    },
    createBufferSource() {
      const record: RecordedBufferPlay = {
        buffer: null,
        playbackRate: 1,
        startedAt: null,
        loop: false,
        stopped: false,
        disconnected: false,
      };
      bufferPlays.push(record);
      const rateParam = makeParam(1);
      return {
        get buffer() {
          return record.buffer;
        },
        set buffer(b: AudioBuffer | null) {
          record.buffer = b;
        },
        get loop() {
          return record.loop;
        },
        set loop(v: boolean) {
          record.loop = v;
        },
        playbackRate: {
          ...rateParam,
          setValueAtTime(v: number) {
            record.playbackRate = v;
            rateParam.value = v;
          },
        },
        connect() {
          return undefined;
        },
        disconnect() {
          record.disconnected = true;
        },
        start(when = 0) {
          record.startedAt = when;
        },
        stop() {
          record.stopped = true;
        },
      };
    },
    createOscillator() {
      oscillatorCount += 1;
      return {
        type: 'sine' as OscillatorType,
        frequency: makeParam(440),
        connect() {
          return undefined;
        },
        disconnect() {
          return undefined;
        },
        start() {
          return undefined;
        },
        stop() {
          return undefined;
        },
      };
    },
    createBiquadFilter() {
      const rec: RecordedFilter = { type: 'lowpass', frequency: 350, gain: 0 };
      filters.push(rec);
      const freq = makeParam(350);
      const gain = makeParam(0);
      const q = makeParam(1);
      return {
        get type() {
          return rec.type;
        },
        set type(t: BiquadFilterType) {
          rec.type = t;
        },
        frequency: {
          ...freq,
          setValueAtTime(v: number) {
            rec.frequency = v;
            freq.value = v;
          },
        },
        gain: {
          ...gain,
          setValueAtTime(v: number) {
            rec.gain = v;
            gain.value = v;
          },
        },
        Q: q,
        connect() {
          return undefined;
        },
        disconnect() {
          return undefined;
        },
      };
    },
    createGain() {
      const rec: RecordedGain = { value: 1 };
      gains.push(rec);
      const gainParam = makeParam(1);
      return {
        gain: {
          ...gainParam,
          setValueAtTime(v: number) {
            rec.value = v;
            gainParam.value = v;
          },
          linearRampToValueAtTime(v: number) {
            rec.value = v;
            gainParam.value = v;
          },
        },
        connect() {
          return undefined;
        },
        disconnect() {
          return undefined;
        },
      };
    },
  } as unknown as AudioContext;

  return {
    ctx,
    bufferPlays,
    filters,
    gains,
    getOscillatorCount: () => oscillatorCount,
  };
}

describe('NorseAudioEngine acoustic drums + synth fallback', () => {
  it('plays round-robin CC0 acoustic drum samples shaped in Web Audio when loaded', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    const left1 = { duration: 0.65 } as AudioBuffer;
    const left2 = { duration: 0.65 } as AudioBuffer;
    const right1 = { duration: 0.5 } as AudioBuffer;
    const right2 = { duration: 0.5 } as AudioBuffer;
    const missLeft = { duration: 0.34 } as AudioBuffer;
    const missRight = { duration: 0.3 } as AudioBuffer;

    engine.setDrumBuffersForTest(
      { left: [left1, left2], right: [right1, right2], missLeft, missRight },
      mock.ctx,
    );
    expect(engine.hasAcousticDrumSamples()).toBe(true);

    // Consecutive left hits alternate round-robin buffers with zero synth oscillators
    engine.playEvent({ type: 'drum', hand: 'left', quality: 'perfect', isBot: false });
    engine.playEvent({ type: 'drum', hand: 'left', quality: 'good', isBot: false });
    engine.playEvent({ type: 'drum', hand: 'right', quality: 'perfect', isBot: false });
    engine.playEvent({ type: 'drum', hand: 'left', quality: 'miss', isBot: false });
    engine.playEvent({ type: 'drum', hand: 'right', quality: 'perfect', isBot: true });

    expect(mock.getOscillatorCount()).toBe(0);
    expect(mock.bufferPlays).toHaveLength(5);
    expect(mock.bufferPlays[0]?.buffer).toBe(left1);
    expect(mock.bufferPlays[1]?.buffer).toBe(left2);
    expect(mock.bufferPlays[2]?.buffer).toBe(right1);
    expect(mock.bufferPlays[3]?.buffer).toBe(missLeft);
    expect(mock.bufferPlays[4]?.buffer).toBe(right2);

    // Left plays pitched warmly lower than Right, and bot hits are attenuated below humans
    expect(mock.bufferPlays[0]!.playbackRate).toBeLessThan(mock.bufferPlays[2]!.playbackRate);
    expect(mock.gains[0]!.value).toBeGreaterThan(mock.gains[1]!.value);
    expect(mock.gains[4]!.value).toBeLessThan(mock.gains[2]!.value * 0.35);
    // Perfect left hit shapes with lowshelf + highshelf filters
    expect(mock.filters.some((f) => f.type === 'lowshelf')).toBe(true);
    expect(mock.filters.some((f) => f.type === 'highshelf')).toBe(true);
    expect(mock.filters.some((f) => f.type === 'lowpass')).toBe(true);
  });

  it('falls back cleanly to procedural Norse drum synthesis when samples are not yet loaded', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    engine.setDrumBuffersForTest({ left: [], right: [], missLeft: null, missRight: null }, mock.ctx);

    expect(engine.hasAcousticDrumSamples()).toBe(false);
    engine.playEvent({ type: 'drum', hand: 'left', quality: 'perfect', isBot: false });
    engine.playEvent({ type: 'drum', hand: 'right', quality: 'miss', isBot: false });

    expect(mock.getOscillatorCount()).toBeGreaterThanOrEqual(4);
  });

  it('plays CC0 acoustic SFX samples (splash, whoosh, crash, bonk, glockenspiel chime) with round-robin & filtered Nordic horn', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    const splash1 = { duration: 0.52 } as AudioBuffer;
    const splash2 = { duration: 0.48 } as AudioBuffer;
    const whoosh1 = { duration: 0.28 } as AudioBuffer;
    const whoosh2 = { duration: 0.26 } as AudioBuffer;
    const crash1 = { duration: 0.24 } as AudioBuffer;
    const crash2 = { duration: 0.28 } as AudioBuffer;
    const bonk1 = { duration: 0.2 } as AudioBuffer;
    const chime = { duration: 0.62 } as AudioBuffer;

    engine.setSfxBuffersForTest(
      {
        splash: [splash1, splash2],
        whoosh: [whoosh1, whoosh2],
        crash: [crash1, crash2],
        bonk: bonk1,
        chime,
      },
      mock.ctx,
    );
    expect(engine.hasAcousticSfxSamples()).toBe(true);

    engine.playEvent({ type: 'whoosh', pitch: 1.1 });
    engine.playEvent({ type: 'whoosh', pitch: 1.3 });
    engine.playEvent({ type: 'hit', x: 500, y: 300, intensity: 1.1 });
    engine.playEvent({ type: 'hit', x: 500, y: 300, intensity: 0.9 });
    engine.playEvent({ type: 'bonk', x: 500, y: 300, intensity: 0.9 });
    engine.playEvent({ type: 'splash', x: 500, y: 300 });
    engine.playEvent({ type: 'splash', x: 500, y: 300 });
    engine.playEvent({ type: 'rune-note', noteIndex: 0, phase: 'watch' });

    const playedBuffers = mock.bufferPlays.map((p) => p.buffer);
    expect(playedBuffers).toContain(whoosh1);
    expect(playedBuffers).toContain(whoosh2);
    expect(playedBuffers).toContain(crash1);
    expect(playedBuffers).toContain(crash2);
    expect(playedBuffers).toContain(bonk1);
    expect(playedBuffers).toContain(splash1);
    expect(playedBuffers).toContain(splash2);
    expect(playedBuffers).toContain(chime);

    // Nordic horn routes through a resonant lowpass filter (never raw harsh sawtooth)
    const filtersBeforeHorn = mock.filters.length;
    engine.playEvent({ type: 'horn', kind: 'finish' });
    const hornFilters = mock.filters.slice(filtersBeforeHorn);
    expect(hornFilters.some((f) => f.type === 'lowpass')).toBe(true);
  });

  it('falls back cleanly to procedural synthesis for gameplay SFX before samples load', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    engine.setSfxBuffersForTest(
      { splash: [], whoosh: [], crash: [], bonk: null, chime: null },
      mock.ctx,
    );
    expect(engine.hasAcousticSfxSamples()).toBe(false);

    engine.playEvent({ type: 'whoosh', pitch: 1.0 });
    engine.playEvent({ type: 'hit', x: 500, y: 300, intensity: 1.0 });
    engine.playEvent({ type: 'splash', x: 500, y: 300 });
    engine.playEvent({ type: 'score', seatIndex: 0, delta: 1, x: 500, y: 300 });

    expect(mock.getOscillatorCount()).toBeGreaterThanOrEqual(4);
    expect(mock.bufferPlays.length).toBeGreaterThanOrEqual(3);
  });

  it('uses per-game organic score voices (zero repetitive bell spam), silences sparkle/bot noise, and plays heavy plunge splashes', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    const chime = { duration: 0.62 } as AudioBuffer;
    const splash1 = { duration: 0.52 } as AudioBuffer;
    const bonk1 = { duration: 0.2 } as AudioBuffer;
    engine.setSfxBuffersForTest({ chime, splash: [splash1], bonk: bonk1 }, mock.ctx);

    const humanOnly = new Set([0]);

    // silentAudio skips score audio completely
    engine.setActiveGame('shield-bash');
    engine.playEvent(
      { type: 'score', seatIndex: 0, delta: 1, x: 500, y: 300, silentAudio: true },
      humanOnly,
    );
    expect(mock.bufferPlays).toHaveLength(0);
    expect(mock.getOscillatorCount()).toBe(0);

    // Sparkles are purely visual FX and never trigger glockenspiel bells
    engine.playEvent({ type: 'sparkle', x: 500, y: 300 }, humanOnly);
    expect(mock.bufferPlays).toHaveLength(0);
    expect(mock.getOscillatorCount()).toBe(0);

    // Heavy Shield Bash plunge splash layers low-pitched splash + resonant sub-thump + foam wash
    engine.playEvent({ type: 'splash', x: 500, y: 300, intensity: 1.5 }, humanOnly);
    expect(mock.bufferPlays.some((p) => p.buffer === splash1 && p.playbackRate < 0.8)).toBe(true);
    expect(mock.getOscillatorCount()).toBeGreaterThanOrEqual(2);
    expect(mock.filters.some((f) => f.type === 'lowshelf')).toBe(true);

    // Longboat Drums bot splashes stay completely silent so random bot misses never distract humans
    const playsBeforeBotSplash = mock.bufferPlays.length;
    engine.setActiveGame('longboat-drums');
    engine.playEvent({ type: 'splash', x: 300, y: 200, seatIndex: 2 }, humanOnly);
    expect(mock.bufferPlays.length).toBe(playsBeforeBotSplash);

    // Sea Serpent human score plays organic aquatic bloop (oscillators, zero chime bell!) and skips bots
    const oscBeforeBotScore = mock.getOscillatorCount();
    engine.setActiveGame('sea-serpent');
    engine.playEvent({ type: 'score', seatIndex: 2, delta: 1, streak: 1 }, humanOnly);
    expect(mock.getOscillatorCount()).toBe(oscBeforeBotScore);

    engine.playEvent({ type: 'score', seatIndex: 0, delta: 1, streak: 1 }, humanOnly);
    expect(mock.getOscillatorCount()).toBeGreaterThan(oscBeforeBotScore);
    expect(mock.bufferPlays.some((p) => p.buffer === chime)).toBe(false);

    // Countdown uses crisp woodblock click (bonk sample) instead of glockenspiel bell
    const playsBeforeTick = mock.bufferPlays.length;
    engine.playEvent({ type: 'countdown', secondsLeft: 3 }, humanOnly);
    expect(mock.bufferPlays.length).toBe(playsBeforeTick + 1);
    expect(mock.bufferPlays[playsBeforeTick]?.buffer).toBe(bonk1);
  });

  it('starts, switches, pauses, mutes, and cleans up procedural Nordic ambient soundbeds', async () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    engine.setSfxBuffersForTest({}, mock.ctx);

    expect(engine.getActiveAmbientScene()).toBe('none');

    // Start fjord wave hush: looping noise buffer + LFO + soft lowpass gain <= 0.05
    engine.setAmbientScene('fjord');
    expect(engine.getActiveAmbientScene()).toBe('fjord');
    expect(mock.bufferPlays).toHaveLength(1);
    expect(mock.bufferPlays[0]?.loop).toBe(true);
    expect(mock.getOscillatorCount()).toBe(1);
    expect(mock.filters.some((f) => f.type === 'lowpass' && f.frequency <= 450)).toBe(true);
    expect(mock.gains.some((g) => g.value > 0 && g.value <= 0.05)).toBe(true);

    // Loop seam must be continuous without duplicating the head slice at the tail
    const noiseBuf = mock.bufferPlays[0]?.buffer;
    expect(noiseBuf).not.toBeNull();
    const samples = noiseBuf!.getChannelData(0);
    expect(Math.abs(samples[samples.length - 1]! - samples[0]!)).toBeLessThan(0.18);
    const fadeLen = Math.min(Math.floor(samples.length * 0.08), Math.floor(44100 * 0.16));
    expect(samples[samples.length - fadeLen]).not.toBe(samples[0]);

    // Switching to alpine breeze stops & disconnects prior fjord source cleanly
    engine.setAmbientScene('alpine');
    expect(engine.getActiveAmbientScene()).toBe('alpine');
    expect(mock.bufferPlays[0]?.stopped).toBe(true);
    expect(mock.bufferPlays[0]?.disconnected).toBe(true);
    expect(mock.bufferPlays).toHaveLength(2);
    expect(mock.filters.some((f) => f.type === 'bandpass')).toBe(true);

    // Pausing stops ambient cleanly; unpausing restores alpine automatically
    engine.setPaused(true);
    expect(engine.getActiveAmbientScene()).toBe('none');
    expect(mock.bufferPlays[1]?.stopped).toBe(true);

    engine.setPaused(false);
    await Promise.resolve();
    expect(engine.getActiveAmbientScene()).toBe('alpine');

    // Muting stops ambient; clearing to 'none' keeps it off even after unmuting
    engine.setMuted(true);
    expect(engine.getActiveAmbientScene()).toBe('none');
    engine.setAmbientScene('none');
    engine.setMuted(false);
    await Promise.resolve();
    expect(engine.getActiveAmbientScene()).toBe('none');
  });

  it('plays distinct pitched pentatonic rune-note chimes, staggered C-major clear chord, and respects silentAudio on sparkle', () => {
    const engine = new NorseAudioEngine();
    const mock = createMockAudioContext();
    const chime = { duration: 0.62 } as AudioBuffer;
    engine.setSfxBuffersForTest({ chime }, mock.ctx);

    engine.playEvent({ type: 'rune-note', noteIndex: 0, phase: 'watch' });
    engine.playEvent({ type: 'rune-note', noteIndex: 3, phase: 'echo', seatIndex: 0, isBot: false });
    engine.playEvent({ type: 'rune-note', noteIndex: 2, phase: 'echo', seatIndex: 1, isBot: true });
    engine.playEvent({ type: 'sparkle', x: 500, y: 300, silentAudio: true });

    expect(mock.bufferPlays).toHaveLength(2);
    expect(mock.bufferPlays[0]!.playbackRate).toBeLessThan(mock.bufferPlays[1]!.playbackRate);

    // Final completed note emits a 4-note C-major pentatonic clear arpeggio after the note
    engine.playEvent({
      type: 'rune-note',
      noteIndex: 1,
      phase: 'echo',
      seatIndex: 0,
      isBot: false,
      clearChord: true,
    });
    expect(mock.bufferPlays).toHaveLength(7);
  });
});
