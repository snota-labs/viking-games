import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  type InputMode,
  type SeatInput,
} from '../games/types.ts';
import type { CanvasStage } from './stage.ts';

const PRESS_BUFFER_SEC = 0.11;
const VIRTUAL_KEY_DRAG_SPEED = 560; // canonical arena px/sec
/** Fixed-center joystick virtual travel in canonical arena px (kept below JOY_MAX_RADIUS so anchor stays locked to pad center). */
const JOYSTICK_PAD_ARENA_RADIUS = 36;
/** Client-pixel threshold for recognizing a horizontal lane swipe or upward jump swipe. */
const SWIPE_THRESHOLD_PX = 24;
/** Maximum movement and hold duration for a canvas touch to qualify as a clean tap-to-jump. */
const TAP_MAX_DIST_PX = 16;
const TAP_MAX_DURATION_MS = 350;
const MAX_QUEUED_LANE_STEPS = 2;
const MAX_QUEUED_TAP_POINTS = 4;

export type LaneAction = 'left' | 'jump' | 'right';

interface SwipeTracker {
  seatIndex: number;
  startX: number;
  startY: number;
  startTimeMs: number;
  maxDist: number;
  triggered: boolean;
}

interface SeatTracker {
  pressed: boolean;
  latchedJustPressed: boolean;
  latchedJustReleased: boolean;
  bufferTimer: number;
  holdSec: number;
  activePointerIds: Set<number>;
  activeKeys: Set<string>;
  x: number;
  y: number;
  originX: number;
  originY: number;
  accumDx: number;
  accumDy: number;
  relativeDrag: boolean;
  laneQueue: (-1 | 1)[];
  tapQueue: { x: number; y: number }[];
}

const ONE_BUTTON_KEYS: readonly (readonly string[])[] = [
  ['Space', 'KeyA', 'Digit1'],
  ['Enter', 'KeyL', 'Digit2'],
  ['KeyQ', 'KeyZ', 'Digit3'],
  ['KeyP', 'KeyM', 'Digit4'],
];

export class InputManager {
  private readonly stage: CanvasStage;
  private readonly seats: SeatTracker[] = [];
  private readonly pointerSeatMap = new Map<number, number>();
  private readonly pointerTypeMap = new Map<number, string>();
  private readonly pressedDirectionKeys = new Set<string>();
  private inputMode: InputMode = 'one-button';
  private humanCount = 1;
  private active = false;
  private onPauseRequested?: () => void;
  private onFirstGesture?: () => void;
  private readonly boundElements = new Map<HTMLElement, () => void>();
  private readonly seatButtonEls = new Map<number, Set<HTMLElement>>();
  private readonly laneButtonEls = new Map<string, Set<HTMLElement>>();
  private readonly lanePulseTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  private readonly activeSwipes = new Map<number, SwipeTracker>();
  private readonly boundKnobs = new Set<HTMLElement>();
  private readonly releaseStrikeTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();
  private readonly cleanups: (() => void)[] = [];

  constructor(
    stage: CanvasStage,
    callbacks?: { onPauseRequested?: () => void; onFirstGesture?: () => void },
  ) {
    this.stage = stage;
    this.onPauseRequested = callbacks?.onPauseRequested;
    this.onFirstGesture = callbacks?.onFirstGesture;
    for (let i = 0; i < 4; i++) {
      this.seats.push(this.createTracker());
    }
    this.attachGlobalListeners();
  }

  private createTracker(): SeatTracker {
    return {
      pressed: false,
      latchedJustPressed: false,
      latchedJustReleased: false,
      bufferTimer: 0,
      holdSec: 0,
      activePointerIds: new Set<number>(),
      activeKeys: new Set<string>(),
      x: ARENA_WIDTH / 2,
      y: ARENA_HEIGHT / 2,
      originX: ARENA_WIDTH / 2,
      originY: ARENA_HEIGHT / 2,
      accumDx: 0,
      accumDy: 0,
      relativeDrag: false,
      laneQueue: [],
      tapQueue: [],
    };
  }

  configure(mode: InputMode, humanCount: number, active: boolean): void {
    this.inputMode = mode;
    this.humanCount = Math.max(1, Math.min(4, humanCount));
    this.active = active;
    this.resetAll();
  }

  setActive(active: boolean): void {
    this.active = active;
    if (!active) {
      this.resetAll();
    }
  }

