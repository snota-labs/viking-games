import { describe, expect, it } from 'vitest';
import { InputManager } from './input.ts';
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

      // Bound pad .is-pressed and .is-release-strike toggle cleanly on press/release & clear on blur
      let pressedClass = false;
      let releaseStrikeClass = false;
      const mockPad = {
        ...createMockEventTarget(),
        classList: {
          add(cls: string) {
            if (cls === 'is-pressed') pressedClass = true;
            if (cls === 'is-release-strike') releaseStrikeClass = true;
          },
          remove(cls: string) {
            if (cls === 'is-pressed') pressedClass = false;
            if (cls === 'is-release-strike') releaseStrikeClass = false;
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
      expect(releaseStrikeClass).toBe(false);

      // Release triggers right-stick strike class cleanly
      mockPad.dispatch('pointerup', {
        type: 'pointerup',
        pointerId: 15,
        clientX: 100,
        clientY: 500,
        preventDefault() {},
      });
      expect(pressedClass).toBe(false);
      expect(releaseStrikeClass).toBe(true);

      // Re-press clears release strike and re-arms pressed state
      mockPad.dispatch('pointerdown', {
        pointerId: 16,
        clientX: 100,
        clientY: 500,
        preventDefault() {},
      });
      expect(pressedClass).toBe(true);
      expect(releaseStrikeClass).toBe(false);

      // Blur resets stuck pointer state & visual classes cleanly
      mockWindow.dispatch('blur', {});
      expect(pressedClass).toBe(false);
      expect(releaseStrikeClass).toBe(false);
      const afterBlur = input.consumeStepInputs(1, 1 / 60);
      expect(afterBlur[0]?.pressed).toBe(false);
      expect(afterBlur[0]?.pointerActive).toBe(false);

      // Tapping outside the pad directly on the canvas STILL animates the bound drum/button!
      mockCanvas.dispatch('pointerdown', {
        pointerId: 21,
        clientX: 500,
        clientY: 200,
        preventDefault() {},
      });
      expect(pressedClass).toBe(true);
      expect(releaseStrikeClass).toBe(false);
      mockCanvas.dispatch('pointerup', {
        type: 'pointerup',
        pointerId: 21,
        clientX: 500,
        clientY: 200,
        preventDefault() {},
      });
      expect(pressedClass).toBe(false);
      expect(releaseStrikeClass).toBe(true);

      // Keyboard press/release also drives the bound drum/button visuals
      mockWindow.dispatch('keydown', { code: 'Space', repeat: false, preventDefault() {} });
      expect(pressedClass).toBe(true);
      expect(releaseStrikeClass).toBe(false);
      mockWindow.dispatch('keyup', { code: 'Space', preventDefault() {} });
      expect(pressedClass).toBe(false);
      expect(releaseStrikeClass).toBe(true);

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('tracks unclamped off-arena drag in drag-free and uses relative touch dragging in drag-halves', () => {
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

      // Fjord Hockey: touch uses relative dragging (relativeDrag=true, raw dx/dy without jump); mouse stays 1:1 absolute
      input.configure('drag-halves', 2, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 120,
        clientY: 500,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 3,
        pointerType: 'touch',
        clientX: 880,
        clientY: 120,
        preventDefault() {},
      });
      const hockeyTouchDown = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyTouchDown[0]?.relativeDrag).toBe(true);
      expect(hockeyTouchDown[0]?.justPressed).toBe(true);
      expect(hockeyTouchDown[0]?.dx).toBe(0);
      expect(hockeyTouchDown[0]?.dy).toBe(0);
      expect(hockeyTouchDown[1]?.relativeDrag).toBe(true);

      // Flick + release in the same tick keeps relativeDrag=true for that consumed step so the shield never jumps
      mockCanvas.dispatch('pointermove', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 165,
        clientY: 470,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerup', {
        pointerId: 2,
        pointerType: 'touch',
        clientX: 165,
        clientY: 470,
        preventDefault() {},
      });
      const hockeyTouchFlick = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyTouchFlick[0]?.relativeDrag).toBe(true);
      expect(hockeyTouchFlick[0]?.dx).toBe(45);
      expect(hockeyTouchFlick[0]?.dy).toBe(-30);
      expect(hockeyTouchFlick[0]?.justReleased).toBe(true);

      const hockeyTouchAfter = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyTouchAfter[0]?.relativeDrag).toBe(false);

      input.configure('drag-halves', 1, true);
      mockCanvas.dispatch('pointerdown', {
        pointerId: 4,
        pointerType: 'mouse',
        clientX: 220,
        clientY: 300,
        preventDefault() {},
      });
      const hockeyMouse = input.consumeStepInputs(2, 1 / 60);
      expect(hockeyMouse[0]?.relativeDrag).toBe(false);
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

  it('supports 360-degree bound joystick pads and 2P split routing in drag-free mode', () => {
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
          cssWidth: 440,
          cssHeight: 894,
          dpr: 1,
          layout: 'portrait' as const,
          rotatedArena: true,
          arenaRect: { x: 14, y: 164, width: 412, height: 664, scale: 0.664 },
        }),
        clientToArena: (cx: number, cy: number) => ({
          x: Math.max(0, Math.min(1000, (164 + 664 - cy) / 0.664)),
          y: Math.max(0, Math.min(620, (cx - 14) / 0.664)),
        }),
        clientToArenaUnclamped: (cx: number, cy: number) => ({
          x: (164 + 664 - cy) / 0.664,
          y: (cx - 14) / 0.664,
        }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);
      input.configure('drag-free', 2, true);

      // Bind P1 bottom joystick pad & P2 top joystick pad
      let p1KnobTransform = '';
      let p2KnobTransform = '';
      const p1Pad = {
        ...createMockEventTarget(),
        getBoundingClientRect: () => ({ left: 178, top: 790, width: 84, height: 84 }),
      };
      const p1Knob = { style: { get transform() { return p1KnobTransform; }, set transform(v: string) { p1KnobTransform = v; } } };
      const p2Pad = {
        ...createMockEventTarget(),
        getBoundingClientRect: () => ({ left: 178, top: 64, width: 84, height: 84 }),
      };
      const p2Knob = { style: { get transform() { return p2KnobTransform; }, set transform(v: string) { p2KnobTransform = v; } } };

      input.bindSeatJoystick(0, p1Pad as unknown as HTMLElement, p1Knob as unknown as HTMLElement);
      input.bindSeatJoystick(1, p2Pad as unknown as HTMLElement, p2Knob as unknown as HTMLElement);

      // P1 pushes left on bottom pad; P2 pushes down on top pad simultaneously
      p1Pad.dispatch('pointerdown', {
        pointerId: 41,
        pointerType: 'touch',
        clientX: 192,
        clientY: 832,
        preventDefault() {},
        stopPropagation() {},
      });
      p2Pad.dispatch('pointerdown', {
        pointerId: 42,
        pointerType: 'touch',
        clientX: 220,
        clientY: 136,
        preventDefault() {},
        stopPropagation() {},
      });

      const step1 = input.consumeStepInputs(2, 1 / 60);
      expect(step1[0]?.pointerActive).toBe(true);
      expect(step1[1]?.pointerActive).toBe(true);
      // In rotated portrait arena, screen-left -> negative arena Y; screen-down -> negative arena X
      expect((step1[0]!.y - step1[0]!.originY)).toBeLessThan(-10);
      expect((step1[1]!.x - step1[1]!.originX)).toBeLessThan(-10);
      // Clamped strictly within JOYSTICK_PAD_ARENA_RADIUS (36)
      expect(Math.hypot(step1[0]!.x - step1[0]!.originX, step1[0]!.y - step1[0]!.originY)).toBeLessThanOrEqual(36.01);
      expect(p1KnobTransform).toContain('translate3d');
      expect(p2KnobTransform).toContain('translate3d');

      // Release resets knob transforms cleanly
      p1Pad.dispatch('pointerup', { pointerId: 41, clientX: 192, clientY: 832, preventDefault() {} });
      p2Pad.dispatch('pointerup', { pointerId: 42, clientX: 220, clientY: 136, preventDefault() {} });
      expect(p1KnobTransform).toBe('');
      expect(p2KnobTransform).toBe('');

      // Canvas split fallback: portrait bottom half -> Seat 0, top half -> Seat 1
      mockCanvas.dispatch('pointerdown', {
        pointerId: 43,
        pointerType: 'touch',
        clientX: 220,
        clientY: 650,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 44,
        pointerType: 'touch',
        clientX: 220,
        clientY: 280,
        preventDefault() {},
      });
      const splitStep = input.consumeStepInputs(2, 1 / 60);
      expect(splitStep[0]?.pointerActive).toBe(true);
      expect(splitStep[1]?.pointerActive).toBe(true);

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('handles swipe-lanes canvas swipes, canvas tap-to-jump without double trigger, queued lane shifts, buttons, and keyboard', () => {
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
          cssWidth: 390,
          cssHeight: 844,
          dpr: 2,
          layout: 'portrait' as const,
          rotatedArena: false,
          arenaRect: { x: 0, y: 0, width: 390, height: 844, scale: 0.72 },
        }),
        clientToArena: (cx: number, cy: number) => ({ x: cx, y: cy }),
        clientToArenaUnclamped: (cx: number, cy: number) => ({ x: cx, y: cy }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);
      input.configure('swipe-lanes', 1, true);

      // 1) Horizontal swipe right triggers laneDelta=+1 immediately on move, and lifting does NOT also jump
      mockCanvas.dispatch('pointerdown', {
        pointerId: 51,
        clientX: 180,
        clientY: 420,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 51,
        clientX: 215,
        clientY: 422,
        preventDefault() {},
      });
      const swipeRight = input.consumeStepInputs(1, 1 / 60);
      expect(swipeRight[0]?.laneDelta).toBe(1);
      expect(swipeRight[0]?.justPressed).toBe(false);

      mockCanvas.dispatch('pointerup', {
        pointerId: 51,
        type: 'pointerup',
        clientX: 220,
        clientY: 422,
        preventDefault() {},
      });
      const afterSwipeLift = input.consumeStepInputs(1, 1 / 60);
      expect(afterSwipeLift[0]?.laneDelta).toBe(0);
      expect(afterSwipeLift[0]?.justPressed).toBe(false);

      // 2) Clean canvas tap (no swipe movement) triggers jump on pointerup
      mockCanvas.dispatch('pointerdown', {
        pointerId: 52,
        clientX: 195,
        clientY: 420,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerup', {
        pointerId: 52,
        type: 'pointerup',
        clientX: 198,
        clientY: 421,
        preventDefault() {},
      });
      const tapJump = input.consumeStepInputs(1, 1 / 60);
      expect(tapJump[0]?.justPressed).toBe(true);
      expect(tapJump[0]?.laneDelta).toBe(0);

      // 3) Upward swipe triggers jump immediately on move
      mockCanvas.dispatch('pointerdown', {
        pointerId: 53,
        clientX: 195,
        clientY: 440,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 53,
        clientX: 196,
        clientY: 405,
        preventDefault() {},
      });
      const swipeUp = input.consumeStepInputs(1, 1 / 60);
      expect(swipeUp[0]?.justPressed).toBe(true);
      mockCanvas.dispatch('pointerup', {
        pointerId: 53,
        type: 'pointerup',
        clientX: 196,
        clientY: 405,
        preventDefault() {},
      });
      input.consumeStepInputs(1, 1 / 60);

      // 4) Rapid double-left keyboard presses queue cleanly across two ticks
      mockWindow.dispatch('keydown', { code: 'ArrowLeft', repeat: false, preventDefault() {} });
      mockWindow.dispatch('keydown', { code: 'ArrowLeft', repeat: false, preventDefault() {} });
      expect(input.consumeStepInputs(1, 1 / 60)[0]?.laneDelta).toBe(-1);
      expect(input.consumeStepInputs(1, 1 / 60)[0]?.laneDelta).toBe(-1);
      expect(input.consumeStepInputs(1, 1 / 60)[0]?.laneDelta).toBe(0);

      // 5) Downward drag on canvas must NOT accidentally trigger jump on pointerup
      mockCanvas.dispatch('pointerdown', {
        pointerId: 55,
        clientX: 195,
        clientY: 400,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointermove', {
        pointerId: 55,
        clientX: 198,
        clientY: 455,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerup', {
        pointerId: 55,
        type: 'pointerup',
        clientX: 198,
        clientY: 455,
        preventDefault() {},
      });
      const afterDownDrag = input.consumeStepInputs(1, 1 / 60);
      expect(afterDownDrag[0]?.justPressed).toBe(false);
      expect(afterDownDrag[0]?.laneDelta).toBe(0);

      // 6) Dedicated lane button binding works cleanly
      const rightBtn = {
        ...createMockEventTarget(),
        classList: {
          add() {},
          remove() {},
        },
      };
      const unbindRight = input.bindLaneActionButton(0, 'right', rightBtn as unknown as HTMLElement);
      rightBtn.dispatch('pointerdown', {
        pointerId: 54,
        preventDefault() {},
        stopPropagation() {},
      });
      expect(input.consumeStepInputs(1, 1 / 60)[0]?.laneDelta).toBe(1);
      unbindRight();

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });

  it('queues multi-finger direct canvas taps per half in tap-targets mode without blocking on resting touches', () => {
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
        clientToArenaUnclamped: (cx: number, cy: number) => ({ x: cx, y: cy }),
      } as unknown as CanvasStage;

      const input = new InputManager(mockStage);
      input.configure('tap-targets', 2, true);

      // Simultaneous 2P taps + second-finger tap on Seat 0 while pointer 71 is still down
      mockCanvas.dispatch('pointerdown', {
        pointerId: 71,
        pointerType: 'touch',
        clientX: 150,
        clientY: 310,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 72,
        pointerType: 'touch',
        clientX: 350,
        clientY: 145,
        preventDefault() {},
      });
      mockCanvas.dispatch('pointerdown', {
        pointerId: 73,
        pointerType: 'touch',
        clientX: 840,
        clientY: 475,
        preventDefault() {},
      });

      const step1 = input.consumeStepInputs(2, 1 / 60);
      expect(step1[0]?.justPressed).toBe(true);
      expect(step1[0]?.tapPoints).toEqual([
        { x: 150, y: 310 },
        { x: 350, y: 145 },
      ]);
      expect(step1[1]?.justPressed).toBe(true);
      expect(step1[1]?.tapPoints).toEqual([{ x: 840, y: 475 }]);

      // Next tick clears queued tapPoints cleanly even while pointers remain held
      const step2 = input.consumeStepInputs(2, 1 / 60);
      expect(step2[0]?.justPressed).toBe(false);
      expect(step2[0]?.tapPoints).toBeUndefined();
      expect(step2[1]?.justPressed).toBe(false);
      expect(step2[1]?.tapPoints).toBeUndefined();

      input.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
    }
  });
});
