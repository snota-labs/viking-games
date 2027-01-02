import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  BODY_RADIUS,
  FJORD_ISLETS,
  HEAD_RADIUS,
  JOY_MAX_RADIUS,
  WATER_BOTTOM,
  WATER_CORNER_R,
  WATER_LEFT,
  WATER_RIGHT,
  WATER_TOP,
  sampleSerpentSegments,
  type CollectibleItem,
  type IsletSpec,
  type SeaSerpentState,
  type SerpentEntity,
} from './model.ts';

function drawFjordBasin(
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  frenzy: boolean,
  rotatedArena: boolean,
): void {
  const w = WATER_RIGHT - WATER_LEFT;
  const h = WATER_BOTTOM - WATER_TOP;
  const cx = ARENA_WIDTH * 0.5;
  const cy = ARENA_HEIGHT * 0.5;

  ctx.save();

  // Full-viewport deep arctic fjord surround behind the carved wooden lagoon frame
  const outerGrad = ctx.createRadialGradient(cx, cy, 240, cx, cy, 1180);
  if (frenzy) {
    outerGrad.addColorStop(0, '#2777B0');
    outerGrad.addColorStop(0.55, '#1B578F');
    outerGrad.addColorStop(1, '#113A66');
  } else {
    outerGrad.addColorStop(0, '#246EA6');
    outerGrad.addColorStop(0.55, '#184E82');
    outerGrad.addColorStop(1, '#10355E');
  }
  ctx.fillStyle = outerGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // Upright horizontal outer fjord swells (counter-rotated in portrait so waves always sit flat on screen)
  ctx.save();
  if (rotatedArena) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 234, 168, 0.16)'
    : 'rgba(216, 241, 252, 0.14)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 20; row++) {
    const baseY = cy + row * 82;
    const shift = Math.sin(timeSec * 1.05 + row * 0.9) * 24;
    for (let col = -6; col <= 7; col++) {
      const x = cx + col * 176 + ((row & 1) * 88) + shift - 20;
      const waveLen = 38 + (((row * 3 + col * 5) & 3) * 10);
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + waveLen * 0.5, baseY - 6, x + waveLen, baseY);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Submerged depth glow hugging the wooden lagoon rim
  ctx.fillStyle = 'rgba(116, 214, 242, 0.18)';
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT - 24, WATER_TOP - 22, w + 48, h + 46, WATER_CORNER_R + 20);
  ctx.fill();

  // Cozy carved wooden & stone shoreline frame
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT - 14, WATER_TOP - 8, w + 28, h + 28, WATER_CORNER_R + 12);
  ctx.fill();

  const rimGrad = ctx.createLinearGradient(0, WATER_TOP - 14, 0, WATER_BOTTOM + 14);
  rimGrad.addColorStop(0, PALETTE.woodBirch);
  rimGrad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT - 14, WATER_TOP - 14, w + 28, h + 28, WATER_CORNER_R + 12);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Clip inside sunlit fjord basin
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT, WATER_TOP, w, h, WATER_CORNER_R);
  ctx.save();
  ctx.clip();

  // Sunlit Nordic water gradient
  const waterGrad = ctx.createRadialGradient(
    cx,
    ARENA_HEIGHT * 0.42,
    40,
    cx,
    cy,
    560,
  );
  if (frenzy) {
    waterGrad.addColorStop(0, '#5AD2E8');
    waterGrad.addColorStop(0.6, '#2E95CC');
    waterGrad.addColorStop(1, '#1E63A6');
  } else {
    waterGrad.addColorStop(0, '#4CC0DC');
    waterGrad.addColorStop(0.58, '#2C87BF');
    waterGrad.addColorStop(1, '#1F5D99');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(WATER_LEFT, WATER_TOP, w, h);

  // Soft sunlit caustic ribbons (always upright horizontally in screen space, including rotated portrait!)
  ctx.save();
  if (rotatedArena) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 232, 158, 0.28)'
    : 'rgba(216, 241, 252, 0.22)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  const rowStart = rotatedArena ? -2 : 0;
  const rowEnd = rotatedArena ? 13 : 9;
  const colStart = rotatedArena ? -1 : 0;
  const colEnd = rotatedArena ? 6 : 6;
  for (let row = rowStart; row < rowEnd; row++) {
    const baseY = WATER_TOP + 42 + row * 62;
    const shift = Math.sin(timeSec * 1.3 + row * 0.9) * 24;
    for (let col = colStart; col < colEnd; col++) {
      const x = WATER_LEFT + 35 + col * 162 + ((Math.abs(row) % 2) * 75) + shift;
      const waveLen = 36 + (Math.abs(row + col) % 3) * 14;
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + waveLen * 0.5, baseY - 6, x + waveLen, baseY);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Subtle shoreline foam ring inside basin
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.36)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT + 5, WATER_TOP + 5, w - 10, h - 10, WATER_CORNER_R - 4);
  ctx.stroke();

  if (frenzy) {
    // Golden Fjord Frenzy shimmer edge
    const pulse = 0.28 + Math.sin(timeSec * 7) * 0.14;
    ctx.strokeStyle = `rgba(246, 195, 67, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(WATER_LEFT + 8, WATER_TOP + 8, w - 16, h - 16, WATER_CORNER_R - 6);
    ctx.stroke();
  }

  ctx.restore();

  // Inner shoreline border stroke
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.beginPath();
  ctx.roundRect(WATER_LEFT, WATER_TOP, w, h, WATER_CORNER_R);
  ctx.stroke();

  // Corner brass rivets on wooden frame
  const rivets = [
    [WATER_LEFT + 12, WATER_TOP - 4],
    [WATER_RIGHT - 12, WATER_TOP - 4],
    [WATER_LEFT + 12, WATER_BOTTOM + 4],
    [WATER_RIGHT - 12, WATER_BOTTOM + 4],
  ] as const;
  for (const [rx, ry] of rivets) {
    ctx.beginPath();
    ctx.arc(rx, ry, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }
  ctx.restore();
}

function drawIslet(
  ctx: CanvasRenderingContext2D,
  islet: IsletSpec,
  timeSec: number,
  rotatedArena: boolean,
): void {
  const { x, y, r, variant } = islet;
  ctx.save();
  ctx.translate(x, y);
  if (rotatedArena) {
    ctx.rotate(Math.PI / 2);
  }

  // Animated water foam ring around islet
  const foamPulse = 1.15 + Math.sin(timeSec * 2.4 + variant * 1.7) * 0.05;
  ctx.beginPath();
  ctx.arc(0, 0, r * foamPulse, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.55)';
  ctx.lineWidth = 4;
  ctx.stroke();

  // Submerged shadow
  ctx.beginPath();
  ctx.ellipse(0, 6, r * 1.04, r * 0.96, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(20, 42, 72, 0.32)';
  ctx.fill();

  // Rounded granite rock body
  const rockGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.28, r * 0.12, 0, 0, r);
  rockGrad.addColorStop(0, '#9EB4C4');
  rockGrad.addColorStop(0.65, '#6E8599');
  rockGrad.addColorStop(1, '#4C5E70');
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fillStyle = rockGrad;
  ctx.fill();
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Cozy snow/moss cap
  ctx.beginPath();
  ctx.ellipse(-2, -6, r * 0.68, r * 0.48, -0.15, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.snow;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(44, 34, 48, 0.35)';
  ctx.stroke();

  // Cute tiny Nordic pine tree + runestone accent
  const treeX = variant === 0 ? -9 : 9;
  const stoneX = variant === 0 ? 11 : -11;

  // Runestone
  ctx.beginPath();
  ctx.roundRect(stoneX - 7, -14, 14, 20, 5);
  ctx.fillStyle = '#B8CAD8';
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(stoneX, -4, 3, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();

  // Tiny pine
  ctx.fillStyle = PALETTE.leafGreen;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(treeX, -24);
  ctx.lineTo(treeX + 12, -2);
  ctx.lineTo(treeX - 12, -2);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(treeX, -24);
  ctx.lineTo(treeX + 6, -13);
  ctx.lineTo(treeX - 6, -13);
  ctx.closePath();
  ctx.fillStyle = PALETTE.snow;
  ctx.fill();

  ctx.restore();
}

function drawScallopShell(
  ctx: CanvasRenderingContext2D,
  r: number,
  showRipple: boolean,
): void {
  if (showRipple) {
    // Soft luminous coral water glow + floating ripple
    ctx.beginPath();
    ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 200, 212, 0.34)';
    ctx.fill();

    ctx.beginPath();
    ctx.ellipse(0, r * 0.56, r * 1.06, r * 0.42, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(216, 241, 252, 0.46)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // Sunlit rosy-coral fluted scallop fan
  const grad = ctx.createLinearGradient(-r * 0.4, -r, r * 0.5, r * 0.85);
  grad.addColorStop(0, '#FFE4EC');
  grad.addColorStop(0.42, '#F4728C');
  grad.addColorStop(1, '#D64566');

  ctx.beginPath();
  ctx.moveTo(-r * 0.4, r * 0.72);
  ctx.lineTo(r * 0.4, r * 0.72);
  ctx.lineTo(r * 0.26, r * 0.46);
  ctx.quadraticCurveTo(r * 1.02, r * 0.26, r * 0.96, -r * 0.2);
  ctx.quadraticCurveTo(r * 0.82, -r * 0.62, r * 0.52, -r * 0.56);
  ctx.quadraticCurveTo(r * 0.42, -r * 0.95, r * 0.14, -r * 0.8);
  ctx.quadraticCurveTo(0, -r * 1.06, -r * 0.14, -r * 0.8);
  ctx.quadraticCurveTo(-r * 0.42, -r * 0.95, -r * 0.52, -r * 0.56);
  ctx.quadraticCurveTo(-r * 0.82, -r * 0.62, -r * 0.96, -r * 0.2);
  ctx.quadraticCurveTo(-r * 1.02, r * 0.26, -r * 0.26, r * 0.46);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Radial fluted scallop ribs fanning from the hinge
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(92, 24, 48, 0.45)';
  const ribTargets: readonly [number, number][] = [
    [-r * 0.5, -r * 0.46],
    [0, -r * 0.7],
    [r * 0.5, -r * 0.46],
  ];
  for (const [tx, ty] of ribTargets) {
    ctx.beginPath();
    ctx.moveTo(0, r * 0.46);
    ctx.lineTo(tx, ty);
    ctx.stroke();
  }

  // Pearl-cream specular sheen along the upper-left fan
  ctx.beginPath();
  ctx.arc(-r * 0.28, -r * 0.34, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fill();
}

function drawSpiralShell(ctx: CanvasRenderingContext2D, r: number): void {
  // Soft pearly sea-lavender water glow + floating ripple
  ctx.beginPath();
  ctx.arc(0, 0, r + 4.5, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(221, 214, 254, 0.38)';
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(0, r * 0.56, r * 1.06, r * 0.42, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.46)';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.save();
  ctx.rotate(-0.34);

  // Pearly lavender-cream Nordic spiral conch silhouette
  const grad = ctx.createRadialGradient(-r * 0.28, -r * 0.26, r * 0.14, 0, 0, r * 1.15);
  grad.addColorStop(0, '#FAF7FF');
  grad.addColorStop(0.5, '#C7B6FA');
  grad.addColorStop(1, '#8B6CE8');

  ctx.beginPath();
  ctx.moveTo(r * 1.06, -r * 0.12);
  ctx.quadraticCurveTo(r * 0.68, -r * 0.56, r * 0.36, -r * 0.46);
  ctx.quadraticCurveTo(r * 0.08, -r * 0.96, -r * 0.46, -r * 0.74);
  ctx.quadraticCurveTo(-r * 1.06, -r * 0.44, -r * 0.92, r * 0.24);
  ctx.quadraticCurveTo(-r * 0.74, r * 0.88, -r * 0.04, r * 0.76);
  ctx.quadraticCurveTo(r * 0.42, r * 0.66, r * 0.56, r * 0.3);
  ctx.quadraticCurveTo(r * 0.82, r * 0.22, r * 1.06, -r * 0.12);
  ctx.closePath();

  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Curved whorl band ridges + coiled pearl spiral
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = 'rgba(76, 46, 138, 0.58)';

  ctx.beginPath();
  ctx.moveTo(r * 0.36, -r * 0.44);
  ctx.quadraticCurveTo(r * 0.14, r * 0.04, r * 0.48, r * 0.32);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(r * 0.68, -r * 0.32);
  ctx.quadraticCurveTo(r * 0.56, -r * 0.02, r * 0.76, r * 0.14);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(-r * 0.34, 0, r * 0.34, -0.4, Math.PI * 1.25);
  ctx.stroke();

  // Luminous mother-of-pearl sheen
  ctx.beginPath();
  ctx.arc(-r * 0.36, -r * 0.26, r * 0.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.fill();

  ctx.restore();
}

function drawCollectible(
  ctx: CanvasRenderingContext2D,
  item: CollectibleItem,
  timeSec: number,
  art: NorseArt,
  rotatedArena: boolean,
): void {
  const bob = Math.sin(timeSec * 4.5 + item.phase) * 2.8;
  const alpha = item.lifeSec > 0 && item.lifeSec < 2
    ? 0.45 + 0.55 * Math.abs(Math.sin(timeSec * 12))
    : 1;

  ctx.save();
  ctx.globalAlpha = alpha;
  if (item.kind === 'shell' || item.kind === 'pearl') {
    ctx.translate(item.x, item.y);
    if (rotatedArena) {
      ctx.rotate(Math.PI / 2);
    }
    ctx.translate(0, bob);
  } else {
    ctx.translate(item.x, item.y + bob);
  }

  if (item.kind === 'shell') {
    const drawRadius = item.radius + 1.4;
    if (item.variant === 0) {
      drawScallopShell(ctx, drawRadius, true);
    } else {
      drawSpiralShell(ctx, drawRadius);
    }
  } else if (item.kind === 'pearl') {
    const pulse = 1 + Math.sin(timeSec * 7 + item.phase) * 0.1;
    ctx.scale(pulse, pulse);

    ctx.beginPath();
    ctx.arc(0, 0, item.radius + 7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 232, 158, 0.45)';
    ctx.fill();

    const grad = ctx.createRadialGradient(-3, -3, 1, 0, 0, item.radius);
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.45, PALETTE.goldLight);
    grad.addColorStop(1, PALETTE.gold);
    ctx.beginPath();
    ctx.arc(0, 0, item.radius, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    art.drawEmblem(ctx, 'star', 0, 0, 5.2, '#FFFFFF', PALETTE.goldDark);
  } else {
    // Leaping Silver or Golden Fish
    const isGold = item.kind === 'golden-fish';
    const heading = Math.atan2(item.vy, item.vx);
    const tailWag = Math.sin(timeSec * 12 + item.phase) * 0.25;

    // Water ripple underneath fish
    ctx.beginPath();
    ctx.ellipse(0, 6, item.radius * 1.15, item.radius * 0.55, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isGold
      ? 'rgba(255, 232, 158, 0.7)'
      : 'rgba(216, 241, 252, 0.55)';
    ctx.lineWidth = 2.2;
    ctx.stroke();

    if (isGold) {
      ctx.beginPath();
      ctx.arc(0, 0, item.radius + 9, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(246, 195, 67, 0.36)';
      ctx.fill();
    }

    ctx.rotate(heading);
    const s = item.radius;

    // Tail fin
    ctx.save();
    ctx.translate(-s * 0.55, 0);
    ctx.rotate(tailWag);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-s * 0.65, -s * 0.55);
    ctx.lineTo(-s * 0.65, s * 0.55);
    ctx.closePath();
    ctx.fillStyle = isGold ? PALETTE.gold : PALETTE.fishSilver;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();

    // Fish body
    ctx.beginPath();
    ctx.ellipse(0, 0, s * 0.85, s * 0.54, 0, 0, Math.PI * 2);
    ctx.fillStyle = isGold ? PALETTE.goldLight : PALETTE.fishSilver;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Dorsal fin stripe
    ctx.beginPath();
    ctx.ellipse(-s * 0.08, -s * 0.14, s * 0.42, s * 0.18, 0, 0, Math.PI * 2);
    ctx.fillStyle = isGold ? PALETTE.gold : PALETTE.snow;
    ctx.fill();

    // Cute eye
    ctx.beginPath();
    ctx.arc(s * 0.38, -s * 0.12, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.outline;
    ctx.fill();
  }

  ctx.restore();
}

function drawSerpentHeadCrest(
  ctx: CanvasRenderingContext2D,
  seatIndex: number,
  r: number,
): void {
  const spec = getVikingSpec(seatIndex);
  ctx.save();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (spec.helmet === 'horns') {
    // Seat 0: curved Nordic horns on sides of head
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.15, side * r * 0.72);
      ctx.quadraticCurveTo(-r * 0.55, side * r * 1.48, r * 0.25, side * r * 1.38);
      ctx.quadraticCurveTo(r * 0.05, side * r * 1.0, r * 0.18, side * r * 0.78);
      ctx.closePath();
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.helmet === 'wings') {
    // Seat 1: feathered white Viking wing crests
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(r * 0.1, side * r * 0.72);
      ctx.lineTo(-r * 0.7, side * r * 1.42);
      ctx.lineTo(-r * 0.48, side * r * 0.98);
      ctx.lineTo(-r * 0.82, side * r * 0.92);
      ctx.lineTo(-r * 0.25, side * r * 0.62);
      ctx.closePath();
      ctx.fillStyle = PALETTE.snow;
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.helmet === 'beanie') {
    // Seat 2: cozy cream pom-pom tuft on crown + cuff stripe
    ctx.beginPath();
    ctx.arc(-r * 0.72, 0, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();
  } else {
    // Seat 3: cute wooden antler crest
    ctx.strokeStyle = PALETTE.woodPine;
    ctx.lineWidth = 3.4;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.2, side * r * 0.68);
      ctx.lineTo(-r * 0.88, side * r * 1.3);
      ctx.moveTo(-r * 0.56, side * r * 0.98);
      ctx.lineTo(-r * 0.3, side * r * 1.38);
      ctx.moveTo(-r * 0.6, side * r * 1.02);
      ctx.lineTo(-r * 1.02, side * r * 1.02);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawSerpent(
  ctx: CanvasRenderingContext2D,
  serpent: SerpentEntity,
  timeSec: number,
  art: NorseArt,
): void {
  const spec = getVikingSpec(serpent.seatIndex);

  // Dizzy star poof animation while respawning
  if (serpent.respawnTimer > 0) {
    const t = Math.min(1, serpent.respawnTimer / 1.05);
    ctx.save();
    ctx.translate(serpent.dizzyX, serpent.dizzyY);
    ctx.globalAlpha = Math.min(1, t * 1.4);
    for (let i = 0; i < 4; i++) {
      const a = timeSec * 8 + (i * Math.PI) / 2;
      const dist = 16 + (1 - t) * 18;
      art.drawEmblem(
        ctx,
        'star',
        Math.cos(a) * dist,
        Math.sin(a) * dist,
        7,
        PALETTE.goldLight,
        PALETTE.outline,
      );
    }
    ctx.restore();
    return;
  }

  const pts = sampleSerpentSegments(serpent);
  const segCount = pts.length - 1;
  const invulnBlink =
    serpent.invulnTimer > 0 ? 0.68 + Math.sin(timeSec * 22) * 0.22 : 1;

  ctx.save();
  ctx.globalAlpha = invulnBlink;

  // Soft underwater shadow under body
  for (let i = segCount; i >= 0; i--) {
    const pt = pts[i]!;
    const frac = segCount > 0 ? i / segCount : 0;
    const rad = i === 0 ? HEAD_RADIUS : BODY_RADIUS * (1 - frac * 0.42);
    ctx.beginPath();
    ctx.arc(pt.x, pt.y + 5, rad * 0.96, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(18, 42, 70, 0.24)';
    ctx.fill();
  }

  // Cute swishing tail fin at the very back
  if (pts.length >= 2) {
    const tail = pts[pts.length - 1]!;
    const prev = pts[pts.length - 2]!;
    const tailAngle = Math.atan2(tail.y - prev.y, tail.x - prev.x);
    const wag = Math.sin(timeSec * 11 + serpent.seatIndex) * 0.35;
    ctx.save();
    ctx.translate(tail.x, tail.y);
    ctx.rotate(tailAngle + wag);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(14, -8);
    ctx.lineTo(10, 0);
    ctx.lineTo(14, 8);
    ctx.closePath();
    ctx.fillStyle = spec.accent;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();
  }

  // Body beads drawn tail -> head for clean overlap
  for (let i = segCount; i >= 1; i--) {
    const pt = pts[i]!;
    const frac = segCount > 0 ? i / segCount : 0;
    const rad = BODY_RADIUS * (1 - frac * 0.38);
    const isStripe = i % 2 === 0;

    ctx.beginPath();
    ctx.arc(pt.x, pt.y, rad, 0, Math.PI * 2);
    ctx.fillStyle = isStripe ? spec.color : spec.accent;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Specular scale sheen
    ctx.beginPath();
    ctx.arc(pt.x - rad * 0.25, pt.y - rad * 0.25, rad * 0.28, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
    ctx.fill();
  }

  // Head
  ctx.save();
  ctx.translate(serpent.x, serpent.y);

  ctx.rotate(serpent.angle);
  const chompScale = serpent.chompTimer > 0 ? 1 + Math.sin((serpent.chompTimer / 0.22) * Math.PI) * 0.16 : 1;
  ctx.scale(chompScale, chompScale);

  // Distinct Viking hat/crest behind/beside head
  drawSerpentHeadCrest(ctx, serpent.seatIndex, HEAD_RADIUS);

  // Rounded cheerful dragon-serpent head
  ctx.beginPath();
  ctx.ellipse(2, 0, HEAD_RADIUS * 1.15, HEAD_RADIUS * 0.96, 0, 0, Math.PI * 2);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Snout highlight
  ctx.beginPath();
  ctx.ellipse(HEAD_RADIUS * 0.55, 0, HEAD_RADIUS * 0.38, HEAD_RADIUS * 0.48, 0, 0, Math.PI * 2);
  ctx.fillStyle = spec.accent;
  ctx.fill();

  // Cute expressive eyes
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.arc(HEAD_RADIUS * 0.36, side * HEAD_RADIUS * 0.46, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.fill();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(HEAD_RADIUS * 0.46, side * HEAD_RADIUS * 0.46, 2.3, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.outline;
    ctx.fill();
  }

  // Geometric colorblind emblem pip on forehead
  art.drawEmblem(
    ctx,
    spec.emblem,
    -HEAD_RADIUS * 0.26,
    0,
    6.4,
    spec.textOnColor,
    PALETTE.outline,
  );

  ctx.restore();

  // Temporary spawn/respawn grace arcs that visibly wind down and vanish as invulnTimer expires
  if (serpent.invulnTimer > 0) {
    const frac = Math.max(0, Math.min(1, serpent.invulnTimer / 1.25));
    const arcSpan = Math.PI * 0.62 * frac;
    const spin = timeSec * 4.2 + serpent.seatIndex * 1.1;
    const ringR = HEAD_RADIUS + 10.5;
    ctx.save();
    ctx.translate(serpent.x, serpent.y);
    ctx.globalAlpha = Math.min(0.88, 0.25 + frac * 0.7);
    ctx.strokeStyle = PALETTE.glacierLight;
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    for (const baseAng of [spin, spin + Math.PI]) {
      ctx.beginPath();
      ctx.arc(0, 0, ringR, baseAng, baseAng + arcSpan);
      ctx.stroke();

      // Tiny frost glint on the leading tip of each shrinking grace arc
      const tipX = Math.cos(baseAng + arcSpan) * ringR;
      const tipY = Math.sin(baseAng + arcSpan) * ringR;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 2.4 * Math.max(0.5, frac), 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Unmistakable screen-upright overhead player marker (▼) so kids always spot their own
 * serpent without confusing a circular ring around the head for a shield or bubble power-up.
 */
function drawHumanPlayerMarker(
  ctx: CanvasRenderingContext2D,
  serpent: SerpentEntity,
  timeSec: number,
  rotatedArena: boolean,
): void {
  if (serpent.respawnTimer > 0) return;
  const spec = getVikingSpec(serpent.seatIndex);
  const bob = Math.sin(timeSec * 5.2 + serpent.seatIndex * 1.3) * 2.4;
  const tipY = -(HEAD_RADIUS + 10 + bob);
  const topY = tipY - 11;
  const halfW = 8.5;

  ctx.save();
  ctx.translate(serpent.x, serpent.y);
  if (rotatedArena) {
    ctx.rotate(Math.PI / 2);
  }

  // Soft drop shadow for clean figure-ground contrast on sunlit fjord water
  ctx.beginPath();
  ctx.moveTo(0, tipY + 2.2);
  ctx.lineTo(-halfW, topY + 2.2);
  ctx.lineTo(halfW, topY + 2.2);
  ctx.closePath();
  ctx.fillStyle = 'rgba(20, 28, 46, 0.34)';
  ctx.fill();

  // Crisp seat-colored downward pointer triangle
  ctx.beginPath();
  ctx.moveTo(0, tipY);
  ctx.lineTo(-halfW, topY);
  ctx.lineTo(halfW, topY);
  ctx.closePath();
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Bright parchment inner specular chevron for instant visibility on any water tone
  ctx.beginPath();
  ctx.moveTo(0, tipY - 3.2);
  ctx.lineTo(-halfW * 0.45, topY + 2.4);
  ctx.lineTo(halfW * 0.45, topY + 2.4);
  ctx.closePath();
  ctx.fillStyle = PALETTE.parchment;
  ctx.fill();

  ctx.restore();
}

function drawTouchJoystickHint(
  ctx: CanvasRenderingContext2D,
  serpent: SerpentEntity,
): void {
  if (!serpent.showJoyHint) return;
  const spec = getVikingSpec(serpent.seatIndex);
  const rx = serpent.joyTipX - serpent.joyOriginX;
  const ry = serpent.joyTipY - serpent.joyOriginY;
  const dist = Math.hypot(rx, ry);
  const clampedDist = Math.min(JOY_MAX_RADIUS, dist);
  const kx = dist > 1 ? serpent.joyOriginX + (rx / dist) * clampedDist : serpent.joyOriginX;
  const ky = dist > 1 ? serpent.joyOriginY + (ry / dist) * clampedDist : serpent.joyOriginY;

  ctx.save();
  ctx.globalAlpha = 0.68;
  ctx.beginPath();
  ctx.arc(serpent.joyOriginX, serpent.joyOriginY, JOY_MAX_RADIUS, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 247, 230, 0.24)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = spec.color;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(kx, ky, 15, 0, Math.PI * 2);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 2.6;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.restore();
}

export function renderSeaSerpent(
  ctx: CanvasRenderingContext2D,
  state: SeaSerpentState,
  view: RenderView,
  art: NorseArt,
): void {
  drawFjordBasin(ctx, view.timeSec, state.frenzy, view.rotatedArena);

  // Expanding splash ripples
  for (const r of state.ripples) {
    const t = Math.max(0, Math.min(1, r.age / r.maxAge));
    ctx.save();
    ctx.globalAlpha = (1 - t) * 0.65;
    ctx.beginPath();
    ctx.arc(r.x, r.y, 10 + t * r.maxRadius, 0, Math.PI * 2);
    ctx.strokeStyle = r.color;
    ctx.lineWidth = 3 * (1 - t * 0.5);
    ctx.stroke();
    ctx.restore();
  }

  // Rocky islets
  for (const islet of FJORD_ISLETS) {
    drawIslet(ctx, islet, view.timeSec, view.rotatedArena);
  }

  // Collectibles
  for (const item of state.collectibles) {
    drawCollectible(ctx, item, view.timeSec, art, view.rotatedArena);
  }

  // Draw AI serpents first, Player 0 (P1) on top so player always stays clearly visible
  for (let i = state.serpents.length - 1; i >= 0; i--) {
    drawSerpent(ctx, state.serpents[i]!, view.timeSec, art);
  }

  // Overhead upright player pointer (▼) for human serpents (always on vs bots; kickoff intro in 4P)
  const hasBots = state.serpents.some((s) => !s.isHuman);
  if (hasBots || state.elapsedSec < 3.5) {
    for (let i = state.serpents.length - 1; i >= 0; i--) {
      const s = state.serpents[i]!;
      if (s.isHuman) {
        drawHumanPlayerMarker(ctx, s, view.timeSec, view.rotatedArena);
      }
    }
  }

  // Subtle floating joystick indicator while touching directly on the water
  for (const s of state.serpents) {
    if (s.isHuman) {
      drawTouchJoystickHint(ctx, s);
    }
  }

  // Universal numeric/iconic Frenzy indicator on water corner (zero hardcoded English text)
  if (state.frenzy) {
    const pulse = 1 + Math.sin(view.timeSec * 8) * 0.08;
    ctx.save();
    if (view.rotatedArena) {
      ctx.translate(WATER_RIGHT - 48, WATER_BOTTOM - 56);
      ctx.rotate(Math.PI / 2);
    } else {
      ctx.translate(WATER_RIGHT - 56, WATER_TOP + 40);
    }
    ctx.scale(pulse, pulse);
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-38, -20, 76, 40, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★ ×2', 0, 1);
    ctx.restore();
  }
}

export function renderSeaSerpentCardArt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  art: NorseArt,
): void {
  // Cohesive top-down sunlit fjord lagoon water matching in-game arena
  const waterGrad = ctx.createRadialGradient(w * 0.5, h * 0.45, 10, w * 0.5, h * 0.5, Math.max(w, h) * 0.78);
  waterGrad.addColorStop(0, '#4CC0DC');
  waterGrad.addColorStop(0.58, '#2C87BF');
  waterGrad.addColorStop(1, '#1A538C');
  ctx.fillStyle = waterGrad;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.25)';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  for (const [rx, ry, len] of [
    [w * 0.08, h * 0.2, 24],
    [w * 0.74, h * 0.18, 22],
    [w * 0.1, h * 0.84, 26],
    [w * 0.5, h * 0.86, 22],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.quadraticCurveTo(rx + len * 0.5, ry - 4, rx + len, ry);
    ctx.stroke();
  }

  // Shimmering water curve
  const pts = [
    { x: w * 0.16, y: h * 0.72, r: 9 },
    { x: w * 0.25, y: h * 0.56, r: 10 },
    { x: w * 0.36, y: h * 0.48, r: 11 },
    { x: w * 0.48, y: h * 0.58, r: 12 },
    { x: w * 0.6, y: h * 0.64, r: 12.5 },
    { x: w * 0.7, y: h * 0.52, r: 13.5 },
  ];
  const spec = getVikingSpec(0);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fillStyle = i % 2 === 0 ? spec.color : spec.accent;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }

  // Cheerful horned serpent head
  const hx = w * 0.78;
  const hy = h * 0.42;
  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(-0.4);
  drawSerpentHeadCrest(ctx, 0, 15);
  ctx.beginPath();
  ctx.ellipse(2, 0, 17, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(7, -5, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(8, -5, 1.8, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.outline;
  ctx.fill();
  art.drawEmblem(ctx, 'star', -4, 0, 5.5, spec.textOnColor, PALETTE.outline);
  ctx.restore();

  // Glowing golden star-pearl, coral scallop shell & leaping fish
  ctx.beginPath();
  ctx.arc(w * 0.24, h * 0.31, 8.5, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.save();
  ctx.translate(w * 0.82, h * 0.76);
  drawScallopShell(ctx, 10.5, false);
  ctx.restore();

  art.drawVikingFood(ctx, 'fish', w * 0.54, h * 0.3, 15);
  ctx.restore();
}
