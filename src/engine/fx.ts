import { getVikingSpec, PALETTE } from '../art/palette.ts';
import type { GameEvent } from '../games/types.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'circle' | 'rect' | 'star';
  rotation: number;
  spin: number;
}

interface ScorePopup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface CelebrationWave {
  delaySec: number;
  nx: number; // normalized viewport x [0..1]
  ny: number; // normalized viewport y [0..1]
  count: number;
  colors: readonly string[];
}

interface ScreenParticle {
  nx: number;
  ny: number;
  vx: number; // normalized screen units / sec
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  gravity: number;
  shape: 'rect' | 'star';
  rotation: number;
  spin: number;
}

export class FxSystem {
  private particles: Particle[] = [];
  private screenParticles: ScreenParticle[] = [];
  private popups: ScorePopup[] = [];
  private celebrationWaves: CelebrationWave[] = [];
  private shakeMag = 0;
  private shakePhase = 0;
  private hitstopSec = 0;

  clear(): void {
    this.particles = [];
    this.screenParticles = [];
    this.popups = [];
    this.celebrationWaves = [];
    this.shakeMag = 0;
    this.hitstopSec = 0;
  }

  consumeHitstop(dt: number): boolean {
    if (this.hitstopSec > 0) {
      this.hitstopSec = Math.max(0, this.hitstopSec - dt);
      return true;
    }
    return false;
  }

  getShakeOffset(): { x: number; y: number } {
    if (this.shakeMag < 0.25) return { x: 0, y: 0 };
    return {
      x: Math.cos(this.shakePhase * 39) * this.shakeMag,
      y: Math.sin(this.shakePhase * 47) * this.shakeMag,
    };
  }

  handleEvent(event: GameEvent): void {
    switch (event.type) {
      case 'score': {
        const spec = getVikingSpec(event.seatIndex);
        const x = event.x ?? 500;
        const y = event.y ?? 310;
        const text = event.label ?? (event.delta >= 0 ? `+${event.delta}` : `${event.delta}`);
        this.popups.push({
          x,
          y,
          text,
          color: spec.color,
          life: 0.75,
          maxLife: 0.75,
        });
        this.spawnBurst(x, y, 10, PALETTE.gold, 'star', 190);
        break;
      }
      case 'hit': {
        const intensity = event.intensity ?? 1;
        this.shakeMag = Math.max(this.shakeMag, 6 * intensity);
        this.hitstopSec = Math.max(this.hitstopSec, event.hitstopSec ?? 0.045);
        this.spawnBurst(event.x, event.y, 12, event.color ?? PALETTE.goldLight, 'circle', 240);
        break;
      }
      case 'bonk': {
        const intensity = event.intensity ?? 1;
        this.shakeMag = Math.max(this.shakeMag, 7 * intensity);
        this.hitstopSec = Math.max(this.hitstopSec, 0.04);
        this.spawnBurst(event.x, event.y, 10, PALETTE.snow, 'circle', 210);
        this.spawnBurst(event.x, event.y, 5, PALETTE.gold, 'star', 160);
        break;
      }
      case 'splash': {
        this.spawnBurst(event.x, event.y, 14, event.color ?? PALETTE.fjordFoam, 'circle', 220, 380);
        break;
      }
      case 'snow': {
        this.spawnBurst(event.x, event.y, event.count ?? 10, PALETTE.snow, 'circle', 160, 120);
        break;
      }
      case 'sparkle': {
        this.spawnBurst(event.x, event.y, event.count ?? 10, event.color ?? PALETTE.gold, 'star', 180, 40);
        break;
      }
      case 'frenzy_start': {
        this.spawnConfetti(500, 120, 26);
        this.shakeMag = Math.max(this.shakeMag, 5);
        break;
      }
      case 'horn': {
        if (event.kind === 'finish' || event.kind === 'goal') {
          this.spawnConfetti(500, 200, 34);
        }
        break;
      }
      default:
        break;
    }
  }

