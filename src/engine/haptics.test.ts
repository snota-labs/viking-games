import { describe, expect, it } from 'vitest';
import { NorseHapticsEngine, type HapticsDriver } from './haptics.ts';

interface HapticCall {
  readonly kind: 'impact' | 'notification' | 'selectionStart' | 'selectionChanged';
  readonly arg?: string;
}

function createHarness(native = true) {
  const calls: HapticCall[] = [];
  let now = 1_000;
  let shouldReject = false;

  const driver: HapticsDriver = {
    async impact(style) {
      calls.push({ kind: 'impact', arg: style });
      if (shouldReject) throw new Error('Taptic unavailable');
    },
    async notification(type) {
      calls.push({ kind: 'notification', arg: type });
      if (shouldReject) throw new Error('Taptic unavailable');
    },
    async selectionStart() {
      calls.push({ kind: 'selectionStart' });
      if (shouldReject) throw new Error('Taptic unavailable');
    },
    async selectionChanged() {
      calls.push({ kind: 'selectionChanged' });
      if (shouldReject) throw new Error('Taptic unavailable');
    },
  };

  const engine = new NorseHapticsEngine({
    isNative: () => native,
    driver,
    nowMs: () => now,
  });

  return {
    engine,
    calls,
    advance(ms: number) {
      now += ms;
    },
    setReject(next: boolean) {
      shouldReject = next;
    },
  };
}

