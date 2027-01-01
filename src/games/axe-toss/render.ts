import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  AXE_BAY_TOP_Y,
  AXE_THROW_COOLDOWN_SEC,
  type AxeSeatState,
  type AxeTossState,
  type TargetImpactFx,
  type ThrownAxe,
  type WaterSplashFx,
  type WoodenTarget,
} from './types.ts';

function drawNorseThrowingAxe(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rotation: number,
  scale: number,
  accentColor: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.scale(scale, scale);

  // Wooden handle (birch haft)
  ctx.beginPath();
  ctx.roundRect(-4.5, -24, 9, 46, 4);
  ctx.fillStyle = PALETTE.woodBirch;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Player-colored leather grip wrap on handle
  ctx.fillStyle = accentColor;
  ctx.fillRect(-4.5, 4, 9, 12);
  ctx.strokeRect(-4.5, 4, 9, 12);

  // Rounded Norse crescent target-axe blade
  ctx.beginPath();
  ctx.moveTo(2, -18);
  ctx.quadraticCurveTo(22, -26, 22, -8);
  ctx.quadraticCurveTo(22, 6, 4, 2);
  ctx.lineTo(2, -6);
  ctx.closePath();
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Bright polished blade edge glint
  ctx.beginPath();
  ctx.moveTo(18, -19);
  ctx.quadraticCurveTo(22, -9, 17, -1);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Brass cap stud
  ctx.beginPath();
  ctx.arc(0, -19, 4, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.restore();
}

function drawTargetBayEnvironment(
  ctx: CanvasRenderingContext2D,
  frenzy: boolean,
  timeSec: number,
): void {
  ctx.save();

  // 1. Full-viewport top-down sunlit Nordic fjord harbor water (matches Shield Bash & Longboat Drums)
  const waterGrad = ctx.createRadialGradient(
    ARENA_WIDTH * 0.5,
    260,
    70,
    ARENA_WIDTH * 0.5,
    300,
    1120,
  );
  if (frenzy) {
    waterGrad.addColorStop(0, '#56CAE8');
    waterGrad.addColorStop(0.38, '#3294CE');
    waterGrad.addColorStop(0.74, '#216AA6');
    waterGrad.addColorStop(1, '#164A7E');
  } else {
    waterGrad.addColorStop(0, '#46B9DD');
    waterGrad.addColorStop(0.38, '#2B85BE');
    waterGrad.addColorStop(0.74, '#1E5E97');
    waterGrad.addColorStop(1, '#144372');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // 2. Organic curved sunlit water caustic wavelets across the fjord harbor expanse
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 236, 174, 0.25)'
    : 'rgba(216, 241, 252, 0.20)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 22; row++) {
    const baseY = 48 + row * 76;
    const shift = Math.sin(timeSec * 1.15 + row * 0.85) * 26;
    for (let col = -5; col <= 11; col++) {
      const x = col * 170 + ((row & 1) * 85) + shift - 20;
      const waveLen = 36 + (((row * 5 + col * 3) & 3) * 11);
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + waveLen * 0.5, baseY - 6, x + waveLen, baseY);
      ctx.stroke();
    }
  }

  // 3. Soft shimmering horizontal current guides along the 3 target lanes
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 236, 174, 0.24)'
    : 'rgba(216, 241, 252, 0.24)';
  ctx.lineWidth = 2.6;
  ctx.setLineDash([18, 22]);
  ctx.lineDashOffset = -timeSec * 14;
  for (const ly of [142, 250, 365]) {
    ctx.beginPath();
    ctx.moveTo(64, ly + 22);
    ctx.lineTo(ARENA_WIDTH - 64, ly + 22);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // 4. Floating timber harbor boom logs & mooring ropes flanking the left/right bay boundaries
  for (const bx of [46, ARENA_WIDTH - 46]) {
    // Submerged shadow under floating timber log
    ctx.fillStyle = 'rgba(14, 38, 68, 0.34)';
    ctx.beginPath();
    ctx.roundRect(bx - 10, 128, 20, 266, 9);
    ctx.fill();

    // Soft water foam beside log
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(bx - 13, 124, 26, 268, 11);
    ctx.stroke();

    // Connecting nautical rope between harbor buoy posts
    ctx.strokeStyle = PALETTE.woodBirch;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(bx, 136);
    ctx.lineTo(bx, 386);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(bx - 3, 136);
    ctx.lineTo(bx - 3, 386);
    ctx.moveTo(bx + 3, 136);
    ctx.lineTo(bx + 3, 386);
    ctx.stroke();

    // Wooden harbor buoy posts marking range left/right borders
    for (const by of [142, 250, 365]) {
      const bob = Math.sin(timeSec * 3.2 + by * 0.05) * 2.5;
      // Water ripple around post
      ctx.beginPath();
      ctx.ellipse(bx, by + 20, 18, 7, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(216, 241, 252, 0.62)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Wooden range post
      ctx.fillStyle = PALETTE.woodPine;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(bx - 9, by - 14 + bob, 18, 34, 5);
      ctx.fill();
      ctx.stroke();
      // Gold/cream painted buoy cap
      ctx.fillStyle = by === 142 || frenzy ? PALETTE.gold : PALETTE.parchment;
      ctx.beginPath();
      ctx.roundRect(bx - 10, by - 16 + bob, 20, 9, 4);
      ctx.fill();
      ctx.stroke();
    }
  }

  // 5. Soft submerged water shadow + lapping foam along the Viking pier edge
  ctx.fillStyle = 'rgba(14, 38, 68, 0.34)';
  ctx.beginPath();
  ctx.roundRect(38, 480, ARENA_WIDTH - 76, 36, 16);
  ctx.fill();

  const foamPulse = 0.45 + Math.sin(timeSec * 2.6) * 0.14;
  ctx.strokeStyle = `rgba(216, 241, 252, ${foamPulse.toFixed(3)})`;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(54, 486);
  ctx.lineTo(ARENA_WIDTH - 54, 486);
  ctx.stroke();

  if (frenzy) {
    // Subtle golden harbor edge glow during Fjord Frenzy
    const glow = 0.25 + Math.sin(timeSec * 7) * 0.12;
    ctx.strokeStyle = `rgba(246, 195, 67, ${glow.toFixed(3)})`;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.roundRect(30, AXE_BAY_TOP_Y - 4, ARENA_WIDTH - 60, 412, 22);
    ctx.stroke();
  }

  ctx.restore();
}

function drawWoodenTarget(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  target: WoodenTarget,
  frenzy: boolean,
  timeSec: number,
): void {
  if (!target.alive) return;

  const scale = Math.min(1, 0.25 + target.popIn * 0.75);
  const r = target.radius;

  ctx.save();
  ctx.translate(target.x, target.y);
  ctx.scale(scale, scale);

  // Submerged water shadow grounding every floating target into the fjord harbor
  ctx.beginPath();
  ctx.ellipse(0, r + 15, r * 1.05, 12, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(14, 38, 68, 0.30)';
  ctx.fill();

  // Floating wooden wave raft / wooden piling underneath target
  if (target.kind === 'shield') {
    // Sturdy wooden fjord post & water ring
    ctx.beginPath();
    ctx.ellipse(0, r + 16, r * 0.85, 10, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.65)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    ctx.fillStyle = PALETTE.woodDark;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(-10, r * 0.35, 20, r * 0.9, 4);
    ctx.fill();
    ctx.stroke();

    // Painted wooden Nordic shield target (+1)
    art.drawWoodenShield(ctx, 0, 0, r, '#2B6CB0', PALETTE.parchment, Math.sin(target.bobPhase) * 0.08);
  } else if (target.kind === 'bullseye') {
    // Floating wooden raft base with water wake
    ctx.beginPath();
    ctx.ellipse(0, r + 8, r * 1.15, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(216, 241, 252, 0.45)';
    ctx.fill();

    ctx.fillStyle = PALETTE.woodPine;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-r * 0.95, r * 0.65, r * 1.9, 14, 6);
    ctx.fill();
    ctx.stroke();

    // Concentric painted wooden bullseye target (+2)
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    const rings: readonly [number, string][] = [
      [r * 0.84, '#E5484D'],
      [r * 0.58, PALETTE.parchment],
      [r * 0.33, '#E5484D'],
      [r * 0.14, PALETTE.gold],
    ];
    for (const [rad, fill] of rings) {
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  } else {
    // Fast-gliding GOLDEN floating wooden shield (+3 / +6 in Frenzy!)
    const pulse = 1 + Math.sin(timeSec * 10 + target.id) * 0.08;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.32 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(246, 195, 67, 0.34)';
    ctx.fill();

    // Water wake behind raft
    const wakeDir = target.vx >= 0 ? -1 : 1;
    ctx.strokeStyle = 'rgba(255, 247, 230, 0.72)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(wakeDir * r * 0.7, r * 0.82);
    ctx.lineTo(wakeDir * r * 1.75, r * 0.82);
    ctx.stroke();

    // Golden-trimmed wooden wave raft
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-r * 1.05, r * 0.62, r * 2.1, 14, 6);
    ctx.fill();
    ctx.stroke();

    art.drawWoodenShield(
      ctx,
      0,
      0,
      r,
      PALETTE.gold,
      PALETTE.goldLight,
      timeSec * (target.vx >= 0 ? 1.8 : -1.8),
    );
    art.drawEmblem(ctx, 'star', 0, 0, r * 0.44, PALETTE.parchment, PALETTE.outline);
  }

  // Universal numeric points pill (+1 / +2 / +3, doubled in Frenzy — zero English text!)
  const pts = frenzy ? target.basePoints * 2 : target.basePoints;
  ctx.beginPath();
  ctx.roundRect(r * 0.42, -r * 1.16, 32, 20, 9);
  ctx.fillStyle = frenzy || target.kind === 'golden' ? PALETTE.gold : PALETTE.parchment;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.fillStyle = PALETTE.outline;
  ctx.font = '900 13px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`+${pts}`, r * 0.42 + 16, -r * 1.16 + 10);

  ctx.restore();
}

function isAimingNearTarget(seat: AxeSeatState, targets: readonly WoodenTarget[]): boolean {
  const dx = Math.cos(seat.aimAngle);
  const dy = Math.sin(seat.aimAngle);
  const ox = seat.pierX;
  const oy = seat.pierY - 34;

  for (const t of targets) {
    if (!t.alive) continue;
    const rx = t.x - ox;
    const ry = t.y - oy;
    const proj = rx * dx + ry * dy;
    if (proj <= 0) continue;
    const perp = Math.abs(rx * dy - ry * dx);
    if (perp <= t.hitRadius * 0.92) {
      return true;
    }
  }
  return false;
}

function drawAimFan(
  ctx: CanvasRenderingContext2D,
  seat: AxeSeatState,
  targets: readonly WoodenTarget[],
): void {
  const spec = getVikingSpec(seat.seatIndex);
  const ox = seat.pierX;
  const oy = seat.pierY - 36;
  const fanR = 132;
  const rayLen = 215;
  const locked = isAimingNearTarget(seat, targets);

  ctx.save();
  // Translucent sweep cone
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.arc(
    ox,
    oy,
    fanR,
    seat.centerAngle - seat.halfSweep,
    seat.centerAngle + seat.halfSweep,
  );
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 247, 230, 0.11)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.25)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Dotted aim trajectory arrow
  const ex = ox + Math.cos(seat.aimAngle) * rayLen;
  const ey = oy + Math.sin(seat.aimAngle) * rayLen;

  ctx.lineCap = 'round';
  ctx.setLineDash([10, 11]);
  ctx.beginPath();
  ctx.moveTo(ox + Math.cos(seat.aimAngle) * 28, oy + Math.sin(seat.aimAngle) * 28);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = locked ? 8 : 6.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(ox + Math.cos(seat.aimAngle) * 28, oy + Math.sin(seat.aimAngle) * 28);
  ctx.lineTo(ex, ey);
  ctx.strokeStyle = locked ? PALETTE.goldLight : spec.color;
  ctx.lineWidth = locked ? 4.8 : 3.8;
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp arrowhead tip
  ctx.translate(ex, ey);
  ctx.rotate(seat.aimAngle);
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-7, -10);
  ctx.lineTo(-3, 0);
  ctx.lineTo(-7, 10);
  ctx.closePath();
  ctx.fillStyle = locked ? PALETTE.gold : spec.color;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.restore();
}

