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
      const record: RecordedBufferPlay = { buffer: null, playbackRate: 1, startedAt: null };
      bufferPlays.push(record);
      const rateParam = makeParam(1);
      return {
        get buffer() {
          return record.buffer;
        },
        set buffer(b: AudioBuffer | null) {
          record.buffer = b;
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
        start(when = 0) {
          record.startedAt = when;
        },
        stop() {
          return undefined;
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
        },
        connect() {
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
});
