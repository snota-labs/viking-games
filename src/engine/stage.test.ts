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

  it('balances Sea Serpent 1P and 2P portrait arenas cleanly between HUD and joystick zones', () => {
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

      stage.configureLayout('drag-free', 1);
      const m1 = stage.getMetrics();
      expect(m1.rotatedArena).toBe(true);
      expect(m1.arenaRect.y).toBeGreaterThanOrEqual(62);
      // Leaves >= 118px below board for P1's 360-degree joystick pad
      expect(m1.cssHeight - (m1.arenaRect.y + m1.arenaRect.height)).toBeGreaterThanOrEqual(118);

      stage.configureLayout('drag-free', 2);
      const m2 = stage.getMetrics();
      expect(m2.rotatedArena).toBe(true);
      // Leaves >= 164px above board (HUD + P2 pad) and >= 114px below board (P1 pad)
      expect(m2.arenaRect.y).toBeGreaterThanOrEqual(164);
      expect(m2.cssHeight - (m2.arenaRect.y + m2.arenaRect.height)).toBeGreaterThanOrEqual(114);
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });
});