function drawPierAndVikings(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  state: AxeTossState,
): void {
  // Wooden dock pilings under pier
  ctx.save();
  ctx.fillStyle = PALETTE.woodDark;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  for (const px of [95, 290, 500, 710, 905]) {
    ctx.beginPath();
    ctx.roundRect(px - 11, 476, 22, 34, 5);
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();

  // Main wooden Viking pier across the bottom (safe zone, y >= 492)
  art.drawWoodenPanel(ctx, 44, 492, ARENA_WIDTH - 88, ARENA_HEIGHT - 498, 20);

  // Aim fans drawn above water & pier
  for (const seat of state.seats) {
    drawAimFan(ctx, seat, state.targets);
  }

  // 4 Vikings standing cheerfully along the pier
  for (const seat of state.seats) {
    const spec = getVikingSpec(seat.seatIndex);
    const jump = Math.sin(seat.bounce * Math.PI) * 16;
    const recoilY = seat.throwAnim > 0 ? Math.sin(seat.throwAnim * Math.PI) * 7 : 0;
    const mood = seat.cheerTimer > 0 ? 'cheer' : 'focused';

    art.drawVikingAvatar(ctx, {
      x: seat.pierX,
      y: seat.pierY - jump + recoilY,
      radius: 36,
      seatIndex: seat.seatIndex,
      mood,
      squashX: 1 + seat.bounce * 0.12,
      squashY: 1 - seat.bounce * 0.08,
      glow: seat.streak >= 3 || state.frenzy,
    });

    // Small ready-to-throw wooden axe tucked beside Viking when cooldown is ready
    if (seat.cooldown <= 0.06) {
      drawNorseThrowingAxe(
        ctx,
        seat.pierX + 34,
        seat.pierY - 12 - jump,
        seat.aimAngle + Math.PI / 2,
        0.58,
        spec.color,
      );
    } else {
      // Subtle radial throw cooldown indicator
      const ratio = Math.max(0, Math.min(1, 1 - seat.cooldown / AXE_THROW_COOLDOWN_SEC));
      ctx.save();
      ctx.beginPath();
      ctx.arc(seat.pierX + 34, seat.pierY - 10, 12, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.strokeStyle = spec.color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Score & streak badge on pier beneath Viking (zero English text!)
    ctx.save();
    ctx.fillStyle = spec.color;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(seat.pierX - 38, seat.pierY + 34, 76, 24, 11);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textOnColor;
    ctx.font = '900 15px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${spec.emblemSymbol} ${seat.score}`, seat.pierX, seat.pierY + 46);

    if (seat.streak >= 2) {
      const stars = Math.min(3, seat.streak);
      for (let i = 0; i < stars; i++) {
        art.drawEmblem(
          ctx,
          'star',
          seat.pierX - 38 - 10 - i * 11,
          seat.pierY + 46,
          5.5,
          PALETTE.gold,
          PALETTE.outline,
        );
      }
    }
    ctx.restore();
  }
}

function drawSplashes(ctx: CanvasRenderingContext2D, splashes: readonly WaterSplashFx[]): void {
  for (const sp of splashes) {
    const progress = 1 - Math.max(0, sp.timer / sp.maxTimer);
    const alpha = 1 - progress;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = PALETTE.fjordFoam;
    ctx.lineWidth = 3.5 * (1 - progress * 0.5);
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y, 12 + progress * 34, 5 + progress * 14, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

function drawImpacts(ctx: CanvasRenderingContext2D, impacts: readonly TargetImpactFx[]): void {
  for (const imp of impacts) {
    const progress = 1 - Math.max(0, imp.timer / imp.maxTimer);
    const alpha = 1 - progress;
    const spec = getVikingSpec(imp.seatIndex);

    ctx.save();
    ctx.globalAlpha = alpha;

    // Bullseye hit shockwave ring
    ctx.beginPath();
    ctx.arc(imp.x, imp.y, 16 + progress * 44, 0, Math.PI * 2);
    ctx.strokeStyle = imp.kind === 'golden' ? PALETTE.gold : PALETTE.parchment;
    ctx.lineWidth = 5 * (1 - progress * 0.6);
    ctx.stroke();

    // Wood-chip splinters popping outward
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6 + 0.3;
      const dist = 10 + progress * 42;
      ctx.save();
      ctx.translate(imp.x + Math.cos(a) * dist, imp.y + Math.sin(a) * dist);
      ctx.rotate(a + progress * 4);
      ctx.fillStyle = i % 2 === 0 ? PALETTE.woodBirch : PALETTE.woodPine;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 1.6;
      ctx.fillRect(-5, -2.5, 10, 5);
      ctx.strokeRect(-5, -2.5, 10, 5);
      ctx.restore();
    }

    // Embedded / bouncing axe visual on the wooden target
    if (progress < 0.72) {
      drawNorseThrowingAxe(
        ctx,
        imp.x,
        imp.y,
        imp.angle + progress * 0.4,
        0.92 * (1 - progress * 0.25),
        spec.color,
      );
    }

    ctx.restore();
  }
}

function drawThrownAxes(ctx: CanvasRenderingContext2D, axes: readonly ThrownAxe[]): void {
  for (const axe of axes) {
    const spec = getVikingSpec(axe.seatIndex);
    // Color-coded motion streak behind spinning axe
    ctx.save();
    ctx.strokeStyle = spec.color;
    ctx.globalAlpha = 0.48;
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(axe.x, axe.y);
    ctx.lineTo(axe.x - axe.vx * 0.045, axe.y - axe.vy * 0.045);
    ctx.stroke();
    ctx.restore();

    drawNorseThrowingAxe(ctx, axe.x, axe.y, axe.rotation, 0.96, spec.color);
  }
}

export function renderAxeToss(
  ctx: CanvasRenderingContext2D,
  state: AxeTossState,
  view: RenderView,
  art: NorseArt,
): void {
  const t = view.timeSec;

  // Target bay water frame & buoy posts
  drawTargetBayEnvironment(ctx, state.frenzy, t);

  // Expanding water splashes from misses
  drawSplashes(ctx, state.splashes);

  // Wooden targets & floating wooden shields
  for (const target of state.targets) {
    drawWoodenTarget(ctx, art, target, state.frenzy, t);
  }

  // Wood-thunk impact bursts
  drawImpacts(ctx, state.impacts);

  // Pier, aim fans, and 4 Vikings
  drawPierAndVikings(ctx, art, state);

  // Spinning thrown axes in flight
  drawThrownAxes(ctx, state.axes);

  // Fjord Frenzy golden x2 emblem at top center of bay (pure numeric symbol!)
  if (state.frenzy) {
    const pulse = 1 + Math.sin(t * 9) * 0.08;
    ctx.save();
    ctx.translate(ARENA_WIDTH / 2, AXE_BAY_TOP_Y + 14);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.roundRect(-34, -16, 68, 32, 14);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×2', 0, 1);
    ctx.restore();
  }
}

export function renderAxeTossCardArt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  art: NorseArt,
): void {
  // Cohesive top-down sunlit fjord harbor water matching in-game bay
  const waterGrad = ctx.createRadialGradient(w * 0.5, h * 0.48, 12, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  waterGrad.addColorStop(0, '#46B9DD');
  waterGrad.addColorStop(0.58, '#2A84BD');
  waterGrad.addColorStop(1, '#164A7E');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.26)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const [rx, ry, len] of [
    [w * 0.08, h * 0.22, 24],
    [w * 0.76, h * 0.26, 22],
    [w * 0.12, h * 0.78, 26],
    [w * 0.74, h * 0.82, 24],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.quadraticCurveTo(rx + len * 0.5, ry - 4, rx + len, ry);
    ctx.stroke();
  }
  ctx.restore();

  // Wooden fjord post & concentric painted wooden bullseye shield (strictly non-violent target practice!)
  const cx = w * 0.5;
  const cy = h * 0.52;
  const r = Math.min(w, h) * 0.28;

  ctx.save();
  ctx.fillStyle = PALETTE.woodDark;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(cx - 7, cy + r * 0.4, 14, h * 0.34, 4);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Outer wooden shield rim & bullseye rings
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.woodBirch;
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  const rings: readonly [number, string][] = [
    [r * 0.84, '#E5484D'],
    [r * 0.58, PALETTE.parchment],
    [r * 0.34, '#E5484D'],
    [r * 0.15, PALETTE.gold],
  ];
  for (const [rad, fill] of rings) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }
  ctx.restore();

  // Spinning Norse wooden-handled throwing axe sticking right into the wooden bullseye!
  drawNorseThrowingAxe(ctx, cx + r * 0.42, cy - r * 0.28, -0.78, Math.min(w, h) / 145, '#2563EB');

  // Crisp gold impact sparkle
  art.drawEmblem(ctx, 'star', cx - r * 0.55, cy - r * 0.55, Math.min(w, h) * 0.08, PALETTE.gold, PALETTE.outline);
}