  resetAll(): void {
    this.pointerSeatMap.clear();
    this.pointerTypeMap.clear();
    this.activeSwipes.clear();
    this.pressedDirectionKeys.clear();
    for (const timer of this.releaseStrikeTimers.values()) {
      clearTimeout(timer);
    }
    this.releaseStrikeTimers.clear();
    for (const timer of this.lanePulseTimers.values()) {
      clearTimeout(timer);
    }
    this.lanePulseTimers.clear();
    for (const el of this.boundElements.keys()) {
      el.classList.remove('is-pressed');
      el.classList.remove('is-release-strike');
    }
    for (const knob of this.boundKnobs) {
      knob.style.transform = '';
    }
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i]!;
      s.pressed = false;
      s.latchedJustPressed = false;
      s.latchedJustReleased = false;
      s.bufferTimer = 0;
      s.holdSec = 0;
      s.activePointerIds.clear();
      s.activeKeys.clear();
      s.accumDx = 0;
      s.accumDy = 0;
      s.relativeDrag = false;
      s.laneQueue.length = 0;
      s.tapQueue.length = 0;
      if (this.inputMode === 'drag-halves') {
        s.x = i === 0 ? ARENA_WIDTH * 0.2 : ARENA_WIDTH * 0.8;
        s.y = ARENA_HEIGHT / 2;
        s.originX = s.x;
        s.originY = s.y;
      } else {
        s.x = ARENA_WIDTH / 2;
        s.y = ARENA_HEIGHT / 2;
        s.originX = s.x;
        s.originY = s.y;
      }
    }
  }

  /** Syncs bound seat button press & release-strike visuals across direct pad touches, canvas taps, and keyboard. */
  private syncSeatButtonVisual(
    seatIndex: number,
    pressed: boolean,
    triggerReleaseStrike: boolean,
  ): void {
    const els = this.seatButtonEls.get(seatIndex);
    if (!els || els.size === 0) return;

    for (const el of els) {
      if (pressed) {
        const prevTimer = this.releaseStrikeTimers.get(el);
        if (prevTimer !== undefined) {
          clearTimeout(prevTimer);
          this.releaseStrikeTimers.delete(el);
        }
        el.classList.remove('is-release-strike');
        el.classList.add('is-pressed');
      } else {
        el.classList.remove('is-pressed');
        if (triggerReleaseStrike) {
          el.classList.remove('is-release-strike');
          // Force reflow on real DOM elements so rapid consecutive releases restart the strike animation cleanly
          void (el as Partial<HTMLElement>).offsetWidth;
          el.classList.add('is-release-strike');
          const prevTimer = this.releaseStrikeTimers.get(el);
          if (prevTimer !== undefined) clearTimeout(prevTimer);
          const timer = setTimeout(() => {
            el.classList.remove('is-release-strike');
            this.releaseStrikeTimers.delete(el);
          }, 180);
          this.releaseStrikeTimers.set(el, timer);
        }
      }
    }
  }

  /** Binds a dedicated corner touch button DOM element to a seat (multi-touch safe). */
  bindSeatButton(seatIndex: number, el: HTMLElement): () => void {
    const existing = this.boundElements.get(el);
    if (existing) existing();

    let seatSet = this.seatButtonEls.get(seatIndex);
    if (!seatSet) {
      seatSet = new Set();
      this.seatButtonEls.set(seatIndex, seatSet);
    }
    seatSet.add(el);

    const onDown = (e: PointerEvent): void => {
      this.onFirstGesture?.();
      if (!this.active) return;
      if (seatIndex >= this.humanCount) return;
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events.
      }
      const pt = this.stage.clientToArena(e.clientX, e.clientY);
      this.pointerDownForSeat(seatIndex, e.pointerId, pt.x, pt.y);
    };

    const onEnd = (e: PointerEvent): void => {
      this.pointerUpById(e.pointerId, e.type === 'pointerup');
    };

    const onTouchBlock = (e: TouchEvent): void => {
      if (this.active) e.preventDefault();
    };
    const onDragBlock = (e: Event): void => {
      e.preventDefault();
    };

    el.draggable = false;
    el.addEventListener('touchstart', onTouchBlock, { passive: false });
    el.addEventListener('touchmove', onTouchBlock, { passive: false });
    el.addEventListener('dragstart', onDragBlock);
    el.addEventListener('contextmenu', onDragBlock);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
    el.addEventListener('lostpointercapture', onEnd);

    const cleanup = (): void => {
      el.removeEventListener('touchstart', onTouchBlock);
      el.removeEventListener('touchmove', onTouchBlock);
      el.removeEventListener('dragstart', onDragBlock);
      el.removeEventListener('contextmenu', onDragBlock);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
      el.removeEventListener('lostpointercapture', onEnd);
      const prevTimer = this.releaseStrikeTimers.get(el);
      if (prevTimer !== undefined) {
        clearTimeout(prevTimer);
        this.releaseStrikeTimers.delete(el);
      }
      this.seatButtonEls.get(seatIndex)?.delete(el);
      this.boundElements.delete(el);
    };
    this.boundElements.set(el, cleanup);
    return cleanup;
  }

  /** Binds a dedicated 360° circular joystick pad element to a seat (multi-touch safe). */
  bindSeatJoystick(seatIndex: number, padEl: HTMLElement, knobEl: HTMLElement): () => void {
    const existing = this.boundElements.get(padEl);
    if (existing) existing();

    const computePadGeometry = (): { cx: number; cy: number; maxVisualR: number } => {
      const rect = padEl.getBoundingClientRect();
      const width = rect.width || 92;
      const height = rect.height || 92;
      return {
        cx: rect.left + width / 2,
        cy: rect.top + height / 2,
        maxVisualR: Math.max(16, Math.min(width, height) * 0.34),
      };
    };

    const mapPadVector = (
      clientX: number,
      clientY: number,
      cx: number,
      cy: number,
      maxVisualR: number,
    ): { origin: { x: number; y: number }; tip: { x: number; y: number }; kx: number; ky: number } => {
      const vx = clientX - cx;
      const vy = clientY - cy;
      const dist = Math.hypot(vx, vy);
      const clampedVisual = Math.min(maxVisualR, dist);
      const kx = dist > 0.5 ? (vx / dist) * clampedVisual : 0;
      const ky = dist > 0.5 ? (vy / dist) * clampedVisual : 0;

      const origin = this.mapCanvasPointer(cx, cy);
      const rawTip = this.mapCanvasPointer(clientX, clientY);
      const ax = rawTip.x - origin.x;
      const ay = rawTip.y - origin.y;
      const aDist = Math.hypot(ax, ay);
      if (aDist > JOYSTICK_PAD_ARENA_RADIUS) {
        const scale = JOYSTICK_PAD_ARENA_RADIUS / aDist;
        return {
          origin,
          tip: { x: origin.x + ax * scale, y: origin.y + ay * scale },
          kx,
          ky,
        };
      }
      return { origin, tip: rawTip, kx, ky };
    };

    const onDown = (e: PointerEvent): void => {
      this.onFirstGesture?.();
      if (!this.active) return;
      if (seatIndex >= this.humanCount) return;
      if (this.seats[seatIndex]!.activePointerIds.size > 0) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        padEl.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events.
      }
      const { cx, cy, maxVisualR } = computePadGeometry();
      const { origin, tip, kx, ky } = mapPadVector(e.clientX, e.clientY, cx, cy, maxVisualR);
      this.pointerTypeMap.set(e.pointerId, e.pointerType || 'touch');
      this.pointerDownForSeat(seatIndex, e.pointerId, origin.x, origin.y);
      const s = this.seats[seatIndex]!;
      s.originX = origin.x;
      s.originY = origin.y;
      s.accumDx += tip.x - s.x;
      s.accumDy += tip.y - s.y;
      s.x = tip.x;
      s.y = tip.y;
      padEl.classList.add('is-pressed');
      knobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;
    };

    const onMove = (e: PointerEvent): void => {
      if (!this.active) return;
      if (this.pointerSeatMap.get(e.pointerId) !== seatIndex) return;
      e.preventDefault();
      e.stopPropagation();
      const { cx, cy, maxVisualR } = computePadGeometry();
      const { origin, tip, kx, ky } = mapPadVector(e.clientX, e.clientY, cx, cy, maxVisualR);
      const s = this.seats[seatIndex]!;
      s.originX = origin.x;
      s.originY = origin.y;
      s.accumDx += tip.x - s.x;
      s.accumDy += tip.y - s.y;
      s.x = tip.x;
      s.y = tip.y;
      knobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;
    };

    const onEnd = (e: PointerEvent): void => {
      if (this.pointerSeatMap.get(e.pointerId) !== seatIndex) return;
      this.pointerUpById(e.pointerId);
      if ((this.seats[seatIndex]?.activePointerIds.size ?? 0) === 0) {
        padEl.classList.remove('is-pressed');
        knobEl.style.transform = '';
      }
    };

    const onTouchBlock = (e: TouchEvent): void => {
      if (this.active) e.preventDefault();
    };
    const onDragBlock = (e: Event): void => {
      e.preventDefault();
    };

    padEl.draggable = false;
    padEl.addEventListener('touchstart', onTouchBlock, { passive: false });
    padEl.addEventListener('touchmove', onTouchBlock, { passive: false });
    padEl.addEventListener('dragstart', onDragBlock);
    padEl.addEventListener('contextmenu', onDragBlock);
    padEl.addEventListener('pointerdown', onDown);
    padEl.addEventListener('pointermove', onMove);
    padEl.addEventListener('pointerup', onEnd);
    padEl.addEventListener('pointercancel', onEnd);
    padEl.addEventListener('lostpointercapture', onEnd);
    this.boundKnobs.add(knobEl);

    const cleanup = (): void => {
      padEl.removeEventListener('touchstart', onTouchBlock);
      padEl.removeEventListener('touchmove', onTouchBlock);
      padEl.removeEventListener('dragstart', onDragBlock);
      padEl.removeEventListener('contextmenu', onDragBlock);
      padEl.removeEventListener('pointerdown', onDown);
      padEl.removeEventListener('pointermove', onMove);
      padEl.removeEventListener('pointerup', onEnd);
      padEl.removeEventListener('pointercancel', onEnd);
      padEl.removeEventListener('lostpointercapture', onEnd);
      this.boundKnobs.delete(knobEl);
      this.boundElements.delete(padEl);
    };
    this.boundElements.set(padEl, cleanup);
    return cleanup;
  }

  /** Flashes a lane-action button briefly when triggered via canvas swipe or keyboard. */
  private pulseLaneButton(seatIndex: number, action: LaneAction): void {
    const els = this.laneButtonEls.get(`${seatIndex}:${action}`);
    if (!els) return;
    for (const el of els) {
      el.classList.add('is-pressed');
      const prev = this.lanePulseTimers.get(el);
      if (prev !== undefined) clearTimeout(prev);
      const timer = setTimeout(() => {
        el.classList.remove('is-pressed');
        this.lanePulseTimers.delete(el);
      }, 130);
      this.lanePulseTimers.set(el, timer);
    }
  }

  private enqueueLaneStep(seatIndex: number, delta: -1 | 1): void {
    const s = this.seats[seatIndex];
    if (!s) return;
    if (s.laneQueue.length < MAX_QUEUED_LANE_STEPS) {
      s.laneQueue.push(delta);
    } else {
      s.laneQueue[s.laneQueue.length - 1] = delta;
    }
    this.pulseLaneButton(seatIndex, delta < 0 ? 'left' : 'right');
  }

  private triggerLaneJump(seatIndex: number): void {
    const s = this.seats[seatIndex];
    if (!s) return;
    s.latchedJustPressed = true;
    s.bufferTimer = PRESS_BUFFER_SEC;
    this.pulseLaneButton(seatIndex, 'jump');
  }

  /** Binds a dedicated lane-runner touch button (Left / Jump / Right) to a seat. */
  bindLaneActionButton(seatIndex: number, action: LaneAction, el: HTMLElement): () => void {
    const existing = this.boundElements.get(el);
    if (existing) existing();

    const key = `${seatIndex}:${action}`;
    let set = this.laneButtonEls.get(key);
    if (!set) {
      set = new Set();
      this.laneButtonEls.set(key, set);
    }
    set.add(el);

    const onDown = (e: PointerEvent): void => {
      this.onFirstGesture?.();
      if (!this.active) return;
      if (seatIndex >= this.humanCount) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures on synthetic events.
      }
      el.classList.add('is-pressed');
      if (action === 'left') {
        this.enqueueLaneStep(seatIndex, -1);
      } else if (action === 'right') {
        this.enqueueLaneStep(seatIndex, 1);
      } else {
        this.triggerLaneJump(seatIndex);
      }
    };

    const onEnd = (): void => {
      el.classList.remove('is-pressed');
    };

    const onTouchBlock = (e: TouchEvent): void => {
      if (this.active) e.preventDefault();
    };
    const onDragBlock = (e: Event): void => {
      e.preventDefault();
    };

    el.draggable = false;
    el.addEventListener('touchstart', onTouchBlock, { passive: false });
    el.addEventListener('touchmove', onTouchBlock, { passive: false });
    el.addEventListener('dragstart', onDragBlock);
    el.addEventListener('contextmenu', onDragBlock);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
    el.addEventListener('lostpointercapture', onEnd);

    const cleanup = (): void => {
      el.removeEventListener('touchstart', onTouchBlock);
      el.removeEventListener('touchmove', onTouchBlock);
      el.removeEventListener('dragstart', onDragBlock);
      el.removeEventListener('contextmenu', onDragBlock);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
      el.removeEventListener('lostpointercapture', onEnd);
      const prev = this.lanePulseTimers.get(el);
      if (prev !== undefined) {
        clearTimeout(prev);
        this.lanePulseTimers.delete(el);
      }
      this.laneButtonEls.get(key)?.delete(el);
      this.boundElements.delete(el);
    };
    this.boundElements.set(el, cleanup);
    return cleanup;
  }

  private attachGlobalListeners(): void {
    const canvas = this.stage.canvas;

    // Scope touch/pointer lock strictly to <canvas> (never document, so Feedback textarea works on iOS).
    const onCanvasTouchStart = (e: TouchEvent): void => {
      if (this.active) e.preventDefault();
    };
    const onCanvasTouchMove = (e: TouchEvent): void => {
      if (this.active) e.preventDefault();
    };

    const onCanvasPointerDown = (e: PointerEvent): void => {
      this.onFirstGesture?.();
      if (!this.active) return;
      e.preventDefault();
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // Synthetic pointer events in automated browsers may not support capture.
      }
      const rawPt = this.mapCanvasPointer(e.clientX, e.clientY);
      const seatIndex = this.resolveCanvasSeat(rawPt.x, rawPt.y);
      if (seatIndex === null) return;

      if (this.inputMode === 'swipe-lanes') {
        // Lock to primary active swipe pointer so resting palms don't interfere
        if (this.activeSwipes.size > 0) return;
        this.activeSwipes.set(e.pointerId, {
          seatIndex,
          startX: e.clientX,
          startY: e.clientY,
          startTimeMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
          maxDist: 0,
          triggered: false,
        });
        return;
      }

      if (this.inputMode === 'tap-targets') {
        const metrics = this.stage.getMetrics();
        const bounds =
          !metrics.rotatedArena && metrics.visibleArena
            ? metrics.visibleArena
            : { left: 0, right: ARENA_WIDTH, top: 0, bottom: ARENA_HEIGHT };
        const clampedX = Math.max(bounds.left, Math.min(bounds.right, rawPt.x));
        const clampedY = Math.max(bounds.top, Math.min(bounds.bottom, rawPt.y));
        const s = this.seats[seatIndex]!;
        if (s.tapQueue.length < MAX_QUEUED_TAP_POINTS) {
          s.tapQueue.push({ x: clampedX, y: clampedY });
        }
        this.pointerTypeMap.set(e.pointerId, e.pointerType || 'touch');
        this.pointerSeatMap.set(e.pointerId, seatIndex);
        s.activePointerIds.add(e.pointerId);
        s.x = clampedX;
        s.y = clampedY;
        s.originX = clampedX;
        s.originY = clampedY;
        s.pressed = true;
        s.latchedJustPressed = true;
        s.bufferTimer = PRESS_BUFFER_SEC;
        return;
      }

      // Lock each drag seat to its primary active pointer so palm/second-finger contact never causes a teleport spike.
      if (this.inputMode !== 'one-button' && this.seats[seatIndex]!.activePointerIds.size > 0) {
        return;
      }
      const pType = e.pointerType || 'mouse';
      this.pointerTypeMap.set(e.pointerId, pType);
      const s = this.seats[seatIndex]!;
      s.relativeDrag = this.inputMode === 'drag-halves' && pType === 'touch';
      this.pointerDownForSeat(seatIndex, e.pointerId, rawPt.x, rawPt.y);
    };

    const onCanvasPointerMove = (e: PointerEvent): void => {
      if (!this.active) return;
      if (this.inputMode === 'tap-targets') return;

      if (this.inputMode === 'swipe-lanes') {
        const swipe = this.activeSwipes.get(e.pointerId);
        if (!swipe || swipe.triggered) return;
        e.preventDefault();
        const dx = e.clientX - swipe.startX;
        const dy = e.clientY - swipe.startY;
        const dist = Math.hypot(dx, dy);
        if (dist > swipe.maxDist) {
          swipe.maxDist = dist;
        }
        if (Math.abs(dx) >= SWIPE_THRESHOLD_PX && Math.abs(dx) >= Math.abs(dy) * 0.9) {
          swipe.triggered = true;
          this.enqueueLaneStep(swipe.seatIndex, dx < 0 ? -1 : 1);
        } else if (dy <= -SWIPE_THRESHOLD_PX && Math.abs(dy) > Math.abs(dx)) {
          swipe.triggered = true;
          this.triggerLaneJump(swipe.seatIndex);
        }
        return;
      }

      const seatIndex = this.pointerSeatMap.get(e.pointerId);
      if (seatIndex === undefined) return;
      e.preventDefault();
      const rawPt = this.mapCanvasPointer(e.clientX, e.clientY);
      const s = this.seats[seatIndex]!;
      s.accumDx += rawPt.x - s.x;
      s.accumDy += rawPt.y - s.y;
      s.x = rawPt.x;
      s.y = rawPt.y;
    };

    const onCanvasPointerEnd = (e: PointerEvent): void => {
      if (this.inputMode === 'swipe-lanes') {
        const swipe = this.activeSwipes.get(e.pointerId);
        if (swipe) {
          this.activeSwipes.delete(e.pointerId);
          // Clean quick tap on canvas (no drag/downward swipe/long press) triggers a crisp hop
          const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
          const finalDist = Math.max(
            swipe.maxDist,
            Math.hypot(e.clientX - swipe.startX, e.clientY - swipe.startY),
          );
          if (
            e.type === 'pointerup' &&
            !swipe.triggered &&
            finalDist <= TAP_MAX_DIST_PX &&
            nowMs - swipe.startTimeMs <= TAP_MAX_DURATION_MS &&
            this.active
          ) {
            this.triggerLaneJump(swipe.seatIndex);
          }
        }
        return;
      }
      this.pointerUpById(e.pointerId, e.type === 'pointerup');
    };

    const onKeyDown = (e: KeyboardEvent): void => {
      this.onFirstGesture?.();
      // Never hijack typing inside textareas or inputs (e.g. Feedback modal).
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;

      if (e.code === 'Escape' && this.active) {
        e.preventDefault();
        this.onPauseRequested?.();
        return;
      }
      if (!this.active) return;

      if (this.inputMode === 'swipe-lanes') {
        if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
          e.preventDefault();
          if (!e.repeat) this.enqueueLaneStep(0, -1);
          return;
        }
        if (e.code === 'ArrowRight' || e.code === 'KeyD') {
          e.preventDefault();
          if (!e.repeat) this.enqueueLaneStep(0, 1);
          return;
        }
        if (e.code === 'ArrowUp' || e.code === 'KeyW' || e.code === 'Space') {
          e.preventDefault();
          if (!e.repeat) this.triggerLaneJump(0);
          return;
        }
        return;
      }

      if (this.inputMode === 'tap-targets') {
        return;
      }

      if (this.inputMode === 'one-button') {
        for (let i = 0; i < this.humanCount; i++) {
          const bindings = ONE_BUTTON_KEYS[i];
          if (bindings?.includes(e.code)) {
            e.preventDefault();
            if (!e.repeat) {
              this.keyDownForSeat(i, e.code);
            }
            return;
          }
        }
      } else {
        if (
          e.code === 'KeyW' ||
          e.code === 'KeyA' ||
          e.code === 'KeyS' ||
          e.code === 'KeyD' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight'
        ) {
          e.preventDefault();
          this.pressedDirectionKeys.add(e.code);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent): void => {
      this.pressedDirectionKeys.delete(e.code);
      for (let i = 0; i < this.seats.length; i++) {
        const s = this.seats[i]!;
        if (s.activeKeys.has(e.code)) {
          this.keyUpForSeat(i, e.code);
        }
      }
    };

    const onBlurOrHidden = (): void => {
      this.resetAll();
    };

    const onVisibility = (): void => {
      if (document.hidden) {
        this.resetAll();
      }
    };

    canvas.addEventListener('touchstart', onCanvasTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onCanvasTouchMove, { passive: false });
    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    canvas.addEventListener('pointermove', onCanvasPointerMove);
    canvas.addEventListener('pointerup', onCanvasPointerEnd);
    canvas.addEventListener('pointercancel', onCanvasPointerEnd);
    canvas.addEventListener('lostpointercapture', onCanvasPointerEnd);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlurOrHidden);
    document.addEventListener('visibilitychange', onVisibility);

    this.cleanups.push(() => {
      canvas.removeEventListener('touchstart', onCanvasTouchStart);
      canvas.removeEventListener('touchmove', onCanvasTouchMove);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      canvas.removeEventListener('pointermove', onCanvasPointerMove);
      canvas.removeEventListener('pointerup', onCanvasPointerEnd);
      canvas.removeEventListener('pointercancel', onCanvasPointerEnd);
      canvas.removeEventListener('lostpointercapture', onCanvasPointerEnd);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlurOrHidden);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  private mapCanvasPointer(clientX: number, clientY: number): { x: number; y: number } {
    if (
      this.inputMode !== 'one-button' &&
      typeof this.stage.clientToArenaUnclamped === 'function'
    ) {
      return this.stage.clientToArenaUnclamped(clientX, clientY);
    }
    return this.stage.clientToArena(clientX, clientY);
  }

  private resolveCanvasSeat(arenaX: number, arenaY: number): number | null {
    if (this.inputMode === 'drag-free') {
      if (this.humanCount === 1) {
        return 0;
      }
      if (this.humanCount === 2) {
        return arenaX < ARENA_WIDTH / 2 ? 0 : 1;
      }
      // 3-4P quadrant fallback matching corner joystick layout (accounting for -90° rotated portrait arena)
      const rotated = this.stage.getMetrics().rotatedArena;
      const top = rotated ? arenaX >= ARENA_WIDTH / 2 : arenaY < ARENA_HEIGHT / 2;
      const right = rotated ? arenaY >= ARENA_HEIGHT / 2 : arenaX >= ARENA_WIDTH / 2;
      const idx = top ? (right ? 3 : 2) : right ? 1 : 0;
      return idx < this.humanCount ? idx : null;
    }
    if (this.inputMode === 'tap-targets') {
      if (this.humanCount === 1) {
        return 0;
      }
      return arenaX < ARENA_WIDTH / 2 ? 0 : 1;
    }
    if (this.inputMode === 'drag-halves') {
      if (this.humanCount === 1) {
        return 0;
      }
      return arenaX < ARENA_WIDTH / 2 ? 0 : 1;
    }
    // one-button canvas fallback (lets 1P tap anywhere on screen!)
    if (this.humanCount === 1) {
      return 0;
    }
    if (this.humanCount === 2) {
      const layout = this.stage.getMetrics().layout;
      if (layout === 'portrait') {
        return arenaY >= ARENA_HEIGHT / 2 ? 0 : 1;
      }
      return arenaX < ARENA_WIDTH / 2 ? 0 : 1;
    }
    // 3-4P quadrant fallback if tapping canvas outside corner buttons
    const right = arenaX >= ARENA_WIDTH / 2;
    const top = arenaY < ARENA_HEIGHT / 2;
    const idx = top ? (right ? 3 : 2) : right ? 1 : 0;
    return idx < this.humanCount ? idx : null;
  }

  private pointerDownForSeat(
    seatIndex: number,
    pointerId: number,
    arenaX: number,
    arenaY: number,
  ): void {
    const s = this.seats[seatIndex]!;
    this.pointerSeatMap.set(pointerId, seatIndex);
    const wasDown = s.pressed;
    s.activePointerIds.add(pointerId);
    s.x = arenaX;
    s.y = arenaY;
    if (!wasDown) {
      s.originX = arenaX;
      s.originY = arenaY;
      s.pressed = true;
      s.latchedJustPressed = true;
      s.bufferTimer = PRESS_BUFFER_SEC;
      s.holdSec = 0;
      this.syncSeatButtonVisual(seatIndex, true, false);
    }
  }

  private pointerUpById(pointerId: number, triggerReleaseStrike = true): void {
    const seatIndex = this.pointerSeatMap.get(pointerId);
    if (seatIndex === undefined) return;
    this.pointerSeatMap.delete(pointerId);
    this.pointerTypeMap.delete(pointerId);
    const s = this.seats[seatIndex]!;
    s.activePointerIds.delete(pointerId);
    if (s.activePointerIds.size === 0 && s.activeKeys.size === 0 && s.pressed) {
      s.pressed = false;
      s.latchedJustReleased = true;
      this.syncSeatButtonVisual(seatIndex, false, triggerReleaseStrike && this.active);
    }
  }

  private keyDownForSeat(seatIndex: number, code: string): void {
    const s = this.seats[seatIndex]!;
    const wasDown = s.pressed;
    s.activeKeys.add(code);
    if (!wasDown) {
      s.pressed = true;
      s.latchedJustPressed = true;
      s.bufferTimer = PRESS_BUFFER_SEC;
      s.holdSec = 0;
      this.syncSeatButtonVisual(seatIndex, true, false);
    }
  }

  private keyUpForSeat(seatIndex: number, code: string): void {
    const s = this.seats[seatIndex]!;
    s.activeKeys.delete(code);
    if (s.activePointerIds.size === 0 && s.activeKeys.size === 0 && s.pressed) {
      s.pressed = false;
      s.latchedJustReleased = true;
      this.syncSeatButtonVisual(seatIndex, false, this.active);
    }
  }

  /**
   * Produces canonical SeatInput snapshots for a single 60Hz fixed simulation tick,
   * consuming latched justPressed/justReleased edges and per-step dx/dy deltas cleanly.
   */
  consumeStepInputs(seatCount: number, dt: number): SeatInput[] {
    this.applyKeyboardDragFallback(dt);

    const out: SeatInput[] = [];
    for (let i = 0; i < seatCount; i++) {
      const s = this.seats[i]!;
      const justPressed = s.latchedJustPressed;
      const justReleased = s.latchedJustReleased;
      const bufferedPress = s.bufferTimer > 0;
      const dx = s.accumDx;
      const dy = s.accumDy;
      const laneDelta: -1 | 0 | 1 = s.laneQueue.length > 0 ? (s.laneQueue.shift() ?? 0) : 0;
      const tapPoints = s.tapQueue.length > 0 ? s.tapQueue.splice(0, s.tapQueue.length) : undefined;
      const primaryTap = tapPoints?.[0];

      if (s.pressed) {
        s.holdSec += dt;
      }

      const snapshot: SeatInput = {
        seatIndex: i,
        pressed: s.pressed,
        justPressed: justPressed || Boolean(primaryTap),
        justReleased,
        bufferedPress: bufferedPress || Boolean(primaryTap),
        holdSec: s.holdSec,
        pointerActive: s.activePointerIds.size > 0 || this.hasDirectionKeyForSeat(i),
        x: primaryTap ? primaryTap.x : s.x,
        y: primaryTap ? primaryTap.y : s.y,
        originX: s.originX,
        originY: s.originY,
        dx,
        dy,
        relativeDrag: s.relativeDrag,
        laneDelta,
        tapPoints,
      };

      // Clear latched edges & per-step deltas ONLY upon fixed-step consumption
      s.latchedJustPressed = false;
      s.latchedJustReleased = false;
      s.accumDx = 0;
      s.accumDy = 0;
      if (s.activePointerIds.size === 0) {
        s.relativeDrag = false;
      }
      if (s.bufferTimer > 0) {
        s.bufferTimer = Math.max(0, s.bufferTimer - dt);
      }
      if (!s.pressed) {
        s.holdSec = 0;
      }

      out.push(snapshot);
    }
    return out;
  }

  private hasDirectionKeyForSeat(seatIndex: number): boolean {
    if (this.inputMode === 'drag-free' || this.inputMode === 'drag-halves') {
      if (seatIndex === 0) {
        return (
          this.pressedDirectionKeys.has('KeyW') ||
          this.pressedDirectionKeys.has('KeyA') ||
          this.pressedDirectionKeys.has('KeyS') ||
          this.pressedDirectionKeys.has('KeyD') ||
          (this.humanCount === 1 &&
            (this.pressedDirectionKeys.has('ArrowUp') ||
              this.pressedDirectionKeys.has('ArrowDown') ||
              this.pressedDirectionKeys.has('ArrowLeft') ||
              this.pressedDirectionKeys.has('ArrowRight')))
        );
      }
      if (seatIndex === 1 && this.humanCount >= 2) {
        return (
          this.pressedDirectionKeys.has('ArrowUp') ||
          this.pressedDirectionKeys.has('ArrowDown') ||
          this.pressedDirectionKeys.has('ArrowLeft') ||
          this.pressedDirectionKeys.has('ArrowRight')
        );
      }
    }
    return false;
  }

  private applyKeyboardDragFallback(dt: number): void {
    if (
      this.inputMode === 'one-button' ||
      this.inputMode === 'swipe-lanes' ||
      this.inputMode === 'tap-targets'
    ) {
      return;
    }
    const step = VIRTUAL_KEY_DRAG_SPEED * dt;
    const rotated = this.stage.getMetrics().rotatedArena;
    const toArenaVec = (sx: number, sy: number): { ax: number; ay: number } =>
      rotated ? { ax: -sy, ay: sx } : { ax: sx, ay: sy };

    if (this.inputMode === 'drag-free') {
      let sx0 = 0;
      let sy0 = 0;
      if (this.pressedDirectionKeys.has('KeyA') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowLeft'))) sx0 -= 1;
      if (this.pressedDirectionKeys.has('KeyD') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowRight'))) sx0 += 1;
      if (this.pressedDirectionKeys.has('KeyW') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowUp'))) sy0 -= 1;
      if (this.pressedDirectionKeys.has('KeyS') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowDown'))) sy0 += 1;
      if (sx0 !== 0 || sy0 !== 0) {
        const { ax: vx, ay: vy } = toArenaVec(sx0, sy0);
        const len = Math.hypot(vx, vy);
        const s = this.seats[0]!;
        const dx = (vx / len) * step;
        const dy = (vy / len) * step;
        s.originX = ARENA_WIDTH / 2;
        s.originY = ARENA_HEIGHT / 2;
        s.x = Math.max(0, Math.min(ARENA_WIDTH, s.originX + (vx / len) * 120));
        s.y = Math.max(0, Math.min(ARENA_HEIGHT, s.originY + (vy / len) * 120));
        s.accumDx += dx;
        s.accumDy += dy;
      }

      if (this.humanCount >= 2) {
        let sx1 = 0;
        let sy1 = 0;
        if (this.pressedDirectionKeys.has('ArrowLeft')) sx1 -= 1;
        if (this.pressedDirectionKeys.has('ArrowRight')) sx1 += 1;
        if (this.pressedDirectionKeys.has('ArrowUp')) sy1 -= 1;
        if (this.pressedDirectionKeys.has('ArrowDown')) sy1 += 1;
        if (sx1 !== 0 || sy1 !== 0) {
          const { ax: vx1, ay: vy1 } = toArenaVec(sx1, sy1);
          const len = Math.hypot(vx1, vy1);
          const s1 = this.seats[1]!;
          const dx = (vx1 / len) * step;
          const dy = (vy1 / len) * step;
          s1.originX = ARENA_WIDTH / 2;
          s1.originY = ARENA_HEIGHT / 2;
          s1.x = Math.max(0, Math.min(ARENA_WIDTH, s1.originX + (vx1 / len) * 120));
          s1.y = Math.max(0, Math.min(ARENA_HEIGHT, s1.originY + (vy1 / len) * 120));
          s1.accumDx += dx;
          s1.accumDy += dy;
        }
      }
      return;
    }

    if (this.inputMode === 'drag-halves') {
      // Seat 0: WASD (and Arrows if 1P)
      const s0 = this.seats[0]!;
      let sx0 = 0;
      let sy0 = 0;
      if (this.pressedDirectionKeys.has('KeyA') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowLeft'))) sx0 -= 1;
      if (this.pressedDirectionKeys.has('KeyD') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowRight'))) sx0 += 1;
      if (this.pressedDirectionKeys.has('KeyW') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowUp'))) sy0 -= 1;
      if (this.pressedDirectionKeys.has('KeyS') || (this.humanCount === 1 && this.pressedDirectionKeys.has('ArrowDown'))) sy0 += 1;
      if (sx0 !== 0 || sy0 !== 0) {
        const { ax: vx0, ay: vy0 } = toArenaVec(sx0, sy0);
        const len = Math.hypot(vx0, vy0);
        const dx = (vx0 / len) * step;
        const dy = (vy0 / len) * step;
        s0.x = Math.max(20, Math.min(ARENA_WIDTH / 2 - 20, s0.x + dx));
        s0.y = Math.max(20, Math.min(ARENA_HEIGHT - 20, s0.y + dy));
        s0.accumDx += dx;
        s0.accumDy += dy;
      }

      if (this.humanCount >= 2) {
        const s1 = this.seats[1]!;
        let sx1 = 0;
        let sy1 = 0;
        if (this.pressedDirectionKeys.has('ArrowLeft')) sx1 -= 1;
        if (this.pressedDirectionKeys.has('ArrowRight')) sx1 += 1;
        if (this.pressedDirectionKeys.has('ArrowUp')) sy1 -= 1;
        if (this.pressedDirectionKeys.has('ArrowDown')) sy1 += 1;
        if (sx1 !== 0 || sy1 !== 0) {
          const { ax: vx1, ay: vy1 } = toArenaVec(sx1, sy1);
          const len = Math.hypot(vx1, vy1);
          const dx = (vx1 / len) * step;
          const dy = (vy1 / len) * step;
          s1.x = Math.max(ARENA_WIDTH / 2 + 20, Math.min(ARENA_WIDTH - 20, s1.x + dx));
          s1.y = Math.max(20, Math.min(ARENA_HEIGHT - 20, s1.y + dy));
          s1.accumDx += dx;
          s1.accumDy += dy;
        }
      }
    }
  }

  destroy(): void {
    for (const cleanup of this.boundElements.values()) cleanup();
    this.boundElements.clear();
    for (const fn of this.cleanups) fn();
    this.cleanups.length = 0;
  }
}