  spawnConfetti(
    x: number,
    y: number,
    count: number,
    palette?: readonly string[],
  ): void {
    const colors =
      palette && palette.length > 0
        ? palette
        : [PALETTE.gold, '#E5484D', '#2563EB', '#0D9488', PALETTE.snow];
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (i % 3) * 0.17;
      const speed = 135 + (i % 5) * 48;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 110,
        size: 7 + (i % 4) * 2.2,
        color: colors[i % colors.length] ?? PALETTE.gold,
        life: 1.05 + (i % 4) * 0.18,
        maxLife: 1.55,
        gravity: 235,
        shape: i % 5 === 0 ? 'star' : 'rect',
        rotation: angle,
        spin: (i % 2 === 0 ? 1 : -1) * 7,
      });
    }
  }

  private spawnScreenConfetti(
    nx: number,
    ny: number,
    count: number,
    palette: readonly string[],
  ): void {
    for (let i = 0; i < count; i++) {
      const spread = -Math.PI * 0.92 + (Math.PI * 0.84 * i) / Math.max(1, count - 1) + (i % 3) * 0.08;
      const speed = 0.24 + (i % 5) * 0.085;
      this.screenParticles.push({
        nx,
        ny,
        vx: Math.cos(spread) * speed * (nx < 0.35 ? 1.15 : nx > 0.65 ? 1.15 : 1),
        vy: Math.sin(spread) * speed - 0.12,
        size: 8 + (i % 4) * 2.5,
        color: palette[i % palette.length] ?? PALETTE.gold,
        life: 1.45 + (i % 4) * 0.22,
        maxLife: 2.1,
        gravity: 0.42,
        shape: i % 4 === 0 ? 'star' : 'rect',
        rotation: spread,
        spin: (i % 2 === 0 ? 1 : -1) * 6.5,
      });
    }
  }

  /**
   * Triggers celebratory viewport-wide confetti & golden star bursts around the Podium overlay.
   * Safe to call after the clean pre-overlay gameplay snapshot has been captured.
   */
  celebratePodium(opts: { isCupFinal: boolean; winnerColors: readonly string[] }): void {
    const colors = [
      PALETTE.gold,
      PALETTE.goldLight,
      ...opts.winnerColors,
      PALETTE.snow,
    ];
    this.spawnScreenConfetti(0.16, 0.16, opts.isCupFinal ? 24 : 16, colors);
    this.spawnScreenConfetti(0.84, 0.16, opts.isCupFinal ? 24 : 16, colors);
    this.spawnScreenConfetti(0.5, 0.11, opts.isCupFinal ? 22 : 12, colors);

    if (opts.isCupFinal) {
      this.celebrationWaves.push(
        { delaySec: 0.42, nx: 0.22, ny: 0.24, count: 22, colors },
        { delaySec: 0.52, nx: 0.78, ny: 0.24, count: 22, colors },
        { delaySec: 1.05, nx: 0.5, ny: 0.14, count: 28, colors },
      );
    } else {
      this.celebrationWaves.push({
        delaySec: 0.45,
        nx: 0.5,
        ny: 0.14,
        count: 18,
        colors,
      });
    }
  }

  private spawnBurst(
    x: number,
    y: number,
    count: number,
    color: string,
    shape: Particle['shape'],
    maxSpeed: number,
    gravity = 180,
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (i % 3) * 0.21;
      const speed = maxSpeed * (0.45 + ((i * 37) % 10) / 16);
      const maxLife = 0.36 + ((i * 19) % 10) * 0.03;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 35,
        size: 5 + (i % 4) * 2.2,
        color,
        life: maxLife,
        maxLife,
        gravity,
        shape,
        rotation: angle,
        spin: (i % 2 === 0 ? 1 : -1) * 5,
      });
    }
  }

  update(dt: number): void {
    this.shakePhase += dt;
    this.shakeMag *= Math.pow(0.001, dt);
    if (this.shakeMag < 0.2) this.shakeMag = 0;

    for (let i = this.celebrationWaves.length - 1; i >= 0; i--) {
      const wave = this.celebrationWaves[i]!;
      wave.delaySec -= dt;
      if (wave.delaySec <= 0) {
        this.spawnScreenConfetti(wave.nx, wave.ny, wave.count, wave.colors);
        this.celebrationWaves.splice(i, 1);
      }
    }

    for (let i = this.screenParticles.length - 1; i >= 0; i--) {
      const sp = this.screenParticles[i]!;
      sp.life -= dt;
      if (sp.life <= 0) {
        this.screenParticles.splice(i, 1);
        continue;
      }
      sp.vy += sp.gravity * dt;
      sp.nx += sp.vx * dt;
      sp.ny += sp.vy * dt;
      sp.rotation += sp.spin * dt;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i]!;
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      pop.y -= 55 * dt;
    }
  }

  render(ctx: CanvasRenderingContext2D, rotatedArena = false): void {
    ctx.save();
    for (const p of this.particles) {
      const t = Math.max(0, Math.min(1, p.life / p.maxLife));
      ctx.save();
      ctx.globalAlpha = t;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.6;
      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * (0.4 + 0.6 * t), 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size * 0.35, p.size, p.size * 0.7);
      } else {
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5;
          const rad = k % 2 === 0 ? p.size : p.size * 0.45;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '800 28px system-ui, -apple-system, sans-serif';
    for (const pop of this.popups) {
      const t = Math.max(0, Math.min(1, pop.life / pop.maxLife));
      ctx.save();
      ctx.globalAlpha = t;
      ctx.translate(pop.x, pop.y);
      if (rotatedArena) {
        ctx.rotate(Math.PI / 2);
      }
      ctx.lineWidth = 5;
      ctx.strokeStyle = PALETTE.outline;
      ctx.strokeText(pop.text, 0, 0);
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, 0, 0);
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Renders viewport-space celebration confetti across the full CSS canvas
   * so confetti frames the Podium cleanly on both portrait phones and landscape iPads.
   */
  renderScreenConfetti(ctx: CanvasRenderingContext2D, cssWidth: number, cssHeight: number): void {
    if (this.screenParticles.length === 0) return;
    ctx.save();
    for (const p of this.screenParticles) {
      const t = Math.max(0, Math.min(1, p.life / p.maxLife));
      const px = p.nx * cssWidth;
      const py = p.ny * cssHeight;
      ctx.save();
      ctx.globalAlpha = Math.min(1, t * 1.4);
      ctx.translate(px, py);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.6;
      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size * 0.36, p.size, p.size * 0.72);
        ctx.strokeRect(-p.size / 2, -p.size * 0.36, p.size, p.size * 0.72);
      } else {
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = (k * Math.PI) / 5;
          const rad = k % 2 === 0 ? p.size * 0.8 : p.size * 0.38;
          if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
          else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.restore();
  }
}
