import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type GameId,
  type InputMode,
  type VisibleArenaBounds,
} from '../games/types.ts';

export interface ArenaRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
}

export interface StageMetrics {
  readonly cssWidth: number;
  readonly cssHeight: number;
  readonly dpr: number;
  readonly layout: 'landscape' | 'portrait';
  readonly rotatedArena: boolean;
  readonly arenaRect: ArenaRect;
  readonly contentRect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly safeInsets: Readonly<StageInsets>;
  readonly visibleArena: VisibleArenaBounds;
}

export interface StageInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export class CanvasStage {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private metrics: StageMetrics;
  private inputMode: InputMode = 'one-button';
  private humanCount = 1;
  private seatCount = 1;
  private gameId: GameId | null = null;
  private insets: StageInsets = { top: 66, bottom: 20, left: 16, right: 16 };
  private safeProbe: HTMLDivElement | null = null;
  private markedReady = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('Could not acquire 2D rendering context');
    }
    this.ctx = ctx;
    this.safeProbe = this.createSafeAreaProbe();
    this.metrics = this.computeMetrics(window.innerWidth || 1024, window.innerHeight || 768);
    this.resize();
  }

  private createSafeAreaProbe(): HTMLDivElement | null {
    if (typeof document === 'undefined' || !document.body) return null;
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;inset:0;visibility:hidden;pointer-events:none;z-index:-1;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
      'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
    document.body.appendChild(el);
    return el;
  }

  private readSafeAreaInsets(): StageInsets {
    if (!this.safeProbe || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
      return { top: 0, bottom: 0, left: 0, right: 0 };
    }
    const cs = window.getComputedStyle(this.safeProbe);
    const parsePx = (v: string): number => {
      const n = Number.parseFloat(v);
      return Number.isFinite(n) && n > 0 ? n : 0;
    };
    return {
      top: parsePx(cs.paddingTop),
      right: parsePx(cs.paddingRight),
      bottom: parsePx(cs.paddingBottom),
      left: parsePx(cs.paddingLeft),
    };
  }

  configureLayout(
    inputMode: InputMode,
    humanCount: number,
    gameId: GameId | null = null,
    seatCount?: number,
  ): void {
    this.inputMode = inputMode;
    this.humanCount = humanCount;
    this.seatCount = seatCount ?? humanCount;
    this.gameId = gameId;
    this.resize();
  }

  resize(): StageMetrics {
    const rect =
      typeof this.canvas.getBoundingClientRect === 'function'
        ? this.canvas.getBoundingClientRect()
        : null;
    const rectW = rect && Number.isFinite(rect.width) ? Math.ceil(rect.width) : 0;
    const rectH = rect && Number.isFinite(rect.height) ? Math.ceil(rect.height) : 0;
    const clientW = Math.max(rectW, this.canvas.clientWidth || 0);
    const clientH = Math.max(rectH, this.canvas.clientHeight || 0);
    const cssWidth = Math.max(
      320,
      Math.round((clientW >= 200 ? clientW : 0) || window.innerWidth || 1024),
    );
    const cssHeight = Math.max(
      320,
      Math.round((clientH >= 200 ? clientH : 0) || window.innerHeight || 768),
    );
    const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));

    const pixelW = Math.round(cssWidth * dpr);
    const pixelH = Math.round(cssHeight * dpr);
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }

    this.metrics = this.computeMetrics(cssWidth, cssHeight, dpr);
    return this.metrics;
  }

  getMetrics(): StageMetrics {
    return this.metrics;
  }

  markFrameRendered(): void {
    if (!this.markedReady) {
      this.markedReady = true;
      this.canvas.dataset.ready = 'true';
    }
  }

  private computeMetrics(cssWidth: number, cssHeight: number, dpr = 1): StageMetrics {
    const layout: 'landscape' | 'portrait' = cssWidth >= cssHeight ? 'landscape' : 'portrait';
    const rotatedArena =
      (this.inputMode === 'drag-halves' ||
        this.inputMode === 'drag-free' ||
        (this.inputMode === 'tap-targets' && this.seatCount >= 2)) &&
      layout === 'portrait';

    // Reserve non-overlapping space for HUD & control pads
    let topPad: number;
    let bottomPad: number;
    let leftPad = 16;
    let rightPad = 16;
    let centerInViewportY = false;
    // Canonical visible board box (excludes empty air outside wooden rims so side margins match controllers)
    let canonicalContentW = ARENA_WIDTH;
    let canonicalContentH = ARENA_HEIGHT;

    let bottomSafeFactor = 1;

    if (this.inputMode === 'one-button') {
      if (this.gameId === 'shield-bash' && layout === 'portrait') {
        // Fit the circular glacier arena + floating ducky swimmers tightly to phone width
        // so the ice floe and hammer-thrower Viking kids fill the portrait viewport boldly.
        leftPad = 12;
        rightPad = 12;
        canonicalContentW = 630;
        canonicalContentH = 600;
      } else if (this.gameId === 'sled-dash' && layout === 'portrait') {
        // Zoom tightly onto the alpine sled tracks on portrait phones so sleds, sheep,
        // and wooden ramps fill the viewport boldly while preserving ~1.75s reaction sightline.
        leftPad = 0;
        rightPad = 0;
        canonicalContentW = 660;
        canonicalContentH = 560;
      }
      if (this.humanCount >= 3) {
        topPad = layout === 'portrait' ? 156 : 88;
        bottomPad = layout === 'portrait' ? 112 : 108;
      } else if (this.humanCount === 2) {
        topPad = layout === 'portrait' ? 182 : 74;
        bottomPad = layout === 'portrait' ? 114 : 108;
      } else {
        topPad = 72;
        bottomPad = layout === 'portrait' ? 124 : 108;
      }
    } else if (this.inputMode === 'swipe-lanes') {
      // Portrait-native 3-lane vertical runner: fill portrait phone width boldly
      // while reserving clean non-overlapping space for the top HUD & bottom ◀ ▲ ▶ bar.
      if (layout === 'portrait') {
        leftPad = 0;
        rightPad = 0;
        topPad = 68;
        bottomPad = 104;
        canonicalContentW = 540;
        canonicalContentH = 620;
      } else {
        leftPad = 16;
        rightPad = 16;
        topPad = 68;
        bottomPad = 98;
      }
    } else if (this.inputMode === 'tap-targets') {
      if (this.seatCount >= 2) {
        // 2-seat mirrored duel (2P Quick/Cup & 1P Cup): full-viewport split arena matching Fjord Hockey ergonomics
        topPad = 62;
        bottomPad = 16;
        leftPad = layout === 'portrait' ? 12 : 16;
        rightPad = layout === 'portrait' ? 12 : 16;
        canonicalContentW = 960;
        canonicalContentH = 572;
        centerInViewportY = true;
      } else {
        // Pure 1P Solo 3x3 burrow meadow: upright & boldly zoomed on portrait phones, wide scenic fjord on landscape
        topPad = 66;
        bottomPad = layout === 'portrait' ? 22 : 18;
        leftPad = layout === 'portrait' ? 12 : 16;
        rightPad = layout === 'portrait' ? 12 : 16;
        canonicalContentW = layout === 'portrait' ? 580 : 900;
        canonicalContentH = layout === 'portrait' ? 590 : 580;
        centerInViewportY = true;
      }
    } else if (this.inputMode === 'drag-halves') {
      topPad = 62;
      bottomPad = 16;
      leftPad = layout === 'portrait' ? 12 : 16;
      rightPad = layout === 'portrait' ? 12 : 16;
      canonicalContentW = 960;
      canonicalContentH = 572;
      // Full-rink play without external pads: center vertically in the open viewport
      // while strictly clearing the top HUD bar and bottom safe area.
      centerInViewportY = true;
    } else {
      // drag-free (Sea Serpent): reserve clean space for circular 360° joystick pad(s)
      // while keeping 1P–4P portrait boards full-width across phones with safe-area insets.
      leftPad = layout === 'portrait' ? 12 : this.humanCount >= 3 ? 116 : 16;
      rightPad = layout === 'portrait' ? 12 : this.humanCount >= 3 ? 116 : 16;
      canonicalContentW = 916;
      canonicalContentH = 612;
      if (this.humanCount >= 3 && layout === 'portrait') {
        // 3–4P corner pads sit left/right beneath score chips & pause buttons (clear of center timer),
        // and clear the bottom rounded corners without over-reserving the center home-indicator inset.
        topPad = cssWidth <= 520 ? 138 : 150;
        bottomPad = 96;
        bottomSafeFactor = 0.45;
      } else if (this.humanCount === 2 && layout === 'portrait') {
        topPad = cssWidth <= 520 ? 150 : 158;
        bottomPad = 100;
        bottomSafeFactor = 0.5;
      } else if (layout === 'portrait') {
        topPad = 62;
        bottomPad = 118;
      } else if (this.humanCount >= 3) {
        topPad = 64;
        bottomPad = 20;
      } else {
        topPad = 62;
        bottomPad = 118;
      }
    }

    const safe = this.readSafeAreaInsets();
    this.insets = {
      top: topPad + safe.top,
      bottom: bottomPad + Math.round(safe.bottom * bottomSafeFactor),
      left: leftPad + safe.left,
      right: rightPad + safe.right,
    };

    const availW = Math.max(200, cssWidth - this.insets.left - this.insets.right);
    const availH = Math.max(200, cssHeight - this.insets.top - this.insets.bottom);

    const logicalW = rotatedArena ? ARENA_HEIGHT : ARENA_WIDTH;
    const logicalH = rotatedArena ? ARENA_WIDTH : ARENA_HEIGHT;
    const fitW = rotatedArena ? canonicalContentH : canonicalContentW;
    const fitH = rotatedArena ? canonicalContentW : canonicalContentH;

    const scale = Math.min(availW / fitW, availH / fitH);
    const drawW = logicalW * scale;
    const drawH = logicalH * scale;
    const contentDrawW = fitW * scale;
    const contentDrawH = fitH * scale;
    const padX = (drawW - contentDrawW) / 2;
    const padY = (drawH - contentDrawH) / 2;

    const contentX = this.insets.left + (availW - contentDrawW) / 2;
    let contentY: number;
    if (centerInViewportY) {
      const minY = this.insets.top;
      const maxY = Math.max(minY, cssHeight - this.insets.bottom - contentDrawH);
      const idealY = (cssHeight - contentDrawH) / 2;
      contentY = Math.max(minY, Math.min(maxY, idealY));
    } else {
      contentY = this.insets.top + (availH - contentDrawH) / 2;
    }
    const x = contentX - padX;
    const y = contentY - padY;

    const visibleArena: VisibleArenaBounds = rotatedArena
      ? { left: 0, right: ARENA_WIDTH, top: 0, bottom: ARENA_HEIGHT }
      : {
          left: (this.insets.left - x) / scale,
          right: (cssWidth - this.insets.right - x) / scale,
          top: (this.insets.top - y) / scale,
          bottom: (cssHeight - this.insets.bottom - y) / scale,
        };

    return {
      cssWidth,
      cssHeight,
      dpr,
      layout,
      rotatedArena,
      arenaRect: { x, y, width: drawW, height: drawH, scale },
      contentRect: { x: contentX, y: contentY, width: contentDrawW, height: contentDrawH },
      safeInsets: safe,
      visibleArena,
    };
  }

  /** Sets up DPR-scaled screen coordinates in CSS pixels. */
  beginFrame(): void {
    const { dpr } = this.metrics;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Enters canonical 1000x620 arena coordinates (with optional shake offset in arena px). */
  beginArena(shakeX = 0, shakeY = 0): void {
    const { dpr, rotatedArena, arenaRect } = this.metrics;
    this.ctx.save();
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (rotatedArena) {
      // Portrait hockey: canonical left (P1, x=0) maps to screen bottom, canonical right (P2, x=1000) maps to screen top.
      this.ctx.translate(arenaRect.x, arenaRect.y + arenaRect.height);
      this.ctx.rotate(-Math.PI / 2);
      this.ctx.scale(arenaRect.scale, arenaRect.scale);
    } else {
      this.ctx.translate(arenaRect.x, arenaRect.y);
      this.ctx.scale(arenaRect.scale, arenaRect.scale);
    }
    if (shakeX !== 0 || shakeY !== 0) {
      this.ctx.translate(shakeX, shakeY);
    }
  }

  endArena(): void {
    this.ctx.restore();
  }

  /** Maps viewport client coordinates into canonical 1000x620 arena coordinates without clamping to arena edges. */
  clientToArenaUnclamped(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const { rotatedArena, arenaRect } = this.metrics;

    let ax: number;
    let ay: number;
    if (rotatedArena) {
      // Inverse of: translate(rx, ry + rh) -> rotate(-pi/2) -> scale(s, s)
      // screenX = rx + ay * s
      // screenY = ry + rh - ax * s
      ax = (arenaRect.y + arenaRect.height - localY) / arenaRect.scale;
      ay = (localX - arenaRect.x) / arenaRect.scale;
    } else {
      ax = (localX - arenaRect.x) / arenaRect.scale;
      ay = (localY - arenaRect.y) / arenaRect.scale;
    }

    return { x: ax, y: ay };
  }

  /** Maps viewport client coordinates into canonical 1000x620 arena coordinates (clamped inside arena bounds). */
  clientToArena(clientX: number, clientY: number): { x: number; y: number } {
    const pt = this.clientToArenaUnclamped(clientX, clientY);
    return {
      x: Math.max(0, Math.min(ARENA_WIDTH, pt.x)),
      y: Math.max(0, Math.min(ARENA_HEIGHT, pt.y)),
    };
  }
}
