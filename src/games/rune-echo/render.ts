import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  getRuneCircleForSeat,
  RUNE_STONE_SPECS,
  SOLO_RUNE_CIRCLE,
  type RuneEchoSeatState,
  type RuneEchoState,
  type RuneGlyphKind,
  type RuneId,
  type RuneStonePos,
  type RuneTapRipple,
} from './types.ts';

function drawTinyPine(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  scale: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = PALETTE.woodDark;
  ctx.fillRect(-3.5, -8, 7, 10);

  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(16, -18);
  ctx.lineTo(9, -18);
  ctx.lineTo(20, -2);
  ctx.lineTo(-20, -2);
  ctx.lineTo(-9, -18);
  ctx.lineTo(-16, -18);
  ctx.closePath();
  ctx.fillStyle = '#246B5C';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(0, -40);
  ctx.lineTo(9, -27);
  ctx.quadraticCurveTo(3, -24, 0, -27);
  ctx.quadraticCurveTo(-3, -24, -9, -27);
  ctx.closePath();
  ctx.fillStyle = PALETTE.snow;
  ctx.fill();

  ctx.restore();
}

function drawWarmLantern(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number,
  scale = 1,
): void {
  const glow = 0.76 + 0.24 * Math.sin(timeSec * 4.5 + x * 0.04 + y * 0.05);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft snow shadow
  ctx.fillStyle = 'rgba(26, 44, 70, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm ambient halo
  const halo = ctx.createRadialGradient(0, -2, 3, 0, -2, 32);
  halo.addColorStop(0, `rgba(255, 224, 122, ${(0.62 * glow).toFixed(2)})`);
  halo.addColorStop(1, 'rgba(255, 224, 122, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -2, 32, 0, Math.PI * 2);
  ctx.fill();

  // Lantern iron-wood frame
  ctx.fillStyle = PALETTE.woodDark;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-11, -14, 22, 24, 5);
  ctx.fill();
  ctx.stroke();

  // Glowing golden glass core
  ctx.fillStyle = '#FFE484';
  ctx.beginPath();
  ctx.roundRect(-7, -10, 14, 16, 3);
  ctx.fill();

  // Cross mullions
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(0, 6);
  ctx.moveTo(-7, -2);
  ctx.lineTo(7, -2);
  ctx.stroke();

  // Cap & ring handle
  ctx.fillStyle = PALETTE.woodPine;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(-13, -14);
  ctx.lineTo(0, -23);
  ctx.lineTo(13, -14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -26, 4, 0, Math.PI * 2);
  ctx.stroke();

  ctx.restore();
}

