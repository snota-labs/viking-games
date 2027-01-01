import { PALETTE, getVikingSpec, type NorseArt } from '../../art/index.ts';
import { ARENA_HEIGHT, ARENA_WIDTH, type RenderView } from '../types.ts';
import {
  GOAL_BOTTOM,
  GOAL_DEPTH,
  GOAL_HALF_H,
  GOAL_POST_R,
  GOAL_TOP,
  PADDLE_R,
  PUCK_R,
  RINK_BOTTOM,
  RINK_CORNER_R,
  RINK_LEFT,
  RINK_RIGHT,
  RINK_TOP,
  type BumperStar,
  type FjordHockeyState,
  type PaddleEntity,
} from './model.ts';

function drawGoalNet(
  ctx: CanvasRenderingContext2D,
  side: 'left' | 'right',
  seatIndex: number,
  flashing: boolean,
  timeSec: number,
): void {
  const spec = getVikingSpec(seatIndex);
  const isLeft = side === 'left';
  const postX = isLeft ? RINK_LEFT : RINK_RIGHT;
  const backX = isLeft ? RINK_LEFT - GOAL_DEPTH : RINK_RIGHT + GOAL_DEPTH;
  const netX = isLeft ? backX : postX;
  const glow = flashing ? 0.5 + 0.5 * Math.sin(timeSec * 24) : 0;

  ctx.save();
  // Goal mouth pocket background
  ctx.fillStyle = flashing ? 'rgba(246, 195, 67, 0.42)' : 'rgba(24, 52, 86, 0.46)';
  ctx.beginPath();
  ctx.roundRect(netX, GOAL_TOP, GOAL_DEPTH, GOAL_HALF_H * 2, isLeft ? [14, 0, 0, 14] : [0, 14, 14, 0]);
  ctx.fill();

  // Crisp woven rope net lines
  ctx.strokeStyle = 'rgba(244, 250, 253, 0.55)';
  ctx.lineWidth = 1.8;
  for (let y = GOAL_TOP + 16; y < GOAL_BOTTOM; y += 22) {
    ctx.beginPath();
    ctx.moveTo(netX + 3, y);
    ctx.lineTo(netX + GOAL_DEPTH - 3, y);
    ctx.stroke();
  }
  for (let x = netX + 10; x < netX + GOAL_DEPTH; x += 12) {
    ctx.beginPath();
    ctx.moveTo(x, GOAL_TOP + 4);
    ctx.lineTo(x, GOAL_BOTTOM - 4);
    ctx.stroke();
  }

  // Team color trim on back of net
  ctx.strokeStyle = spec.color;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.roundRect(netX, GOAL_TOP, GOAL_DEPTH, GOAL_HALF_H * 2, isLeft ? [14, 0, 0, 14] : [0, 14, 14, 0]);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Glowing goal posts with decorative Viking horns
  for (const postY of [GOAL_TOP, GOAL_BOTTOM]) {
    const dirY = postY === GOAL_TOP ? -1 : 1;
    const dirX = isLeft ? -1 : 1;

    // Horn curving outward from each goal post
    ctx.beginPath();
    ctx.moveTo(postX, postY + dirY * 4);
    ctx.quadraticCurveTo(
      postX + dirX * 20,
      postY + dirY * 22,
      postX + dirX * 4,
      postY + dirY * 32,
    );
    ctx.quadraticCurveTo(
      postX + dirX * 6,
      postY + dirY * 18,
      postX - dirX * 5,
      postY + dirY * 8,
    );
    ctx.closePath();
    ctx.fillStyle = glow > 0.2 ? PALETTE.goldLight : PALETTE.parchment;
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();

    // Brass post cap
    if (flashing) {
      ctx.beginPath();
      ctx.arc(postX, postY, GOAL_POST_R + 7 + glow * 5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(246, 195, 67, 0.5)';
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(postX, postY, GOAL_POST_R, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }

  ctx.restore();
}

function drawFjordRinkSurround(
  ctx: CanvasRenderingContext2D,
  timeSec: number,
  frenzy: boolean,
  rotatedArena: boolean,
): void {
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;
  const w = RINK_RIGHT - RINK_LEFT;
  const h = RINK_BOTTOM - RINK_TOP;

  ctx.save();

  // Full-viewport top-down glacial arctic fjord water surrounding the frozen wooden rink
  const waterGrad = ctx.createRadialGradient(cx, cy, 240, cx, cy, 1180);
  if (frenzy) {
    waterGrad.addColorStop(0, '#2F88C2');
    waterGrad.addColorStop(0.55, '#1F629B');
    waterGrad.addColorStop(1, '#144170');
  } else {
    waterGrad.addColorStop(0, '#2A7DB8');
    waterGrad.addColorStop(0.55, '#1B558B');
    waterGrad.addColorStop(1, '#113A66');
  }
  ctx.fillStyle = waterGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // Upright horizontal arctic fjord wavelets (always horizontal on screen, even in portrait)
  ctx.save();
  if (rotatedArena) {
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 2);
    ctx.translate(-cx, -cy);
  }
  ctx.strokeStyle = frenzy
    ? 'rgba(255, 236, 174, 0.19)'
    : 'rgba(216, 241, 252, 0.17)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let row = -12; row <= 20; row++) {
    const baseY = cy + row * 80;
    const shift = Math.sin(timeSec * 1.1 + row * 0.85) * 24;
    for (let col = -6; col <= 7; col++) {
      const x = cx + col * 174 + ((row & 1) * 87) + shift - 20;
      const waveLen = 36 + (((row * 5 + col * 3) & 3) * 10);
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + waveLen * 0.5, baseY - 6, x + waveLen, baseY);
      ctx.stroke();
    }
  }
  ctx.restore();

  // Soft glacial ice-shelf reflection halo grounding the wooden rink boards into the fjord
  ctx.fillStyle = 'rgba(130, 218, 246, 0.22)';
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT - 26, RINK_TOP - 24, w + 52, h + 50, RINK_CORNER_R + 22);
  ctx.fill();

  ctx.restore();
}

