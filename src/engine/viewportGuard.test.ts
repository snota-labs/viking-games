import { describe, expect, it, vi } from 'vitest';
import { ViewportGuard } from './viewportGuard.ts';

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
    dispatch(type: string, event: unknown = {}) {
      for (const fn of listeners.get(type) ?? []) {
        fn(event);
      }
    },
  };
}

describe('ViewportGuard iOS Safari viewport & scroll drift recovery', () => {
  it('resets scroll and visualViewport drift when no text input is focused, and defers while typing', () => {
    vi.useFakeTimers();
    const mockVV = {
      ...createMockEventTarget(),
      offsetTop: 140,
      offsetLeft: 0,
    };
    const scrollCalls: [number, number][] = [];
    const mockWindow = {
      ...createMockEventTarget(),
      scrollX: 0,
      scrollY: 140,
      visualViewport: mockVV,
      scrollTo(x: number, y: number) {
        scrollCalls.push([x, y]);
        mockWindow.scrollX = x;
        mockWindow.scrollY = y;
      },
    };
    const docEl = { scrollTop: 140, scrollLeft: 0 };
    const bodyEl = { scrollTop: 140, scrollLeft: 0 };
    let activeEl: { tagName: string } | null = null;
    const mockDocument = {
      ...createMockEventTarget(),
      documentElement: docEl,
      body: bodyEl,
      get activeElement() {
        return activeEl;
      },
    };
    const rootStyle = { transform: '' };
    const mockRoot = {
      style: rootStyle,
      get offsetHeight() {
        return 894;
      },
    } as unknown as HTMLElement;

    const g = globalThis as unknown as {
      window?: unknown;
      document?: unknown;
      requestAnimationFrame?: unknown;
      cancelAnimationFrame?: unknown;
    };
    const prevWin = g.window;
    const prevDoc = g.document;
    const prevRaf = g.requestAnimationFrame;
    const prevCancelRaf = g.cancelAnimationFrame;

    g.window = mockWindow;
    g.document = mockDocument;
    g.requestAnimationFrame = (cb: FrameRequestCallback) =>
      setTimeout(() => cb(16), 16) as unknown as number;
    g.cancelAnimationFrame = (id: number) => clearTimeout(id);

    try {
      let syncCount = 0;
      const guard = new ViewportGuard({
        rootEl: mockRoot,
        onSync: () => {
          syncCount += 1;
        },
      });

      // While typing in a textarea, visualViewport scroll must NOT scroll away
      activeEl = { tagName: 'TEXTAREA' };
      mockVV.dispatch('scroll');
      vi.advanceTimersByTime(50);
      expect(scrollCalls).toHaveLength(0);
      expect(syncCount).toBe(0);

      // Once textarea loses focus (keyboard dismissed), guard resets scroll & settles across delayed ticks
      activeEl = null;
      mockDocument.dispatch('focusout', { target: { tagName: 'TEXTAREA' } });
      expect(scrollCalls.length).toBeGreaterThanOrEqual(1);
      expect(scrollCalls[0]).toEqual([0, 0]);
      expect(docEl.scrollTop).toBe(0);
      expect(bodyEl.scrollTop).toBe(0);
      expect(rootStyle.transform).toBe('');
      expect(syncCount).toBe(1);

      // Delayed settle passes fire to catch late iOS Safari keyboard dismissal frames
      vi.advanceTimersByTime(350);
      expect(syncCount).toBeGreaterThanOrEqual(3);

      // Orientation change triggers settle recovery as well
      const beforeOrient = syncCount;
      mockWindow.scrollY = 48;
      mockWindow.dispatch('orientationchange');
      expect(mockWindow.scrollY).toBe(0);
      vi.advanceTimersByTime(350);
      expect(syncCount).toBeGreaterThan(beforeOrient + 1);

      // Returning from background/Control Center (visibilitychange) triggers settle recovery
      const beforeVis = syncCount;
      mockWindow.scrollY = 32;
      (mockDocument as unknown as { hidden: boolean }).hidden = false;
      mockDocument.dispatch('visibilitychange');
      expect(mockWindow.scrollY).toBe(0);
      vi.advanceTimersByTime(350);
      expect(syncCount).toBeGreaterThan(beforeVis + 1);

      guard.destroy();
    } finally {
      g.window = prevWin;
      g.document = prevDoc;
      g.requestAnimationFrame = prevRaf;
      g.cancelAnimationFrame = prevCancelRaf;
      vi.useRealTimers();
    }
  });
});
