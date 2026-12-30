export const FIXED_DT = 1 / 60;
const MAX_FRAME_DT = 0.1;
const MAX_STEPS_PER_FRAME = 5;

export interface LoopCallbacks {
  onFixedStep(dt: number): void;
  onRender(alpha: number, frameDt: number, elapsedSec: number): void;
}

export class FixedTimestepLoop {
  private readonly callbacks: LoopCallbacks;
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private accumulator = 0;
  private elapsedSec = 0;
  private running = false;

  constructor(callbacks: LoopCallbacks) {
    this.callbacks = callbacks;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTimestamp = performance.now();
    this.accumulator = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  stop(): void {
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  resetAccumulator(): void {
    this.accumulator = 0;
    this.lastTimestamp = performance.now();
  }

  private readonly tick = (now: number): void => {
    if (!this.running) return;

    const rawDt = Math.max(0, (now - this.lastTimestamp) / 1000);
    this.lastTimestamp = now;
    const frameDt = Math.min(MAX_FRAME_DT, rawDt);
    this.elapsedSec += frameDt;
    this.accumulator += frameDt;

    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < MAX_STEPS_PER_FRAME) {
      this.callbacks.onFixedStep(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps++;
    }
    if (steps === MAX_STEPS_PER_FRAME && this.accumulator > FIXED_DT) {
      this.accumulator = 0;
    }

    const alpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
    this.callbacks.onRender(alpha, frameDt, this.elapsedSec);

    this.rafId = requestAnimationFrame(this.tick);
  };
}
