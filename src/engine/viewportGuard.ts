export interface ViewportGuardOptions {
  rootEl?: HTMLElement | null;
  onSync: () => void;
}

function isTextEditableElement(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName?.toUpperCase();
  if (tag === 'TEXTAREA' || tag === 'INPUT') return true;
  return (el as HTMLElement).isContentEditable === true;
}

/**
 * Prevents iOS Safari Web visual-viewport and scroll-offset drift after software keyboard
 * dismissal, modal close, or orientation changes so fixed HUD buttons and Hub cards keep
 * accurate touch hit-testing without requiring a page reload.
 */
export class ViewportGuard {
  private readonly rootEl: HTMLElement | null;
  private readonly onSync: () => void;
  private readonly cleanups: (() => void)[] = [];
  private readonly settleTimers = new Set<ReturnType<typeof setTimeout>>();
  private rafId: number | null = null;
  private destroyed = false;

  constructor(opts: ViewportGuardOptions) {
    this.rootEl = opts.rootEl ?? null;
    this.onSync = opts.onSync;
    this.attach();
  }

  private isTextInputFocused(): boolean {
    if (typeof document === 'undefined') return false;
    return isTextEditableElement(document.activeElement);
  }

  private clearPendingSettle(): void {
    for (const id of this.settleTimers) {
      clearTimeout(id);
    }
    this.settleTimers.clear();
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private performSync(): void {
    if (this.destroyed || this.isTextInputFocused()) return;

    if (typeof window !== 'undefined') {
      const vv = window.visualViewport;
      const hasOffsetDrift =
        (window.scrollY ?? 0) !== 0 ||
        (window.scrollX ?? 0) !== 0 ||
        (vv ? Math.abs(vv.offsetTop) > 0.5 || Math.abs(vv.offsetLeft) > 0.5 : false);

      if (typeof document !== 'undefined') {
        if (document.documentElement) {
          document.documentElement.scrollTop = 0;
          document.documentElement.scrollLeft = 0;
        }
        if (document.body) {
          document.body.scrollTop = 0;
          document.body.scrollLeft = 0;
        }
      }

      if (typeof window.scrollTo === 'function') {
        if (hasOffsetDrift) {
          window.scrollTo(0, 0);
        }
      }

      // Force WebKit to refresh fixed-element hit-test geometry after visualViewport offset drift
      if (hasOffsetDrift && this.rootEl) {
        this.rootEl.style.transform = 'translateZ(0)';
        void this.rootEl.offsetHeight;
        this.rootEl.style.transform = '';
      }
    }

    this.onSync();
  }

  /**
   * Resets scroll/visual-viewport drift and re-syncs stage layout.
   * Pass `settle: true` after keyboard dismissal or orientation change so delayed iOS Safari
   * animations (~250-300ms) also converge cleanly to zero offset.
   */
  resetViewport(opts?: { settle?: boolean }): void {
    if (this.destroyed) return;
    this.performSync();

    if (!opts?.settle) return;
    this.clearPendingSettle();

    if (typeof requestAnimationFrame === 'function') {
      this.rafId = requestAnimationFrame(() => {
        this.rafId = null;
        this.performSync();
      });
    }

    for (const delayMs of [120, 320]) {
      const timer = setTimeout(() => {
        this.settleTimers.delete(timer);
        this.performSync();
      }, delayMs);
      this.settleTimers.add(timer);
    }
  }

  private scheduleVisualViewportSync(): void {
    if (this.destroyed || this.isTextInputFocused()) return;
    if (typeof requestAnimationFrame !== 'function') {
      this.performSync();
      return;
    }
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.performSync();
    });
  }

  private attach(): void {
    if (typeof window === 'undefined') return;

    const onResize = (): void => {
      this.resetViewport();
    };
    const onOrientationOrShow = (): void => {
      this.resetViewport({ settle: true });
    };
    const onVisibilityChange = (): void => {
      if (typeof document !== 'undefined' && !document.hidden) {
        this.resetViewport({ settle: true });
      }
    };
    const onFocusOut = (e: FocusEvent): void => {
      const target = e.target as Element | null;
      if (isTextEditableElement(target)) {
        this.resetViewport({ settle: true });
      }
    };
    const onVisualViewportEvent = (): void => {
      this.scheduleVisualViewportSync();
    };

    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrientationOrShow);
    window.addEventListener('pageshow', onOrientationOrShow);
    window.addEventListener('focus', onOrientationOrShow);
    if (typeof document !== 'undefined') {
      document.addEventListener('focusout', onFocusOut);
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', onVisualViewportEvent);
      vv.addEventListener('scroll', onVisualViewportEvent);
    }

    this.cleanups.push(() => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrientationOrShow);
      window.removeEventListener('pageshow', onOrientationOrShow);
      window.removeEventListener('focus', onOrientationOrShow);
      if (typeof document !== 'undefined') {
        document.removeEventListener('focusout', onFocusOut);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (vv) {
        vv.removeEventListener('resize', onVisualViewportEvent);
        vv.removeEventListener('scroll', onVisualViewportEvent);
      }
    });
  }

  destroy(): void {
    this.destroyed = true;
    this.clearPendingSettle();
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }
}