function drawIceRink(
  ctx: CanvasRenderingContext2D,
  state: FjordHockeyState,
  timeSec: number,
  rotatedArena: boolean,
  art: NorseArt,
): void {
  drawFjordRinkSurround(ctx, timeSec, state.frenzy, rotatedArena);

  const w = RINK_RIGHT - RINK_LEFT;
  const h = RINK_BOTTOM - RINK_TOP;
  const cx = ARENA_WIDTH / 2;
  const cy = ARENA_HEIGHT / 2;

  ctx.save();
  // Drop shadow beneath wooden rink boards
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT - 16, RINK_TOP - 8, w + 32, h + 30, RINK_CORNER_R + 14);
  ctx.fill();

  // Beveled Nordic wooden outer boards
  const boardGrad = ctx.createLinearGradient(0, RINK_TOP - 16, 0, RINK_BOTTOM + 16);
  boardGrad.addColorStop(0, PALETTE.woodBirch);
  boardGrad.addColorStop(0.5, '#C07D3A');
  boardGrad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = boardGrad;
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT - 16, RINK_TOP - 16, w + 32, h + 32, RINK_CORNER_R + 14);
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Subtle wood highlight bevel
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT - 11, RINK_TOP - 11, w + 22, h + 22, RINK_CORNER_R + 10);
  ctx.stroke();

  // Frozen fjord ice surface (clipped to rink interior)
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT, RINK_TOP, w, h, RINK_CORNER_R);
  ctx.save();
  ctx.clip();

  const iceGrad = ctx.createRadialGradient(cx, cy - 40, 30, cx, cy, 560);
  iceGrad.addColorStop(0, PALETTE.snow);
  iceGrad.addColorStop(0.58, PALETTE.glacierLight);
  iceGrad.addColorStop(1, PALETTE.glacierIce);
  ctx.fillStyle = iceGrad;
  ctx.fillRect(RINK_LEFT, RINK_TOP, w, h);

  // Subtle glossy ice sheen bands
  ctx.fillStyle = 'rgba(255, 255, 255, 0.36)';
  ctx.beginPath();
  ctx.moveTo(RINK_LEFT + 110, RINK_TOP);
  ctx.lineTo(RINK_LEFT + 220, RINK_TOP);
  ctx.lineTo(RINK_LEFT + 40, RINK_BOTTOM);
  ctx.lineTo(RINK_LEFT - 50, RINK_BOTTOM);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx + 160, RINK_TOP);
  ctx.lineTo(cx + 230, RINK_TOP);
  ctx.lineTo(cx + 50, RINK_BOTTOM);
  ctx.lineTo(cx - 20, RINK_BOTTOM);
  ctx.closePath();
  ctx.fill();

  // Distinct team-tinted half zones & side-rail color trim for clear 2P split-screen ownership
  const s0 = getVikingSpec(0);
  const s1 = getVikingSpec(1);
  ctx.fillStyle = 'rgba(229, 72, 77, 0.09)';
  ctx.fillRect(RINK_LEFT, RINK_TOP, w / 2, h);
  ctx.fillStyle = 'rgba(37, 99, 235, 0.09)';
  ctx.fillRect(cx, RINK_TOP, w / 2, h);

  // Team-colored inner side border strips along P1 & P2 halves
  ctx.fillStyle = 'rgba(229, 72, 77, 0.42)';
  ctx.fillRect(RINK_LEFT, RINK_TOP, w / 2, 7);
  ctx.fillRect(RINK_LEFT, RINK_BOTTOM - 7, w / 2, 7);
  ctx.fillStyle = 'rgba(37, 99, 235, 0.42)';
  ctx.fillRect(cx, RINK_TOP, w / 2, 7);
  ctx.fillRect(cx, RINK_BOTTOM - 7, w / 2, 7);

  // Center ice split-screen divider line & Norse face-off circle
  ctx.strokeStyle = state.frenzy
    ? 'rgba(246, 195, 67, 0.72)'
    : 'rgba(44, 34, 48, 0.28)';
  ctx.lineWidth = 6;
  ctx.setLineDash([14, 10]);
  ctx.beginPath();
  ctx.moveTo(cx, RINK_TOP);
  ctx.lineTo(cx, RINK_BOTTOM);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = state.frenzy
    ? 'rgba(246, 195, 67, 0.65)'
    : 'rgba(79, 163, 209, 0.52)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(cx, cy, 86, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle compass emblem inside center face-off circle
  art.drawEmblem(
    ctx,
    'star',
    cx,
    cy,
    28,
    state.frenzy ? 'rgba(246, 195, 67, 0.35)' : 'rgba(79, 163, 209, 0.22)',
    'rgba(79, 163, 209, 0.38)',
  );

  // Goalie crease arcs
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(229, 72, 77, 0.34)';
  ctx.beginPath();
  ctx.arc(RINK_LEFT, cy, GOAL_HALF_H + 14, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(37, 99, 235, 0.34)';
  ctx.beginPath();
  ctx.arc(RINK_RIGHT, cy, GOAL_HALF_H + 14, Math.PI / 2, (Math.PI * 3) / 2);
  ctx.stroke();

  // Corner zone face-off dots
  ctx.fillStyle = 'rgba(79, 163, 209, 0.35)';
  for (const [dx, dy] of [
    [RINK_LEFT + 170, RINK_TOP + 120],
    [RINK_LEFT + 170, RINK_BOTTOM - 120],
    [RINK_RIGHT - 170, RINK_TOP + 120],
    [RINK_RIGHT - 170, RINK_BOTTOM - 120],
  ] as const) {
    ctx.beginPath();
    ctx.arc(dx, dy, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  // Clear seat emblem watermarks on each player's colored half (offset ahead of initial shield spawn)
  ctx.save();
  ctx.globalAlpha = 0.28;
  art.drawEmblem(ctx, s0.emblem, RINK_LEFT + 280, cy, 26, s0.color, PALETTE.outline);
  art.drawEmblem(ctx, s1.emblem, RINK_RIGHT - 280, cy, 26, s1.color, PALETTE.outline);
  ctx.restore();

  // Frenzy golden inner rink shimmer
  if (state.frenzy) {
    const pulse = 0.26 + Math.sin(timeSec * 8) * 0.14;
    ctx.strokeStyle = `rgba(246, 195, 67, ${pulse.toFixed(3)})`;
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(RINK_LEFT + 5, RINK_TOP + 5, w - 10, h - 10, RINK_CORNER_R - 4);
    ctx.stroke();
  }

  ctx.restore();

  // Inner wooden board outline
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.beginPath();
  ctx.roundRect(RINK_LEFT, RINK_TOP, w, h, RINK_CORNER_R);
  ctx.stroke();

  // Open goal mouths erase the board stroke cleanly where the net connects
  ctx.fillStyle = PALETTE.glacierLight;
  ctx.fillRect(RINK_LEFT - 3, GOAL_TOP + 2, 6, GOAL_HALF_H * 2 - 4);
  ctx.fillRect(RINK_RIGHT - 3, GOAL_TOP + 2, 6, GOAL_HALF_H * 2 - 4);

  // Draw goal nets & glowing Viking-horn posts
  const flashLeft = state.goalFlashTimer > 0 && state.lastGoalSeat === 1;
  const flashRight = state.goalFlashTimer > 0 && state.lastGoalSeat === 0;
  drawGoalNet(ctx, 'left', 0, flashLeft, timeSec);
  drawGoalNet(ctx, 'right', 1, flashRight, timeSec);

  ctx.restore();
}

function drawBumperStar(
  ctx: CanvasRenderingContext2D,
  bumper: BumperStar,
  timeSec: number,
  art: NorseArt,
): void {
  const pulse = 1 + (bumper.flash > 0 ? bumper.flash * 0.65 : Math.sin(timeSec * 3.5) * 0.04);
  ctx.save();
  ctx.translate(bumper.x, bumper.y);
  ctx.scale(pulse, pulse);

  if (bumper.flash > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, bumper.r + 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(246, 195, 67, 0.45)';
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(0, 0, bumper.r, 0, Math.PI * 2);
  ctx.fillStyle = bumper.flash > 0 ? PALETTE.goldLight : PALETTE.woodBirch;
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  art.drawEmblem(
    ctx,
    'star',
    0,
    0,
    bumper.r * 0.62,
    bumper.flash > 0 ? '#FFFFFF' : PALETTE.gold,
    PALETTE.outline,
  );
  ctx.restore();
}

function drawShieldPaddle(
  ctx: CanvasRenderingContext2D,
  paddle: PaddleEntity,
  art: NorseArt,
  timeSec: number,
  showDragCue: boolean,
): void {
  const spec = getVikingSpec(paddle.seatIndex);
  const scale = paddle.hitFlash > 0 ? 1 + paddle.hitFlash * 0.14 : 1;

  ctx.save();
  ctx.translate(paddle.x, paddle.y);
  ctx.scale(scale, scale);

  // Pulsing touch-grip halo ring during opening seconds / kickoff so players immediately spot their draggable shield
  if (showDragCue) {
    const pulse = PADDLE_R + 10 + Math.sin(timeSec * 6.5) * 4;
    ctx.beginPath();
    ctx.arc(0, 0, pulse, 0, Math.PI * 2);
    ctx.strokeStyle = spec.color;
    ctx.lineWidth = 3.2;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Subtle team halo ring so paddles pop crisply on bright glacier ice
  ctx.beginPath();
  ctx.arc(0, 0, PADDLE_R + 6, 0, Math.PI * 2);
  ctx.fillStyle = paddle.seatIndex === 0
    ? 'rgba(229, 72, 77, 0.24)'
    : 'rgba(37, 99, 235, 0.24)';
  ctx.fill();

  art.drawWoodenShield(ctx, 0, 0, PADDLE_R, spec.color, PALETTE.parchment, paddle.spin);

  // Distinct geometric emblem pip centered on the brass boss for colorblind clarity
  art.drawEmblem(
    ctx,
    spec.emblem,
    0,
    0,
    10.5,
    spec.textOnColor,
    PALETTE.outline,
  );

  ctx.restore();
}

function drawRunePuck(
  ctx: CanvasRenderingContext2D,
  state: FjordHockeyState,
  view: RenderView,
  art: NorseArt,
): void {
  const puck = state.puck;
  const isFrenzy = state.frenzy;

  // Icy / Golden motion trail
  for (let i = 0; i < puck.trail.length; i++) {
    const pt = puck.trail[i]!;
    const frac = (i + 1) / (puck.trail.length + 1);
    ctx.save();
    ctx.globalAlpha = frac * 0.42;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, PUCK_R * (0.35 + frac * 0.55), 0, Math.PI * 2);
    ctx.fillStyle = isFrenzy ? PALETTE.goldLight : PALETTE.skyMid;
    ctx.fill();
    ctx.restore();
  }

  // Kickoff glowing ring indicator
  if (state.kickoffTimer > 0) {
    const progress = 1 - Math.min(1, state.kickoffTimer / 1.1);
    ctx.save();
    ctx.beginPath();
    ctx.arc(puck.x, puck.y, PUCK_R + 12 + (1 - progress) * 26, 0, Math.PI * 2);
    ctx.strokeStyle = isFrenzy ? PALETTE.gold : PALETTE.skyTop;
    ctx.lineWidth = 4;
    ctx.globalAlpha = 0.35 + progress * 0.55;
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(puck.x, puck.y);

  // Contact shadow
  ctx.beginPath();
  ctx.ellipse(0, 5, PUCK_R * 1.02, PUCK_R * 0.9, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Golden frenzy aura
  if (isFrenzy) {
    const aura = PUCK_R + 7 + Math.sin(view.timeSec * 14) * 3;
    ctx.beginPath();
    ctx.arc(0, 0, aura, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(246, 195, 67, 0.42)';
    ctx.fill();
  }

  ctx.rotate(puck.spin);

  // Puck body
  const grad = ctx.createRadialGradient(-5, -5, 2, 0, 0, PUCK_R);
  if (isFrenzy) {
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.4, PALETTE.goldLight);
    grad.addColorStop(1, PALETTE.goldDark);
  } else {
    grad.addColorStop(0, PALETTE.goldLight);
    grad.addColorStop(0.65, PALETTE.gold);
    grad.addColorStop(1, PALETTE.goldDark);
  }
  ctx.beginPath();
  ctx.arc(0, 0, PUCK_R, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 3.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Inner carved rune ring
  ctx.beginPath();
  ctx.arc(0, 0, PUCK_R * 0.66, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(44, 34, 48, 0.45)';
  ctx.lineWidth = 2;
  ctx.stroke();

  art.drawEmblem(
    ctx,
    'diamond',
    0,
    0,
    PUCK_R * 0.42,
    isFrenzy ? '#FFFFFF' : PALETTE.parchment,
    PALETTE.outline,
  );

  ctx.restore();
}

export function renderFjordHockey(
  ctx: CanvasRenderingContext2D,
  state: FjordHockeyState,
  view: RenderView,
  art: NorseArt,
): void {
  drawIceRink(ctx, state, view.timeSec, view.rotatedArena, art);

  for (const bumper of state.bumpers) {
    drawBumperStar(ctx, bumper, view.timeSec, art);
  }

  const showDragCue = state.elapsedSec < 3.2 || state.kickoffTimer > 0;
  drawRunePuck(ctx, state, view, art);
  drawShieldPaddle(ctx, state.paddles[0], art, view.timeSec, showDragCue);
  drawShieldPaddle(ctx, state.paddles[1], art, view.timeSec, showDragCue);

  // Universal numeric ×2 badge during final 10s Fjord Frenzy (zero hardcoded English text)
  if (state.frenzy) {
    const pulse = 1 + Math.sin(view.timeSec * 8) * 0.08;
    ctx.save();
    ctx.translate(ARENA_WIDTH / 2, RINK_TOP + 34);
    if (view.rotatedArena) {
      ctx.rotate(Math.PI / 2);
    }
    ctx.scale(pulse, pulse);
    ctx.fillStyle = PALETTE.gold;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-34, -17, 68, 34, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 18px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('★ ×2', 0, 1);
    ctx.restore();
  }
}

export function renderFjordHockeyCardArt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  art: NorseArt,
): void {
  ctx.save();
  // Frozen rink surface
  const ice = ctx.createRadialGradient(w * 0.5, h * 0.45, 8, w * 0.5, h * 0.5, Math.max(w, h) * 0.65);
  ice.addColorStop(0, PALETTE.snow);
  ice.addColorStop(0.65, PALETTE.glacierLight);
  ice.addColorStop(1, PALETTE.glacierIce);
  ctx.fillStyle = ice;
  ctx.fillRect(0, 0, w, h);

  // Wooden rink rail border
  ctx.strokeStyle = PALETTE.woodPine;
  ctx.lineWidth = 10;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(9, 9, w - 18, h - 18);

  // Center line & circle
  ctx.strokeStyle = 'rgba(79, 163, 209, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w / 2, 10);
  ctx.lineTo(w / 2, h - 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, Math.min(w, h) * 0.22, 0, Math.PI * 2);
  ctx.stroke();

  // Team shield paddles
  const r = Math.min(w, h) * 0.16;
  art.drawWoodenShield(ctx, w * 0.26, h * 0.58, r, '#E5484D', PALETTE.parchment, -0.2);
  art.drawWoodenShield(ctx, w * 0.74, h * 0.42, r, '#2563EB', PALETTE.parchment, 0.2);

  // Glowing golden rune puck with icy trail
  ctx.fillStyle = 'rgba(123, 195, 230, 0.48)';
  ctx.beginPath();
  ctx.arc(w * 0.42, h * 0.52, r * 0.45, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(w * 0.52, h * 0.49, r * 0.62, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 2.8;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  art.drawEmblem(ctx, 'diamond', w * 0.52, h * 0.49, r * 0.26, PALETTE.parchment, PALETTE.outline);
  ctx.restore();
}