function drawCuriousPuffin(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number,
  facingLeft: boolean,
  scale = 1,
): void {
  const bob = Math.sin(timeSec * 3.8 + x * 0.05) * 2.2;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(facingLeft ? -scale : scale, scale);

  // Shadow
  ctx.fillStyle = 'rgba(26, 48, 74, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 18, 16, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Orange webbed feet
  ctx.fillStyle = '#F28B30';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(-6, 16, 5.5, 3, -0.1, 0, Math.PI * 2);
  ctx.ellipse(6, 16, 5.5, 3, 0.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump dark-slate back
  ctx.fillStyle = '#2F3648';
  ctx.beginPath();
  ctx.ellipse(0, 0, 15, 17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // White belly
  ctx.fillStyle = '#FFFDF8';
  ctx.beginPath();
  ctx.ellipse(4, 3, 10, 12, 0.12, 0, Math.PI * 2);
  ctx.fill();

  // Head
  ctx.fillStyle = '#2F3648';
  ctx.beginPath();
  ctx.arc(2, -16, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // White cheek patch
  ctx.fillStyle = '#FFFDF8';
  ctx.beginPath();
  ctx.ellipse(5, -15, 7, 7.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Colorful puffin beak
  ctx.fillStyle = '#F27435';
  ctx.beginPath();
  ctx.moveTo(10, -19);
  ctx.quadraticCurveTo(21, -16, 18, -10);
  ctx.lineTo(10, -11);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#FFD35C';
  ctx.beginPath();
  ctx.moveTo(10, -18);
  ctx.lineTo(14, -17);
  ctx.lineTo(13, -11);
  ctx.lineTo(10, -11.5);
  ctx.closePath();
  ctx.fill();

  // Cheerful eye
  ctx.fillStyle = PALETTE.outline;
  ctx.beginPath();
  ctx.arc(6.5, -16.5, 2.3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(7.2, -17.3, 0.9, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawRuneGlyph(
  ctx: CanvasRenderingContext2D,
  glyph: RuneGlyphKind,
  radius: number,
  color: string,
  litStrength: number,
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (litStrength > 0.05) {
    ctx.shadowColor = color === '#2C2230' ? 'rgba(255, 240, 150, 0.85)' : color;
    ctx.shadowBlur = 10 * litStrength;
  }

  const s = radius * 0.48;
  ctx.lineWidth = Math.max(3.6, radius * 0.085);

  if (glyph === 'sun') {
    // Bold carved Nordic diamond-sun with 4 cardinal rays
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.lineTo(s * 0.84, 0);
    ctx.lineTo(0, s);
    ctx.lineTo(-s * 0.84, 0);
    ctx.closePath();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, -s * 0.46);
    ctx.lineTo(s * 0.38, 0);
    ctx.lineTo(0, s * 0.46);
    ctx.lineTo(-s * 0.38, 0);
    ctx.closePath();
    ctx.fill();

    // 4 short rays
    const rayIn = s * 1.04;
    const rayOut = s * 1.24;
    for (const [dx, dy] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(dx * rayIn, dy * rayIn);
      ctx.lineTo(dx * rayOut, dy * rayOut);
      ctx.stroke();
    }
  } else if (glyph === 'wave') {
    // Bold triple fjord waves
    for (let row = -1; row <= 1; row++) {
      const wy = row * s * 0.56;
      ctx.beginPath();
      ctx.moveTo(-s * 0.92, wy + s * 0.14);
      ctx.bezierCurveTo(
        -s * 0.42,
        wy - s * 0.32,
        0,
        wy + s * 0.32,
        s * 0.42,
        wy - s * 0.24,
      );
      ctx.quadraticCurveTo(s * 0.72, wy - s * 0.36, s * 0.94, wy + s * 0.04);
      ctx.stroke();
    }
  } else if (glyph === 'pine') {
    // Bold layered Nordic pine chevron (dark #2C2230 ink on sunlit amber for crisp contrast!)
    ctx.beginPath();
    ctx.moveTo(0, -s * 1.02);
    ctx.lineTo(s * 0.62, -s * 0.24);
    ctx.lineTo(s * 0.26, -s * 0.24);
    ctx.lineTo(s * 0.88, s * 0.48);
    ctx.lineTo(-s * 0.88, s * 0.48);
    ctx.lineTo(-s * 0.26, -s * 0.24);
    ctx.lineTo(-s * 0.62, -s * 0.24);
    ctx.closePath();
    ctx.stroke();

    // Trunk stem
    ctx.beginPath();
    ctx.moveTo(0, s * 0.48);
    ctx.lineTo(0, s * 0.98);
    ctx.moveTo(-s * 0.32, s * 0.98);
    ctx.lineTo(s * 0.32, s * 0.98);
    ctx.stroke();
  } else {
    // Bold aurora crescent moon + inner star dot
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.92, 0.42, Math.PI * 1.62);
    ctx.quadraticCurveTo(-s * 0.26, 0, Math.cos(0.42) * s * 0.92, Math.sin(0.42) * s * 0.92);
    ctx.closePath();
    ctx.stroke();

    // Glowing companion star inside crescent curve
    ctx.beginPath();
    ctx.arc(s * 0.22, -s * 0.14, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawMusicNoteIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = Math.max(1.8, size * 0.16);
  ctx.lineJoin = 'round';

  // Stem + flag
  ctx.beginPath();
  ctx.moveTo(size * 0.18, size * 0.32);
  ctx.lineTo(size * 0.18, -size * 0.68);
  ctx.quadraticCurveTo(size * 0.72, -size * 0.48, size * 0.62, -size * 0.08);
  ctx.stroke();

  // Note head
  ctx.beginPath();
  ctx.ellipse(-size * 0.08, size * 0.34, size * 0.34, size * 0.24, -0.32, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function drawSoloSanctuaryBackdrop(
  ctx: CanvasRenderingContext2D,
  state: RuneEchoState,
  view: RenderView,
  art: NorseArt,
): void {
  const vis = view.visibleArena ?? {
    left: 0,
    right: ARENA_WIDTH,
    top: 0,
    bottom: ARENA_HEIGHT,
  };
  const left = Math.min(-260, vis.left - 80);
  const right = Math.max(ARENA_WIDTH + 260, vis.right + 80);
  const top = Math.min(-340, vis.top - 120);
  const bottom = Math.max(ARENA_HEIGHT + 340, vis.bottom + 120);
  const width = right - left;

  const horizonY = Math.min(82, Math.max(-72, vis.top + 96));
  const hillTopY = horizonY + 54;

  // 1. Bright Nordic twilight-aurora sky (intensifies in Fjord Frenzy)
  const skyGrad = ctx.createLinearGradient(0, top, 0, horizonY + 34);
  if (state.frenzy) {
    skyGrad.addColorStop(0, '#163A66');
    skyGrad.addColorStop(0.5, '#256B96');
    skyGrad.addColorStop(1, '#7CE6D4');
  } else {
    skyGrad.addColorStop(0, '#22599A');
    skyGrad.addColorStop(0.52, '#4A9AD4');
    skyGrad.addColorStop(1, '#C9ECFF');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(left, top, width, horizonY - top + 40);

  // Shimmering emerald & gold Northern Lights ribbons
  ctx.save();
  const bandCount = state.frenzy ? 3 : 2;
  for (let b = 0; b < bandCount; b++) {
    ctx.beginPath();
    const baseY = horizonY - 54 - b * 42;
    for (let x = left; x <= right; x += 48) {
      const wave =
        Math.sin(x * 0.008 + view.timeSec * (1.35 + b * 0.4) + b * 1.9) * 20 +
        Math.cos(x * 0.015 - view.timeSec * 0.9) * 8;
      if (x === left) ctx.moveTo(x, baseY + wave);
      else ctx.lineTo(x, baseY + wave);
    }
    ctx.lineWidth = (state.frenzy ? 34 : 26) - b * 5;
    ctx.strokeStyle =
      b === 0
        ? state.frenzy
          ? 'rgba(110, 248, 206, 0.46)'
          : 'rgba(116, 240, 202, 0.32)'
        : b === 1
          ? 'rgba(255, 224, 120, 0.28)'
          : 'rgba(155, 212, 255, 0.28)';
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Gentle twinkling sky stars above the aurora
  ctx.fillStyle = 'rgba(255, 252, 232, 0.72)';
  for (let i = 0; i < 14; i++) {
    const sx = left + ((i * 197 + 90) % Math.max(400, width));
    const sy = top + 34 + ((i * 73) % Math.max(80, Math.abs(horizonY - top - 50)));
    const tw = 1.6 + 1.1 * Math.sin(view.timeSec * 2.8 + i * 1.7);
    ctx.beginPath();
    ctx.arc(sx, sy, tw, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // Distant snow-capped Nordic fjord peaks
  const drawPeak = (px: number, py: number, halfW: number, color: string): void => {
    ctx.beginPath();
    ctx.moveTo(px - halfW, horizonY + 12);
    ctx.lineTo(px, py);
    ctx.lineTo(px + halfW, horizonY + 12);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // Snow ridge
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + halfW * 0.34, py + (horizonY + 12 - py) * 0.34);
    ctx.lineTo(px + halfW * 0.08, py + (horizonY + 12 - py) * 0.28);
    ctx.lineTo(px - halfW * 0.16, py + (horizonY + 12 - py) * 0.38);
    ctx.lineTo(px - halfW * 0.34, py + (horizonY + 12 - py) * 0.33);
    ctx.closePath();
    ctx.fillStyle = 'rgba(247, 252, 255, 0.9)';
    ctx.fill();
  };

  drawPeak(160, horizonY - 62, 165, '#6C9CC2');
  drawPeak(420, horizonY - 82, 200, '#5F90B8');
  drawPeak(720, horizonY - 76, 190, '#6B9BC2');
  drawPeak(940, horizonY - 58, 160, '#7AA8CC');

  // Sunlit fjord water band behind sanctuary hilltop
  const waterGrad = ctx.createLinearGradient(0, horizonY, 0, hillTopY + 16);
  waterGrad.addColorStop(0, '#2E7DB5');
  waterGrad.addColorStop(1, '#58B4D8');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(left, horizonY, width, hillTopY - horizonY + 24);

  // Gentle fjord shimmer lines
  ctx.strokeStyle = 'rgba(232, 249, 255, 0.4)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const wx = left + ((i * 155 + view.timeSec * 12) % Math.max(400, width));
    const wy = horizonY + 14 + (i % 3) * 14;
    ctx.beginPath();
    ctx.moveTo(wx, wy);
    ctx.lineTo(wx + 34, wy);
    ctx.stroke();
  }

  // Snowy hilltop meadow foreground filling entire bottom viewport
  const snowGrad = ctx.createLinearGradient(0, hillTopY, 0, bottom);
  snowGrad.addColorStop(0, '#F5FBFF');
  snowGrad.addColorStop(0.55, '#E4F2FC');
  snowGrad.addColorStop(1, '#CBE4F5');
  ctx.fillStyle = snowGrad;
  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left, hillTopY + 12);
  ctx.quadraticCurveTo(500, hillTopY - 22, right, hillTopY + 12);
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#9BC6E0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(left, hillTopY + 12);
  ctx.quadraticCurveTo(500, hillTopY - 22, right, hillTopY + 12);
  ctx.stroke();

  // Soft snow-covered pine silhouettes flanking the cliffside
  for (const [px, py, sc] of [
    [120, hillTopY + 28, 1.15],
    [225, hillTopY + 12, 0.92],
    [775, hillTopY + 12, 0.92],
    [882, hillTopY + 28, 1.15],
    [168, 498, 1.05],
    [834, 498, 1.05],
  ] as const) {
    drawTinyPine(ctx, px, py, sc);
  }

  // Sacred carved stone circle pavement beneath the 4 runestones
  const cx = SOLO_RUNE_CIRCLE.centerX;
  const cy = SOLO_RUNE_CIRCLE.centerY;

  ctx.save();
  // Outer mossy-snow ring
  ctx.fillStyle = 'rgba(130, 178, 206, 0.25)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 8, 248, 232, 0, 0, Math.PI * 2);
  ctx.fill();

  // Carved Nordic stone circle ring
  ctx.strokeStyle =
    state.phase === 'echo'
      ? 'rgba(246, 195, 67, 0.65)'
      : state.frenzy
        ? 'rgba(104, 240, 204, 0.58)'
        : 'rgba(104, 152, 188, 0.45)';
  ctx.lineWidth = 6;
  ctx.setLineDash([18, 12]);
  ctx.beginPath();
  ctx.arc(cx, cy, 194, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Subtle connecting ley-lines from center totem to all 4 runestones
  for (const st of SOLO_RUNE_CIRCLE.stones) {
    const spec = RUNE_STONE_SPECS[st.id];
    const isLit =
      (state.phase === 'watch' &&
        state.watchActive &&
        state.sequence[state.watchIndex] === st.id) ||
      (state.seats[0]?.stoneFlash[st.id] ?? 0) > 0.02;
    ctx.strokeStyle = isLit ? spec.light : 'rgba(138, 176, 204, 0.34)';
    ctx.lineWidth = isLit ? 6 : 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(st.x, st.y);
    ctx.stroke();
  }
  ctx.restore();

  // Portrait-only cozy lower snowbank scenery (cheering Viking child, puffin, warm lanterns)
  if (view.layout === 'portrait' && vis.bottom > ARENA_HEIGHT + 24) {
    const scenicY = Math.min(vis.bottom - 52, ARENA_HEIGHT + 74);
    drawWarmLantern(ctx, 290, scenicY + 8, view.timeSec, 0.96);
    drawWarmLantern(ctx, 710, scenicY + 8, view.timeSec, 0.96);
    drawCuriousPuffin(ctx, 376, scenicY + 2, view.timeSec, false, 1.04);

    // Cheerful watching Viking kid (Player 1) cheering when you clear a melody!
    const seat = state.seats[0];
    const cheerBob =
      seat && seat.clearedFlashTimer > 0
        ? -Math.abs(Math.sin(view.timeSec * 18)) * 10
        : Math.sin(view.timeSec * 3.1) * 2;
    const mood =
      seat && seat.clearedFlashTimer > 0
        ? 'cheer'
        : seat && seat.wrongFlashTimer > 0
          ? 'dizzy'
          : state.phase === 'watch'
            ? 'focused'
            : 'happy';
    art.drawVikingAvatar(ctx, {
      x: 624,
      y: scenicY - 2 + cheerBob,
      radius: 28,
      seatIndex: 0,
      mood,
      showEmblem: false,
      showShadow: true,
    });
  } else {
    // Landscape side lanterns & puffin framing (positioned clear of pines!)
    drawWarmLantern(ctx, 198, 336, view.timeSec, 0.95);
    drawWarmLantern(ctx, 802, 336, view.timeSec, 0.95);
    drawCuriousPuffin(ctx, 108, 470, view.timeSec, false, 1.04);
  }
}

function drawDuelSanctuaryBackdrop(
  ctx: CanvasRenderingContext2D,
  state: RuneEchoState,
  view: RenderView,
): void {
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;

  // Full-viewport deep Arctic fjord water background
  const waterGrad = ctx.createLinearGradient(0, -140, 0, ARENA_HEIGHT + 140);
  if (state.frenzy) {
    waterGrad.addColorStop(0, '#1D5E96');
    waterGrad.addColorStop(0.5, '#174A7D');
    waterGrad.addColorStop(1, '#0F335E');
  } else {
    waterGrad.addColorStop(0, '#2366A2');
    waterGrad.addColorStop(0.5, '#184F86');
    waterGrad.addColorStop(1, '#103966');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // Upright fjord wavelets (always horizontal on screen even in rotated portrait)
  ctx.save();
  if (view.rotatedArena) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = state.frenzy
    ? 'rgba(130, 248, 220, 0.24)'
    : 'rgba(206, 238, 255, 0.2)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 20; row++) {
    const baseY = cy + row * 78;
    const shift = Math.sin(view.timeSec * 1.15 + row * 0.85) * 20;
    for (let col = -6; col <= 7; col++) {
      const wx = cx + col * 170 + (row & 1) * 85 + shift;
      ctx.beginPath();
      ctx.moveTo(wx - 22, baseY);
      ctx.quadraticCurveTo(wx, baseY - 6, wx + 22, baseY);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Sanctuary snowy stone island platform
  const ix = 22;
  const iy = 22;
  const iw = ARENA_WIDTH - 44;
  const ih = ARENA_HEIGHT - 44;

  // Grounded fjord cliff shadow
  ctx.fillStyle = 'rgba(10, 34, 62, 0.36)';
  ctx.beginPath();
  ctx.roundRect(ix + 6, iy + 10, iw, ih, 38);
  ctx.fill();

  // Warm snowy granite sanctuary surface
  const snowGrad = ctx.createLinearGradient(ix, iy, ix, iy + ih);
  snowGrad.addColorStop(0, '#F6FBFF');
  snowGrad.addColorStop(0.5, '#E7F3FC');
  snowGrad.addColorStop(1, '#D7EAF8');
  ctx.fillStyle = snowGrad;
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 36);
  ctx.fill();

  // Subtle team-tinted halves (P1 Red left/bottom, P2 Blue right/top)
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 36);
  ctx.clip();
  const p1 = getVikingSpec(0);
  const p2 = getVikingSpec(1);
  ctx.fillStyle = `${p1.color}16`;
  ctx.fillRect(ix, iy, iw / 2, ih);
  ctx.fillStyle = `${p2.color}16`;
  ctx.fillRect(ix + iw / 2, iy, iw / 2, ih);
  ctx.restore();

  // Carved wooden sanctuary outer rim
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 36);
  ctx.stroke();
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(ix - 3, iy - 3, iw + 6, ih + 6, 39);
  ctx.stroke();

  // Stone circle ley-rings on each half
  for (const seat of state.seats) {
    const circle = getRuneCircleForSeat(false, seat.seatIndex);
    ctx.save();
    ctx.strokeStyle =
      state.phase === 'echo' && seat.attempt === 'echoing'
        ? 'rgba(246, 195, 67, 0.65)'
        : state.frenzy
          ? 'rgba(98, 240, 206, 0.56)'
          : 'rgba(114, 158, 192, 0.42)';
    ctx.lineWidth = 5;
    ctx.setLineDash([14, 10]);
    ctx.beginPath();
    ctx.arc(circle.centerX, circle.centerY, 162, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const st of circle.stones) {
      const spec = RUNE_STONE_SPECS[st.id];
      const isLit =
        (state.phase === 'watch' &&
          state.watchActive &&
          state.sequence[state.watchIndex] === st.id) ||
        seat.stoneFlash[st.id]! > 0.02;
      ctx.strokeStyle = isLit ? spec.light : 'rgba(138, 176, 204, 0.34)';
      ctx.lineWidth = isLit ? 5 : 2.6;
      ctx.beginPath();
      ctx.moveTo(circle.centerX, circle.centerY);
      ctx.lineTo(st.x, st.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Carved Nordic timber divider bar with aurora lanterns along center x = 500
  ctx.fillStyle = PALETTE.woodPine;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.roundRect(cx - 7, iy + 8, 14, ih - 16, 6);
  ctx.fill();
  ctx.stroke();

  for (const py of [iy + 58, iy + ih - 58]) {
    ctx.fillStyle = state.frenzy ? '#86F5D8' : PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx, py, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Seat emblem wooden crests flanking the center divider
  const drawCrest = (seatIdx: number, offsetX: number): void => {
    const spec = getVikingSpec(seatIdx);
    ctx.save();
    ctx.translate(cx + offsetX, cy);
    if (view.rotatedArena) {
      ctx.rotate(seatIdx === 0 ? Math.PI / 2 : -Math.PI / 2);
    }
    ctx.fillStyle = spec.color;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textOnColor;
    ctx.font = '900 16px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.emblemSymbol, 0, 1);
    ctx.restore();
  };
  drawCrest(0, -25);
  drawCrest(1, 25);
}

function drawRunestone(
  ctx: CanvasRenderingContext2D,
  stone: RuneStonePos,
  seat: RuneEchoSeatState,
  state: RuneEchoState,
  view: RenderView,
): void {
  const spec = RUNE_STONE_SPECS[stone.id];
  const isWatchLit =
    state.phase === 'watch' &&
    state.watchActive &&
    state.sequence[state.watchIndex] === stone.id;
  const flashLevel = Math.min(1, seat.stoneFlash[stone.id]! / 0.28);
  const litStrength = isWatchLit ? 1 : flashLevel;

  const isWrong = seat.wrongStoneIndex === stone.id && seat.wrongFlashTimer > 0;
  const isHinted =
    seat.hintStoneIndex === stone.id &&
    (state.phase === 'celebrate' || seat.attempt === 'missed');
  const isDimmed = state.phase === 'watch' && !isWatchLit;

  const r = stone.radius;
  const popScale = 1 + litStrength * 0.11;
  const liftY = -litStrength * 9;
  const wrongShakeX = isWrong ? Math.sin(seat.wrongFlashTimer * 52) * 6 : 0;

  ctx.save();
  ctx.translate(stone.x, stone.y);
  if (view.rotatedArena && !state.isSolo) {
    ctx.rotate(seat.seatIndex === 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  if (wrongShakeX !== 0) {
    ctx.translate(wrongShakeX, 0);
  }

  // 1. Expanding outer musical bloom when singing or tapped
  if (litStrength > 0.04) {
    const halo = ctx.createRadialGradient(0, liftY, r * 0.35, 0, liftY, r * 1.48);
    halo.addColorStop(0, spec.glow);
    halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(0, liftY, r * 1.48, 0, Math.PI * 2);
    ctx.fill();
  }

  // Friendly golden hint halo showing which stone was expected after a miss
  if (isHinted) {
    const pulse = 0.6 + 0.4 * Math.sin(view.timeSec * 12);
    ctx.strokeStyle = `rgba(255, 214, 70, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 6;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.12, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 2. Grounded elliptical snow shadow (shrinks subtly as stone lifts)
  ctx.fillStyle = 'rgba(26, 48, 76, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.72, r * (0.94 - litStrength * 0.08), r * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Apply 2.5D vertical lift + scale bounce
  ctx.translate(0, liftY);
  ctx.scale(popScale, popScale);

  // 3. Sculpted 2.5D Nordic granite monolith body (chunky rounded stone slab)
  const drawSlabPath = (pad: number): void => {
    const w = r * 0.94 - pad;
    const h = r * 0.92 - pad;
    ctx.beginPath();
    ctx.moveTo(-w * 0.76, -h);
    ctx.quadraticCurveTo(0, -h * 1.14, w * 0.76, -h);
    ctx.quadraticCurveTo(w * 1.06, -h * 0.3, w * 0.94, h * 0.72);
    ctx.quadraticCurveTo(0, h * 0.96, -w * 0.94, h * 0.72);
    ctx.quadraticCurveTo(-w * 1.06, -h * 0.3, -w * 0.76, -h);
    ctx.closePath();
  };

  // Stone base bevel (3D thickness lip at bottom)
  ctx.save();
  ctx.translate(0, 6);
  drawSlabPath(0);
  ctx.fillStyle = '#6D7F92';
  ctx.fill();
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  ctx.restore();

  // Main warm Nordic granite face
  const graniteGrad = ctx.createLinearGradient(0, -r, 0, r);
  graniteGrad.addColorStop(0, '#CBD9E6');
  graniteGrad.addColorStop(0.55, '#9FB2C5');
  graniteGrad.addColorStop(1, '#8295AA');
  drawSlabPath(0);
  ctx.fillStyle = graniteGrad;
  ctx.fill();
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Cozy snow cap dusted on the top ridge (matches rune-echo.webp!)
  ctx.beginPath();
  ctx.moveTo(-r * 0.68, -r * 0.78);
  ctx.quadraticCurveTo(0, -r * 1.04, r * 0.68, -r * 0.78);
  ctx.quadraticCurveTo(r * 0.44, -r * 0.56, r * 0.12, -r * 0.64);
  ctx.quadraticCurveTo(-r * 0.22, -r * 0.52, -r * 0.68, -r * 0.78);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // 4. Recessed glowing jewel-colored rune tablet
  const tabletGrad = ctx.createLinearGradient(0, -r * 0.6, 0, r * 0.6);
  if (isWrong) {
    tabletGrad.addColorStop(0, '#786688');
    tabletGrad.addColorStop(1, '#4A3F55');
  } else if (litStrength > 0.1) {
    tabletGrad.addColorStop(0, spec.light);
    tabletGrad.addColorStop(0.6, spec.fill);
    tabletGrad.addColorStop(1, spec.dark);
  } else {
    tabletGrad.addColorStop(0, spec.fill);
    tabletGrad.addColorStop(1, spec.dark);
  }

  ctx.save();
  if (isDimmed) {
    ctx.globalAlpha = 0.74;
  }
  ctx.beginPath();
  ctx.roundRect(-r * 0.66, -r * 0.56, r * 1.32, r * 1.18, r * 0.34);
  ctx.fillStyle = tabletGrad;
  ctx.fill();
  ctx.strokeStyle = litStrength > 0.1 ? '#FFF6D0' : PALETTE.outline;
  ctx.lineWidth = litStrength > 0.1 ? 3.5 : 2.6;
  ctx.stroke();

  // Inner carved rune glyph
  drawRuneGlyph(
    ctx,
    spec.glyph,
    r,
    isWrong ? '#E6DCF0' : spec.glyphColor,
    litStrength,
  );
  ctx.restore();

  // Floating musical sparkle note rising when the stone sings!
  if (litStrength > 0.22) {
    const floatY = -r * 0.96 - (1 - litStrength) * 18;
    drawMusicNoteIcon(ctx, r * 0.56, floatY, 16, '#FFE885');
  }

  // Soft purple puff badge on wrong tap (zero text)
  if (isWrong) {
    ctx.strokeStyle = '#FFF5DF';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, -10);
    ctx.lineTo(10, 10);
    ctx.moveTo(10, -10);
    ctx.lineTo(-10, 10);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCenterTotem(
  ctx: CanvasRenderingContext2D,
  seat: RuneEchoSeatState,
  state: RuneEchoState,
  view: RenderView,
): void {
  const circle = getRuneCircleForSeat(state.isSolo, seat.seatIndex);
  const r = state.isSolo ? 44 : 37;

  ctx.save();
  ctx.translate(circle.centerX, circle.centerY);
  if (view.rotatedArena && !state.isSolo) {
    ctx.rotate(seat.seatIndex === 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  const isWatch = state.phase === 'watch';
  const isEchoing = state.phase === 'echo' && seat.attempt === 'echoing';
  const isCleared = seat.attempt === 'cleared';
  const isMissed = seat.attempt === 'missed';

  // Radial outer glow reflecting phase (cool starlight on Watch, warm sunlit gold on Echo/Clear)
  const glowColor = isCleared
    ? 'rgba(255, 218, 88, 0.72)'
    : isEchoing
      ? 'rgba(255, 206, 84, 0.56)'
      : isMissed
        ? 'rgba(130, 108, 152, 0.45)'
        : 'rgba(122, 206, 255, 0.52)';
  const halo = ctx.createRadialGradient(0, 0, r * 0.4, 0, 0, r * 1.65);
  halo.addColorStop(0, glowColor);
  halo.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.65, 0, Math.PI * 2);
  ctx.fill();

  // Echo window radial countdown ring (warm gold depleting smoothly with zero snap on trim)
  if (isEchoing) {
    const span = Math.max(0.05, state.echoLimitSec - state.echoRingAnchorElapsed);
    const prog = Math.max(0, Math.min(1, (state.echoElapsedSec - state.echoRingAnchorElapsed) / span));
    const frac = Math.max(0, Math.min(1, state.echoRingAnchorFrac * (1 - prog)));
    ctx.strokeStyle = 'rgba(44, 34, 48, 0.22)';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(0, 0, r + 9, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = frac < 0.28 ? '#F97316' : PALETTE.gold;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, r + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
    ctx.stroke();
  }

  // Carved stone & oak hearth medallion
  ctx.fillStyle = isCleared
    ? '#FFF0A8'
    : isEchoing
      ? '#FFF7DF'
      : isMissed
        ? '#E6DCEB'
        : '#D8EEFF';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Center diegetic phase icon (zero text!)
  if (isWatch) {
    const pulse = 1 + (state.watchActive ? 0.16 : 0.04 * Math.sin(view.timeSec * 6));
    ctx.save();
    ctx.scale(pulse, pulse);
    drawMusicNoteIcon(ctx, -2, 0, state.isSolo ? 22 : 18, '#2563EB');
    ctx.restore();
  } else if (isCleared) {
    // Bold golden star checkmark celebration
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    const starR = r * 0.56;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? starR : starR * 0.48;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (isMissed) {
    // Crisp curved retry arrow icon (unmistakable circular arrow, never looks like a letter)
    const ar = r * 0.36;
    ctx.strokeStyle = '#6E5A7B';
    ctx.fillStyle = '#6E5A7B';
    ctx.lineWidth = 3.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.arc(0, 0, ar, -Math.PI * 0.15, Math.PI * 1.45);
    ctx.stroke();

    // Arrowhead at the arc end
    const endAngle = Math.PI * 1.45;
    const ax = Math.cos(endAngle) * ar;
    const ay = Math.sin(endAngle) * ar;
    ctx.beginPath();
    ctx.moveTo(ax + 7, ay + 1);
    ctx.lineTo(ax - 3, ay - 6);
    ctx.lineTo(ax - 3, ay + 6);
    ctx.closePath();
    ctx.fill();
  } else {
    // Warm sunlit pulsing tap-ripple orb inviting players to echo!
    const pulse = 0.85 + 0.15 * Math.sin(view.timeSec * 7.5);
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.38 * pulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = 'rgba(234, 179, 8, 0.6)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.56 + 0.12 * Math.sin(view.timeSec * 7.5)), 0, Math.PI * 2);
    ctx.stroke();
  }

  // Color-coded sequence progress beads arranged below/around the totem!
  const seqLen = state.sequence.length;
  if (seqLen > 0) {
    const beadR = state.isSolo ? 8.5 : 7;
    const spacing = state.isSolo ? 22 : 18;
    const totalW = (seqLen - 1) * spacing;
    const beadY = r + (state.isSolo ? 26 : 22);

    // Parchment pill backing behind beads for <100ms figure-ground clarity
    ctx.fillStyle = 'rgba(255, 249, 236, 0.92)';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-totalW / 2 - beadR - 8, beadY - beadR - 5, totalW + (beadR + 8) * 2, (beadR + 5) * 2, 999);
    ctx.fill();
    ctx.stroke();

    for (let i = 0; i < seqLen; i++) {
      const bx = -totalW / 2 + i * spacing;
      const noteId = state.sequence[i]!;
      const spec = RUNE_STONE_SPECS[noteId];

      let fill = '#E5DCC9';
      if (isWatch) {
        if (i < state.watchIndex || (i === state.watchIndex && state.watchActive)) {
          fill = spec.fill;
        }
      } else if (i < seat.echoProgress) {
        fill = spec.fill;
      } else if (isMissed && i === seat.echoProgress) {
        fill = '#6E5A7B';
      }

      ctx.fillStyle = fill;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(bx, beadY, beadR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawAuroraFirefly(
  ctx: CanvasRenderingContext2D,
  seat: RuneEchoSeatState,
  state: RuneEchoState,
  view: RenderView,
): void {
  if (state.phase !== 'watch' || !state.watchActive) return;
  const noteId = state.sequence[state.watchIndex];
  if (noteId === undefined) return;

  const circle = getRuneCircleForSeat(state.isSolo, seat.seatIndex);
  const toStone = circle.stones[noteId];
  const prevNoteId = state.watchIndex > 0 ? state.sequence[state.watchIndex - 1] : undefined;
  const fromX = prevNoteId !== undefined ? circle.stones[prevNoteId].x : circle.centerX;
  const fromY = prevNoteId !== undefined ? circle.stones[prevNoteId].y : circle.centerY;

  const t = Math.min(1, state.watchTimer / Math.max(0.08, state.watchStepOnSec * 0.65));
  const ease = 1 - (1 - t) * (1 - t);
  // Arc along each player's local "up" axis (works identically in upright 1P & rotated 2P portrait!)
  let upX = 0;
  let upY = -1;
  if (view.rotatedArena && !state.isSolo) {
    upX = seat.seatIndex === 0 ? 1 : -1;
    upY = 0;
  }
  const arch = Math.sin(ease * Math.PI) * 28;
  const fx = fromX + (toStone.x - fromX) * ease + upX * arch;
  const fy = fromY + (toStone.y - fromY) * ease + upY * arch;
  const spec = RUNE_STONE_SPECS[noteId];

  ctx.save();
  // Luminous stardust ribbon trail
  ctx.strokeStyle = spec.light;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.globalAlpha = 0.65 * (1 - ease * 0.35);
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.quadraticCurveTo(
    (fromX + toStone.x) / 2 + upX * 44,
    (fromY + toStone.y) / 2 + upY * 44,
    fx,
    fy,
  );
  ctx.stroke();

  // Glowing golden aurora firefly orb
  ctx.globalAlpha = 1;
  const orb = ctx.createRadialGradient(fx, fy, 2, fx, fy, 20);
  orb.addColorStop(0, '#FFFFFF');
  orb.addColorStop(0.35, '#FFE885');
  orb.addColorStop(1, 'rgba(255, 232, 133, 0)');
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(fx, fy, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawRipples(ctx: CanvasRenderingContext2D, ripples: readonly RuneTapRipple[]): void {
  for (const r of ripples) {
    const t = Math.max(0, Math.min(1, r.age / r.maxAge));
    const alpha = (1 - t) * (r.kind === 'clear' ? 0.9 : 0.72);
    const radius =
      r.kind === 'clear'
        ? 44 + t * 140
        : r.kind === 'early'
          ? 14 + t * 34
          : 48 + t * 62;

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = r.kind === 'clear' ? 6 * (1 - t * 0.5) : 4.2 * (1 - t * 0.5);
    ctx.beginPath();
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export function renderRuneEcho(
  ctx: CanvasRenderingContext2D,
  state: RuneEchoState,
  view: RenderView,
  art: NorseArt,
): void {
  ctx.save();

  if (state.isSolo) {
    drawSoloSanctuaryBackdrop(ctx, state, view, art);
  } else {
    drawDuelSanctuaryBackdrop(ctx, state, view);
  }

  for (const seat of state.seats) {
    const circle = getRuneCircleForSeat(state.isSolo, seat.seatIndex);
    for (const stone of circle.stones) {
      drawRunestone(ctx, stone, seat, state, view);
    }
    drawCenterTotem(ctx, seat, state, view);
    drawAuroraFirefly(ctx, seat, state, view);
  }

  drawRipples(ctx, state.ripples);

  // Subtle Fjord Frenzy aurora border shimmer in solo mode
  if (state.frenzy && state.isSolo) {
    const pulse = 0.28 + 0.16 * Math.sin(view.timeSec * 8);
    ctx.strokeStyle = `rgba(116, 245, 212, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(SOLO_RUNE_CIRCLE.centerX, SOLO_RUNE_CIRCLE.centerY, 238, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

export function renderRuneEchoCardArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: NorseArt,
): void {
  art.drawFjordBackdrop(ctx, width, height, 0.4);
  const cx = width * 0.5;
  const cy = height * 0.62;
  const offsets: readonly [number, number, RuneId][] = [
    [-64, -18, 0],
    [-22, -26, 1],
    [22, -26, 2],
    [64, -18, 3],
  ];
  for (const [ox, oy, id] of offsets) {
    const spec = RUNE_STONE_SPECS[id];
    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.fillStyle = '#9FB2C5';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-16, -22, 32, 42, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.fill;
    ctx.beginPath();
    ctx.roundRect(-11, -15, 22, 28, 6);
    ctx.fill();
    drawRuneGlyph(ctx, spec.glyph, 16, spec.glyphColor, id === 2 ? 0.9 : 0.2);
    ctx.restore();
  }
}
