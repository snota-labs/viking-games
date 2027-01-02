import { describe, expect, it } from 'vitest';
import { CanvasStage } from './stage.ts';

function createMockCanvas(width: number, height: number): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    clientWidth: width,
    clientHeight: height,
    dataset: {},
    getContext() {
      return {
        setTransform() {},
        save() {},
        restore() {},
        translate() {},
        rotate() {},
        scale() {},
      };
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width, height };
    },
  } as unknown as HTMLCanvasElement;
}

describe('CanvasStage vertical centering and portrait layout', () => {
  it('centers drag-halves vertically with equal top and bottom viewport margins in portrait', () => {
    const g = globalThis as unknown as { window?: unknown; document?: unknown };
    const prevWin = g.window;
    const prevDoc = g.document;
    g.window = {
      innerWidth: 440,
      innerHeight: 894,
      devicePixelRatio: 2,
      getComputedStyle: () => ({
        paddingTop: '0px',
        paddingRight: '0px',
        paddingBottom: '0px',
        paddingLeft: '0px',
      }),
    };
    g.document = undefined;

    try {
      const stage = new CanvasStage(createMockCanvas(440, 894));
      stage.configureLayout('drag-halves', 2);
      const m = stage.getMetrics();
      expect(m.layout).toBe('portrait');
      expect(m.rotatedArena).toBe(true);

      const topMargin = m.arenaRect.y;
      const bottomMargin = m.cssHeight - (m.arenaRect.y + m.arenaRect.height);
      expect(Math.abs(topMargin - bottomMargin)).toBeLessThan(1);
      expect(topMargin).toBeGreaterThanOrEqual(62);
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('balances Sea Serpent 1P and 2P portrait boards tightly between HUD and joystick zones with controller-matched side margins', () => {
    const g = globalThis as unknown as { window?: unknown; document?: unknown };
    const prevWin = g.window;
    const prevDoc = g.document;
    let safeTop = 0;
    let safeBottom = 0;
    g.window = {
      innerWidth: 440,
      innerHeight: 956,
      devicePixelRatio: 2,
      getComputedStyle: () => ({
        paddingTop: `${safeTop}px`,
        paddingRight: '0px',
        paddingBottom: `${safeBottom}px`,
        paddingLeft: '0px',
      }),
    };
    g.document = {
      body: { appendChild() {} },
      createElement: () => ({ setAttribute() {}, style: { cssText: '' } }),
    };

    try {
      const stage = new CanvasStage(createMockCanvas(440, 956));

      // Visible wooden rim of Sea Serpent in rotated portrait: width 612, height 916 inside 620x1000
      const measureRim = (m: ReturnType<CanvasStage['getMetrics']>) => {
        const padX = ((620 - 612) / 2) * m.arenaRect.scale;
        const padY = ((1000 - 916) / 2) * m.arenaRect.scale;
        return {
          left: m.arenaRect.x + padX,
          right: m.cssWidth - (m.arenaRect.x + m.arenaRect.width - padX),
          top: m.arenaRect.y + padY,
          bottom: m.cssHeight - (m.arenaRect.y + m.arenaRect.height - padY),
        };
      };

      stage.configureLayout('drag-free', 1);
      const m1 = stage.getMetrics();
      const r1 = measureRim(m1);
      expect(r1.left).toBeCloseTo(12, 1);
      expect(r1.right).toBeCloseTo(12, 1);
      expect(m1.contentRect.x).toBeCloseTo(r1.left, 1);
      expect(m1.contentRect.y).toBeCloseTo(r1.top, 1);
      expect(r1.top).toBeGreaterThanOrEqual(61.5);
      expect(r1.bottom).toBeGreaterThanOrEqual(117.5);

      // 2P portrait without safe areas (browser)
      stage.configureLayout('drag-free', 2);
      const r2 = measureRim(stage.getMetrics());
      expect(r2.left).toBeCloseTo(12, 1);
      expect(r2.right).toBeCloseTo(12, 1);
      expect(r2.top).toBeGreaterThanOrEqual(149.5);
      expect(r2.bottom).toBeGreaterThanOrEqual(99.5);

      // 2P portrait with iPhone 16 Pro Max iOS safe areas (top 59px, bottom 34px)
      safeTop = 59;
      safeBottom = 34;
      stage.resize();
      const r2Safe = measureRim(stage.getMetrics());
      expect(r2Safe.top).toBeGreaterThanOrEqual(150 + 59 - 0.5);
      expect(r2Safe.bottom).toBeGreaterThanOrEqual(100 + Math.round(34 * 0.5) - 0.5);
      expect(r2Safe.left).toBeCloseTo(12, 1);
      expect(r2Safe.right).toBeCloseTo(12, 1);

      // 4P portrait with native iPhone 16 Pro Max safe areas STILL matches 1P full width!
      stage.configureLayout('drag-free', 4);
      const r4Safe = measureRim(stage.getMetrics());
      expect(r4Safe.top).toBeGreaterThanOrEqual(138 + 59 - 0.5);
      expect(r4Safe.bottom).toBeGreaterThanOrEqual(96 + Math.round(34 * 0.45) - 0.5);
      expect(r4Safe.left).toBeCloseTo(r1.left, 1);
      expect(r4Safe.right).toBeCloseTo(r1.right, 1);

      // 4P portrait without safe areas
      safeTop = 0;
      safeBottom = 0;
      stage.resize();
      const r4Portrait = measureRim(stage.getMetrics());
      expect(r4Portrait.top).toBeGreaterThanOrEqual(137.5);
      expect(r4Portrait.bottom).toBeGreaterThanOrEqual(95.5);
      expect(r4Portrait.left).toBeCloseTo(12, 1);
      expect(r4Portrait.right).toBeCloseTo(12, 1);

      // 4P portrait on iPhone 14/15/16 (390x844) with safe areas (47/34) also matches 1P full width!
      const stage390 = new CanvasStage(createMockCanvas(390, 844));
      safeTop = 47;
      safeBottom = 34;
      stage390.configureLayout('drag-free', 1);
      const m390_1 = stage390.getMetrics();
      stage390.configureLayout('drag-free', 4);
      const m390_4 = stage390.getMetrics();
      expect(m390_4.contentRect.width).toBeCloseTo(m390_1.contentRect.width, 1);
      expect(m390_4.contentRect.x).toBeCloseTo(12, 1);

      safeTop = 0;
      safeBottom = 0;

      // one-button portrait exposes accurate visibleArena bounds between top & bottom control zones
      stage.configureLayout('one-button', 2);
      const m2 = stage.getMetrics();
      expect(m2.visibleArena.top).toBeLessThan(0);
      expect(m2.visibleArena.bottom).toBeGreaterThan(620);
      expect(m2.visibleArena.bottom - m2.visibleArena.top).toBeGreaterThan(1400);

      // Sled Dash zooms tightly to 660x560 canonical width on portrait phones (390x844)
      stage390.configureLayout('one-button', 1, 'sled-dash');
      const mSled1 = stage390.getMetrics();
      expect(mSled1.visibleArena.left).toBeCloseTo(170, 0);
      expect(mSled1.visibleArena.right).toBeCloseTo(830, 0);
      stage390.configureLayout('one-button', 2, 'sled-dash');
      const mSled2 = stage390.getMetrics();
      expect(mSled2.visibleArena.left).toBeCloseTo(170, 0);
      expect(mSled2.visibleArena.right).toBeCloseTo(830, 0);

      // Rune Run (swipe-lanes) fits portrait phones upright with tight 540px road zoom
      stage390.configureLayout('swipe-lanes', 1, 'rune-run');
      const mRune = stage390.getMetrics();
      expect(mRune.rotatedArena).toBe(false);
      expect(mRune.visibleArena.left).toBeCloseTo(230, 0);
      expect(mRune.visibleArena.right).toBeCloseTo(770, 0);

      // Puffin Pop (tap-targets): upright 3x3 solo zoom for 1 seat, -90° split duel for 2 seats
      stage390.configureLayout('tap-targets', 1, 'puffin-pop', 1);
      const mPuffin1 = stage390.getMetrics();
      expect(mPuffin1.rotatedArena).toBe(false);
      expect(mPuffin1.visibleArena.left).toBeCloseTo(210, 0);
      expect(mPuffin1.visibleArena.right).toBeCloseTo(790, 0);

      stage390.configureLayout('tap-targets', 2, 'puffin-pop', 2);
      const mPuffin2 = stage390.getMetrics();
      expect(mPuffin2.rotatedArena).toBe(true);
      expect(mPuffin2.contentRect.y).toBeGreaterThanOrEqual(62);
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });
});
