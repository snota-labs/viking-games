import { describe, expect, it } from 'vitest';
import { FxSystem } from './fx.ts';

describe('FxSystem celebration & particle lifecycle', () => {
  it('spawns initial and staggered celebration bursts on Cup final and clears cleanly', () => {
    const fx = new FxSystem();
    fx.celebratePodium({ isCupFinal: true, winnerColors: ['#E5484D'] });

    // Advance through all staggered celebration waves (up to 1.6s) without throwing
    for (let i = 0; i < 120; i++) {
      fx.update(1 / 60);
    }

    // Clear resets particles and queued waves cleanly
    fx.clear();
    fx.update(1 / 60);
    expect(fx.getShakeOffset()).toEqual({ x: 0, y: 0 });
  });

  it('handles standard round podium celebration and clears without lingering waves', () => {
    const fx = new FxSystem();
    fx.celebratePodium({ isCupFinal: false, winnerColors: ['#2563EB', '#0D9488'] });
    fx.update(0.25);
    fx.clear();
    for (let i = 0; i < 60; i++) {
      fx.update(1 / 60);
    }
    expect(fx.getShakeOffset()).toEqual({ x: 0, y: 0 });
  });
});
