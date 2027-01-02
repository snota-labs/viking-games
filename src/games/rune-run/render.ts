import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  projectTrailPoint,
  RUNE_FRENZY_SEC,
  RUNE_HORIZON_Y,
  RUNE_PLAYER_Y,
  RUNE_ROAD_HALF_W_BOTTOM,
  RUNE_VISIBLE_DEPTH,
  type RuneRunState,
  type RunnerSeatState,
  type TrailArch,
  type TrailObstacle,
  type TrailProp,
  type TrailRune,
} from './types.ts';

function drawSkyAndFjordHorizon(
  ctx: CanvasRenderingContext2D,
  view: RenderView,
  frenzy: boolean,
  worldZ: number,
): void {
  const vis = view.visibleArena ?? {
    left: 0,
    right: ARENA_WIDTH,
    top: 0,
    bottom: ARENA_HEIGHT,
  };
  const skyTop = Math.min(-420, vis.top - 260);
  const left = Math.min(-360, vis.left - 80);
  const width = Math.max(ARENA_WIDTH + 720, vis.right - vis.left + 160);

  // 1. Sunlit Nordic coastal sky (shifts to glowing aurora twilight during Fjord Frenzy)
  const skyGrad = ctx.createLinearGradient(0, skyTop, 0, RUNE_HORIZON_Y + 30);
  if (frenzy) {
    skyGrad.addColorStop(0, '#1B3D6B');
    skyGrad.addColorStop(0.55, '#2A6D8F');
    skyGrad.addColorStop(1, '#7CDFD0');
  } else {
    skyGrad.addColorStop(0, '#3C9AE0');
    skyGrad.addColorStop(0.58, '#7DCBF5');
    skyGrad.addColorStop(1, '#DDF4FF');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(left, skyTop, width, RUNE_HORIZON_Y - skyTop + 40);

  // 2. Soft sunlit clouds or shimmering Northern Lights ribbons
  if (frenzy) {
    ctx.save();
    for (let band = 0; band < 3; band++) {
      ctx.beginPath();
      const baseY = skyTop + (RUNE_HORIZON_Y - skyTop) * (0.36 + band * 0.16);
      for (let x = left; x <= left + width; x += 64) {
        const wave =
          Math.sin(x * 0.008 + view.timeSec * (1.8 + band * 0.35) + band * 2.1) * 26;
        if (x === left) ctx.moveTo(x, baseY + wave);
        else ctx.lineTo(x, baseY + wave);
      }
      ctx.lineWidth = 34 - band * 6;
      ctx.strokeStyle =
        band === 0
          ? 'rgba(110, 243, 194, 0.34)'
          : band === 1
            ? 'rgba(246, 211, 101, 0.28)'
            : 'rgba(130, 198, 255, 0.3)';
      ctx.lineCap = 'round';
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Cheerful drifting Norse clouds filling both portrait upper sky and landscape sky
    ctx.save();
    ctx.fillStyle = 'rgba(255, 253, 246, 0.84)';
    const cloudDrift = (view.timeSec * 12) % 1300;
    const skySpan = Math.max(180, RUNE_HORIZON_Y - skyTop);
    const cloudSpecs = [
      { x: 140, y: RUNE_HORIZON_Y - 118, r: 34 },
      { x: 420, y: RUNE_HORIZON_Y - 165, r: 42 },
      { x: 760, y: RUNE_HORIZON_Y - 128, r: 38 },
      { x: 960, y: RUNE_HORIZON_Y - 82, r: 28 },
      { x: 260, y: skyTop + skySpan * 0.34, r: 40 },
      { x: 640, y: skyTop + skySpan * 0.28, r: 36 },
    ];
    for (const c of cloudSpecs) {
      const cx = ((c.x + cloudDrift) % 1280) - 140;
      ctx.beginPath();
      ctx.arc(cx, c.y, c.r, 0, Math.PI * 2);
      ctx.arc(cx + c.r * 0.85, c.y + 4, c.r * 0.78, 0, Math.PI * 2);
      ctx.arc(cx - c.r * 0.75, c.y + 7, c.r * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 3. Distant snow-capped Nordic mountain peaks flanking the coastal bay
  const drawMountain = (peakX: number, peakY: number, halfBase: number, bodyColor: string): void => {
    ctx.beginPath();
    ctx.moveTo(peakX - halfBase, RUNE_HORIZON_Y + 6);
    ctx.lineTo(peakX, peakY);
    ctx.lineTo(peakX + halfBase, RUNE_HORIZON_Y + 6);
    ctx.closePath();
    ctx.fillStyle = bodyColor;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Snow cap
    ctx.beginPath();
    ctx.moveTo(peakX, peakY);
    ctx.lineTo(peakX - halfBase * 0.34, peakY + (RUNE_HORIZON_Y - peakY) * 0.4);
    ctx.lineTo(peakX - halfBase * 0.1, peakY + (RUNE_HORIZON_Y - peakY) * 0.32);
    ctx.lineTo(peakX + halfBase * 0.1, peakY + (RUNE_HORIZON_Y - peakY) * 0.44);
    ctx.lineTo(peakX + halfBase * 0.34, peakY + (RUNE_HORIZON_Y - peakY) * 0.38);
    ctx.closePath();
    ctx.fillStyle = frenzy ? '#E2F8FF' : '#FFFDF8';
    ctx.fill();
  };

  drawMountain(170, RUNE_HORIZON_Y - 94, 210, frenzy ? '#446A92' : '#6A93B4');
  drawMountain(845, RUNE_HORIZON_Y - 102, 225, frenzy ? '#3E6288' : '#628BAC');
  drawMountain(340, RUNE_HORIZON_Y - 56, 150, frenzy ? '#537BA4' : '#7FA6C4');
  drawMountain(680, RUNE_HORIZON_Y - 62, 165, frenzy ? '#5078A0' : '#79A0BE');

  // 4. Sparkling turquoise coastal fjord water stretching from horizon to bottom of viewport
  const bottom = Math.max(ARENA_HEIGHT + 420, vis.bottom + 260);
  const seaGrad = ctx.createLinearGradient(0, RUNE_HORIZON_Y, 0, bottom);
  seaGrad.addColorStop(0, frenzy ? '#2885AD' : '#3DAAD4');
  seaGrad.addColorStop(0.5, frenzy ? '#1F6C94' : '#268BB6');
  seaGrad.addColorStop(1, frenzy ? '#175074' : '#1D6B94');
  ctx.fillStyle = seaGrad;
  ctx.fillRect(left, RUNE_HORIZON_Y, width, bottom - RUNE_HORIZON_Y);

  // Shimmering water wavelets on both outer flanks
  ctx.save();
  ctx.strokeStyle = frenzy ? 'rgba(155, 248, 224, 0.34)' : 'rgba(224, 248, 255, 0.34)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  const seaScroll = (worldZ * 0.25) % 90;
  for (let row = 0; row < 12; row++) {
    const wy = RUNE_HORIZON_Y + 26 + ((row * 68 + seaScroll) % Math.max(200, bottom - RUNE_HORIZON_Y));
    const sway = Math.sin(view.timeSec * 1.6 + row * 1.1) * 14;
    for (const side of [-1, 1] as const) {
      const wx = ARENA_WIDTH * 0.5 + side * (290 + row * 24) + sway;
      ctx.beginPath();
      ctx.moveTo(wx - 22, wy);
      ctx.quadraticCurveTo(wx, wy - 5, wx + 22, wy);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCoastalMeadowAndRoad(
  ctx: CanvasRenderingContext2D,
  view: RenderView,
  worldZ: number,
  frenzy: boolean,
): void {
  const vis = view.visibleArena ?? {
    left: 0,
    right: ARENA_WIDTH,
    top: 0,
    bottom: ARENA_HEIGHT,
  };
  const bottomY = Math.max(ARENA_HEIGHT + 420, vis.bottom + 260);
  const cx = ARENA_WIDTH * 0.5;
  const horizonRoadHalf = projectTrailPoint(1, RUNE_VISIBLE_DEPTH, 0).roadHalfW;
  const bottomSpanRatio = (bottomY - RUNE_HORIZON_Y) / (RUNE_PLAYER_Y - RUNE_HORIZON_Y);
  const bottomRoadHalf = horizonRoadHalf + (RUNE_ROAD_HALF_W_BOTTOM - horizonRoadHalf) * bottomSpanRatio;

  // 1. Emerald coastal grassy cliff shoulders flanking the 3-lane trail
  const cliffOuterTop = horizonRoadHalf * 1.95;
  const cliffOuterBottom = bottomRoadHalf * 1.72;

  ctx.save();
  // Soft white surf foam hugging the cliff edges
  ctx.beginPath();
  ctx.moveTo(cx - cliffOuterTop - 10, RUNE_HORIZON_Y);
  ctx.lineTo(cx - cliffOuterBottom - 26, bottomY);
  ctx.lineTo(cx + cliffOuterBottom + 26, bottomY);
  ctx.lineTo(cx + cliffOuterTop + 10, RUNE_HORIZON_Y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(236, 250, 255, 0.42)';
  ctx.fill();

  // Lush sunlit emerald grass peninsula
  const grassGrad = ctx.createLinearGradient(0, RUNE_HORIZON_Y, 0, bottomY);
  grassGrad.addColorStop(0, frenzy ? '#4BA87A' : '#65B95B');
  grassGrad.addColorStop(0.5, frenzy ? '#3E946C' : '#53A64B');
  grassGrad.addColorStop(1, frenzy ? '#317C5A' : '#438D3D');
  ctx.beginPath();
  ctx.moveTo(cx - cliffOuterTop, RUNE_HORIZON_Y);
  ctx.lineTo(cx - cliffOuterBottom, bottomY);
  ctx.lineTo(cx + cliffOuterBottom, bottomY);
  ctx.lineTo(cx + cliffOuterTop, RUNE_HORIZON_Y);
  ctx.closePath();
  ctx.fillStyle = grassGrad;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // 2. Outer carved Norse timber curbs framing the 3-lane trail
  const curbWTop = 10;
  const curbWBottom = 22;
  ctx.beginPath();
  ctx.moveTo(cx - horizonRoadHalf - curbWTop, RUNE_HORIZON_Y);
  ctx.lineTo(cx - bottomRoadHalf - curbWBottom, bottomY);
  ctx.lineTo(cx + bottomRoadHalf + curbWBottom, bottomY);
  ctx.lineTo(cx + horizonRoadHalf + curbWTop, RUNE_HORIZON_Y);
  ctx.closePath();
  ctx.fillStyle = '#9D6535';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // 3. Left & Right warm Nordic birch plank lanes
  const plankGrad = ctx.createLinearGradient(0, RUNE_HORIZON_Y, 0, bottomY);
  plankGrad.addColorStop(0, '#DFB479');
  plankGrad.addColorStop(1, '#C38E50');
  ctx.beginPath();
  ctx.moveTo(cx - horizonRoadHalf, RUNE_HORIZON_Y);
  ctx.lineTo(cx - bottomRoadHalf, bottomY);
  ctx.lineTo(cx + bottomRoadHalf, bottomY);
  ctx.lineTo(cx + horizonRoadHalf, RUNE_HORIZON_Y);
  ctx.closePath();
  ctx.fillStyle = plankGrad;
  ctx.fill();

  // 4. Center sunlit flagstone lane (matches card art & makes the 3 lanes unmistakable at a glance!)
  const midTopHalf = horizonRoadHalf / 3;
  const midBotHalf = bottomRoadHalf / 3;
  const stoneGrad = ctx.createLinearGradient(0, RUNE_HORIZON_Y, 0, bottomY);
  stoneGrad.addColorStop(0, '#DDD5C5');
  stoneGrad.addColorStop(1, '#BEB4A2');
  ctx.beginPath();
  ctx.moveTo(cx - midTopHalf, RUNE_HORIZON_Y);
  ctx.lineTo(cx - midBotHalf, bottomY);
  ctx.lineTo(cx + midBotHalf, bottomY);
  ctx.lineTo(cx + midTopHalf, RUNE_HORIZON_Y);
  ctx.closePath();
  ctx.fillStyle = stoneGrad;
  ctx.fill();

  // 5. Scrolling horizontal plank & flagstone seams (communicates crisp forward speed!)
  const seamStep = 95;
  const startZ = Math.floor(worldZ / seamStep) * seamStep;
  for (let z = startZ; z < worldZ + RUNE_VISIBLE_DEPTH; z += seamStep) {
    const zRel = z - worldZ;
    if (zRel < -180) continue;
    const p = projectTrailPoint(1, zRel, 0);
    if (p.y > bottomY + 10) continue;

    ctx.strokeStyle = 'rgba(44, 34, 48, 0.24)';
    ctx.lineWidth = Math.max(1.2, 2.4 * p.scale);
    ctx.beginPath();
    ctx.moveTo(cx - p.roadHalfW, p.y);
    ctx.lineTo(cx + p.roadHalfW, p.y);
    ctx.stroke();

    // Subtle highlight bevel under each plank
    ctx.strokeStyle = 'rgba(255, 247, 230, 0.22)';
    ctx.lineWidth = Math.max(1, 1.5 * p.scale);
    ctx.beginPath();
    ctx.moveTo(cx - p.roadHalfW + 3, p.y + 2 * p.scale);
    ctx.lineTo(cx + p.roadHalfW - 3, p.y + 2 * p.scale);
    ctx.stroke();
  }

  // 6. Crisp carved lane dividers between Lane 0 | Lane 1 | Lane 2
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  for (const sign of [-1, 1] as const) {
    ctx.beginPath();
    ctx.moveTo(cx + sign * midTopHalf, RUNE_HORIZON_Y);
    ctx.lineTo(cx + sign * midBotHalf, bottomY);
    ctx.stroke();

    // Warm golden inner trim alongside divider
    ctx.strokeStyle = frenzy ? 'rgba(130, 245, 210, 0.65)' : 'rgba(246, 215, 145, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx + sign * (midTopHalf + 2.5), RUNE_HORIZON_Y);
    ctx.lineTo(cx + sign * (midBotHalf + 4), bottomY);
    ctx.stroke();
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
  }

  // Soft full-width horizon atmospheric haze blending distant sea & cliff tip seamlessly (zero box seam!)
  const mistLeft = Math.min(-360, vis.left - 40);
  const mistWidth = Math.max(ARENA_WIDTH + 720, vis.right - vis.left + 80);
  const mistGrad = ctx.createLinearGradient(0, RUNE_HORIZON_Y - 2, 0, RUNE_HORIZON_Y + 46);
  mistGrad.addColorStop(0, frenzy ? 'rgba(124, 223, 208, 0.52)' : 'rgba(221, 244, 255, 0.52)');
  mistGrad.addColorStop(1, 'rgba(221, 244, 255, 0)');
  ctx.fillStyle = mistGrad;
  ctx.fillRect(mistLeft, RUNE_HORIZON_Y - 2, mistWidth, 48);

  ctx.restore();
}

function drawCliffProp(
  ctx: CanvasRenderingContext2D,
  prop: TrailProp,
  zRel: number,
): void {
  const base = projectTrailPoint(1, zRel, 0);
  const s = base.scale * prop.scale;
  if (s < 0.12) return;
  const x = ARENA_WIDTH * 0.5 + prop.side * (base.roadHalfW * prop.offset + 22 * base.scale);
  const y = base.y;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (prop.kind === 'pine') {
    // Ground contact shadow
    ctx.beginPath();
    ctx.ellipse(0, 4, 22, 8, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(24, 52, 34, 0.25)';
    ctx.fill();
    // Trunk
    ctx.fillStyle = '#7A4C2A';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.6;
    ctx.fillRect(-5, -18, 10, 22);
    ctx.strokeRect(-5, -18, 10, 22);
    // Layered Nordic pine tiers
    const tiers = [
      { y: -14, w: 28, h: 30, col: '#2D7B48' },
      { y: -32, w: 22, h: 28, col: '#3A9454' },
      { y: -49, w: 15, h: 24, col: '#4EB064' },
    ];
    for (const t of tiers) {
      ctx.beginPath();
      ctx.moveTo(0, t.y - t.h);
      ctx.lineTo(-t.w, t.y);
      ctx.lineTo(t.w, t.y);
      ctx.closePath();
      ctx.fillStyle = t.col;
      ctx.fill();
      ctx.stroke();
    }
  } else if (prop.kind === 'rock') {
    ctx.beginPath();
    ctx.ellipse(0, 2, 20, 7, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(24, 52, 34, 0.22)';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-18, 2);
    ctx.quadraticCurveTo(-16, -18, -2, -20);
    ctx.quadraticCurveTo(15, -19, 18, 2);
    ctx.closePath();
    ctx.fillStyle = '#8FA0A9';
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    // Moss cap
    ctx.beginPath();
    ctx.ellipse(-2, -14, 11, 5, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = '#75BD52';
    ctx.fill();
  } else if (prop.kind === 'flowers') {
    const colors = ['#FFF9E2', '#F6C343', '#7BC8F6'];
    for (let i = 0; i < 3; i++) {
      const fx = (i - 1) * 11;
      const fy = (i % 2) * -6;
      ctx.beginPath();
      ctx.arc(fx, fy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = colors[i]!;
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  } else {
    // Carved rune milepost alongside curb
    ctx.fillStyle = '#9D6535';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(-6, -30, 12, 32, 3);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#F6C343';
    ctx.beginPath();
    ctx.arc(0, -21, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawDragonArch(
  ctx: CanvasRenderingContext2D,
  arch: TrailArch,
  zRel: number,
  timeSec: number,
): void {
  const center = projectTrailPoint(1, zRel, 0);
  const s = center.scale;
  if (s < 0.14 || zRel < -45) return;

  const cx = ARENA_WIDTH * 0.5;
  const pillarOffset = center.roadHalfW + 18 * s;
  const archTopY = center.y - 134 * s;
  const beamH = 22 * s;
  const pillarW = 20 * s;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Glowing Bifrost floor guide strip in the boost lane
  const boostPt = projectTrailPoint(arch.boostLane, zRel, 0);
  const laneW = center.roadHalfW * 0.58;
  const pulse = 0.72 + Math.sin(timeSec * 8) * 0.22;
  ctx.fillStyle = `rgba(124, 228, 196, ${0.32 * pulse})`;
  ctx.beginPath();
  ctx.ellipse(boostPt.x, boostPt.y, laneW * 0.48, 16 * s, 0, 0, Math.PI * 2);
  ctx.fill();

  // Left and right carved timber pillars
  ctx.fillStyle = '#9D6535';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = Math.max(1.8, 3 * s);
  for (const sign of [-1, 1] as const) {
    const px = cx + sign * pillarOffset - pillarW / 2;
    ctx.beginPath();
    ctx.roundRect(px, archTopY, pillarW, center.y - archTopY + 4 * s, 4 * s);
    ctx.fill();
    ctx.stroke();

    // Carved dragon finial head atop each pillar
    ctx.beginPath();
    ctx.arc(cx + sign * pillarOffset, archTopY - 12 * s, 11 * s, 0, Math.PI * 2);
    ctx.fillStyle = '#C98949';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#9D6535';
  }

  // Curved overhead Norse beam
  ctx.beginPath();
  ctx.moveTo(cx - pillarOffset - 16 * s, archTopY + beamH * 0.6);
  ctx.quadraticCurveTo(cx, archTopY - 18 * s, cx + pillarOffset + 16 * s, archTopY + beamH * 0.6);
  ctx.lineTo(cx + pillarOffset + 16 * s, archTopY + beamH * 1.45);
  ctx.quadraticCurveTo(cx, archTopY + beamH * 0.35, cx - pillarOffset - 16 * s, archTopY + beamH * 1.45);
  ctx.closePath();
  ctx.fillStyle = '#B8783E';
  ctx.fill();
  ctx.stroke();

  // Hanging golden boost banner above the active boost lane!
  const bannerY = archTopY + beamH * 0.95;
  ctx.beginPath();
  ctx.moveTo(boostPt.x - 16 * s, bannerY);
  ctx.lineTo(boostPt.x + 16 * s, bannerY);
  ctx.lineTo(boostPt.x + 14 * s, bannerY + 28 * s);
  ctx.lineTo(boostPt.x, bannerY + 38 * s);
  ctx.lineTo(boostPt.x - 14 * s, bannerY + 28 * s);
  ctx.closePath();
  ctx.fillStyle = '#F6C343';
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, 2.4 * s);
  ctx.stroke();

  // Bright star/chevron glint inside banner
  ctx.beginPath();
  ctx.moveTo(boostPt.x - 6 * s, bannerY + 20 * s);
  ctx.lineTo(boostPt.x, bannerY + 12 * s);
  ctx.lineTo(boostPt.x + 6 * s, bannerY + 20 * s);
  ctx.strokeStyle = '#FFFDF5';
  ctx.lineWidth = Math.max(1.6, 2.6 * s);
  ctx.stroke();

  ctx.restore();
}

function drawGoldenRune(
  ctx: CanvasRenderingContext2D,
  rune: TrailRune,
  zRel: number,
  timeSec: number,
  frenzy: boolean,
): void {
  const bob = Math.sin(timeSec * 5.6 + rune.id * 0.9) * 5;
  const pt = projectTrailPoint(rune.lane, zRel, rune.altitude + bob);
  const groundPt = projectTrailPoint(rune.lane, zRel, 0);
  const s = pt.scale;
  if (s < 0.14) return;

  ctx.save();
  // Grounded contact shadow directly beneath rune
  ctx.beginPath();
  ctx.ellipse(groundPt.x, groundPt.y + 2 * s, 18 * s, 6.5 * s, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(44, 34, 48, 0.24)';
  ctx.fill();

  ctx.translate(pt.x, pt.y);
  ctx.scale(s, s);

  // Shimmering radial glow halo
  const haloR = 26 + Math.sin(timeSec * 7 + rune.id) * 3;
  ctx.beginPath();
  ctx.arc(0, 0, haloR, 0, Math.PI * 2);
  ctx.fillStyle = frenzy ? 'rgba(124, 240, 206, 0.36)' : 'rgba(246, 195, 67, 0.34)';
  ctx.fill();

  // Hexagonal carved golden Norse rune stone
  ctx.beginPath();
  ctx.moveTo(0, -21);
  ctx.lineTo(15, -10);
  ctx.lineTo(15, 10);
  ctx.lineTo(0, 21);
  ctx.lineTo(-15, 10);
  ctx.lineTo(-15, -10);
  ctx.closePath();
  ctx.fillStyle = frenzy ? '#FFE27A' : '#F6C343';
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Inner warm bevel face
  ctx.beginPath();
  ctx.moveTo(0, -15);
  ctx.lineTo(10, -7);
  ctx.lineTo(10, 7);
  ctx.lineTo(0, 15);
  ctx.lineTo(-10, 7);
  ctx.lineTo(-10, -7);
  ctx.closePath();
  ctx.fillStyle = '#FFF0A8';
  ctx.fill();

  // Carved Nordic Elder Futhark-inspired geometric glyph (pure vector, zero font dependency)
  ctx.strokeStyle = '#9C5C14';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  switch (rune.glyphIndex % 5) {
    case 0: // Othala-like diamond
      ctx.moveTo(0, -9);
      ctx.lineTo(6, -1);
      ctx.lineTo(-5, 9);
      ctx.moveTo(0, -9);
      ctx.lineTo(-6, -1);
      ctx.lineTo(5, 9);
      break;
    case 1: // Fehu-like branches
      ctx.moveTo(-4, 9);
      ctx.lineTo(-4, -9);
      ctx.lineTo(5, -4);
      ctx.moveTo(-4, -2);
      ctx.lineTo(5, 2);
      break;
    case 2: // Algiz-like trident
      ctx.moveTo(0, 9);
      ctx.lineTo(0, -9);
      ctx.moveTo(-6, -7);
      ctx.lineTo(0, 0);
      ctx.lineTo(6, -7);
      break;
    case 3: // Sowilo-like lightning
      ctx.moveTo(4, -9);
      ctx.lineTo(-5, -1);
      ctx.lineTo(5, 1);
      ctx.lineTo(-4, 9);
      break;
    default: // Raidho-like banner
      ctx.moveTo(-4, 9);
      ctx.lineTo(-4, -9);
      ctx.lineTo(5, -3);
      ctx.lineTo(-4, 1);
      ctx.lineTo(5, 9);
      break;
  }
  ctx.stroke();

  ctx.restore();
}

function drawTrailObstacle(
  ctx: CanvasRenderingContext2D,
  obs: TrailObstacle,
  zRel: number,
  timeSec: number,
): void {
  const pt = projectTrailPoint(obs.lane, zRel, 0);
  const s = pt.scale;
  if (s < 0.14) return;

  ctx.save();
  ctx.translate(pt.x, pt.y);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Soft grounded shadow
  ctx.beginPath();
  ctx.ellipse(0, 5, obs.kind === 'fence' ? 42 : 34, 11, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(44, 34, 48, 0.28)';
  ctx.fill();

  if (obs.kind === 'boulder') {
    // Tall mossy granite boulder (unmistakably solid -> switch lanes!)
    ctx.beginPath();
    ctx.moveTo(-34, 4);
    ctx.quadraticCurveTo(-36, -34, -14, -54);
    ctx.quadraticCurveTo(4, -64, 24, -46);
    ctx.quadraticCurveTo(38, -28, 34, 4);
    ctx.closePath();
    ctx.fillStyle = '#7E909C';
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Lighter granite facet highlight
    ctx.beginPath();
    ctx.moveTo(-18, -10);
    ctx.lineTo(-10, -44);
    ctx.lineTo(12, -38);
    ctx.lineTo(6, -6);
    ctx.closePath();
    ctx.fillStyle = '#9DB0BC';
    ctx.fill();

    // Lush emerald moss cap
    ctx.beginPath();
    ctx.moveTo(-22, -36);
    ctx.quadraticCurveTo(-4, -62, 22, -40);
    ctx.quadraticCurveTo(10, -30, -4, -34);
    ctx.quadraticCurveTo(-14, -28, -22, -36);
    ctx.closePath();
    ctx.fillStyle = '#6DBD4F';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.stroke();
  } else if (obs.kind === 'cart') {
    // Tall chunky Viking wooden barrel-cart (unmistakably tall -> switch lanes!)
    // Side wheels
    for (const wx of [-31, 31]) {
      ctx.beginPath();
      ctx.ellipse(wx, -12, 7, 16, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#7D4B22';
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
    // Stacked timber cart body
    ctx.beginPath();
    ctx.roundRect(-29, -56, 58, 52, 8);
    ctx.fillStyle = '#A96B36';
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    // Horizontal plank bands + brass studs
    ctx.fillStyle = '#8C5324';
    ctx.fillRect(-28, -40, 56, 8);
    ctx.fillRect(-28, -22, 56, 8);
    ctx.strokeRect(-28, -40, 56, 8);
    ctx.strokeRect(-28, -22, 56, 8);
    // Decorative round red/gold shield strapped to the back of the cart
    ctx.beginPath();
    ctx.arc(0, -32, 16, 0, Math.PI * 2);
    ctx.fillStyle = '#E5484D';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -32, 6, 0, Math.PI * 2);
    ctx.fillStyle = '#F6C343';
    ctx.fill();
    ctx.stroke();
  } else if (obs.kind === 'sheep') {
    // Cozy napping woolly Nordic sheep (low hurdle -> hop over OR weave!)
    const breathe = Math.sin(timeSec * 3.4 + obs.id) * 1.4;
    // Fluffy wool cloud body
    ctx.fillStyle = '#FFFDF7';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.arc(-15, -14 - breathe * 0.4, 15, 0, Math.PI * 2);
    ctx.arc(0, -18 - breathe * 0.6, 17, 0, Math.PI * 2);
    ctx.arc(16, -14 - breathe * 0.4, 15, 0, Math.PI * 2);
    ctx.arc(-6, -10, 14, 0, Math.PI * 2);
    ctx.arc(8, -10, 14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    // Soft wool center fill to clean interior lines
    ctx.beginPath();
    ctx.ellipse(0, -14 - breathe * 0.4, 24, 13, 0, 0, Math.PI * 2);
    ctx.fill();

    // Cute sleepy face
    ctx.beginPath();
    ctx.ellipse(-20, -11, 11, 9, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = '#F7DEC8';
    ctx.fill();
    ctx.stroke();
    // Little ears
    ctx.beginPath();
    ctx.ellipse(-28, -16, 6, 3.2, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F2C1B6';
    ctx.fill();
    ctx.stroke();
    // Happy closed sleepy eyes
    ctx.beginPath();
    ctx.arc(-23, -12, 2.6, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.arc(-16, -11, 2.6, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.1;
    ctx.stroke();
  } else {
    // Low carved birch timber hurdle fence (clear jumpable height!)
    // Left & right low posts
    ctx.fillStyle = '#8B5628';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    for (const px of [-36, 36]) {
      ctx.beginPath();
      ctx.roundRect(px - 6, -30, 12, 32, 3);
      ctx.fill();
      ctx.stroke();
    }
    // Crossbar with yellow/white Nordic chevron paint so kids read "HOP!" instantly
    ctx.beginPath();
    ctx.roundRect(-42, -26, 84, 13, 4);
    ctx.fillStyle = '#F6C343';
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#FFFDF5';
    for (let i = -24; i <= 24; i += 24) {
      ctx.fillRect(i - 6, -24, 10, 9);
    }
  }

  ctx.restore();
}

function drawRunnerViking(
  ctx: CanvasRenderingContext2D,
  runner: RunnerSeatState,
  zRel: number,
  timeSec: number,
  isGhost: boolean,
): void {
  const spec = getVikingSpec(runner.seatIndex);
  const pt = projectTrailPoint(runner.lanePos, zRel, runner.altitude);
  const groundPt = projectTrailPoint(runner.lanePos, zRel, 0);
  const s = pt.scale * (isGhost ? 0.9 : 1.18);
  if (s < 0.15) return;

  ctx.save();
  if (isGhost) {
    ctx.globalAlpha = 0.54;
  } else if (runner.invulnTimer > 0 && Math.floor(timeSec * 18) % 2 === 0) {
    ctx.globalAlpha = 0.68;
  }

  // Ground shadow shrinks softly as Viking jumps higher
  const shadowScale = Math.max(0.45, 1 - runner.altitude / 155);
  ctx.beginPath();
  ctx.ellipse(groundPt.x, groundPt.y + 4 * s, 26 * s * shadowScale, 9 * s * shadowScale, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(44, 34, 48, 0.30)';
  ctx.fill();

  // Boost golden speed aura around feet when surging from a Dragon Arch
  if (runner.boostTimer > 0 && !isGhost) {
    ctx.beginPath();
    ctx.ellipse(pt.x, pt.y - 24 * s, 38 * s, 44 * s, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(124, 240, 206, 0.28)';
    ctx.fill();
  }

  ctx.translate(pt.x, pt.y);
  ctx.scale(s, s);
  const bounce = runner.grounded ? Math.abs(Math.sin(runner.stridePhase)) * 6 : 0;
  const wobble = runner.stumbleTimer > 0 ? Math.sin(timeSec * 36) * 0.2 : 0;
  ctx.rotate(runner.laneLean * 0.24 + wobble);
  ctx.translate(0, -bounce);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 1. Pumping Viking boots (alternating stride when grounded, tucked joyfully in midair)
  const leftLegY = runner.grounded ? Math.sin(runner.stridePhase) * 8 : -7;
  const rightLegY = runner.grounded ? -Math.sin(runner.stridePhase) * 8 : -4;
  ctx.fillStyle = '#5E3B26';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.roundRect(-16, -12 + leftLegY, 12, 16, 5);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.roundRect(4, -12 + rightLegY, 12, 16, 5);
  ctx.fill();
  ctx.stroke();

  // 2. Tunic torso
  ctx.beginPath();
  ctx.roundRect(-19, -46, 38, 36, 12);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.stroke();

  // Cozy fur trim hem
  ctx.beginPath();
  ctx.roundRect(-20, -16, 40, 8, 4);
  ctx.fillStyle = '#FFF5DF';
  ctx.fill();
  ctx.stroke();

  // 3. Fluttering Norse cape on back with seat colorblind emblem
  const capeWave = Math.sin(timeSec * 14 + runner.seatIndex) * 4;
  ctx.beginPath();
  ctx.moveTo(-16, -42);
  ctx.lineTo(16, -42);
  ctx.quadraticCurveTo(21, -24, 18 + capeWave * 0.6, -12 + Math.abs(capeWave) * 0.3);
  ctx.quadraticCurveTo(0, -8 + capeWave * 0.5, -18 + capeWave * 0.6, -12 + Math.abs(capeWave) * 0.3);
  ctx.quadraticCurveTo(-21, -24, -16, -42);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.stroke();

  // Seat emblem medallion on cape (dark espresso on cream for P3 Amber for high contrast)
  ctx.beginPath();
  ctx.arc(0, -27, 9.5, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF7E6';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.fillStyle = spec.seatIndex === 2 ? PALETTE.outline : spec.color;
  ctx.font = '900 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.emblemSymbol, 0, -26.5);

  // 4. Arms swinging or raised in joyful leap!
  const armRaise = runner.grounded ? Math.sin(runner.stridePhase) * 6 : -16;
  ctx.fillStyle = spec.color;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.ellipse(-22, -31 + armRaise, 7, 11, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(22, -31 - (runner.grounded ? armRaise : -16), 7, 11, -0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // 5. Rounded Viking helmet (back/3-4 rear view with iconic seat silhouette!)
  ctx.beginPath();
  ctx.arc(0, -56, 20, 0, Math.PI * 2);
  ctx.fillStyle = '#F7DEC8';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Braided hair tuft peeking beneath helmet
  ctx.beginPath();
  ctx.ellipse(-11, -43, 6, 4.5, -0.3, 0, Math.PI * 2);
  ctx.ellipse(11, -43, 6, 4.5, 0.3, 0, Math.PI * 2);
  ctx.fillStyle = '#EAB308';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Helmet dome
  ctx.beginPath();
  ctx.arc(0, -58, 21, Math.PI * 1.05, Math.PI * -0.05);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.stroke();

  // Golden helmet brow band
  ctx.beginPath();
  ctx.roundRect(-21, -60, 42, 7, 3);
  ctx.fillStyle = '#F6C343';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Seat-distinct helmet ornaments (curved horns / wings / beanie pom / antlers)
  if (spec.helmet === 'horns') {
    for (const sign of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(sign * 16, -63);
      ctx.quadraticCurveTo(sign * 30, -68, sign * 24, -84);
      ctx.quadraticCurveTo(sign * 19, -73, sign * 11, -70);
      ctx.closePath();
      ctx.fillStyle = '#FFF7E6';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.stroke();
    }
  } else if (spec.helmet === 'wings') {
    for (const sign of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(sign * 18, -62);
      ctx.lineTo(sign * 32, -76);
      ctx.lineTo(sign * 27, -60);
      ctx.lineTo(sign * 17, -56);
      ctx.closePath();
      ctx.fillStyle = '#E0F2FE';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  } else if (spec.helmet === 'beanie') {
    ctx.beginPath();
    ctx.arc(0, -82, 7.5, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF7E6';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.stroke();
  } else {
    for (const sign of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(sign * 14, -66);
      ctx.lineTo(sign * 24, -82);
      ctx.moveTo(sign * 20, -76);
      ctx.lineTo(sign * 29, -76);
      ctx.strokeStyle = '#FFF7E6';
      ctx.lineWidth = 4.5;
      ctx.stroke();
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  // Comical dizzy stars circling overhead during brief stumble
  if (runner.stumbleTimer > 0 && !isGhost) {
    for (let k = 0; k < 3; k++) {
      const a = timeSec * 9 + (k * Math.PI * 2) / 3;
      const sx = Math.cos(a) * 20;
      const sy = -88 + Math.sin(a) * 6;
      ctx.beginPath();
      ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
      ctx.fillStyle = '#F6C343';
      ctx.fill();
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();
    }
  }

  ctx.restore();
}

interface RenderableItem {
  zRel: number;
  draw: () => void;
}

export function renderRuneRun(
  ctx: CanvasRenderingContext2D,
  state: RuneRunState,
  view: RenderView,
  _art: NorseArt,
): void {
  const player = state.runners[0];
  if (!player) return;
  const cameraZ = player.worldZ;
  const timeLeft = Math.max(0, state.durationSec - state.elapsedSec);
  const frenzy = timeLeft <= RUNE_FRENZY_SEC && timeLeft > 0;

  // 1. Sky, Aurora/Clouds, Snow Peaks, Fjord Sea
  drawSkyAndFjordHorizon(ctx, view, frenzy, cameraZ);

  // 2. Emerald Coastal Cliff Peninsula & Carved 3-Lane Plank/Flagstone Road
  drawCoastalMeadowAndRoad(ctx, view, cameraZ, frenzy);

  // 3. Collect all visible depth-sorted world entities (strict painter's order back-to-front!)
  const items: RenderableItem[] = [];

  for (const prop of state.props) {
    const zRel = prop.worldZ - cameraZ;
    if (zRel < -120 || zRel > RUNE_VISIBLE_DEPTH) continue;
    items.push({
      zRel,
      draw: () => drawCliffProp(ctx, prop, zRel),
    });
  }

  for (const arch of state.arches) {
    const zRel = arch.worldZ - cameraZ;
    if (zRel < -60 || zRel > RUNE_VISIBLE_DEPTH) continue;
    items.push({
      zRel,
      draw: () => drawDragonArch(ctx, arch, zRel, view.timeSec),
    });
  }

  for (const obs of state.obstacles) {
    const zRel = obs.worldZ - cameraZ;
    if (zRel < -65 || zRel > RUNE_VISIBLE_DEPTH) continue;
    items.push({
      zRel,
      draw: () => drawTrailObstacle(ctx, obs, zRel, view.timeSec),
    });
  }

  for (const rune of state.runes) {
    if ((rune.collectedByMask & 1) !== 0) continue;
    const zRel = rune.worldZ - cameraZ;
    if (zRel < -50 || zRel > RUNE_VISIBLE_DEPTH) continue;
    items.push({
      zRel,
      draw: () => drawGoldenRune(ctx, rune, zRel, view.timeSec, frenzy),
    });
  }

  // Friendly rival Cup ghost runners (when within visible trail window)
  for (let i = 1; i < state.runners.length; i++) {
    const rival = state.runners[i]!;
    const zRel = rival.worldZ - cameraZ;
    if (zRel < -60 || zRel > RUNE_VISIBLE_DEPTH * 0.9) continue;
    items.push({
      zRel,
      draw: () => drawRunnerViking(ctx, rival, zRel, view.timeSec, true),
    });
  }

  // Player Viking at zRel = 0
  items.push({
    zRel: 0,
    draw: () => drawRunnerViking(ctx, player, 0, view.timeSec, false),
  });

  // Sort back-to-front (descending zRel)
  items.sort((a, b) => b.zRel - a.zRel);
  for (const item of items) {
    item.draw();
  }

  // 4. Trail dust & boost sparkles
  for (const p of state.particles) {
    const zRel = p.worldZ - cameraZ;
    if (zRel < -80 || zRel > RUNE_VISIBLE_DEPTH) continue;
    const pt = projectTrailPoint(p.lanePos, zRel, p.altitude);
    const alpha = Math.max(0, 1 - p.life / p.maxLife);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, p.size * pt.scale * (0.6 + alpha * 0.5), 0, Math.PI * 2);
    ctx.fillStyle = p.color;
    ctx.fill();
    ctx.restore();
  }

  // 5. Crisp speed streaks during Dragon Arch boost or Fjord Frenzy
  if (player.boostTimer > 0 || frenzy) {
    ctx.save();
    ctx.strokeStyle =
      player.boostTimer > 0
        ? 'rgba(130, 245, 210, 0.45)'
        : 'rgba(255, 244, 188, 0.28)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const prog = ((view.timeSec * 2.6 + i * 0.37) % 1);
      const sx = ARENA_WIDTH * 0.5 + side * (160 + prog * 190 + (i % 3) * 28);
      const sy = RUNE_HORIZON_Y + 60 + prog * 410;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + side * 14, sy + 44);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export function renderRuneRunCardArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: NorseArt,
): void {
  ctx.save();
  // Fallback canvas art matching the sunlit coastal 3-lane trail
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#4FA9E8');
  sky.addColorStop(0.55, '#B7E6FC');
  sky.addColorStop(1, '#4FA34B');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Tapered wooden road
  ctx.beginPath();
  ctx.moveTo(width * 0.4, height * 0.35);
  ctx.lineTo(width * 0.6, height * 0.35);
  ctx.lineTo(width * 0.85, height);
  ctx.lineTo(width * 0.15, height);
  ctx.closePath();
  ctx.fillStyle = '#C99557';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Glowing golden runes
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(width * (0.48 + i * 0.05), height * (0.62 - i * 0.09), 9 - i * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = '#F6C343';
    ctx.fill();
    ctx.stroke();
  }

  art.drawVikingAvatar(ctx, {
    x: width * 0.38,
    y: height * 0.62,
    radius: 26,
    seatIndex: 0,
    mood: 'happy',
  });
  ctx.restore();
}
