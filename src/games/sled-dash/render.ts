import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  getSlopeAngle,
  getSlopeTan,
  getTrackSurfaceY,
  projectTrackPoint,
  SLED_MAX_ALTITUDE,
  SLED_SOLO_ANCHOR_X,
  SLED_SOLO_ANCHOR_Y,
  SLED_SOLO_ZOOM,
  type CourseBerry,
  type SledDashState,
  type SledRacerState,
} from './types.ts';

function drawPineTree(
  ctx: CanvasRenderingContext2D,
  x: number,
  baseY: number,
  scale: number,
  tint: string,
): void {
  ctx.save();
  ctx.translate(x, baseY);
  ctx.scale(scale, scale);

  // Trunk
  ctx.fillStyle = PALETTE.woodDark;
  ctx.fillRect(-4, -10, 8, 12);

  // Two-tier snowy spruce silhouette
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';

  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(19, -22);
  ctx.lineTo(11, -22);
  ctx.lineTo(24, -4);
  ctx.lineTo(-24, -4);
  ctx.lineTo(-11, -22);
  ctx.lineTo(-19, -22);
  ctx.closePath();
  ctx.fillStyle = tint;
  ctx.fill();
  ctx.stroke();

  // Snow cap on crown
  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(11, -33);
  ctx.quadraticCurveTo(4, -29, 0, -33);
  ctx.quadraticCurveTo(-4, -29, -11, -33);
  ctx.closePath();
  ctx.fillStyle = PALETTE.snow;
  ctx.fill();

  ctx.restore();
}

