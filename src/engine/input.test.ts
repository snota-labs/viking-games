import { describe, expect, it } from 'vitest';
import { HOCKEY_TOUCH_OFFSET_ARENA_PX, InputManager } from './input.ts';
import type { CanvasStage } from './stage.ts';

function createMockEventTarget() {
  const listeners = new Map<string, Set<(e: unknown) => void>>();
  return {
    addEventListener(type: string, fn: (e: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (e: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type: string, event: unknown) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
    setPointerCapture() {},
    classList: { add() {}, remove() {} },
  };
}

describe('InputManager 60Hz latching & delta consumption', () => {
  it('preserves both justPressed and justReleased on sub-tick fast taps and clears per-step dx/dy', () => {
    const mockCanvas = createMockEventTarget();
    const mockWindow = createMockEventTarget();
    const mockDocument = {
      ...createMockEventTarget(),
      hidden: false,
    };

    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
    };
    const prevWin = g.window;
    const prevDoc = g.document;
    g.window = mockWindow;
    g.document = mockDocument;

    try {
      const mockStage = {
        canvas: mockCanvas,
        getMetrics: () => ({
          cssWidth: 1000,
          cssHeight: 620,
          dpr: 1,
          layout: 'landscape' as const,
          rotatedArena: false,
          arenaRect: { x: 0, y: 0, width: 1000, height: 620, scale: 1 },
        }),
        clientToArena: (cx: number, cy: number) => ({ x: cx, y: cy }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);
      input.configure('one-button', 1, true);

      // Sub-tick fast tap: pointerdown + pointerup before a single 60Hz tick
      mockCanvas.dispatch('pointerdown', {
        pointerId: 7,
        clientX: 250,
        clientY: 300,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerup', {
        pointerId: 7,
        clientX: 250,
        clientY: 300,
        preventDefault() {},
      });

      const step1 = input.consumeStepInputs(4, 1 / 60);
      expect(step1[0]?.justPressed).toBe(true);
      expect(step1[0]?.justReleased).toBe(true);
      expect(step1[0]?.bufferedPress).toBe(true);
      expect(step1[0]?.pressed).toBe(false);

      // Next tick clears latched edges
      const step2 = input.consumeStepInputs(4, 1 / 60);
      expect(step2[0]?.justPressed).toBe(false);
      expect(step2[0]?.justReleased).toBe(false);

      // Drag mode: origin persists while dx/dy reset on consumption
      input.configure('drag-free', 1, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 9,
        clientX: 400,
        clientY: 300,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 9,
        clientX: 435,
        clientY: 320,
        preventDefault() {},
      });

      const dragStep1 = input.consumeStepInputs(1, 1 / 60);
      expect(dragStep1[0]?.originX).toBe(400);
      expect(dragStep1[0]?.originY).toBe(300);
      expect(dragStep1[0]?.x).toBe(435);
      expect(dragStep1[0]?.y).toBe(320);
      expect(dragStep1[0]?.dx).toBe(35);
      expect(dragStep1[0]?.dy).toBe(20);

      const dragStep2 = input.consumeStepInputs(1, 1 / 60);
      expect(dragStep2[0]?.originX).toBe(400);
      expect(dragStep2[0]?.originY).toBe(300);
      expect(dragStep2[0]?.dx).toBe(0);
      expect(dragStep2[0]?.dy).toBe(0);

      // Secondary finger/palm touching down in the same drag zone must not teleport or spike dx/dy
      mockCanvas.dispatch('pointerdown', {
        pointerId: 10,
        clientX: 900,
        clientY: 50,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 9,
        clientX: 445,
        clientY: 325,
        preventDefault() {},
      });
      const dragStep3 = input.consumeStepInputs(1, 1 / 60);
      expect(dragStep3[0]?.x).toBe(445);
      expect(dragStep3[0]?.y).toBe(325);
      expect(dragStep3[0]?.dx).toBe(10);
      expect(dragStep3[0]?.dy).toBe(5);

      // Bound pad .is-pressed is cleared cleanly on blur/resetAll
      let pressedClass = false;
      const mockPad = {
        ...createMockEventTarget(),
        classList: {
          add(cls: string) {
            if (cls === 'is-pressed') pressedClass = true;
          },
          remove(cls: string) {
            if (cls === 'is-pressed') pressedClass = false;
          },
        },
      };
      input.configure('one-button', 1, true);
      input.bindSeatButton(0, mockPad as unknown as HTMLElement);
      mockPad.dispatch('pointerdown', {
        pointerId: 15,
        clientX: 100,
        clientY: 500,
        preventDefault() {},
      });
      expect(pressedClass).toBe(true);

      // Blur resets stuck pointer state & visual .is-pressed cleanly
      mockWindow.dispatch('blur', {});
      expect(pressedClass).toBe(false);
      const afterBlur = input.consumeStepInputs(1, 1 / 60);
      expect(afterBlur[0]?.pressed).toBe(false);
      expect(afterBlur[0]?.pointerActive).toBe(false);

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('tracks unclamped off-arena drag in drag-free and applies touch visibility offset in drag-halves', () => {
    const mockCanvas = createMockEventTarget();
    const mockWindow = createMockEventTarget();
    const mockDocument = {
      ...createMockEventTarget(),
      hidden: false,
    };

    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
    };
    const prevWin = g.window;
    const prevDoc = g.document;
    g.window = mockWindow;
    g.document = mockDocument;

    try {
      const mockStage = {
        canvas: mockCanvas,
        getMetrics: () => ({
          cssWidth: 1000,
          cssHeight: 620,
          dpr: 1,
          layout: 'landscape' as const,
          rotatedArena: false,
          arenaRect: { x: 0, y: 0, width: 1000, height: 620, scale: 1 },
        }),
        clientToArena: (cx: number, cy: number) => ({
          x: Math.max(0, Math.min(1000, cx)),
          y: Math.max(0, Math.min(620, cy)),
        }),
        clientToArenaUnclamped: (cx: number, cy: number) => ({ x: cx, y: cy }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);

      // Drag outside bottom margin (y > 620) must preserve true relative vector without border clamping
      input.configure('drag-free', 1, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 400,
        clientY: 740,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 1,
        pointerType: 'touch',
        clientX: 400,
        clientY: 700,
        preventDefault() {},
      });
      const offArena = input.consumeStepInputs(1, 1 / 60);
      expect(offArena[0]?.originY).toBe(740);
      expect(offArena[0]?.y).toBe(700);
      expect(offArena[0]?.dy).toBe(-40);

      // Fjord Hockey: touch shifts shield forward (+64 seat 0, -64 seat 1); mouse stays 1:1
      input.configure('drag-halves', 2, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 200,
        clientY: 300,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 3,
        pointerType: 'touch',
        clientX: 800,
        clientY: 310,
        preventDefault() {},
      });
      const hockeyTouch = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyTouch[0]?.x).toBe(200 + HOCKEY_TOUCH_OFFSET_ARENA_PX);
      expect(hockeyTouch[1]?.x).toBe(800 - HOCKEY_TOUCH_OFFSET_ARENA_PX);

      input.configure('drag-halves', 1, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 4,
        pointerType: 'mouse',
        clientX: 220,
        clientY: 300,
        preventDefault() {},
      });
      const hockeyMouse = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyMouse[0]?.x).toBe(220);

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('routes 2P one-button canvas taps to opposite short ends in portrait and left/right in landscape', () => {
    const mockCanvas = createMockEventTarget();
    const mockWindow = createMockEventTarget();
    const mockDocument = {
      ...createMockEventTarget(),
      hidden: false,
    };

    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
    };
    const prevWin = g.window;
    const prevDoc = g.document;
    g.window = mockWindow;
    g.document = mockDocument;

    let currentLayout: 'portrait' | 'landscape' = 'portrait';

    try {
      const mockStage = {
        canvas: mockCanvas,
        getMetrics: () => ({
          cssWidth: currentLayout === 'portrait' ? 440 : 1024,
          cssHeight: currentLayout === 'portrait' ? 956 : 768,
          dpr: 1,
          layout: currentLayout,
          rotatedArena: false,
          arenaRect: { x: 0, y: 0, width: 1000, height: 620, scale: 1 },
        }),
        clientToArena: (cx: number, cy: number) => ({ x: cx, y: cy }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);
      input.configure('one-button', 2, true);

      // Portrait: bottom half -> Seat 0 (P1), top half -> Seat 1 (P2)
      mockCanvas.dispatch('pointerdown', {
        pointerId: 21,
        clientX: 500,
        clientY: 500,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 22,
        clientX: 500,
        clientY: 120,
        preventDefault() {},
      });
      const portraitStep = input.consumeStepInputs(2, 1 / 60);
      expect(portraitStep[0]?.justPressed).toBe(true);
      expect(portraitStep[1]?.justPressed).toBe(true);
      mockCanvas.dispatch('pointerup', { pointerId: 21, clientX: 500, clientY: 500, preventDefault() {} });
      mockCanvas.dispatch('pointerup', { pointerId: 22, clientX: 500, clientY: 120, preventDefault() {} });
      input.consumeStepInputs(2, 1 / 60);

      // Landscape: left half -> Seat 0 (P1), right half -> Seat 1 (P2)
      currentLayout = 'landscape';
      mockCanvas.dispatch('pointerdown', {
        pointerId: 23,
        clientX: 200,
        clientY: 120,
        preventDefault() {},
      });
      const landStep = input.consumeStepInputs(2, 1 / 60);
      expect(landStep[0]?.justPressed).toBe(true);
      expect(landStep[1]?.justPressed).toBe(false);

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });
});
