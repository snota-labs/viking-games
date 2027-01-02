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
  for (let row = -16; row <= 24; row++) {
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

function drawStylizedPine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
  frenzy: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft ground shadow
  ctx.beginPath();
  ctx.ellipse(2, 6, 20, 8, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 38, 48, 0.28)';
  ctx.fill();

  // Trunk
  ctx.fillStyle = PALETTE.woodDark;
  ctx.fillRect(-4, -4, 8, 12);

  // Layered spruce tiers
  const layers: readonly [number, number, string][] = [
    [-2, 22, '#24664B'],
    [-16, 18, '#2D7D5B'],
    [-29, 13, '#3B966E'],
  ];
  for (const [ly, hw, fill] of layers) {
    ctx.beginPath();
    ctx.moveTo(0, ly - 18);
    ctx.lineTo(hw, ly + 4);
    ctx.lineTo(-hw, ly + 4);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Snow/golden sun crown highlight
  ctx.beginPath();
  ctx.moveTo(0, -47);
  ctx.lineTo(7, -33);
  ctx.lineTo(0, -35);
  ctx.lineTo(-7, -33);
  ctx.closePath();
  ctx.fillStyle = frenzy ? '#FEF3C7' : PALETTE.snow;
  ctx.fill();

  ctx.restore();
}

function traceFjordShorePath(
  ctx: CanvasRenderingContext2D,
  yOffset: number,
  topY: number,
): void {
  // Sweeping sheltered Nordic harbor cove curving continuously from left headland -> cove -> right headland
  ctx.beginPath();
  ctx.moveTo(-180, topY);
  ctx.lineTo(-180, -145 + yOffset);
  ctx.bezierCurveTo(20, -148 + yOffset, 165, -182 + yOffset, 305, -242 + yOffset);
  ctx.bezierCurveTo(418, -288 + yOffset, 580, -292 + yOffset, 695, -244 + yOffset);
  ctx.bezierCurveTo(830, -188 + yOffset, 960, -152 + yOffset, 1180, -145 + yOffset);
  ctx.lineTo(1180, topY);
  ctx.closePath();
}

function drawPortraitFjordScenery(
  ctx: CanvasRenderingContext2D,
  view: RenderView,
  frenzy: boolean,
  timeSec: number,
): void {
  const vis = view.visibleArena;
  if (!vis) return;

  // Upper portrait cohesive northern fjord shoreline, cove boathouse, moored rowboat & gliding gulls
  // Rendered strictly when portrait gives generous vertical headroom (keeps iPad landscape uncluttered)
  if (vis.top < -160) {
    ctx.save();
    const skyTop = Math.min(vis.top - 120, -680);

    // 1. Shallow turquoise coastal shelf extending gently into the harbor bay
    traceFjordShorePath(ctx, 26, skyTop);
    ctx.fillStyle = frenzy ? 'rgba(130, 218, 228, 0.24)' : 'rgba(104, 204, 226, 0.24)';
    ctx.fill();

    // 2. Gently breathing whitewater surf hugging the curving granite coast
    const foamShift = Math.sin(timeSec * 2.1) * 3.5;
    ctx.beginPath();
    ctx.moveTo(-180, -135 + foamShift);
    ctx.bezierCurveTo(20, -138 + foamShift, 165, -172 + foamShift, 305, -232 + foamShift);
    ctx.bezierCurveTo(418, -278 + foamShift, 580, -282 + foamShift, 695, -234 + foamShift);
    ctx.bezierCurveTo(830, -178 + foamShift, 960, -142 + foamShift, 1180, -135 + foamShift);
    ctx.strokeStyle = 'rgba(232, 248, 255, 0.52)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    // 3. Continuous granite shoreline base
    traceFjordShorePath(ctx, 6, skyTop);
    ctx.fillStyle = '#6B7D8C';
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // 4. Sunlit mossy Nordic coastal meadow rising gently from the granite shore
    traceFjordShorePath(ctx, -10, skyTop);
    const meadowGrad = ctx.createLinearGradient(0, skyTop, 0, -140);
    meadowGrad.addColorStop(0, frenzy ? '#3B6F5E' : '#3C7554');
    meadowGrad.addColorStop(0.55, '#55945F');
    meadowGrad.addColorStop(1, '#76B06C');
    ctx.fillStyle = meadowGrad;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // 5. Layered sunlit hillside contours & deep evergreen ridge behind the cove
    ctx.beginPath();
    ctx.moveTo(-180, skyTop);
    ctx.lineTo(-180, -330);
    ctx.bezierCurveTo(90, -385, 290, -360, 495, -390);
    ctx.bezierCurveTo(705, -420, 895, -370, 1180, -335);
    ctx.lineTo(1180, skyTop);
    ctx.closePath();
    ctx.fillStyle = frenzy ? '#2E625B' : '#2C634C';
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(-180, skyTop);
    ctx.lineTo(-180, -455);
    ctx.bezierCurveTo(140, -510, 360, -460, 560, -505);
    ctx.bezierCurveTo(760, -540, 940, -475, 1180, -460);
    ctx.lineTo(1180, skyTop);
    ctx.closePath();
    ctx.fillStyle = frenzy ? '#204A56' : '#214E43';
    ctx.fill();

    // Subtle sunlit meadow highlights & granite boulders nestled in the forested hillside
    ctx.fillStyle = 'rgba(176, 220, 152, 0.24)';
    ctx.beginPath();
    ctx.ellipse(230, -325, 130, 30, -0.14, 0, Math.PI * 2);
    ctx.ellipse(785, -328, 135, 32, 0.14, 0, Math.PI * 2);
    ctx.fill();

    // Distant pine silhouettes dotting the upper hillside ridge so it feels rich & cohesive
    const upperRidgePines: readonly (readonly [number, number, number])[] = [
      [74, -405, 0.86],
      [168, -432, 0.92],
      [268, -398, 0.82],
      [372, -436, 0.9],
      [474, -412, 0.84],
      [584, -445, 0.94],
      [698, -420, 0.88],
      [812, -442, 0.92],
      [924, -408, 0.86],
      [112, -525, 0.82],
      [295, -542, 0.86],
      [496, -534, 0.84],
      [718, -548, 0.88],
      [902, -522, 0.82],
    ];
    for (const [tx, ty, ts] of upperRidgePines) {
      drawStylizedPine(ctx, tx, ty, ts, frenzy);
    }

    // 6. Natural timber jetty & bobbing rowboat anchored right onto the sheltered cove shore
    const boatBob = Math.sin(timeSec * 2.4) * 3.0;
    const boatTilt = Math.sin(timeSec * 1.9 + 0.6) * 0.045;
    ctx.save();
    // Wooden shore jetty extending southward from the cove
    ctx.fillStyle = 'rgba(14, 38, 68, 0.28)';
    ctx.beginPath();
    ctx.roundRect(574, -274, 28, 76, 5);
    ctx.fill();

    ctx.fillStyle = PALETTE.woodPine;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(578, -280, 22, 74, 4);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(44, 24, 14, 0.34)';
    ctx.lineWidth = 1.6;
    for (let py = -268; py <= -214; py += 12) {
      ctx.beginPath();
      ctx.moveTo(579, py);
      ctx.lineTo(599, py);
      ctx.stroke();
    }

    // Bobbing wooden rowboat moored neatly alongside the jetty
    ctx.translate(540, -220 + boatBob);
    ctx.rotate(0.18 + boatTilt);
    ctx.beginPath();
    ctx.ellipse(0, 6, 30, 11, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(14, 38, 68, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-29, 0);
    ctx.quadraticCurveTo(0, -15, 29, 0);
    ctx.quadraticCurveTo(0, 15, -29, 0);
    ctx.closePath();
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.fillStyle = PALETTE.woodPine;
    ctx.fillRect(-9, -6, 5, 12);
    ctx.fillRect(5, -6, 5, 12);
    ctx.restore();

    // 7. Cozy Nordic red-timber boathouse anchored directly above the shore jetty
    ctx.save();
    ctx.translate(648, -294);
    ctx.beginPath();
    ctx.roundRect(-24, -10, 52, 32, 5);
    ctx.fillStyle = 'rgba(20, 38, 48, 0.28)';
    ctx.fill();
    ctx.fillStyle = '#B83D3B';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(-26, -16, 52, 30, 4);
    ctx.fill();
    ctx.stroke();
    // Roof ridge beam
    ctx.strokeStyle = PALETTE.parchment;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-26, -1);
    ctx.lineTo(26, -1);
    ctx.stroke();
    // Small fluttering golden pennant beside boathouse
    const flutter = Math.sin(timeSec * 5.2) * 3.2;
    ctx.strokeStyle = PALETTE.woodDark;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(-38, 12);
    ctx.lineTo(-38, -24);
    ctx.stroke();
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-38, -23);
    ctx.lineTo(-18, -18 + flutter);
    ctx.lineTo(-38, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // 8. Cohesive Nordic spruce forest framing the curving headlands & cove
    const coastalPines: readonly (readonly [number, number, number])[] = [
      // Left wooded headland
      [42, -205, 1.05],
      [96, -248, 0.94],
      [134, -198, 1.12],
      [196, -238, 0.98],
      [244, -276, 0.88],
      [288, -258, 0.92],
      // Sheltered northern cove backdrop
      [355, -304, 0.84],
      [425, -318, 0.9],
      [492, -310, 0.82],
      [554, -324, 0.86],
      // Right wooded headland beside boathouse
      [726, -274, 0.96],
      [786, -238, 1.08],
      [842, -264, 0.94],
      [888, -205, 1.12],
      [948, -232, 1.02],
      [982, -186, 0.96],
    ];
    for (const [tx, ty, ts] of coastalPines) {
      drawStylizedPine(ctx, tx, ty, ts, frenzy);
    }

    // 9. Two graceful gliding fjord seabirds wheeling slowly over the sheltered bay
    for (let g = 0; g < 2; g++) {
      const span = ARENA_WIDTH + 300;
      const gx = (((timeSec * (26 + g * 8) + g * 520) % span) + span) % span - 150;
      const gy = -112 - g * 95 + Math.sin(timeSec * 1.4 + g * 2) * 12;
      const flap = Math.sin(timeSec * 5.2 + g * 2.1) * 5;

      // Faint water shadow below gull
      ctx.strokeStyle = 'rgba(14, 38, 68, 0.20)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(gx - 12, gy + 24);
      ctx.quadraticCurveTo(gx - 5, gy + 18 + flap * 0.4, gx, gy + 23);
      ctx.quadraticCurveTo(gx + 5, gy + 18 + flap * 0.4, gx + 12, gy + 24);
      ctx.stroke();

      // White seabird silhouette
      ctx.strokeStyle = PALETTE.snow;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(gx - 13, gy + flap);
      ctx.quadraticCurveTo(gx - 6, gy - 7, gx, gy - 1);
      ctx.quadraticCurveTo(gx + 6, gy - 7, gx + 13, gy + flap);
      ctx.stroke();
    }

    ctx.restore();
  }

  // Lower portrait timber harbor boardwalk apron gently grounding the pier above touch pads
  if (vis.bottom > 760) {
    ctx.save();
    // Submerged shadow beneath southern wharf deck
    ctx.fillStyle = 'rgba(14, 38, 68, 0.32)';
    ctx.beginPath();
    ctx.roundRect(72, 622, ARENA_WIDTH - 144, 134, 18);
    ctx.fill();

    // Weathered timber lower deck planks
    ctx.fillStyle = '#7E5130';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(82, 616, ARENA_WIDTH - 164, 126, 16);
    ctx.fill();
    ctx.stroke();

    // Subtle horizontal deck plank seams
    ctx.strokeStyle = 'rgba(44, 24, 14, 0.26)';
    ctx.lineWidth = 2;
    for (let py = 648; py <= 716; py += 26) {
      ctx.beginPath();
      ctx.moveTo(92, py);
      ctx.lineTo(ARENA_WIDTH - 92, py);
      ctx.stroke();
    }

    // Two mooring bollards on the wharf corners
    for (const bx of [136, ARENA_WIDTH - 136]) {
      ctx.beginPath();
      ctx.arc(bx, 688, 17, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.woodDark;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, 688, 9, 0, Math.PI * 2);
      ctx.fillStyle = '#94A3B8';
      ctx.fill();
      ctx.stroke();
    }

    // Neat coil of hemp mooring rope on left deck
    ctx.strokeStyle = '#D9B67C';
    ctx.lineWidth = 5;
    for (const r of [20, 14, 8]) {
      ctx.beginPath();
      ctx.arc(224, 688, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(224, 688, 22, 0, Math.PI * 2);
    ctx.stroke();

    // Spare wooden target barrel & practice shield resting on right deck
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH - 224, 688, 22, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ARENA_WIDTH - 224, 688, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#E5484D';
    ctx.fill();
    ctx.stroke();

    ctx.restore();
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

  // Portrait scenic fjord islets, rowboat, seabirds & lower wharf apron (zero playfield clutter)
  drawPortraitFjordScenery(ctx, view, state.frenzy, t);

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