function drawAlpineBackdrop(
  ctx: CanvasRenderingContext2D,
  state: SledDashState,
  timeSec: number,
): void {
  const avgDist =
    state.racers.length > 0
      ? state.racers.reduce((sum, r) => sum + r.distance, 0) / state.racers.length
      : timeSec * 220;
  const slopeTan = getSlopeTan(state.isSolo);
  const horizonBaseY = state.isSolo ? 215 : 104;
  const horizonY = (x: number): number => horizonBaseY + (x - 500) * slopeTan;

  ctx.save();

  // 1. Full-viewport Nordic alpine sky extending far above canonical arena
  const skyGrad = ctx.createLinearGradient(0, -900, 0, horizonBaseY + 140);
  if (state.frenzy) {
    skyGrad.addColorStop(0, '#1B4B7A');
    skyGrad.addColorStop(0.55, '#2C7BA8');
    skyGrad.addColorStop(0.84, '#59B7CE');
    skyGrad.addColorStop(1, '#BCE9F7');
  } else {
    skyGrad.addColorStop(0, '#276FAF');
    skyGrad.addColorStop(0.56, '#4CA2D4');
    skyGrad.addColorStop(0.86, '#84CCF0');
    skyGrad.addColorStop(1, '#CBEAF9');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-2400, -2400, 6000, 4200);

  // 2. Warm Nordic winter sun (or Northern Lights Aurora ribbons during Fjord Frenzy)
  if (state.frenzy) {
    ctx.save();
    for (let band = 0; band < 2; band++) {
      const baseY = (state.isSolo ? -65 : -130) + band * 85;
      const grad = ctx.createLinearGradient(0, baseY - 55, 0, baseY + 55);
      grad.addColorStop(0, 'rgba(246, 195, 67, 0)');
      grad.addColorStop(
        0.5,
        band === 0 ? 'rgba(94, 234, 212, 0.38)' : 'rgba(246, 195, 67, 0.4)',
      );
      grad.addColorStop(1, 'rgba(246, 195, 67, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(-400, baseY + 60);
      for (let x = -400; x <= 1400; x += 60) {
        const wave = Math.sin(x * 0.008 + timeSec * (2.2 + band * 0.7) + band * 2) * 26;
        ctx.lineTo(x, baseY + wave);
      }
      ctx.lineTo(1400, baseY + 120);
      ctx.lineTo(-400, baseY + 120);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  } else {
    const sunX = 720;
    const sunY = state.isSolo ? -40 : -105;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 136);
    sunHalo.addColorStop(0, 'rgba(255, 245, 196, 0.94)');
    sunHalo.addColorStop(0.38, 'rgba(255, 232, 158, 0.36)');
    sunHalo.addColorStop(1, 'rgba(255, 232, 158, 0)');
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 136, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sunX, sunY, 34, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF3C4';
    ctx.fill();
  }

  // Cheerful winter clouds drifting across upper sky
  const cloudScroll = (avgDist * 0.035) % 1400;
  ctx.fillStyle = 'rgba(255, 252, 245, 0.80)';
  for (let i = -1; i <= 5; i++) {
    const cx = i * 260 - (cloudScroll % 260) + 70;
    const cy = (i & 1) === 0 ? -135 : -24;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.arc(cx + 22, cy - 8, 28, 0, Math.PI * 2);
    ctx.arc(cx + 48, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Layered parallax snow-capped Nordic fjord mountains (gently echoing the downhill vista)
  const backScroll = (avgDist * 0.035) % 520;
  const mtBaseOffset = state.isSolo ? 86 : 0;
  ctx.beginPath();
  ctx.moveTo(-600, 420);
  for (let i = -2; i <= 5; i++) {
    const mx = i * 520 - backScroll;
    ctx.lineTo(mx + 145, -78 + mtBaseOffset);
    ctx.lineTo(mx + 295, 28 + mtBaseOffset);
    ctx.lineTo(mx + 415, -52 + mtBaseOffset);
    ctx.lineTo(mx + 520, 96 + mtBaseOffset);
  }
  ctx.lineTo(2000, 420);
  ctx.closePath();
  ctx.fillStyle = state.frenzy ? '#4A7CA8' : '#6D9DC2';
  ctx.fill();

  const farScroll = (avgDist * 0.07) % 420;
  ctx.beginPath();
  ctx.moveTo(-600, 440);
  for (let i = -2; i <= 6; i++) {
    const mx = i * 420 - farScroll;
    ctx.lineTo(mx + 110, 8 + mtBaseOffset);
    ctx.lineTo(mx + 220, 78 + mtBaseOffset);
    ctx.lineTo(mx + 315, -14 + mtBaseOffset);
    ctx.lineTo(mx + 420, 114 + mtBaseOffset);
  }
  ctx.lineTo(2000, 440);
  ctx.closePath();
  ctx.fillStyle = state.frenzy ? '#5D8FB8' : '#86B6D4';
  ctx.fill();

  // Snow caps on distant peaks
  ctx.fillStyle = 'rgba(244, 250, 253, 0.88)';
  for (let i = -2; i <= 6; i++) {
    const mx = i * 420 - farScroll;
    ctx.beginPath();
    ctx.moveTo(mx + 110, 8 + mtBaseOffset);
    ctx.lineTo(mx + 146, 46 + mtBaseOffset);
    ctx.lineTo(mx + 122, 40 + mtBaseOffset);
    ctx.lineTo(mx + 110, 50 + mtBaseOffset);
    ctx.lineTo(mx + 96, 40 + mtBaseOffset);
    ctx.lineTo(mx + 74, 46 + mtBaseOffset);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(mx + 315, -14 + mtBaseOffset);
    ctx.lineTo(mx + 356, 30 + mtBaseOffset);
    ctx.lineTo(mx + 330, 23 + mtBaseOffset);
    ctx.lineTo(mx + 315, 34 + mtBaseOffset);
    ctx.lineTo(mx + 298, 24 + mtBaseOffset);
    ctx.lineTo(mx + 276, 30 + mtBaseOffset);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Full-viewport diagonally-tilted sunlit snowy mountainside!
  const snowGrad = ctx.createLinearGradient(0, horizonBaseY - 120, 0, 1080);
  snowGrad.addColorStop(0, '#F6FCFF');
  snowGrad.addColorStop(0.52, '#E3F2FA');
  snowGrad.addColorStop(0.84, '#C5E2F3');
  snowGrad.addColorStop(1, '#A4D0EB');
  ctx.fillStyle = snowGrad;
  ctx.beginPath();
  ctx.moveTo(-1200, horizonY(-1200));
  ctx.lineTo(2400, horizonY(2400));
  ctx.lineTo(2400, 2200);
  ctx.lineTo(-1200, 2200);
  ctx.closePath();
  ctx.fill();

  // Crisp tilted alpine horizon ridge line
  ctx.strokeStyle = '#9BC7E0';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(-1200, horizonY(-1200));
  ctx.lineTo(2400, horizonY(2400));
  ctx.stroke();

  const trackScreenScale = state.isSolo ? SLED_SOLO_ZOOM : 1;

  // 5. Parallax snow-dusted Nordic pines lining the tilted upper mountainside crest (behind track -> slower)
  const bgTreePeriod = 210;
  const treeScroll = (((avgDist * 0.34 * trackScreenScale) % bgTreePeriod) + bgTreePeriod) % bgTreePeriod;
  for (let i = -3; i <= 10; i++) {
    const tx = i * bgTreePeriod - treeScroll;
    drawPineTree(ctx, tx, horizonY(tx) + 8, 0.78 + ((i & 1) * 0.16), '#2E7D52');
    drawPineTree(ctx, tx + 98, horizonY(tx + 98) + 10, 0.62, '#3B8F5E');
  }

  // Subtle downhill ski-slope contour shading lines sweeping across the snowy hillside
  ctx.strokeStyle = 'rgba(155, 200, 228, 0.24)';
  ctx.lineWidth = 2;
  for (const offsetY of state.isSolo ? [68, 220, 320] : [55, 240, 460]) {
    ctx.beginPath();
    ctx.moveTo(-900, horizonY(-900) + offsetY);
    ctx.lineTo(2200, horizonY(2200) + offsetY);
    ctx.stroke();
  }

  // 6. Tilted lower foreground snowbanks & pine groves (closer to camera than track -> strictly faster parallax!)
  const lowerRidgeBase = state.isSolo ? 530 : 624;
  const lowerY = (x: number): number => lowerRidgeBase + (x - 500) * slopeTan;

  const fgPeriod = 260;
  const fgTreeScroll = (((avgDist * 1.18 * trackScreenScale) % fgPeriod) + fgPeriod) % fgPeriod;
  ctx.fillStyle = '#C4E3F5';
  ctx.beginPath();
  const fgStartX = -4 * fgPeriod - fgTreeScroll;
  ctx.moveTo(fgStartX, lowerY(fgStartX));
  for (let i = -4; i <= 10; i++) {
    const x0 = i * fgPeriod - fgTreeScroll;
    const xMid = x0 + fgPeriod * 0.5;
    const x1 = x0 + fgPeriod;
    ctx.quadraticCurveTo(xMid, lowerY(xMid) - 20, x1, lowerY(x1));
  }
  ctx.lineTo(2800, 2000);
  ctx.lineTo(-1400, 2000);
  ctx.closePath();
  ctx.fill();

  for (let i = -4; i <= 10; i++) {
    const tx = i * fgPeriod - fgTreeScroll;
    drawPineTree(ctx, tx + 44, lowerY(tx + 44) + 52, 1.05, '#256B45');
    drawPineTree(ctx, tx + 148, lowerY(tx + 148) + 72, 0.9, '#2E7D52');
  }

  // Deeper foreground snowbank (closest layer -> fastest parallax!)
  const deepBase = lowerRidgeBase + 124;
  const deepY = (x: number): number => deepBase + (x - 500) * slopeTan;
  const deepPeriod = 340;
  const deepTreeScroll = (((avgDist * 1.42 * trackScreenScale) % deepPeriod) + deepPeriod) % deepPeriod;

  ctx.fillStyle = '#ABD3EC';
  ctx.beginPath();
  const deepStartX = -3 * deepPeriod - deepTreeScroll;
  ctx.moveTo(deepStartX, deepY(deepStartX));
  for (let i = -3; i <= 9; i++) {
    const x0 = i * deepPeriod - deepTreeScroll;
    const xMid = x0 + deepPeriod * 0.5;
    const x1 = x0 + deepPeriod;
    ctx.quadraticCurveTo(xMid, deepY(xMid) - 24, x1, deepY(x1));
  }
  ctx.lineTo(2800, 2000);
  ctx.lineTo(-1400, 2000);
  ctx.closePath();
  ctx.fill();

  for (let i = -3; i <= 9; i++) {
    const tx = i * deepPeriod - deepTreeScroll;
    drawPineTree(ctx, tx + 96, deepY(tx + 96) + 64, 1.25, '#1F5C3B');
  }

  // 7. Crisp drifting winter snowflakes angled subtly with downhill breeze
  ctx.fillStyle = 'rgba(255, 255, 255, 0.74)';
  for (let i = 0; i < 26; i++) {
    const sx = ((i * 173 - timeSec * (58 + (i % 4) * 16)) % 1360 + 1360) % 1360 - 180;
    const sy = ((i * 97 + timeSec * (26 + (i % 3) * 10)) % 980 + 980) % 980 - 220;
    const r = 2 + (i % 3) * 1.1;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawSledTrackLane(
  ctx: CanvasRenderingContext2D,
  racer: SledRacerState,
  state: SledDashState,
  badgeX: number,
  visLeft: number,
  visRight: number,
  art: NorseArt,
): void {
  const spec = getVikingSpec(racer.seatIndex);
  const yL = getTrackSurfaceY(racer.trackRow, visLeft, state.isSolo);
  const yR = getTrackSurfaceY(racer.trackRow, visRight, state.isSolo);
  const laneTopOffset = state.isSolo ? -14 : -11;
  const laneHeight = state.isSolo ? 32 : 26;

  ctx.save();

  // Groomed snow track bed ribbon sloping diagonally downhill across the full visible viewport!
  ctx.beginPath();
  ctx.moveTo(visLeft, yL + laneTopOffset);
  ctx.lineTo(visRight, yR + laneTopOffset);
  ctx.lineTo(visRight, yR + laneTopOffset + laneHeight);
  ctx.lineTo(visLeft, yL + laneTopOffset + laneHeight);
  ctx.closePath();
  ctx.fillStyle = state.isSolo ? 'rgba(255, 255, 255, 0.86)' : 'rgba(255, 255, 255, 0.78)';
  ctx.fill();

  // Lower snowbank terrace shadow for crisp 2.5D depth
  ctx.beginPath();
  ctx.moveTo(visLeft, yL + laneTopOffset + laneHeight);
  ctx.lineTo(visRight, yR + laneTopOffset + laneHeight);
  ctx.lineTo(visRight, yR + laneTopOffset + laneHeight + (state.isSolo ? 10 : 7));
  ctx.lineTo(visLeft, yL + laneTopOffset + laneHeight + (state.isSolo ? 10 : 7));
  ctx.closePath();
  ctx.fillStyle = 'rgba(122, 174, 210, 0.42)';
  ctx.fill();

  // Seat-colored racing trim stripe along bottom snowbank edge
  ctx.beginPath();
  ctx.moveTo(visLeft, yL + laneTopOffset + laneHeight - 4);
  ctx.lineTo(visRight, yR + laneTopOffset + laneHeight - 4);
  ctx.lineTo(visRight, yR + laneTopOffset + laneHeight);
  ctx.lineTo(visLeft, yL + laneTopOffset + laneHeight);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.globalAlpha = state.isSolo ? 0.3 : 0.25;
  ctx.fill();
  ctx.globalAlpha = 1;

  // Scrolling carved sled-runner snow grooves along the downhill slope
  const dashOffset = -(racer.distance % 92);
  ctx.strokeStyle = 'rgba(150, 198, 228, 0.58)';
  ctx.lineWidth = state.isSolo ? 2.4 : 2;
  ctx.setLineDash([30, 62]);
  ctx.lineDashOffset = -dashOffset;
  ctx.beginPath();
  ctx.moveTo(visLeft, yL - 2);
  ctx.lineTo(visRight, yR - 2);
  ctx.moveTo(visLeft, yL + 6);
  ctx.lineTo(visRight, yR + 6);
  ctx.stroke();
  ctx.setLineDash([]);

  // Small Nordic slalom pine-bough pennant markers scrolling smoothly along upper track edge
  const postStep = 250;
  const firstPost = Math.floor((racer.distance + visLeft - racer.visualX) / postStep) * postStep;
  const lastPost = racer.distance + visRight - racer.visualX + postStep;
  for (let wx = firstPost; wx <= lastPost; wx += postStep) {
    const sx = wx - racer.distance + racer.visualX;
    if (sx < visLeft - 40 || sx > visRight + 40) continue;
    const py = getTrackSurfaceY(racer.trackRow, sx, state.isSolo) + laneTopOffset + 3;
    ctx.strokeStyle = PALETTE.woodPine;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, py);
    ctx.lineTo(sx, py - 18);
    ctx.stroke();

    ctx.fillStyle = state.frenzy ? PALETTE.gold : spec.color;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx, py - 18);
    ctx.lineTo(sx + 14, py - 12);
    ctx.lineTo(sx, py - 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Colorblind-safe lane badge on far-left visible margin in multi-track party/Cup mode
  if (!state.isSolo) {
    const badgeY = getTrackSurfaceY(racer.trackRow, badgeX, false) - 10;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 14.5, 0, Math.PI * 2);
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    art.drawEmblem(ctx, spec.emblem, badgeX, badgeY, 7.2, spec.textOnColor, PALETTE.outline);
  }

  ctx.restore();
}

function drawWoollySheep(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  slopeAngle: number,
  timeSec: number,
  cleared: boolean,
  id: number,
): void {
  const hop = cleared ? Math.abs(Math.sin(timeSec * 12 + id)) * 8 : Math.sin(timeSec * 3.5 + id) * 1.4;
  ctx.save();
  ctx.translate(x, trackY - hop);
  ctx.rotate(slopeAngle * 0.55);

  // Soft snow shadow
  ctx.beginPath();
  ctx.ellipse(0, 3 + hop * 0.4, 21, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Little hooves
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  for (const lx of [-10, -3, 5, 11]) {
    ctx.beginPath();
    ctx.moveTo(lx, -5);
    ctx.lineTo(lx, 1);
    ctx.stroke();
  }

  // Fluffy scalloped cream wool cloud
  ctx.fillStyle = '#FFF9EE';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(-10, -14, 10, 0, Math.PI * 2);
  ctx.arc(0, -19, 12, 0, Math.PI * 2);
  ctx.arc(10, -14, 10, 0, Math.PI * 2);
  ctx.arc(4, -9, 10, 0, Math.PI * 2);
  ctx.arc(-5, -9, 10, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Inner seamless wool fluff fill
  ctx.beginPath();
  ctx.ellipse(0, -13, 14, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  // Cute espresso sheep face facing uphill toward incoming sled
  ctx.beginPath();
  ctx.ellipse(-15, -14, 8, 6.5, -0.15, 0, Math.PI * 2);
  ctx.fillStyle = '#4B3E4D';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Floppy ear
  ctx.beginPath();
  ctx.ellipse(-10, -19, 4.5, 2.5, -0.4, 0, Math.PI * 2);
  ctx.fillStyle = '#4B3E4D';
  ctx.fill();
  ctx.stroke();

  if (cleared) {
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.arc(-17, -15, 2.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.outline;
    ctx.beginPath();
    ctx.arc(-17.4, -15.4, 1.2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.strokeStyle = '#FFF7E6';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(-17, -15, 2.4, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.stroke();
  }

  // Wool tuft
  ctx.beginPath();
  ctx.arc(-14, -20, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#FFF9EE';
  ctx.fill();

  ctx.restore();
}

function drawSnowdriftObstacle(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  slopeAngle: number,
  timeSec: number,
  id: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);
  ctx.rotate(slopeAngle);

  // Soft snow shadow
  ctx.beginPath();
  ctx.ellipse(0, 3, 24, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Rounded frosty snowdrift mound
  ctx.beginPath();
  ctx.moveTo(-23, 2);
  ctx.quadraticCurveTo(-18, -22, -2, -24);
  ctx.quadraticCurveTo(16, -24, 23, 2);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -24, 0, 4);
  grad.addColorStop(0, '#FFFFFF');
  grad.addColorStop(0.65, '#DDF3FC');
  grad.addColorStop(1, '#9FD2EC');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Highlight curve
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.quadraticCurveTo(-2, -20, 8, -14);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Cheerful wooden warning stick & fluttering pennant
  const flutter = Math.sin(timeSec * 9 + id) * 2.5;
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(4, -20);
  ctx.lineTo(4, -36);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(4, -36);
  ctx.lineTo(18, -32 + flutter);
  ctx.lineTo(4, -26);
  ctx.closePath();
  ctx.fillStyle = PALETTE.hazardRing;
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.restore();
}

function drawPineHazard(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  slopeAngle: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);

  // Ground shadow aligned with slope
  ctx.save();
  ctx.rotate(slopeAngle);
  ctx.beginPath();
  ctx.ellipse(0, 3, 21, 5.5, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();
  ctx.restore();

  // Upright chunky snowy alpine spruce obstacle (clearly taller & greener than snowdrifts!)
  drawPineTree(ctx, 0, 1, 0.72, '#1F7A4D');

  // Subtle crimson Nordic ribbon wrap around trunk so it reads unmistakably as a jump hazard
  ctx.fillStyle = '#E5484D';
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(-5.5, -9, 11, 4.5, 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawCrevasseHazard(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  halfWidth: number,
  slopeAngle: number,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);
  ctx.rotate(slopeAngle);

  // Recessed icy-blue glacier trench carved into the snow track
  ctx.beginPath();
  ctx.moveTo(-halfWidth, -6);
  ctx.lineTo(halfWidth, -6);
  ctx.lineTo(halfWidth - 6, 15);
  ctx.lineTo(-halfWidth + 6, 15);
  ctx.closePath();
  const trenchGrad = ctx.createLinearGradient(0, -6, 0, 15);
  trenchGrad.addColorStop(0, '#1D5E96');
  trenchGrad.addColorStop(0.55, '#133C66');
  trenchGrad.addColorStop(1, '#0C2847');
  ctx.fillStyle = trenchGrad;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Glistening ice-blue jagged snow lips on both edges
  ctx.fillStyle = '#9CDCF4';
  ctx.beginPath();
  ctx.moveTo(-halfWidth, -6);
  ctx.lineTo(-halfWidth + 10, -2);
  ctx.lineTo(-halfWidth + 6, 5);
  ctx.lineTo(-halfWidth + 2, 1);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(halfWidth, -6);
  ctx.lineTo(halfWidth - 10, -2);
  ctx.lineTo(halfWidth - 6, 5);
  ctx.lineTo(halfWidth - 2, 1);
  ctx.closePath();
  ctx.fill();

  // Subtle shimmering frost sparkle inside the crevasse
  const shimmer = 0.4 + Math.sin(timeSec * 6 + x * 0.03) * 0.25;
  ctx.fillStyle = `rgba(186, 230, 253, ${shimmer.toFixed(3)})`;
  ctx.beginPath();
  ctx.ellipse(0, 4, halfWidth * 0.55, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawWoodenJumpRamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  halfWidth: number,
  height: number,
  slopeAngle: number,
  frenzy: boolean,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);
  ctx.rotate(slopeAngle);

  // Ground shadow
  ctx.beginPath();
  ctx.ellipse(2, 4, halfWidth + 4, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Golden launch halo at lip
  const glow = 0.26 + Math.sin(timeSec * 7) * 0.12;
  ctx.beginPath();
  ctx.arc(halfWidth - 2, -height - 4, 17, 0, Math.PI * 2);
  ctx.fillStyle = frenzy
    ? `rgba(246, 195, 67, ${(glow + 0.24).toFixed(3)})`
    : `rgba(255, 232, 158, ${glow.toFixed(3)})`;
  ctx.fill();

  // Timber support struts under slope
  ctx.fillStyle = PALETTE.woodDark;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-halfWidth, 2);
  ctx.quadraticCurveTo(0, -height * 0.35, halfWidth, -height - 4);
  ctx.lineTo(halfWidth, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright birch plank top deck angled upward off the downhill grade!
  ctx.beginPath();
  ctx.moveTo(-halfWidth, 2);
  ctx.quadraticCurveTo(0, -height * 0.35, halfWidth, -height - 4);
  ctx.lineTo(halfWidth, -height + 3);
  ctx.quadraticCurveTo(0, -height * 0.35 + 6, -halfWidth + 8, 2);
  ctx.closePath();
  ctx.fillStyle = frenzy ? PALETTE.gold : PALETTE.woodBirch;
  ctx.fill();
  ctx.stroke();

  // Painted golden launch chevrons
  ctx.strokeStyle = frenzy ? PALETTE.parchment : PALETTE.goldLight;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const offset of [-4, 12]) {
    const cx = offset;
    const cy = -height * ((cx + halfWidth) / (halfWidth * 2)) * 0.7 - 3;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 4);
    ctx.lineTo(cx + 3, cy - 2);
    ctx.lineTo(cx - 3, cy - 6);
    ctx.stroke();
  }

  ctx.restore();
}

function drawGoldenCloudberry(
  ctx: CanvasRenderingContext2D,
  berry: CourseBerry,
  x: number,
  trackY: number,
  frenzy: boolean,
  timeSec: number,
): void {
  const bob = Math.sin(timeSec * 5.2 + berry.id * 1.1) * 3;
  const y = trackY - berry.altitude + bob;
  const r = berry.radius;

  ctx.save();
  ctx.translate(x, y);

  // Soft golden sunlight halo (warmer & pulsing brighter during 2x Fjord Frenzy!)
  const pulse = 1 + Math.sin(timeSec * 7.5 + berry.id) * 0.1;
  ctx.beginPath();
  ctx.arc(0, 0, r * (frenzy ? 1.55 : 1.32) * pulse, 0, Math.PI * 2);
  ctx.fillStyle = frenzy ? 'rgba(246, 195, 67, 0.48)' : 'rgba(255, 226, 122, 0.42)';
  ctx.fill();

  // Emerald Nordic leaf crown
  ctx.fillStyle = PALETTE.leafGreen;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 1.9;
  ctx.beginPath();
  ctx.ellipse(-4.5, -r * 0.76, 5.5, 3, -0.45, 0, Math.PI * 2);
  ctx.ellipse(4.5, -r * 0.76, 5.5, 3, 0.45, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Plump scalloped Golden Cloudberry body (unmistakable single collectible silhouette!)
  const grad = ctx.createRadialGradient(-3, -3, 2, 0, 1, r);
  grad.addColorStop(0, '#FFF6B8');
  grad.addColorStop(0.5, '#F6C343');
  grad.addColorStop(1, '#D97706');
  ctx.beginPath();
  ctx.arc(0, 1, r * 0.86, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Crisp glossy highlight dot
  ctx.beginPath();
  ctx.arc(-3.5, -2.5, 3, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fill();

  ctx.restore();
}

function drawVikingSled(
  ctx: CanvasRenderingContext2D,
  racer: SledRacerState,
  state: SledDashState,
  timeSec: number,
  art: NorseArt,
): void {
  const slopeAngle = getSlopeAngle(state.isSolo);
  const trackY = getTrackSurfaceY(racer.trackRow, racer.visualX, state.isSolo);
  const spec = getVikingSpec(racer.seatIndex);
  const altRatio = Math.min(1, racer.z / SLED_MAX_ALTITUDE);

  // Ground shadow hugs the tilted snow slope and softens cleanly with altitude
  ctx.save();
  ctx.translate(racer.visualX, trackY + 3);
  ctx.rotate(slopeAngle);
  ctx.beginPath();
  ctx.ellipse(
    0,
    0,
    Math.max(12, 28 * (1 - altRatio * 0.42)),
    Math.max(3, 6.5 * (1 - altRatio * 0.45)),
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = `rgba(28, 36, 56, ${(0.24 * (1 - altRatio * 0.52)).toFixed(3)})`;
  ctx.fill();
  ctx.restore();

  // Speed streaks aligned with the downhill mountain grade when boosted or on a hot streak!
  if (racer.rampBoostTimer > 0 || racer.streak >= 3 || (state.isSolo && racer.speed >= 390)) {
    ctx.save();
    const pos = projectTrackPoint(racer.trackRow, racer.visualX, racer.z + 12, state.isSolo);
    ctx.translate(pos.x, pos.y);
    ctx.rotate(slopeAngle);
    ctx.strokeStyle =
      racer.rampBoostTimer > 0
        ? 'rgba(246, 195, 67, 0.82)'
        : 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = racer.rampBoostTimer > 0 ? 3.2 : 2.2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const len = 20 + ((i * 11 + Math.floor(timeSec * 44)) % 24);
      const sy = (i - 1) * 9;
      ctx.beginPath();
      ctx.moveTo(-28, sy);
      ctx.lineTo(-28 - len, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(racer.visualX, trackY - racer.z);

  // Sled pitches naturally nose-down along the mountain grade when gliding,
  // tilts nose-up on takeoff/climb, and performs joyful 360° flips off wooden ramps!
  let rotation = slopeAngle;
  if (racer.flipTimer > 0) {
    const progress = 1 - racer.flipTimer / 0.56;
    rotation = slopeAngle - progress * Math.PI * 2;
  } else if (racer.z > 0.5) {
    rotation = slopeAngle + Math.max(-0.42, Math.min(0.22, -racer.vz * 0.00086));
  } else if (racer.stumbleTimer > 0) {
    rotation = slopeAngle + Math.sin(timeSec * 36) * 0.16;
  }

  // Subtle squash & stretch on takeoff and landing
  let sx = 1;
  let sy = 1;
  if (racer.squashTimer > 0) {
    const t = racer.squashTimer / 0.16;
    if (racer.squashKind === 'jump') {
      sx = 1 - 0.12 * t;
      sy = 1 + 0.14 * t;
    } else if (racer.squashKind === 'land') {
      sx = 1 + 0.14 * t;
      sy = 1 - 0.12 * t;
    }
  }

  ctx.rotate(rotation);
  ctx.scale(sx, sy);

  // Fluttering winter scarf trailing uphill behind the Viking kid!
  const scarfWave = Math.sin(timeSec * 16 + racer.seatIndex * 1.3) * 4;
  ctx.beginPath();
  ctx.moveTo(-8, -24);
  ctx.quadraticCurveTo(-22, -26 + scarfWave, -35, -20 - scarfWave * 0.7);
  ctx.lineTo(-33, -14 - scarfWave * 0.7);
  ctx.quadraticCurveTo(-20, -20 + scarfWave, -8, -19);
  ctx.closePath();
  ctx.fillStyle = spec.accent;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Cheerful Viking kid seated inside the sled
  const mood =
    racer.stumbleTimer > 0
      ? 'dizzy'
      : racer.cheerTimer > 0 || racer.flipTimer > 0
        ? 'cheer'
        : 'happy';
  art.drawVikingAvatar(ctx, {
    x: -1,
    y: -26,
    radius: 17.5,
    seatIndex: racer.seatIndex,
    mood,
    showShadow: false,
    showEmblem: true,
    glow: racer.rampBoostTimer > 0,
  });

  // Carved wooden Nordic sled hull + curled front runner prow
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // Metal-shod sled runner rail with curled scroll nose
  ctx.beginPath();
  ctx.moveTo(-25, 0);
  ctx.lineTo(22, 0);
  ctx.quadraticCurveTo(32, 0, 31, -9);
  ctx.quadraticCurveTo(30, -14, 24, -13);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 5.4;
  ctx.stroke();
  ctx.strokeStyle = '#DCE8F2';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Vertical wooden struts connecting runner to sled seat
  ctx.strokeStyle = PALETTE.woodDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-14, -1);
  ctx.lineTo(-14, -9);
  ctx.moveTo(12, -1);
  ctx.lineTo(12, -9);
  ctx.stroke();

  // Seat-colored painted birch sled deck body
  ctx.beginPath();
  ctx.moveTo(-24, -9);
  ctx.lineTo(21, -9);
  ctx.quadraticCurveTo(27, -14, 20, -18);
  ctx.lineTo(-22, -18);
  ctx.quadraticCurveTo(-28, -14, -24, -9);
  ctx.closePath();
  ctx.fillStyle = PALETTE.woodBirch;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Painted seat-color racing stripe on sled flank
  ctx.beginPath();
  ctx.roundRect(-18, -15.5, 34, 4.5, 2);
  ctx.fillStyle = spec.color;
  ctx.fill();

  ctx.restore();
}

export function renderSledDash(
  ctx: CanvasRenderingContext2D,
  state: SledDashState,
  view: RenderView,
  art: NorseArt,
): void {
  drawAlpineBackdrop(ctx, state, view.timeSec);

  const slopeAngle = getSlopeAngle(state.isSolo);
  const visibleLeft = view.visibleArena?.left ?? 0;
  const visibleRight = view.visibleArena?.right ?? ARENA_WIDTH;

  ctx.save();
  if (state.isSolo) {
    // Heroic solo downhill camera zoom centered cleanly on the mountain track
    ctx.translate(SLED_SOLO_ANCHOR_X, SLED_SOLO_ANCHOR_Y);
    ctx.scale(SLED_SOLO_ZOOM, SLED_SOLO_ZOOM);
    ctx.translate(-SLED_SOLO_ANCHOR_X, -SLED_SOLO_ANCHOR_Y);
  }

  const visLeft = state.isSolo
    ? Math.min(-120, SLED_SOLO_ANCHOR_X + (visibleLeft - SLED_SOLO_ANCHOR_X) / SLED_SOLO_ZOOM - 90)
    : Math.min(-120, visibleLeft - 90);
  const visRight = state.isSolo
    ? Math.max(ARENA_WIDTH + 120, SLED_SOLO_ANCHOR_X + (visibleRight - SLED_SOLO_ANCHOR_X) / SLED_SOLO_ZOOM + 90)
    : Math.max(ARENA_WIDTH + 120, visibleRight + 90);
  const badgeX = Math.max(32, Math.min(206, visibleLeft + 26));

  // Render tracks top-to-bottom (row 0 -> row 3) for natural 2.5D painter's order
  const sortedRacers = [...state.racers].sort((a, b) => a.trackRow - b.trackRow);

  for (const racer of sortedRacers) {
    drawSledTrackLane(ctx, racer, state, badgeX, visLeft, visRight, art);

    // Draw visible obstacles along this racer's tilted downhill track
    for (let i = 0; i < state.obstacles.length; i++) {
      const obs = state.obstacles[i]!;
      const sx = obs.worldX - racer.distance + racer.visualX;
      if (sx < visLeft - 90) continue;
      if (sx > visRight + 100) break;
      const trackY = getTrackSurfaceY(racer.trackRow, sx, state.isSolo);

      if (obs.kind === 'ramp') {
        drawWoodenJumpRamp(
          ctx,
          sx,
          trackY,
          obs.halfWidth,
          obs.height,
          slopeAngle,
          state.frenzy,
          view.timeSec,
        );
      } else if (obs.kind === 'sheep') {
        drawWoollySheep(
          ctx,
          sx,
          trackY,
          slopeAngle,
          view.timeSec,
          racer.resolvedObstacles.has(obs.id),
          obs.id,
        );
      } else if (obs.kind === 'pine') {
        drawPineHazard(ctx, sx, trackY, slopeAngle);
      } else if (obs.kind === 'crevasse') {
        drawCrevasseHazard(ctx, sx, trackY, obs.halfWidth, slopeAngle, view.timeSec);
      } else {
        drawSnowdriftObstacle(ctx, sx, trackY, slopeAngle, view.timeSec, obs.id);
      }
    }

    // Draw visible uncollected Golden Cloudberries along this racer's tilted downhill track
    for (let i = 0; i < state.berries.length; i++) {
      const berry = state.berries[i]!;
      if (racer.collectedBerries.has(berry.id)) continue;
      const sx = berry.worldX - racer.distance + racer.visualX;
      if (sx < visLeft - 50) continue;
      if (sx > visRight + 60) break;
      const trackY = getTrackSurfaceY(racer.trackRow, sx, state.isSolo);
      drawGoldenCloudberry(ctx, berry, sx, trackY, state.frenzy, view.timeSec);
    }

    // Draw the Viking kid sled racer
    drawVikingSled(ctx, racer, state, view.timeSec, art);
  }

  // Draw transient powdery snow puffs
  for (const pf of state.puffs) {
    const alpha = Math.max(0, 1 - pf.age / pf.maxAge);
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.beginPath();
    ctx.arc(pf.x, pf.y, pf.size * (0.7 + (1 - alpha) * 0.5), 0, Math.PI * 2);
    ctx.fillStyle = pf.color;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

export function renderSledDashCardArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: NorseArt,
): void {
  ctx.save();

  // Sunny alpine sky + diagonally sloping snowy hill fallback
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#4CA2D4');
  sky.addColorStop(0.55, '#BFE6FA');
  sky.addColorStop(1, '#E8F6FC');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = '#F4FAFD';
  ctx.beginPath();
  ctx.moveTo(0, height * 0.52);
  ctx.lineTo(width, height * 0.72);
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fill();

  drawWoodenJumpRamp(ctx, width * 0.36, height * 0.72, 26, 16, 0.2, false, 0);
  drawWoollySheep(ctx, width * 0.72, height * 0.84, 0.2, 0, false, 1);

  ctx.save();
  ctx.translate(width * 0.44, height * 0.5);
  ctx.rotate(-0.18);
  art.drawVikingAvatar(ctx, {
    x: 0,
    y: -12,
    radius: 16,
    seatIndex: 0,
    mood: 'cheer',
    showShadow: false,
  });
  ctx.restore();

  ctx.restore();
}
