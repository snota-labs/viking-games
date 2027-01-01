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
      const r1 = measureRim(stage.getMetrics());
      expect(r1.left).toBeCloseTo(12, 1);
      expect(r1.right).toBeCloseTo(12, 1);
      expect(r1.top).toBeGreaterThanOrEqual(61.5);
      expect(r1.bottom).toBeGreaterThanOrEqual(113.5);

      // 2P portrait without safe areas (browser)
      stage.configureLayout('drag-free', 2);
      const r2 = measureRim(stage.getMetrics());
      expect(r2.left).toBeCloseTo(12, 1);
      expect(r2.right).toBeCloseTo(12, 1);
      expect(r2.top).toBeGreaterThanOrEqual(148.5);
      expect(r2.bottom).toBeGreaterThanOrEqual(98.5);

      // 2P portrait with iPhone 16 Pro Max iOS safe areas (top 59px, bottom 34px)
      safeTop = 59;
      safeBottom = 34;
      stage.resize();
      const r2Safe = measureRim(stage.getMetrics());
      expect(r2Safe.top).toBeGreaterThanOrEqual(149 + 59 - 0.5);
      expect(r2Safe.bottom).toBeGreaterThanOrEqual(99 + 34 - 0.5);
      expect(r2Safe.left).toBeLessThanOrEqual(16);
      expect(r2Safe.right).toBeLessThanOrEqual(16);

      // 4P portrait reserves the same balanced top/bottom zones for 4 corner circular joysticks
      safeTop = 0;
      safeBottom = 0;
      stage.configureLayout('drag-free', 4);
      const r4Portrait = measureRim(stage.getMetrics());
      expect(r4Portrait.top).toBeGreaterThanOrEqual(148.5);
      expect(r4Portrait.bottom).toBeGreaterThanOrEqual(98.5);
      expect(r4Portrait.left).toBeCloseTo(12, 1);
      expect(r4Portrait.right).toBeCloseTo(12, 1);

      // one-button portrait exposes accurate visibleArena bounds between top & bottom control zones
      stage.configureLayout('one-button', 2);
      const m2 = stage.getMetrics();
      expect(m2.visibleArena.top).toBeLessThan(0);
      expect(m2.visibleArena.bottom).toBeGreaterThan(620);
      expect(m2.visibleArena.bottom - m2.visibleArena.top).toBeGreaterThan(1400);
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });
});
