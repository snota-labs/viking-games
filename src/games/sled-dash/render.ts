import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  SLED_MAX_ALTITUDE,
  SLED_TRACK_Y,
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

  ctx.save();

  // 1. Full-viewport Nordic sky extending far above canonical arena (for tall portrait screens)
  const skyGrad = ctx.createLinearGradient(0, -900, 0, 145);
  if (state.frenzy) {
    skyGrad.addColorStop(0, '#1B4B7A');
    skyGrad.addColorStop(0.58, '#2C7BA8');
    skyGrad.addColorStop(0.85, '#59B7CE');
    skyGrad.addColorStop(1, '#BCE9F7');
  } else {
    skyGrad.addColorStop(0, '#276FAF');
    skyGrad.addColorStop(0.58, '#4CA2D4');
    skyGrad.addColorStop(0.86, '#84CCF0');
    skyGrad.addColorStop(1, '#CBEAF9');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(-2400, -2400, 6000, 2560);

  // 2. Warm Nordic winter sun (or Northern Lights Aurora ribbons during Fjord Frenzy)
  if (state.frenzy) {
    ctx.save();
    for (let band = 0; band < 2; band++) {
      const baseY = -130 + band * 85;
      const grad = ctx.createLinearGradient(0, baseY - 55, 0, baseY + 55);
      grad.addColorStop(0, 'rgba(246, 195, 67, 0)');
      grad.addColorStop(
        0.5,
        band === 0 ? 'rgba(94, 234, 212, 0.36)' : 'rgba(246, 195, 67, 0.38)',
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
    // Soft glowing winter sun perched above the distant alpine peaks
    const sunX = 710;
    const sunY = -105;
    const sunHalo = ctx.createRadialGradient(sunX, sunY, 16, sunX, sunY, 130);
    sunHalo.addColorStop(0, 'rgba(255, 245, 196, 0.92)');
    sunHalo.addColorStop(0.38, 'rgba(255, 232, 158, 0.34)');
    sunHalo.addColorStop(1, 'rgba(255, 232, 158, 0)');
    ctx.fillStyle = sunHalo;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 130, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(sunX, sunY, 32, 0, Math.PI * 2);
    ctx.fillStyle = '#FFF3C4';
    ctx.fill();
  }

  // Cheerful winter clouds drifting lazily across upper sky
  const cloudScroll = (avgDist * 0.035) % 1400;
  ctx.fillStyle = 'rgba(255, 252, 245, 0.80)';
  for (let i = -1; i <= 5; i++) {
    const cx = i * 260 - (cloudScroll % 260) + 70;
    const cy = (i & 1) === 0 ? -155 : -42;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.arc(cx + 22, cy - 8, 28, 0, Math.PI * 2);
    ctx.arc(cx + 48, cy, 22, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. Layered parallax snow-capped Nordic fjord mountains (back range + sunlit front range)
  const backScroll = (avgDist * 0.035) % 520;
  ctx.beginPath();
  ctx.moveTo(-600, 128);
  for (let i = -2; i <= 5; i++) {
    const mx = i * 520 - backScroll;
    ctx.lineTo(mx + 145, -82);
    ctx.lineTo(mx + 295, 24);
    ctx.lineTo(mx + 415, -56);
    ctx.lineTo(mx + 520, 90);
  }
  ctx.lineTo(2000, 128);
  ctx.closePath();
  ctx.fillStyle = state.frenzy ? '#4A7CA8' : '#6D9DC2';
  ctx.fill();

  const farScroll = (avgDist * 0.07) % 420;
  ctx.beginPath();
  ctx.moveTo(-600, 128);
  for (let i = -2; i <= 6; i++) {
    const mx = i * 420 - farScroll;
    ctx.lineTo(mx + 110, 4);
    ctx.lineTo(mx + 220, 72);
    ctx.lineTo(mx + 315, -18);
    ctx.lineTo(mx + 420, 108);
  }
  ctx.lineTo(2000, 128);
  ctx.closePath();
  ctx.fillStyle = state.frenzy ? '#5D8FB8' : '#86B6D4';
  ctx.fill();

  // Snow caps on peaks
  ctx.fillStyle = 'rgba(244, 250, 253, 0.88)';
  for (let i = -2; i <= 6; i++) {
    const mx = i * 420 - farScroll;
    ctx.beginPath();
    ctx.moveTo(mx + 110, 4);
    ctx.lineTo(mx + 146, 42);
    ctx.lineTo(mx + 122, 36);
    ctx.lineTo(mx + 110, 46);
    ctx.lineTo(mx + 96, 36);
    ctx.lineTo(mx + 74, 42);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(mx + 315, -18);
    ctx.lineTo(mx + 356, 26);
    ctx.lineTo(mx + 330, 19);
    ctx.lineTo(mx + 315, 30);
    ctx.lineTo(mx + 298, 20);
    ctx.lineTo(mx + 276, 26);
    ctx.closePath();
    ctx.fill();
  }

  // 4. Full-viewport sunlit snowy mountainside hillside (y >= 104 extending deep into portrait bottom)
  const snowGrad = ctx.createLinearGradient(0, 104, 0, 960);
  snowGrad.addColorStop(0, '#F5FBFE');
  snowGrad.addColorStop(0.55, '#E3F2FA');
  snowGrad.addColorStop(0.85, '#C8E4F4');
  snowGrad.addColorStop(1, '#A7D2EC');
  ctx.fillStyle = snowGrad;
  ctx.fillRect(-2400, 104, 6000, 2600);

  // Subtle sunlit alpine horizon ridge stroke
  ctx.strokeStyle = '#9BC7E0';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-600, 104);
  ctx.lineTo(2000, 104);
  ctx.stroke();

  // 5. Parallax snow-dusted Nordic pines lining the upper slope crest (y = 110)
  const treeScroll = (avgDist * 0.28) % 210;
  for (let i = -2; i <= 9; i++) {
    const tx = i * 210 - treeScroll;
    drawPineTree(ctx, tx, 112, 0.72 + ((i & 1) * 0.16), '#2E7D52');
    drawPineTree(ctx, tx + 96, 114, 0.56, '#3B8F5E');
  }

  // 6. Cozy lower portrait valley snowbanks, Nordic pine groves & cheerful valley hill silhouettes
  ctx.fillStyle = '#C4E3F5';
  ctx.beginPath();
  ctx.moveTo(-600, 620);
  for (let x = -600; x <= 1800; x += 180) {
    ctx.quadraticCurveTo(x + 90, 594, x + 180, 620);
  }
  ctx.lineTo(1800, 1600);
  ctx.lineTo(-600, 1600);
  ctx.closePath();
  ctx.fill();

  const fgTreeScroll = (avgDist * 0.48) % 260;
  for (let i = -2; i <= 8; i++) {
    const tx = i * 260 - fgTreeScroll;
    drawPineTree(ctx, tx + 40, 672, 1.05, '#256B45');
    drawPineTree(ctx, tx + 135, 694, 0.85, '#2E7D52');
  }

  // Deeper snowy foreground drift with cozy birch fence posts for tall portrait screens
  ctx.fillStyle = '#ABD3EC';
  ctx.beginPath();
  ctx.moveTo(-600, 742);
  for (let x = -600; x <= 1800; x += 240) {
    ctx.quadraticCurveTo(x + 120, 710, x + 240, 742);
  }
  ctx.lineTo(1800, 1600);
  ctx.lineTo(-600, 1600);
  ctx.closePath();
  ctx.fill();

  const deepTreeScroll = (avgDist * 0.72) % 340;
  for (let i = -2; i <= 7; i++) {
    const tx = i * 340 - deepTreeScroll;
    drawPineTree(ctx, tx + 90, 810, 1.25, '#1F5C3B');
  }

  // 7. Gentle drifting winter snowflakes across the alpine air
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  for (let i = 0; i < 24; i++) {
    const sx = ((i * 173 - timeSec * (48 + (i % 4) * 14)) % 1280 + 1280) % 1280 - 140;
    const sy = ((i * 97 + timeSec * (24 + (i % 3) * 10)) % 920 + 920) % 920 - 220;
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
  frenzy: boolean,
  badgeX: number,
  visLeft: number,
  visRight: number,
  art: NorseArt,
): void {
  const trackY = SLED_TRACK_Y[racer.trackRow] ?? 304;
  const spec = getVikingSpec(racer.seatIndex);
  const trackW = visRight - visLeft;

  ctx.save();

  // Groomed snow track bed ribbon spanning the full visible viewport width (including 16:9 monitors)
  const laneTop = trackY - 12;
  const laneHeight = 28;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.76)';
  ctx.fillRect(visLeft, laneTop, trackW, laneHeight);

  // Subtle lower snow lip shadow for crisp 2.5D terrace readability
  ctx.fillStyle = 'rgba(130, 178, 212, 0.36)';
  ctx.fillRect(visLeft, laneTop + laneHeight, trackW, 7);

  // Subtle seat-colored trail trim line along bottom snowbank edge
  ctx.fillStyle = spec.color;
  ctx.globalAlpha = 0.24;
  ctx.fillRect(visLeft, laneTop + laneHeight - 4, trackW, 4);
  ctx.globalAlpha = 1;

  // Scrolling carved sled-runner snow grooves & distance snow markers
  const dashOffset = -(racer.distance % 90);
  ctx.strokeStyle = 'rgba(155, 200, 228, 0.55)';
  ctx.lineWidth = 2;
  ctx.setLineDash([28, 62]);
  ctx.lineDashOffset = -dashOffset;
  ctx.beginPath();
  ctx.moveTo(visLeft, trackY - 2);
  ctx.lineTo(visRight, trackY - 2);
  ctx.moveTo(visLeft, trackY + 6);
  ctx.lineTo(visRight, trackY + 6);
  ctx.stroke();
  ctx.setLineDash([]);

  // Small Nordic slalom pine-bough post markers scrolling smoothly on upper track edge
  const postStep = 260;
  const firstPost = Math.floor((racer.distance + visLeft - racer.visualX) / postStep) * postStep;
  const lastPost = racer.distance + visRight - racer.visualX + postStep;
  for (let wx = firstPost; wx <= lastPost; wx += postStep) {
    const sx = wx - racer.distance + racer.visualX;
    if (sx < visLeft - 40 || sx > visRight + 40) continue;
    ctx.strokeStyle = PALETTE.woodPine;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(sx, laneTop + 3);
    ctx.lineTo(sx, laneTop - 16);
    ctx.stroke();

    ctx.fillStyle = frenzy ? PALETTE.gold : spec.color;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(sx, laneTop - 16);
    ctx.lineTo(sx + 13, laneTop - 11);
    ctx.lineTo(sx, laneTop - 6);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Colorblind-safe lane badge on far-left visible margin (identifies each Viking's track instantly!)
  const badgeY = trackY - 10;
  ctx.beginPath();
  ctx.arc(badgeX, badgeY, 15, 0, Math.PI * 2);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  art.drawEmblem(ctx, spec.emblem, badgeX, badgeY, 7.5, spec.textOnColor, PALETTE.outline);

  ctx.restore();
}

function drawWoollySheep(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  timeSec: number,
  cleared: boolean,
  id: number,
): void {
  const hop = cleared ? Math.abs(Math.sin(timeSec * 12 + id)) * 8 : Math.sin(timeSec * 3.5 + id) * 1.4;
  ctx.save();
  ctx.translate(x, trackY - hop);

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

  // Cute espresso sheep face on left side (facing incoming sled!)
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

  // Expressive eyes (happy wide eyes when hopped over, cozy sleepy eyes while waiting)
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

  // Little wool tuft on top of head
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
  timeSec: number,
  id: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);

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

  // Highlight facet curve
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.quadraticCurveTo(-2, -20, 8, -14);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Cheerful tiny wooden warning stick & fluttering Nordic pennant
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

function drawWoodenJumpRamp(
  ctx: CanvasRenderingContext2D,
  x: number,
  trackY: number,
  halfWidth: number,
  height: number,
  frenzy: boolean,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, trackY);

  // Ground shadow
  ctx.beginPath();
  ctx.ellipse(2, 4, halfWidth + 4, 6, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Subtle golden launch halo at lip
  const glow = 0.25 + Math.sin(timeSec * 7) * 0.12;
  ctx.beginPath();
  ctx.arc(halfWidth - 2, -height - 2, 16, 0, Math.PI * 2);
  ctx.fillStyle = frenzy
    ? `rgba(246, 195, 67, ${(glow + 0.22).toFixed(3)})`
    : `rgba(255, 232, 158, ${glow.toFixed(3)})`;
  ctx.fill();

  // Timber support struts under slope
  ctx.fillStyle = PALETTE.woodDark;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(-halfWidth, 2);
  ctx.quadraticCurveTo(0, -height * 0.35, halfWidth, -height);
  ctx.lineTo(halfWidth, 2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Bright birch plank top deck
  ctx.beginPath();
  ctx.moveTo(-halfWidth, 2);
  ctx.quadraticCurveTo(0, -height * 0.35, halfWidth, -height);
  ctx.lineTo(halfWidth, -height + 7);
  ctx.quadraticCurveTo(0, -height * 0.35 + 6, -halfWidth + 8, 2);
  ctx.closePath();
  ctx.fillStyle = frenzy ? PALETTE.gold : PALETTE.woodBirch;
  ctx.fill();
  ctx.stroke();

  // Painted golden chevron stripes indicating "LAUNCH UP!"
  ctx.strokeStyle = frenzy ? PALETTE.parchment : PALETTE.goldLight;
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const offset of [-4, 12]) {
    const cx = offset;
    const cy = -height * ((cx + halfWidth) / (halfWidth * 2)) * 0.65 - 2;
    ctx.beginPath();
    ctx.moveTo(cx - 5, cy + 4);
    ctx.lineTo(cx + 3, cy - 2);
    ctx.lineTo(cx - 3, cy - 6);
    ctx.stroke();
  }

  ctx.restore();
}

function drawCourseBerry(
  ctx: CanvasRenderingContext2D,
  berry: CourseBerry,
  x: number,
  trackY: number,
  timeSec: number,
): void {
  const bob = Math.sin(timeSec * 5.2 + berry.id * 1.1) * 3.2;
  const y = trackY - berry.altitude + bob;
  const r = berry.radius;

  ctx.save();
  ctx.translate(x, y);

  if (berry.kind === 'golden') {
    // Radiant golden star-berry halo
    const pulse = 1 + Math.sin(timeSec * 9 + berry.id) * 0.14;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.48 * pulse, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(246, 195, 67, 0.38)';
    ctx.fill();

    // 5-point golden star-berry silhouette (unmistakable high-value target!)
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5 + Math.sin(timeSec * 3 + berry.id) * 0.08;
      const rad = i % 2 === 0 ? r * 1.05 : r * 0.52;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Glint center
    ctx.beginPath();
    ctx.arc(-2, -2, r * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFDF0';
    ctx.fill();
  } else {
    // Plump ruby Nordic cloudberry cluster
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 224, 232, 0.42)';
    ctx.fill();

    // Little green Nordic leaf crown
    ctx.fillStyle = PALETTE.leafGreen;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.ellipse(-4, -r * 0.72, 5.5, 3, -0.45, 0, Math.PI * 2);
    ctx.ellipse(4, -r * 0.72, 5.5, 3, 0.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Cluster drupelets
    const grad = ctx.createRadialGradient(-3, -3, 2, 0, 0, r);
    grad.addColorStop(0, '#FF8FA3');
    grad.addColorStop(0.55, PALETTE.berryRed);
    grad.addColorStop(1, '#A61E4D');
    ctx.beginPath();
    ctx.arc(0, 1, r * 0.82, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Gloss dot
    ctx.beginPath();
    ctx.arc(-3.5, -2.5, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.fill();
  }

  ctx.restore();
}

function drawVikingSled(
  ctx: CanvasRenderingContext2D,
  racer: SledRacerState,
  timeSec: number,
  art: NorseArt,
): void {
  const trackY = SLED_TRACK_Y[racer.trackRow] ?? 304;
  const spec = getVikingSpec(racer.seatIndex);
  const altRatio = Math.min(1, racer.z / SLED_MAX_ALTITUDE);

  // Ground shadow shrinks and softens cleanly with altitude
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(
    racer.visualX,
    trackY + 3,
    Math.max(12, 28 * (1 - altRatio * 0.42)),
    Math.max(3, 6.5 * (1 - altRatio * 0.45)),
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = `rgba(28, 36, 56, ${(0.24 * (1 - altRatio * 0.52)).toFixed(3)})`;
  ctx.fill();
  ctx.restore();

  // Speed streaks behind sled when on a ramp boost or hot streak
  if (racer.rampBoostTimer > 0 || racer.streak >= 3) {
    ctx.save();
    ctx.strokeStyle =
      racer.rampBoostTimer > 0
        ? 'rgba(246, 195, 67, 0.78)'
        : 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = racer.rampBoostTimer > 0 ? 3.2 : 2.2;
    ctx.lineCap = 'round';
    const baseY = trackY - racer.z - 12;
    for (let i = 0; i < 3; i++) {
      const len = 18 + ((i * 11 + Math.floor(timeSec * 40)) % 22);
      const sy = baseY + (i - 1) * 9;
      ctx.beginPath();
      ctx.moveTo(racer.visualX - 28, sy);
      ctx.lineTo(racer.visualX - 28 - len, sy);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(racer.visualX, trackY - racer.z);

  // Compute pitch & joyful trick flip rotation
  let rotation = 0;
  if (racer.flipTimer > 0) {
    const progress = 1 - racer.flipTimer / 0.56;
    rotation = -progress * Math.PI * 2;
  } else if (racer.z > 0.5) {
    rotation = Math.max(-0.34, Math.min(0.24, -racer.vz * 0.00078));
  } else if (racer.stumbleTimer > 0) {
    rotation = Math.sin(timeSec * 36) * 0.14;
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

  // Fluttering winter scarf trailing behind the Viking kid!
  const scarfWave = Math.sin(timeSec * 16 + racer.seatIndex * 1.3) * 4;
  ctx.beginPath();
  ctx.moveTo(-8, -24);
  ctx.quadraticCurveTo(-22, -26 + scarfWave, -34, -20 - scarfWave * 0.7);
  ctx.lineTo(-32, -14 - scarfWave * 0.7);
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

  // Render tracks top-to-bottom (row 0 -> row 3) for natural 2.5D painter's order
  const sortedRacers = [...state.racers].sort((a, b) => a.trackRow - b.trackRow);
  const visibleLeft = view.visibleArena?.left ?? 0;
  const visibleRight = view.visibleArena?.right ?? ARENA_WIDTH;
  const visLeft = Math.min(-120, visibleLeft - 90);
  const visRight = Math.max(ARENA_WIDTH + 120, visibleRight + 90);
  const badgeX = Math.max(32, Math.min(206, visibleLeft + 26));

  for (const racer of sortedRacers) {
    const trackY = SLED_TRACK_Y[racer.trackRow] ?? 304;
    drawSledTrackLane(ctx, racer, state.frenzy, badgeX, visLeft, visRight, art);

    // Draw visible obstacles on this racer's track
    for (let i = 0; i < state.obstacles.length; i++) {
      const obs = state.obstacles[i]!;
      const sx = obs.worldX - racer.distance + racer.visualX;
      if (sx < visLeft - 80) continue;
      if (sx > visRight + 90) break;

      if (obs.kind === 'ramp') {
        drawWoodenJumpRamp(
          ctx,
          sx,
          trackY,
          obs.halfWidth,
          obs.height,
          state.frenzy,
          view.timeSec,
        );
      } else if (obs.kind === 'sheep') {
        drawWoollySheep(
          ctx,
          sx,
          trackY,
          view.timeSec,
          racer.resolvedObstacles.has(obs.id),
          obs.id,
        );
      } else {
        drawSnowdriftObstacle(ctx, sx, trackY, view.timeSec, obs.id);
      }
    }

    // Draw visible uncollected berries on this racer's track
    for (let i = 0; i < state.berries.length; i++) {
      const berry = state.berries[i]!;
      if (racer.collectedBerries.has(berry.id)) continue;
      const sx = berry.worldX - racer.distance + racer.visualX;
      if (sx < visLeft - 50) continue;
      if (sx > visRight + 60) break;
      drawCourseBerry(ctx, berry, sx, trackY, view.timeSec);
    }

    // Draw the Viking kid sled racer
    drawVikingSled(ctx, racer, view.timeSec, art);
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
}

export function renderSledDashCardArt(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  art: NorseArt,
): void {
  ctx.save();

  // Sunny alpine sky + snowy hill fallback
  const sky = ctx.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, '#4CA2D4');
  sky.addColorStop(0.55, '#BFE6FA');
  sky.addColorStop(0.56, '#F4FAFD');
  sky.addColorStop(1, '#CFE7F6');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);

  // Cute snow jump ramp & soaring P1 Viking on sled
  drawWoodenJumpRamp(ctx, width * 0.36, height * 0.82, 26, 16, false, 0);
  drawWoollySheep(ctx, width * 0.68, height * 0.84, 0, false, 1);

  ctx.save();
  ctx.translate(width * 0.44, height * 0.56);
  ctx.rotate(-0.22);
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
