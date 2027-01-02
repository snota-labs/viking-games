import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  SOLO_BURROW_LAYOUT,
  type PuffinBurrow,
  type PuffinPopState,
  type PuffinTapRipple,
} from './types.ts';

function easeOutBack(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  const inv = c - 1;
  return 1 + 2.1 * inv * inv * inv + 1.1 * inv * inv;
}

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
  ctx.fillStyle = '#2B7A5E';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Snow crown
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

function drawRuneLanternPost(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  timeSec: number,
  scale = 1,
): void {
  const glow = 0.72 + 0.28 * Math.sin(timeSec * 4.2 + x * 0.05 + y * 0.05);
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Soft ground shadow
  ctx.fillStyle = 'rgba(34, 52, 74, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 5, 14, 6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Carved oak post
  ctx.fillStyle = PALETTE.woodPine;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.roundRect(-6, -18, 12, 23, 4);
  ctx.fill();
  ctx.stroke();

  // Warm glowing lantern orb
  const halo = ctx.createRadialGradient(0, -14, 2, 0, -14, 20);
  halo.addColorStop(0, `rgba(255, 226, 122, ${(0.72 * glow).toFixed(2)})`);
  halo.addColorStop(1, 'rgba(255, 226, 122, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, -14, 20, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFE38A';
  ctx.beginPath();
  ctx.arc(0, -14, 6.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawSoloMeadowBackdrop(
  ctx: CanvasRenderingContext2D,
  state: PuffinPopState,
  view: RenderView,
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

  const horizonY = Math.min(72, Math.max(-68, vis.top + 88));
  const cliffEdgeY = horizonY + 56;

  // 1. Sunlit Nordic sky (shifts to Aurora during Fjord Frenzy)
  const skyGrad = ctx.createLinearGradient(0, top, 0, horizonY + 30);
  if (state.frenzy) {
    skyGrad.addColorStop(0, '#1A3F6E');
    skyGrad.addColorStop(0.55, '#2A7396');
    skyGrad.addColorStop(1, '#7CDFD0');
  } else {
    skyGrad.addColorStop(0, '#2B7CC2');
    skyGrad.addColorStop(0.55, '#6CC0EC');
    skyGrad.addColorStop(1, '#D9F3FF');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(left, top, width, horizonY - top + 30);

  // Aurora ribbons or drifting clouds
  if (state.frenzy) {
    ctx.save();
    for (let band = 0; band < 2; band++) {
      ctx.beginPath();
      const baseY = horizonY - 58 - band * 44;
      for (let x = left; x <= right; x += 56) {
        const w = Math.sin(x * 0.009 + view.timeSec * (2.0 + band * 0.5) + band * 2) * 20;
        if (x === left) ctx.moveTo(x, baseY + w);
        else ctx.lineTo(x, baseY + w);
      }
      ctx.lineWidth = 28 - band * 6;
      ctx.strokeStyle =
        band === 0 ? 'rgba(110, 243, 194, 0.36)' : 'rgba(246, 211, 101, 0.32)';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  } else {
    ctx.save();
    ctx.fillStyle = 'rgba(255, 253, 248, 0.85)';
    const drift = (view.timeSec * 10) % 1200;
    const clouds = [
      { x: 160, y: horizonY - 96, r: 30 },
      { x: 460, y: horizonY - 122, r: 36 },
      { x: 780, y: horizonY - 92, r: 32 },
      { x: 300, y: horizonY - 52, r: 24 },
      { x: 660, y: horizonY - 56, r: 26 },
    ];
    for (const c of clouds) {
      const cx = ((c.x + drift) % 1200) - 100;
      ctx.beginPath();
      ctx.arc(cx, c.y, c.r, 0, Math.PI * 2);
      ctx.arc(cx + c.r * 0.82, c.y + 4, c.r * 0.76, 0, Math.PI * 2);
      ctx.arc(cx - c.r * 0.74, c.y + 6, c.r * 0.66, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Distant snow-capped fjord peaks
  const drawPeak = (px: number, py: number, halfW: number, color: string): void => {
    ctx.beginPath();
    ctx.moveTo(px - halfW, horizonY + 8);
    ctx.lineTo(px, py);
    ctx.lineTo(px + halfW, horizonY + 8);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px - halfW * 0.34, py + (horizonY - py) * 0.42);
    ctx.lineTo(px, py + (horizonY - py) * 0.32);
    ctx.lineTo(px + halfW * 0.34, py + (horizonY - py) * 0.42);
    ctx.closePath();
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();
  };
  drawPeak(210, horizonY - 76, 175, state.frenzy ? '#466D96' : '#6A94B6');
  drawPeak(510, horizonY - 62, 160, state.frenzy ? '#4F779F' : '#78A2C2');
  drawPeak(810, horizonY - 82, 190, state.frenzy ? '#41658B' : '#638CAD');

  // 2. Sparkling turquoise coastal fjord water band
  const seaGrad = ctx.createLinearGradient(0, horizonY, 0, cliffEdgeY + 24);
  seaGrad.addColorStop(0, state.frenzy ? '#2581AA' : '#35A4CE');
  seaGrad.addColorStop(1, state.frenzy ? '#1B5E86' : '#247BA8');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(left, horizonY, width, cliffEdgeY - horizonY + 30);

  // Crisp water wavelets
  ctx.save();
  ctx.strokeStyle = state.frenzy
    ? 'rgba(155, 248, 224, 0.36)'
    : 'rgba(225, 248, 255, 0.38)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const wx = left + 80 + i * 155 + Math.sin(view.timeSec * 1.4 + i) * 14;
    const wy = horizonY + 18 + (i % 2) * 18;
    ctx.beginPath();
    ctx.moveTo(wx - 22, wy);
    ctx.quadraticCurveTo(wx, wy - 4, wx + 22, wy);
    ctx.stroke();
  }
  ctx.restore();

  // 3. Sunlit snowy coastal meadow filling the burrow field & lower cliff
  const meadowGrad = ctx.createLinearGradient(0, cliffEdgeY, 0, bottom);
  meadowGrad.addColorStop(0, state.frenzy ? '#E5F7FF' : '#F3FAFE');
  meadowGrad.addColorStop(0.45, state.frenzy ? '#CFEAF8' : '#E0F1FA');
  meadowGrad.addColorStop(1, state.frenzy ? '#B5DCF0' : '#CBE4F3');

  ctx.beginPath();
  ctx.moveTo(left, bottom);
  ctx.lineTo(left, cliffEdgeY + 6);
  for (let x = left; x <= right; x += 120) {
    const curve = Math.sin(x * 0.008) * 11;
    ctx.lineTo(x, cliffEdgeY + curve);
  }
  ctx.lineTo(right, bottom);
  ctx.closePath();
  ctx.fillStyle = meadowGrad;
  ctx.fill();

  // Crisp cliff-rim highlight line
  ctx.beginPath();
  for (let x = left; x <= right; x += 80) {
    const curve = Math.sin(x * 0.008) * 11;
    if (x === left) ctx.moveTo(x, cliffEdgeY + curve);
    else ctx.lineTo(x, cliffEdgeY + curve);
  }
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Soft snowdrift contour arcs across the meadow
  ctx.save();
  ctx.strokeStyle = 'rgba(136, 186, 214, 0.34)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  const drifts = [
    { x: 250, y: 242, rx: 110 },
    { x: 740, y: 246, rx: 115 },
    { x: 500, y: 412, rx: 145 },
    { x: 270, y: 576, rx: 120 },
    { x: 730, y: 578, rx: 120 },
  ];
  for (const d of drifts) {
    ctx.beginPath();
    ctx.ellipse(d.x, d.y, d.rx, 16, 0, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
  }
  ctx.restore();

  // Decorative coastal pines & rune lanterns framing the 3x3 burrow colony (cleanly clear of phone edges)
  const isPortraitTall = vis.bottom > ARENA_HEIGHT + 50;
  drawTinyPine(ctx, 165, 195, 1.05);
  drawTinyPine(ctx, 118, 250, 0.85);
  drawTinyPine(ctx, 845, 198, 1.08);
  drawTinyPine(ctx, 895, 258, 0.88);
  drawTinyPine(ctx, 155, 530, 0.95);
  drawTinyPine(ctx, 855, 528, 0.98);

  if (isPortraitTall) {
    // Portrait scenic cliff-rim lanterns & pine tufts above the 3x3 meadow
    drawTinyPine(ctx, 252, cliffEdgeY + 18, 0.72);
    drawTinyPine(ctx, 748, cliffEdgeY + 18, 0.74);
    drawRuneLanternPost(ctx, 305, cliffEdgeY + 16, view.timeSec, 0.85);
    drawRuneLanternPost(ctx, 695, cliffEdgeY + 16, view.timeSec, 0.85);

    // Cozy portrait-only lower wooden Nordic fence, pine saplings & snow-dusted fish basket
    const fenceY = Math.min(vis.bottom - 56, 678);
    ctx.save();
    // Wooden horizontal fence rails spanning viewport width
    ctx.fillStyle = PALETTE.woodPine;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(left + 10, fenceY - 20, width - 20, 10, 4);
    ctx.roundRect(left + 10, fenceY - 2, width - 20, 10, 4);
    ctx.fill();
    ctx.stroke();

    // Vertical carved Nordic fence posts with snow caps
    for (const px of [246, 372, 500, 628, 754]) {
      ctx.fillStyle = PALETTE.woodBirch;
      ctx.beginPath();
      ctx.roundRect(px - 8, fenceY - 34, 16, 48, 5);
      ctx.fill();
      ctx.stroke();

      // Fluffy snow cap on each post
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.ellipse(px, fenceY - 34, 10, 5, 0, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Cozy woven Nordic fish basket sitting beside the center post
    const bx = 434;
    const by = fenceY + 16;
    ctx.fillStyle = 'rgba(31, 61, 88, 0.2)';
    ctx.beginPath();
    ctx.ellipse(bx, by + 10, 26, 8, 0, 0, Math.PI * 2);
    ctx.fill();

    // Silver herring tails peeking joyfully out of the basket
    for (const [fx, fy, rot] of [
      [-9, -14, -0.35],
      [6, -16, 0.25],
    ] as const) {
      ctx.save();
      ctx.translate(bx + fx, by + fy);
      ctx.rotate(rot);
      ctx.fillStyle = '#BCE8FA';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 0, 9, 4.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#C98A46';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(bx - 22, by - 12);
    ctx.lineTo(bx + 22, by - 12);
    ctx.lineTo(bx + 17, by + 10);
    ctx.lineTo(bx - 17, by + 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Basket rim band
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.beginPath();
    ctx.roundRect(bx - 25, by - 16, 50, 7, 3.5);
    ctx.fill();
    ctx.stroke();

    // Lower snowy pines & warm rune lantern framing the bottom margin
    drawTinyPine(ctx, 272, fenceY + 46, 0.92);
    drawTinyPine(ctx, 732, fenceY + 48, 0.96);
    drawRuneLanternPost(ctx, 566, fenceY + 14, view.timeSec, 0.9);
    ctx.restore();
  } else {
    drawRuneLanternPost(ctx, 214, 140, view.timeSec, 0.95);
    drawRuneLanternPost(ctx, 786, 140, view.timeSec, 0.95);
    drawRuneLanternPost(ctx, 214, 528, view.timeSec, 0.95);
    drawRuneLanternPost(ctx, 786, 528, view.timeSec, 0.95);
  }
}

function drawDuelSnowfieldBackdrop(
  ctx: CanvasRenderingContext2D,
  state: PuffinPopState,
  view: RenderView,
): void {
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;

  // Full-viewport arctic fjord surround outside the snowy burrow plateau
  const waterGrad = ctx.createRadialGradient(cx, cy, 240, cx, cy, 1180);
  if (state.frenzy) {
    waterGrad.addColorStop(0, '#2C86BF');
    waterGrad.addColorStop(0.55, '#1D5E96');
    waterGrad.addColorStop(1, '#123B69');
  } else {
    waterGrad.addColorStop(0, '#2A7EB8');
    waterGrad.addColorStop(0.55, '#1B558B');
    waterGrad.addColorStop(1, '#113A66');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // Upright fjord wavelets (always horizontal on screen even in rotated portrait!)
  ctx.save();
  if (view.rotatedArena) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = state.frenzy
    ? 'rgba(155, 248, 224, 0.24)'
    : 'rgba(216, 241, 252, 0.2)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 20; row++) {
    const baseY = cy + row * 78;
    const shift = Math.sin(view.timeSec * 1.15 + row * 0.85) * 22;
    for (let col = -6; col <= 7; col++) {
      const wx = cx + col * 172 + (row & 1) * 86 + shift;
      ctx.beginPath();
      ctx.moveTo(wx - 22, baseY);
      ctx.quadraticCurveTo(wx, baseY - 5, wx + 22, baseY);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Snowy Nordic plateau island board (960x572 centered)
  const bx = 26;
  const by = 24;
  const bw = ARENA_WIDTH - 52;
  const bh = ARENA_HEIGHT - 48;

  // Underwater rocky cliff shelf
  ctx.fillStyle = 'rgba(14, 39, 68, 0.42)';
  ctx.beginPath();
  ctx.roundRect(bx + 4, by + 12, bw, bh, 34);
  ctx.fill();

  // Carved oak outer rim
  ctx.fillStyle = PALETTE.woodPine;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.roundRect(bx, by, bw, bh, 32);
  ctx.fill();
  ctx.stroke();

  // Inner snowy meadow surface
  const ix = bx + 12;
  const iy = by + 12;
  const iw = bw - 24;
  const ih = bh - 24;

  ctx.save();
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 24);
  ctx.clip();

  const snowGrad = ctx.createLinearGradient(ix, iy, ix + iw, iy + ih);
  snowGrad.addColorStop(0, state.frenzy ? '#E4F7FF' : '#F4FBFE');
  snowGrad.addColorStop(0.5, state.frenzy ? '#D4EEFC' : '#E5F3FB');
  snowGrad.addColorStop(1, state.frenzy ? '#C6E7F9' : '#D9ECF7');
  ctx.fillStyle = snowGrad;
  ctx.fillRect(ix, iy, iw, ih);

  // Subtle team-tinted snow zones (left = P1 Red, right = P2 Blue)
  const p1Spec = getVikingSpec(0);
  const p2Spec = getVikingSpec(1);
  ctx.fillStyle = `${p1Spec.color}16`;
  ctx.fillRect(ix, iy, iw / 2, ih);
  ctx.fillStyle = `${p2Spec.color}16`;
  ctx.fillRect(ix + iw / 2, iy, iw / 2, ih);

  // Soft snowdrift curves oriented upright on screen (horizontal in both landscape and rotated portrait)
  ctx.strokeStyle = 'rgba(136, 186, 214, 0.3)';
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  if (view.rotatedArena) {
    // In -90° rotated portrait, arena Y is horizontal on screen; curve along arena Y between burrow rows
    for (const sx of [250, 750]) {
      ctx.beginPath();
      ctx.ellipse(sx, 228, 14, 72, 0, Math.PI * 0.6, Math.PI * 1.4);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sx, 392, 14, 72, 0, Math.PI * 0.6, Math.PI * 1.4);
      ctx.stroke();
    }
  } else {
    for (const sx of [250, 750]) {
      ctx.beginPath();
      ctx.ellipse(sx, 226, 95, 14, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(sx, 394, 95, 14, 0, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  }

  ctx.restore();

  // Crisp inner rim outline
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(ix, iy, iw, ih, 24);
  ctx.stroke();

  // Center carved Nordic timber fence dividing Seat 0 and Seat 1
  ctx.save();
  ctx.fillStyle = PALETTE.woodPine;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(cx - 8, iy + 8, 16, ih - 16, 8);
  ctx.fill();
  ctx.stroke();

  // Decorative gold fence studs & center glowing rune lanterns
  for (const py of [iy + 52, cy, iy + ih - 52]) {
    const pulse = 0.72 + 0.28 * Math.sin(view.timeSec * 4 + py * 0.03);
    const halo = ctx.createRadialGradient(cx, py, 2, cx, py, 22);
    halo.addColorStop(
      0,
      state.frenzy
        ? `rgba(110, 243, 194, ${(0.75 * pulse).toFixed(2)})`
        : `rgba(255, 224, 118, ${(0.7 * pulse).toFixed(2)})`,
    );
    halo.addColorStop(1, 'rgba(255, 224, 118, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, py, 22, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = state.frenzy ? '#8DF5D6' : PALETTE.gold;
    ctx.beginPath();
    ctx.arc(cx, py, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }

  // Seat emblem wooden crests mounted on each side of the center fence
  const drawFenceCrest = (seatIdx: number, offsetX: number): void => {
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
  drawFenceCrest(0, -28);
  drawFenceCrest(1, 28);
  ctx.restore();
}

function drawFishInBeak(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  golden: boolean,
  wiggle: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(wiggle * 9) * 0.14);

  if (golden) {
    const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 24);
    glow.addColorStop(0, 'rgba(255, 232, 118, 0.72)');
    glow.addColorStop(1, 'rgba(255, 232, 118, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 24, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fish tail fin
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.lineTo(22, -8);
  ctx.lineTo(19, 0);
  ctx.lineTo(22, 8);
  ctx.closePath();
  ctx.fillStyle = golden ? '#F59E0B' : '#4E9EC7';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Fish body
  ctx.beginPath();
  ctx.ellipse(-1, 0, 15, 7.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = golden ? '#FFD84D' : '#BCE8FA';
  ctx.fill();
  ctx.stroke();

  // Shimmer belly highlight
  ctx.beginPath();
  ctx.ellipse(-3, -2, 8, 2.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = golden ? '#FFF7BF' : '#FFFFFF';
  ctx.fill();

  // Cute fish eye
  ctx.fillStyle = PALETTE.outline;
  ctx.beginPath();
  ctx.arc(-9, -1.5, 1.8, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawSnowballHazardBadge(
  ctx: CanvasRenderingContext2D,
  r: number,
  timeSec: number,
): void {
  const pulse = 1 + 0.04 * Math.sin(timeSec * 10);
  ctx.save();
  ctx.scale(pulse, pulse);

  // Unmistakable Feast-Grab-consistent dark danger dashed halo
  ctx.beginPath();
  ctx.arc(0, -18, r * 0.88, 0, Math.PI * 2);
  ctx.strokeStyle = '#4A3F55';
  ctx.lineWidth = 3.4;
  ctx.setLineDash([7, 6]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Crisp ✕ corner badge
  const bx = r * 0.64;
  const by = -r * 0.72;
  ctx.fillStyle = '#4A3F55';
  ctx.strokeStyle = '#FFFDF8';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(bx, by, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#FFFDF8';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bx - 4.5, by - 4.5);
  ctx.lineTo(bx + 4.5, by + 4.5);
  ctx.moveTo(bx + 4.5, by - 4.5);
  ctx.lineTo(bx - 4.5, by + 4.5);
  ctx.stroke();

  ctx.restore();
}

function drawPuffinCharacter(
  ctx: CanvasRenderingContext2D,
  burrow: PuffinBurrow,
  seatColor: string,
  timeSec: number,
): void {
  const r = burrow.radius;
  const isGolden = burrow.kind === 'golden';
  const isSnowball = burrow.kind === 'snowball';
  const isCaught = burrow.phase === 'caught';
  const isBonked = burrow.phase === 'bonked';

  const eased =
    burrow.phase === 'rising' ? easeOutBack(burrow.popProgress) : burrow.popProgress;
  const hopBoost = isCaught ? Math.sin(Math.min(1, burrow.phaseTimer / 0.22) * Math.PI) * 18 : 0;
  const idleBob =
    burrow.phase === 'up' ? Math.sin(timeSec * 6.5 + burrow.wiggleOffset) * 3 : 0;
  const bonkShake = isBonked ? Math.sin(burrow.phaseTimer * 52) * 5.5 : 0;

  // Vertical travel from inside burrow (y = +r*0.95) up to proud peek (y = -r*0.26)
  const riseY = r * 0.96 * (1 - eased) - r * 0.16 - hopBoost + idleBob;

  ctx.save();
  ctx.translate(bonkShake, riseY);

  // Golden pulsing radiant aura behind golden salmon puffins
  if (isGolden && !isBonked) {
    const glow = 0.72 + 0.28 * Math.sin(timeSec * 9 + burrow.wiggleOffset);
    const aura = ctx.createRadialGradient(0, -14, 8, 0, -14, r * 1.15);
    aura.addColorStop(0, `rgba(255, 224, 92, ${(0.55 * glow).toFixed(2)})`);
    aura.addColorStop(0.6, `rgba(246, 195, 67, ${(0.22 * glow).toFixed(2)})`);
    aura.addColorStop(1, 'rgba(246, 195, 67, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, -14, r * 1.15, 0, Math.PI * 2);
    ctx.fill();
  }

  // Flippers / wings (flap cheerfully when caught!)
  const wingFlap = isCaught
    ? 0.65 + Math.sin(burrow.phaseTimer * 34) * 0.35
    : 0.15 + Math.sin(timeSec * 5 + burrow.wiggleOffset) * 0.08;
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.translate(side * (r * 0.52), 4);
    ctx.rotate(side * (-0.35 - wingFlap));
    ctx.beginPath();
    ctx.ellipse(0, 6, r * 0.19, r * 0.36, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#232B3A';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();
  }

  // Plump tuxedo puffin torso
  ctx.beginPath();
  ctx.ellipse(0, 6, r * 0.56, r * 0.62, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#232B3A';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Warm cream belly patch
  ctx.beginPath();
  ctx.ellipse(0, 14, r * 0.38, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFDF7';
  ctx.fill();

  // Round puffin head
  ctx.beginPath();
  ctx.arc(0, -18, r * 0.46, 0, Math.PI * 2);
  ctx.fillStyle = '#232B3A';
  ctx.fill();
  ctx.stroke();

  // Pale silvery-white puffin face mask (signature Atlantic puffin cheek patch)
  ctx.beginPath();
  ctx.ellipse(0, -15, r * 0.36, r * 0.31, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#F7F8FA';
  ctx.fill();

  // Rosy cheeks
  ctx.fillStyle = isSnowball ? 'rgba(130, 186, 224, 0.5)' : 'rgba(244, 130, 138, 0.48)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.22, -10, 5.5, 3.6, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.22, -10, 5.5, 3.6, 0, 0, Math.PI * 2);
  ctx.fill();

  // Expressive eyes
  if (isCaught) {
    // Happy joyful ^ ^ arcs
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.arc(side * r * 0.16, -18, 5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
    }
  } else if (isBonked) {
    // Comical dizzy O O eyes
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = '#FFFDF7';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(side * r * 0.16, -20, 5.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.outline;
      ctx.beginPath();
      ctx.arc(side * r * 0.16, -20, 2, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Bright glossy eyes
    for (const side of [-1, 1] as const) {
      ctx.fillStyle = PALETTE.outline;
      ctx.beginPath();
      ctx.arc(side * r * 0.16, -21, 4.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(side * r * 0.16 - 1.4, -22.5, 1.6, 0, Math.PI * 2);
      ctx.fill();
    }
    if (isSnowball) {
      // Mischievous tilted brows
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-r * 0.24, -29);
      ctx.lineTo(-r * 0.08, -26);
      ctx.moveTo(r * 0.24, -29);
      ctx.lineTo(r * 0.08, -26);
      ctx.stroke();
    }
  }

  // Headwear by puffin kind
  if (isGolden) {
    // Gleaming Viking crown helmet
    ctx.beginPath();
    ctx.moveTo(-16, -38);
    ctx.lineTo(-14, -52);
    ctx.lineTo(-5, -44);
    ctx.lineTo(0, -56);
    ctx.lineTo(5, -44);
    ctx.lineTo(14, -52);
    ctx.lineTo(16, -38);
    ctx.closePath();
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Crown gem
    ctx.fillStyle = '#E5484D';
    ctx.beginPath();
    ctx.arc(0, -43, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (isSnowball) {
    // Frosty slate-blue knit winter beanie
    ctx.beginPath();
    ctx.arc(0, -35, r * 0.36, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = '#4A5B75';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Brim cuff + icy pom-pom
    ctx.fillStyle = '#7C93B4';
    ctx.beginPath();
    ctx.roundRect(-r * 0.39, -39, r * 0.78, 8, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#D9F1FC';
    ctx.beginPath();
    ctx.arc(0, -56, 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else {
    // Cute tiny Nordic knit cap tinted to the player's seat color
    ctx.beginPath();
    ctx.arc(0, -36, r * 0.32, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = seatColor;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.fillStyle = '#FFFDF7';
    ctx.beginPath();
    ctx.roundRect(-r * 0.34, -40, r * 0.68, 7, 3.5);
    ctx.fill();
    ctx.stroke();
  }

  // Iconic colorful striped Atlantic Puffin beak!
  ctx.beginPath();
  ctx.moveTo(0, -17);
  ctx.quadraticCurveTo(13, -15, 10, -4);
  ctx.quadraticCurveTo(0, 1, -10, -4);
  ctx.quadraticCurveTo(-13, -15, 0, -17);
  ctx.closePath();
  ctx.fillStyle = '#F97316';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Golden beak stripe
  ctx.strokeStyle = '#FDE047';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(-6, -11);
  ctx.quadraticCurveTo(0, -8, 6, -11);
  ctx.stroke();

  // Held item!
  if (!isCaught) {
    if (isSnowball) {
      // Fluffy chilly snowball held out in front
      ctx.beginPath();
      ctx.arc(0, 8, 15.5, 0, Math.PI * 2);
      ctx.fillStyle = '#E6F5FD';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#4A3F55';
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-4.5, 3.5, 5, 0, Math.PI * 2);
      ctx.fill();

      // Tiny snowflake glint
      ctx.strokeStyle = '#75B6D9';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(4, 9);
      ctx.lineTo(10, 9);
      ctx.moveTo(7, 6);
      ctx.lineTo(7, 12);
      ctx.stroke();
    } else {
      // Wiggling silver herring or glittering golden salmon right in the beak!
      drawFishInBeak(ctx, 2, -2, isGolden, timeSec + burrow.wiggleOffset);
    }
  }

  // Comical snow-splat burst if snowball was tapped
  if (isBonked) {
    ctx.fillStyle = 'rgba(240, 250, 255, 0.92)';
    ctx.strokeStyle = '#6B8CA6';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      const ang = (i * Math.PI) / 3 + burrow.phaseTimer * 3;
      const dist = 12 + burrow.phaseTimer * 28;
      ctx.beginPath();
      ctx.arc(Math.cos(ang) * dist, -8 + Math.sin(ang) * dist * 0.7, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();

  // Draw hazard dashed ring + ✕ outside clip offset (tracks puffin visibility)
  if (isSnowball && !isBonked && burrow.popProgress > 0.35) {
    ctx.save();
    ctx.translate(0, riseY * 0.5);
    drawSnowballHazardBadge(ctx, r, timeSec);
    ctx.restore();
  }
}

function drawBurrow(
  ctx: CanvasRenderingContext2D,
  burrow: PuffinBurrow,
  seatColor: string,
  rotatedArena: boolean,
  isSolo: boolean,
  timeSec: number,
): void {
  const r = burrow.radius;

  ctx.save();
  ctx.translate(burrow.x, burrow.y);

  // In 2-seat rotated portrait, orient Seat 0 upright for P1 (bottom) and Seat 1 upright for P2 (top)
  if (rotatedArena && !isSolo) {
    ctx.rotate(burrow.seatIndex === 0 ? Math.PI / 2 : -Math.PI / 2);
  }

  // 1. Soft contact shadow beneath snow-burrow mound
  ctx.fillStyle = 'rgba(31, 61, 88, 0.2)';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.34, r * 1.04, r * 0.44, 0, 0, Math.PI * 2);
  ctx.fill();

  // 2. Back snow rim mound
  ctx.fillStyle = '#FFFFFF';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.14, r * 0.96, r * 0.42, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 3. Recessed cozy burrow hole
  const holeGrad = ctx.createRadialGradient(0, r * 0.12, 4, 0, r * 0.16, r * 0.78);
  holeGrad.addColorStop(0, '#182538');
  holeGrad.addColorStop(0.72, '#243A54');
  holeGrad.addColorStop(1, '#335275');
  ctx.fillStyle = holeGrad;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.16, r * 0.76, r * 0.29, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // 4. Clipped emerging puffin (clips neatly at the front snow lip so it pops straight out of the hole!)
  if (burrow.phase !== 'empty' && burrow.popProgress > 0.01) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(-r * 1.35, -r * 1.75, r * 2.7, r * 2.02);
    ctx.clip();
    drawPuffinCharacter(ctx, burrow, seatColor, timeSec);
    ctx.restore();
  }

  // 5. Front snowy mound lip overlapping the bottom of the puffin
  ctx.fillStyle = '#F3FAFE';
  ctx.beginPath();
  ctx.ellipse(0, r * 0.34, r * 0.92, r * 0.22, 0, 0, Math.PI);
  ctx.quadraticCurveTo(0, r * 0.42, -r * 0.92, r * 0.34);
  ctx.closePath();
  ctx.fill();

  // Crisp front rim arc
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.ellipse(0, r * 0.16, r * 0.76, r * 0.29, 0, 0.06 * Math.PI, 0.94 * Math.PI);
  ctx.stroke();

  // Subtle decorative snow pebbles on front lip
  ctx.fillStyle = '#C9E3F2';
  ctx.beginPath();
  ctx.ellipse(-r * 0.52, r * 0.4, 7, 3.5, -0.2, 0, Math.PI * 2);
  ctx.ellipse(r * 0.46, r * 0.42, 6, 3, 0.18, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawRipples(ctx: CanvasRenderingContext2D, ripples: readonly PuffinTapRipple[]): void {
  for (const rip of ripples) {
    const t = Math.min(1, rip.age / rip.maxAge);
    const alpha = Math.max(0, 1 - t);
    const radius =
      rip.kind === 'golden'
        ? 22 + t * 58
        : rip.kind === 'catch'
          ? 18 + t * 44
          : rip.kind === 'bonk'
            ? 20 + t * 42
            : 10 + t * 24;

    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = rip.color;
    ctx.lineWidth = rip.kind === 'golden' ? 4.5 : 3;
    ctx.beginPath();
    ctx.arc(rip.x, rip.y, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
}

export function renderPuffinPop(
  ctx: CanvasRenderingContext2D,
  state: PuffinPopState,
  view: RenderView,
  _art: NorseArt,
): void {
  ctx.save();

  if (state.isSolo) {
    drawSoloMeadowBackdrop(ctx, state, view);
  } else {
    drawDuelSnowfieldBackdrop(ctx, state, view);
  }

  // Draw burrows sorted top-to-bottom in screen depth order
  for (const seat of state.seats) {
    const spec = getVikingSpec(seat.seatIndex);
    for (const burrow of seat.burrows) {
      drawBurrow(ctx, burrow, spec.color, view.rotatedArena, state.isSolo, view.timeSec);
    }
  }

  drawRipples(ctx, state.ripples);

  // Subtle Fjord Frenzy golden border shimmer around solo meadow
  if (state.frenzy && state.isSolo) {
    const pulse = 0.25 + 0.15 * Math.sin(view.timeSec * 8);
    ctx.strokeStyle = `rgba(246, 195, 67, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(
      SOLO_BURROW_LAYOUT[0]!.x - 90,
      SOLO_BURROW_LAYOUT[0]!.y - 88,
      540,
      496,
    );
  }

  ctx.restore();
}

export function renderPuffinPopCardArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: NorseArt,
): void {
  ctx.save();
  art.drawFjordBackdrop(ctx, width, height, 0);

  // Snowy cliff meadow foreground
  ctx.fillStyle = '#E8F5FC';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.56);
  ctx.quadraticCurveTo(width * 0.5, height * 0.46, width, height * 0.56);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Three cheerful burrows with puffins!
  const mockBurrows: PuffinBurrow[] = [
    {
      index: 0,
      seatIndex: 0,
      x: width * 0.24,
      y: height * 0.72,
      radius: 26,
      phase: 'up',
      kind: 'fish',
      popProgress: 1,
      phaseTimer: 0.4,
      visibleAge: 0.5,
      dwellSec: 1.5,
      waveId: 1,
      wiggleOffset: 0,
      fxTimer: 0,
    },
    {
      index: 1,
      seatIndex: 0,
      x: width * 0.5,
      y: height * 0.66,
      radius: 30,
      phase: 'up',
      kind: 'golden',
      popProgress: 1,
      phaseTimer: 0.4,
      visibleAge: 0.5,
      dwellSec: 1.5,
      waveId: 2,
      wiggleOffset: 1.2,
      fxTimer: 0,
    },
    {
      index: 2,
      seatIndex: 1,
      x: width * 0.76,
      y: height * 0.73,
      radius: 25,
      phase: 'up',
      kind: 'snowball',
      popProgress: 1,
      phaseTimer: 0.4,
      visibleAge: 0.5,
      dwellSec: 1.5,
      waveId: 3,
      wiggleOffset: 2.3,
      fxTimer: 0,
    },
  ];

  drawBurrow(ctx, mockBurrows[0]!, getVikingSpec(0).color, false, true, 0.8);
  drawBurrow(ctx, mockBurrows[1]!, PALETTE.gold, false, true, 0.8);
  drawBurrow(ctx, mockBurrows[2]!, getVikingSpec(1).color, false, true, 0.8);

  ctx.restore();
}