describe('NorseHapticsEngine', () => {
  it('is a strict no-op on non-native Web platforms', () => {
    const h = createHarness(false);
    h.engine.playUiTap();
    h.engine.playLaneShift();
    h.engine.playPodiumCelebration(true);
    h.engine.handleEvents(
      [
        { type: 'hit', x: 500, y: 300, intensity: 1.2, seatIndex: 0 },
        { type: 'frenzy_start' },
      ],
      new Set([0]),
    );
    expect(h.calls).toHaveLength(0);
  });

  it('lazily initializes iOS UISelectionFeedbackGenerator via selectionStart once before selectionChanged', async () => {
    const h = createHarness(true);
    h.engine.playUiTap();
    await Promise.resolve();
    h.advance(100);
    h.engine.playLaneShift();
    await Promise.resolve();

    expect(h.calls).toEqual([
      { kind: 'selectionStart' },
      { kind: 'selectionChanged' },
      { kind: 'selectionChanged' },
    ]);
  });

  it('filters out AI-bot and silentHaptics events while firing human-involved events', () => {
    const h = createHarness(true);
    const humans = new Set([0]);

    // Bot-only hit, bonk, splash, oops, drum, score, and silentHaptics must stay silent
    h.engine.handleEvents(
      [
        { type: 'hit', x: 400, y: 300, intensity: 1.2, seatIndex: 1 },
        { type: 'hit', x: 400, y: 300, intensity: 1.2, involvedSeats: [1, 2] },
        { type: 'bonk', x: 400, y: 300, seatIndex: 2 },
        { type: 'splash', x: 400, y: 300, seatIndex: 3 },
        { type: 'splash', x: 400, y: 300, seatIndex: 0, silentHaptics: true },
        { type: 'oops', x: 400, y: 300, seatIndex: 1 },
        { type: 'drum', hand: 'left', quality: 'perfect', isBot: true },
        { type: 'drum', hand: 'left', quality: 'miss', isBot: false },
        { type: 'score', seatIndex: 2, delta: 3, streak: 4 },
        { type: 'score', seatIndex: 0, delta: 1, silentAudio: true },
      ],
      humans,
    );
    expect(h.calls).toHaveLength(0);

    // Human involved in pairwise collision or knockoff splash fires cleanly
    h.engine.handleEvents(
      [{ type: 'hit', x: 500, y: 300, intensity: 1.25, involvedSeats: [2, 0] }],
      humans,
    );
    h.advance(100);
    h.engine.handleEvents(
      [{ type: 'splash', x: 500, y: 300, involvedSeats: [2, 0] }],
      humans,
    );
    h.advance(100);
    h.engine.handleEvents(
      [{ type: 'drum', hand: 'left', quality: 'perfect', isBot: false }],
      humans,
    );
    h.advance(100);
    h.engine.handleEvents(
      [{ type: 'drum', hand: 'right', quality: 'good', isBot: false }],
      humans,
    );

    expect(h.calls).toEqual([
      { kind: 'impact', arg: 'heavy' },
      { kind: 'impact', arg: 'medium' },
      { kind: 'impact', arg: 'medium' },
      { kind: 'impact', arg: 'light' },
    ]);
  });

  it('prioritizes oops over same-tick bonk and big score over same-tick hit', () => {
    const h = createHarness(true);
    const humans = new Set([0]);

    // Feast Grab / Rune Run emit bonk right before oops on the same tick -> oops wins
    h.engine.handleEvents(
      [
        { type: 'bonk', x: 500, y: 300, intensity: 0.9, seatIndex: 0 },
        { type: 'oops', x: 500, y: 270, seatIndex: 0 },
      ],
      humans,
    );
    h.advance(160);

    // Axe Toss emits hit right before bullseye/streak score -> big score (success) wins
    h.engine.handleEvents(
      [
        { type: 'hit', x: 500, y: 250, intensity: 1.15, seatIndex: 0 },
        { type: 'score', seatIndex: 0, delta: 3, streak: 3 },
      ],
      humans,
    );
    h.advance(160);

    // Normal 1-point hit + small score -> tactile hit impact wins
    h.engine.handleEvents(
      [
        { type: 'hit', x: 500, y: 365, intensity: 0.85, seatIndex: 0 },
        { type: 'score', seatIndex: 0, delta: 1, streak: 1 },
      ],
      humans,
    );
    h.advance(160);

    // Frenzy start & goal horn outrank collisions
    h.engine.handleEvents(
      [
        { type: 'hit', x: 500, y: 300, intensity: 1.0, seatIndex: 0 },
        { type: 'frenzy_start' },
      ],
      humans,
    );
    h.advance(220);
    h.engine.handleEvents(
      [
        { type: 'bonk', x: 500, y: 300 },
        { type: 'horn', kind: 'goal' },
      ],
      humans,
    );

    expect(h.calls).toEqual([
      { kind: 'notification', arg: 'error' },
      { kind: 'notification', arg: 'success' },
      { kind: 'impact', arg: 'medium' },
      { kind: 'notification', arg: 'warning' },
      { kind: 'notification', arg: 'success' },
    ]);
  });

  it('throttles bursts, suppresses gameplay haptics while paused, and swallows driver errors', async () => {
    const h = createHarness(true);
    const humans = new Set([0]);

    // Back-to-back calls within global throttle coalesce
    h.engine.handleEvent({ type: 'hit', x: 500, y: 300, intensity: 1.0, seatIndex: 0 }, humans);
    h.engine.handleEvent({ type: 'splash', x: 520, y: 300, seatIndex: 0 }, humans);
    expect(h.calls).toHaveLength(1);

    // While paused, gameplay haptics pause but UI taps still respond
    h.advance(200);
    h.engine.setPaused(true);
    h.engine.handleEvents([{ type: 'hit', x: 500, y: 300, intensity: 1.0, seatIndex: 0 }], humans);
    h.engine.playLaneShift();
    expect(h.calls).toHaveLength(1);

    h.engine.playUiTap();
    await Promise.resolve();
    expect(h.calls.slice(1)).toEqual([
      { kind: 'selectionStart' },
      { kind: 'selectionChanged' },
    ]);

    // Rejected driver calls never throw synchronously or cause unhandled rejections
    h.advance(250);
    h.engine.setPaused(false);
    h.setReject(true);
    expect(() => h.engine.playPodiumCelebration(true)).not.toThrow();
    expect(h.calls[h.calls.length - 1]).toEqual({ kind: 'notification', arg: 'success' });
  });

  it('fires selection haptic on human rune-note echo taps while staying silent on watch phase and bot echoes', async () => {
    const h = createHarness(true);
    const humans = new Set([0]);

    h.engine.handleEvents([{ type: 'rune-note', noteIndex: 0, phase: 'watch' }], humans);
    h.engine.handleEvents(
      [{ type: 'rune-note', noteIndex: 1, phase: 'echo', seatIndex: 1, isBot: true }],
      humans,
    );
    expect(h.calls).toHaveLength(0);

    h.engine.handleEvents(
      [{ type: 'rune-note', noteIndex: 2, phase: 'echo', seatIndex: 0, isBot: false }],
      humans,
    );
    await Promise.resolve();
    expect(h.calls).toEqual([
      { kind: 'selectionStart' },
      { kind: 'selectionChanged' },
    ]);

    h.advance(120);
    h.engine.handleEvents(
      [{ type: 'rune-note', noteIndex: 3, phase: 'echo', seatIndex: 0, isBot: false, clearChord: true }],
      humans,
    );
    expect(h.calls[h.calls.length - 1]).toEqual({ kind: 'notification', arg: 'success' });
  });
});
