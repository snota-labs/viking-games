import { PALETTE, getVikingSpec, type FoodKind, type NorseArt } from '../../art/index.ts';
import type { RenderView } from '../types.ts';
import {
  FEAST_COOLDOWN_PENALTY_SEC,
  FEAST_PLATTER_CX,
  FEAST_PLATTER_CY,
  FEAST_SEAT_POSITIONS,
  type FeastGoodKind,
  type FeastGrabState,
  type FeastSeatState,
  type FeastTrapKind,
} from './types.ts';

function drawGoldenStarTreat(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  // Shimmering golden halo
  const pulse = 1 + Math.sin(timeSec * 8) * 0.1;
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.92 * pulse, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(246, 195, 67, 0.36)';
  ctx.fill();

  // Golden star pastry
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? size * 0.72 : size * 0.36;
    const px = Math.cos(a) * rad;
    const py = Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = Math.max(2.4, size * 0.09);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Frosted star glaze highlight
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.goldLight;
  ctx.fill();
  ctx.lineWidth = Math.max(1.6, size * 0.06);
  ctx.stroke();

  ctx.restore();
}

function drawGoodTreat(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  kind: FeastGoodKind,
  x: number,
  y: number,
  size: number,
  timeSec: number,
): void {
  if (kind === 'goldenstar') {
    drawGoldenStarTreat(ctx, x, y, size, timeSec);
  } else {
    art.drawVikingFood(ctx, kind as FoodKind, x, y, size);
  }
}

function drawTrapItem(
  ctx: CanvasRenderingContext2D,
  kind: FeastTrapKind,
  x: number,
  y: number,
  size: number,
  timeSec: number,
): void {
  ctx.save();
  ctx.translate(x, y);

  // Unmistakable dark slate-plum danger-glow halo + pulsing dashed ring (<100ms kid recognition)
  const pulse = 1 + Math.sin(timeSec * 14) * 0.07;
  ctx.beginPath();
  ctx.arc(0, 0, size * 1.15 * pulse, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(74, 63, 85, 0.34)';
  ctx.fill();

  ctx.save();
  ctx.rotate(timeSec * 1.8);
  ctx.beginPath();
  ctx.arc(0, 0, size * 1.06, 0, Math.PI * 2);
  ctx.strokeStyle = PALETTE.hazardBase;
  ctx.lineWidth = 5;
  ctx.setLineDash([11, 8]);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, size * 0.94, 0, Math.PI * 2);
  ctx.strokeStyle = PALETTE.hazardRing;
  ctx.lineWidth = 3.2;
  ctx.setLineDash([9, 7]);
  ctx.stroke();
  ctx.restore();

  ctx.lineWidth = Math.max(2.4, size * 0.09);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  switch (kind) {
    case 'crab': {
      // Pinchy red crab with cute snapping claws
      const snap = Math.sin(timeSec * 18) * 0.22;
      // Legs
      for (const side of [-1, 1]) {
        for (let l = 0; l < 3; l++) {
          ctx.beginPath();
          ctx.moveTo(side * size * 0.38, size * (0.04 + l * 0.14));
          ctx.lineTo(side * size * 0.72, size * (0.12 + l * 0.18));
          ctx.stroke();
        }
        // Claw arm + pincer
        ctx.save();
        ctx.translate(side * size * 0.42, -size * 0.16);
        ctx.rotate(side * (-0.35 + snap));
        ctx.beginPath();
        ctx.arc(side * size * 0.2, -size * 0.28, size * 0.22, 0.25 * Math.PI, 1.85 * Math.PI);
        ctx.lineTo(side * size * 0.18, -size * 0.28);
        ctx.closePath();
        ctx.fillStyle = PALETTE.hazardRing;
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
      // Body shell
      ctx.beginPath();
      ctx.ellipse(0, size * 0.12, size * 0.5, size * 0.36, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#D94032';
      ctx.fill();
      ctx.stroke();
      // Cheeky wide eyes on stalks
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(side * size * 0.18, -size * 0.22, size * 0.12, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(side * size * 0.18, -size * 0.22, size * 0.05, 0, Math.PI * 2);
        ctx.fillStyle = PALETTE.outline;
        ctx.fill();
      }
      break;
    }
    case 'pepper': {
      // Fiery sneeze-pepper with wavy heat lines
      const wobble = Math.sin(timeSec * 16) * 0.08;
      ctx.rotate(wobble);
      // Curved chili body
      ctx.beginPath();
      ctx.moveTo(-size * 0.18, -size * 0.42);
      ctx.quadraticCurveTo(size * 0.48, -size * 0.34, size * 0.52, size * 0.45);
      ctx.quadraticCurveTo(size * 0.02, size * 0.54, -size * 0.36, size * 0.04);
      ctx.quadraticCurveTo(-size * 0.48, -size * 0.24, -size * 0.18, -size * 0.42);
      ctx.closePath();
      ctx.fillStyle = '#E03131';
      ctx.fill();
      ctx.stroke();
      // Green stem
      ctx.beginPath();
      ctx.moveTo(-size * 0.22, -size * 0.38);
      ctx.quadraticCurveTo(-size * 0.42, -size * 0.62, -size * 0.14, -size * 0.68);
      ctx.strokeStyle = PALETTE.leafGreen;
      ctx.lineWidth = Math.max(3.5, size * 0.13);
      ctx.stroke();
      // Cartoon heat puffs
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2.5;
      for (const hx of [-size * 0.45, size * 0.46]) {
        ctx.beginPath();
        ctx.moveTo(hx, -size * 0.15);
        ctx.quadraticCurveTo(hx + 7, -size * 0.32, hx, -size * 0.48);
        ctx.stroke();
      }
      break;
    }
    case 'fishbone': {
      // Comical bare fishbone skeleton
      ctx.strokeStyle = PALETTE.outline;
      ctx.fillStyle = PALETTE.snow;
      // Spine
      ctx.beginPath();
      ctx.moveTo(-size * 0.46, 0);
      ctx.lineTo(size * 0.52, 0);
      ctx.lineWidth = Math.max(4, size * 0.14);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.snow;
      ctx.lineWidth = Math.max(2, size * 0.07);
      ctx.stroke();
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = Math.max(2.4, size * 0.085);
      // Ribs
      for (const rx of [-size * 0.16, size * 0.04, size * 0.24]) {
        ctx.beginPath();
        ctx.moveTo(rx, -size * 0.3);
        ctx.lineTo(rx, size * 0.3);
        ctx.stroke();
      }
      // Fish skull
      ctx.beginPath();
      ctx.ellipse(-size * 0.44, 0, size * 0.24, size * 0.24, 0, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.stroke();
      // X eye
      ctx.beginPath();
      ctx.moveTo(-size * 0.52, -size * 0.08);
      ctx.lineTo(-size * 0.38, size * 0.06);
      ctx.moveTo(-size * 0.38, -size * 0.08);
      ctx.lineTo(-size * 0.52, size * 0.06);
      ctx.stroke();
      // Tail fin
      ctx.beginPath();
      ctx.moveTo(size * 0.46, 0);
      ctx.lineTo(size * 0.72, -size * 0.26);
      ctx.lineTo(size * 0.72, size * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'boot': {
      // Silly old wooden/leather boot decoy
      ctx.beginPath();
      ctx.moveTo(-size * 0.34, -size * 0.52);
      ctx.lineTo(size * 0.12, -size * 0.52);
      ctx.lineTo(size * 0.12, size * 0.08);
      ctx.lineTo(size * 0.54, size * 0.18);
      ctx.quadraticCurveTo(size * 0.62, size * 0.48, size * 0.4, size * 0.48);
      ctx.lineTo(-size * 0.36, size * 0.48);
      ctx.closePath();
      ctx.fillStyle = PALETTE.hazardBase;
      ctx.fill();
      ctx.stroke();
      // Sole stripe
      ctx.fillStyle = PALETTE.woodDark;
      ctx.fillRect(-size * 0.35, size * 0.34, size * 0.82, size * 0.13);
      ctx.strokeRect(-size * 0.35, size * 0.34, size * 0.82, size * 0.13);
      // Stink wavy line
      ctx.strokeStyle = '#9E8FB2';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(-size * 0.1, -size * 0.62);
      ctx.quadraticCurveTo(size * 0.06, -size * 0.78, -size * 0.08, -size * 0.92);
      ctx.stroke();
      break;
    }
  }

  // Universal crisp red/plum warning X badge at top-right of trap (zero English text!)
  ctx.beginPath();
  ctx.arc(size * 0.72, -size * 0.72, 14, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.hazardBase;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PALETTE.hazardRing;
  ctx.stroke();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(size * 0.72 - 5, -size * 0.72 - 5);
  ctx.lineTo(size * 0.72 + 5, -size * 0.72 + 5);
  ctx.moveTo(size * 0.72 + 5, -size * 0.72 - 5);
  ctx.lineTo(size * 0.72 - 5, -size * 0.72 + 5);
  ctx.stroke();

  ctx.restore();
}

function drawBanquetTable(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  frenzy: boolean,
  timeSec: number,
): void {
  const tableX = 228;
  const tableY = 178;
  const tableW = 544;
  const tableH = 274;

  // Fjord Frenzy golden celebration glow around table
  if (frenzy) {
    const pulse = 0.55 + Math.sin(timeSec * 10) * 0.25;
    ctx.save();
    ctx.strokeStyle = `rgba(246, 195, 67, ${pulse.toFixed(2)})`;
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.roundRect(tableX - 8, tableY - 8, tableW + 16, tableH + 16, 36);
    ctx.stroke();
    ctx.restore();
  }

  // Warm wooden Nordic banquet table
  art.drawWoodenPanel(ctx, tableX, tableY, tableW, tableH, 30);

  // Decorative Nordic cream-and-gold table runner across the middle
  ctx.save();
  ctx.fillStyle = PALETTE.parchment;
  ctx.strokeStyle = PALETTE.goldDark;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(tableX + 26, FEAST_PLATTER_CY - 48, tableW - 52, 96, 14);
  ctx.fill();
  ctx.stroke();

  // Golden zigzag Nordic trim along top and bottom of runner
  ctx.strokeStyle = PALETTE.gold;
  ctx.lineWidth = 2.2;
  for (const ry of [FEAST_PLATTER_CY - 40, FEAST_PLATTER_CY + 40]) {
    ctx.beginPath();
    for (let x = tableX + 36; x <= tableX + tableW - 44; x += 24) {
      ctx.moveTo(x, ry);
      ctx.lineTo(x + 12, ry - 4);
      ctx.lineTo(x + 24, ry);
    }
    ctx.stroke();
  }

  // 4 little wooden corner plates (strictly wooden plates, zero mugs/alcohol!)
  const plateOffsets = [
    [tableX + 66, tableY + 52],
    [tableX + tableW - 66, tableY + 52],
    [tableX + 66, tableY + tableH - 52],
    [tableX + tableW - 66, tableY + tableH - 52],
  ] as const;
  for (const [px, py] of plateOffsets) {
    ctx.beginPath();
    ctx.arc(px, py, 24, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodBirch;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px, py, 16, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.woodDark;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Central wooden/silver feast platter base
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 10, 148, 86, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  const platterGrad = ctx.createRadialGradient(
    FEAST_PLATTER_CX - 30,
    FEAST_PLATTER_CY - 20,
    18,
    FEAST_PLATTER_CX,
    FEAST_PLATTER_CY,
    150,
  );
  platterGrad.addColorStop(0, '#F1F5F9');
  platterGrad.addColorStop(0.7, '#CBD5E1');
  platterGrad.addColorStop(1, '#94A3B8');
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY, 146, 84, 0, 0, Math.PI * 2);
  ctx.fillStyle = platterGrad;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Inner platter rim
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY, 124, 68, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.restore();
}

function drawServingCloche(
  ctx: CanvasRenderingContext2D,
  state: FeastGrabState,
  timeSec: number,
): void {
  // Smooth ease-out lift when open
  const liftY = state.clocheLift * 155;
  const alpha = Math.max(0, 1 - Math.max(0, state.clocheLift - 0.62) / 0.38);
  if (alpha <= 0.02) return;

  // Anticipation rattle grows stronger right before reveal!
  let rattleX = 0;
  let rattleRot = 0;
  if (state.phase === 'anticipation' && state.phaseDuration > 0) {
    const progress = 1 - Math.max(0, state.phaseTimer / state.phaseDuration);
    const amp = 1.5 + progress * 7.5;
    rattleX = Math.sin(timeSec * (26 + progress * 22)) * amp;
    rattleRot = Math.sin(timeSec * 32) * (0.02 + progress * 0.07);
  }
  if (state.clocheBonkTimer > 0) {
    rattleX += Math.sin(state.clocheBonkTimer * 55) * 9 * (state.clocheBonkTimer / 0.25);
    rattleRot += Math.sin(state.clocheBonkTimer * 48) * 0.14;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(FEAST_PLATTER_CX + rattleX, FEAST_PLATTER_CY + 14 - liftY);
  ctx.rotate(rattleRot);

  // Subtle anticipation glints under cloche rim right before opening
  if (state.phase === 'anticipation' && state.phaseDuration > 0) {
    const progress = 1 - Math.max(0, state.phaseTimer / state.phaseDuration);
    if (progress > 0.45) {
      const glowAlpha = (progress - 0.45) * 1.1;
      ctx.beginPath();
      ctx.ellipse(0, 2, 118, 22, 0, 0, Math.PI * 2);
      ctx.fillStyle = state.frenzy
        ? `rgba(246, 195, 67, ${(glowAlpha * 0.7).toFixed(2)})`
        : `rgba(255, 247, 230, ${(glowAlpha * 0.55).toFixed(2)})`;
      ctx.fill();
    }
  }

  // Silver domed cloche body
  const domeGrad = ctx.createLinearGradient(-115, -90, 115, 20);
  domeGrad.addColorStop(0, '#F8FAFC');
  domeGrad.addColorStop(0.35, '#E2E8F0');
  domeGrad.addColorStop(0.75, '#94A3B8');
  domeGrad.addColorStop(1, '#64748B');

  ctx.beginPath();
  ctx.arc(0, 0, 112, Math.PI, 0, false);
  ctx.quadraticCurveTo(116, 18, 102, 20);
  ctx.lineTo(-102, 20);
  ctx.quadraticCurveTo(-116, 18, -112, 0);
  ctx.closePath();
  ctx.fillStyle = domeGrad;
  ctx.fill();
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Glossy curved specular highlight on dome
  ctx.beginPath();
  ctx.arc(-28, -22, 72, Math.PI * 1.14, Math.PI * 1.48);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Bottom rim lip
  ctx.beginPath();
  ctx.roundRect(-118, 12, 236, 14, 7);
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Golden top knob handle
  ctx.beginPath();
  ctx.arc(0, -118, 16, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-5, -122, 4.5, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.goldLight;
  ctx.fill();

  ctx.restore();
}

function drawStretchyArm(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  seat: FeastSeatState,
  timeSec: number,
): void {
  if (!seat.armActive || seat.armDuration <= 0) return;
  const pos = FEAST_SEAT_POSITIONS[seat.seatIndex] ?? FEAST_SEAT_POSITIONS[0]!;
  const spec = getVikingSpec(seat.seatIndex);

  // Fast out (0..0.38), brief hold/retract (0.38..1.0)
  const t = Math.max(0, Math.min(1, 1 - seat.armTimer / seat.armDuration));
  const reach =
    t < 0.35
      ? Math.sin((t / 0.35) * (Math.PI / 2))
      : Math.cos(((t - 0.35) / 0.65) * (Math.PI / 2));

  const startX = pos.x + (FEAST_PLATTER_CX - pos.x) * 0.14;
  const startY = pos.y + (FEAST_PLATTER_CY - pos.y) * 0.14;
  const handX = startX + (seat.armTargetX - startX) * reach;
  const handY = startY + (seat.armTargetY - startY) * reach;

  ctx.save();
  // Stretchy Viking tunic sleeve
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(handX, handY);
  ctx.lineWidth = 24;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(startX, startY);
  ctx.lineTo(handX, handY);
  ctx.lineWidth = 17;
  ctx.strokeStyle = spec.color;
  ctx.stroke();

  // Cuff band near hand
  const angle = Math.atan2(handY - startY, handX - startX);
  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(angle);
  ctx.fillStyle = PALETTE.parchment;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-16, -11, 12, 22, 4);
  ctx.fill();
  ctx.stroke();

  // Cozy round mitten hand
  ctx.beginPath();
  ctx.arc(4, 0, 14, 0, Math.PI * 2);
  ctx.fillStyle = seat.armWasBonk ? PALETTE.skinBlush : PALETTE.skinWarm;
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Carried treat riding back to Viking on retract!
  if (seat.armCarryKind && t >= 0.28) {
    drawGoodTreat(ctx, art, seat.armCarryKind, handX, handY - 4, 24, timeSec);
  }

  ctx.restore();
}

function drawPlatterItems(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  state: FeastGrabState,
  timeSec: number,
): void {
  if (state.phase === 'anticipation' && state.clocheLift < 0.1) return;

  for (const item of state.items) {
    if (item.grabbedBySeat !== null) continue;
    const ix = FEAST_PLATTER_CX + item.offsetX;
    const iy = FEAST_PLATTER_CY + item.offsetY;

    // Pop-in bounce when cloche lifts
    const popScale = Math.min(1.06, 0.35 + state.clocheLift * 0.72);
    const bob = Math.sin(timeSec * 6 + item.id * 1.7) * 3.5;

    ctx.save();
    ctx.translate(ix, iy + bob);
    ctx.scale(popScale, popScale);

    // Subtle shadow on platter
    ctx.beginPath();
    ctx.ellipse(0, 26, 28, 10, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(28, 36, 56, 0.18)';
    ctx.fill();

    if (item.isTrap) {
      drawTrapItem(ctx, item.kind as FeastTrapKind, 0, 0, 42, timeSec);
    } else {
      // Soft inviting golden sparkle ring during Fjord Frenzy
      if (state.frenzy) {
        ctx.beginPath();
        ctx.arc(0, 0, 42, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(246, 195, 67, 0.28)';
        ctx.fill();
      }
      drawGoodTreat(ctx, art, item.kind as FeastGoodKind, 0, 0, 42, timeSec);

      // Universal numeric value badge (+1 / +2 / +3 or doubled in Frenzy — zero English words!)
      const displayPts = state.frenzy ? item.basePoints * 2 : item.basePoints;
      ctx.beginPath();
      ctx.roundRect(14, -40, 34, 22, 10);
      ctx.fillStyle = state.frenzy || item.kind === 'goldenstar' ? PALETTE.gold : PALETTE.parchment;
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = PALETTE.outline;
      ctx.stroke();

      ctx.fillStyle = PALETTE.outline;
      ctx.font = '900 14px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`+${displayPts}`, 31, -29);
    }
    ctx.restore();
  }
}

function drawFeastHallFloor(
  ctx: CanvasRenderingContext2D,
  frenzy: boolean,
  timeSec: number,
): void {
  ctx.save();

  // Warm sunlit Nordic Feast Hall timber floor covering full viewport (portrait, landscape, ultrawide)
  const floorGrad = ctx.createRadialGradient(
    FEAST_PLATTER_CX,
    FEAST_PLATTER_CY,
    80,
    FEAST_PLATTER_CX,
    FEAST_PLATTER_CY,
    980,
  );
  if (frenzy) {
    floorGrad.addColorStop(0, '#A56C3E');
    floorGrad.addColorStop(0.45, '#824F2A');
    floorGrad.addColorStop(1, '#583219');
  } else {
    floorGrad.addColorStop(0, '#966037');
    floorGrad.addColorStop(0.48, '#774726');
    floorGrad.addColorStop(1, '#4E2C16');
  }
  ctx.fillStyle = floorGrad;
  ctx.fillRect(-2400, -2400, 6000, 6000);

  // Subtle horizontal honey-oak floorboard planks with staggered joints
  const plankH = 68;
  for (let row = -32; row <= 44; row++) {
    const py = row * plankH;
    const tone = ((row % 3) + 3) % 3;
    if (tone === 0) {
      ctx.fillStyle = 'rgba(255, 232, 192, 0.045)';
      ctx.fillRect(-2400, py, 6000, plankH);
    } else if (tone === 2) {
      ctx.fillStyle = 'rgba(40, 20, 10, 0.065)';
      ctx.fillRect(-2400, py, 6000, plankH);
    }

    // Plank seam
    ctx.strokeStyle = 'rgba(44, 24, 14, 0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-2400, py);
    ctx.lineTo(3600, py);
    ctx.stroke();

    // Soft top highlight along plank edge
    ctx.strokeStyle = 'rgba(255, 236, 205, 0.07)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-2400, py + 2);
    ctx.lineTo(3600, py + 2);
    ctx.stroke();

    // Staggered vertical plank joints
    const offset = ((row * 173) % 360 + 360) % 360;
    ctx.strokeStyle = 'rgba(44, 24, 14, 0.18)';
    ctx.lineWidth = 1.8;
    for (let jx = -2160 + offset; jx <= 3240; jx += 360) {
      ctx.beginPath();
      ctx.moveTo(jx, py);
      ctx.lineTo(jx, py + plankH);
      ctx.stroke();
    }
  }

  // Gentle warm hearth-glow ambience pulsing softly during Fjord Frenzy
  const glowAlpha = frenzy ? 0.2 + Math.sin(timeSec * 6) * 0.06 : 0.12;
  const hearthGrad = ctx.createRadialGradient(
    FEAST_PLATTER_CX,
    FEAST_PLATTER_CY,
    40,
    FEAST_PLATTER_CX,
    FEAST_PLATTER_CY,
    540,
  );
  hearthGrad.addColorStop(0, `rgba(255, 224, 150, ${glowAlpha.toFixed(3)})`);
  hearthGrad.addColorStop(1, 'rgba(255, 224, 150, 0)');
  ctx.fillStyle = hearthGrad;
  ctx.fillRect(-1000, -1000, 3000, 2600);

  // Woven Nordic feast-hall hearth rug grounded beneath the banquet table
  // Soft rug floor shadow
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 14, 434, 252, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(32, 16, 10, 0.34)';
  ctx.fill();

  // Outer berry-crimson woven wool border
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 8, 430, 246, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#8F3340';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Golden stitched trim ring
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 8, 408, 228, 0, 0, Math.PI * 2);
  ctx.strokeStyle = frenzy ? PALETTE.goldLight : PALETTE.gold;
  ctx.lineWidth = 4;
  ctx.setLineDash([16, 10]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Warm woven cream-linen rug center (clean desaturated backdrop behind Vikings & table)
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 8, 392, 214, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#E8D8BC';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = 'rgba(110, 68, 38, 0.35)';
  ctx.stroke();

  // Subtle decorative Nordic diamond weave inside the cream rug
  ctx.strokeStyle = 'rgba(154, 96, 56, 0.16)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(FEAST_PLATTER_CX, FEAST_PLATTER_CY + 8, 358, 188, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Soft ambient floor shadow beneath banquet table legs
  ctx.beginPath();
  ctx.roundRect(222, 192, 556, 276, 36);
  ctx.fillStyle = 'rgba(44, 24, 16, 0.24)';
  ctx.fill();

  ctx.restore();
}

function drawVikingSeats(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  state: FeastGrabState,
  timeSec: number,
): void {
  for (const seat of state.seats) {
    const pos = FEAST_SEAT_POSITIONS[seat.seatIndex] ?? FEAST_SEAT_POSITIONS[0]!;
    const spec = getVikingSpec(seat.seatIndex);
    const jump = Math.sin(seat.bounce * Math.PI) * 20;
    const dizzyWobble = seat.dizzyTimer > 0 ? Math.sin(timeSec * 30) * 6 : 0;
    const mood =
      seat.dizzyTimer > 0
        ? 'dizzy'
        : seat.cheerTimer > 0
          ? 'cheer'
          : state.phase === 'reveal'
            ? 'focused'
            : 'happy';

    // Grounded floor shadow & cozy round wooden Viking bench stool beneath each seat
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 38, 44, 16, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 18, 12, 0.28)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 30, 38, 13, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.woodPine;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.restore();

    // Viking avatar
    art.drawVikingAvatar(ctx, {
      x: pos.x + dizzyWobble,
      y: pos.y - jump,
      radius: 44,
      seatIndex: seat.seatIndex,
      mood,
      squashX: 1 + seat.bounce * 0.14,
      squashY: 1 - seat.bounce * 0.1,
      glow: seat.streak >= 3 || state.frenzy,
    });

    // Comical spinning dizzy stars above helmet when bonked/trapped
    if (seat.dizzyTimer > 0) {
      ctx.save();
      for (let s = 0; s < 3; s++) {
        const a = timeSec * 8 + (s * Math.PI * 2) / 3;
        const sx = pos.x + Math.cos(a) * 32;
        const sy = pos.y - 54 + Math.sin(a) * 9;
        art.drawEmblem(ctx, 'star', sx, sy, 7.5, PALETTE.gold, PALETTE.outline);
      }
      ctx.restore();
    }

    // Cooldown ring when stunned/cooling down from trap or false start
    if (seat.dizzyTimer > 0 && seat.cooldown > 0) {
      const ratio = Math.min(1, seat.cooldown / FEAST_COOLDOWN_PENALTY_SEC);
      ctx.save();
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, 54, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * ratio);
      ctx.strokeStyle = PALETTE.hazardRing;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Brief rising coral "-1" badge rendered locally on penalty (no victory chime/stars!)
    if (seat.penaltyPopupTimer > 0) {
      const progress = 1 - seat.penaltyPopupTimer / 0.7;
      const py = pos.y - 60 - progress * 28;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, seat.penaltyPopupTimer / 0.7));
      ctx.font = '900 26px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 5;
      ctx.strokeStyle = PALETTE.outline;
      ctx.strokeText('-1', pos.x, py);
      ctx.fillStyle = PALETTE.hazardRing;
      ctx.fillText('-1', pos.x, py);
      ctx.restore();
    }

    // Compact numeric score pill + streak stars below avatar (zero English text!)
    const pillY = pos.y < 300 ? pos.y + 54 : pos.y + 54;
    ctx.save();
    ctx.fillStyle = spec.color;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(pos.x - 42, pillY - 14, 84, 28, 13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = spec.textOnColor;
    ctx.font = '900 17px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${spec.emblemSymbol} ${seat.score}`, pos.x, pillY);

    // Streak star pips (visual combo indicator)
    if (seat.streak >= 2) {
      const pipCount = Math.min(3, seat.streak);
      for (let p = 0; p < pipCount; p++) {
        art.drawEmblem(
          ctx,
          'star',
          pos.x - 16 + p * 16,
          pillY + 23,
          6.5,
          PALETTE.gold,
          PALETTE.outline,
        );
      }
    }
    ctx.restore();
  }
}

function drawPortraitFeastHallDiorama(
  ctx: CanvasRenderingContext2D,
  art: NorseArt,
  view: RenderView,
  frenzy: boolean,
  timeSec: number,
): void {
  const vis = view.visibleArena;
  if (!vis) return;

  // Upper portrait Great Hall hearth, woven Scandinavian tapestries & wall lanterns
  // Rendered strictly when portrait provides generous upper headroom (keeps iPad landscape uncluttered)
  if (vis.top < -160) {
    ctx.save();

    const wallBottomY = -46;
    const gradTopY = Math.min(-480, vis.top - 40);
    const wallFillTopY = -2400;

    // Rich timber longhouse back wall extending cleanly to top of viewport (zero seam behind HUD/2P pad)
    const wallGrad = ctx.createLinearGradient(0, gradTopY, 0, wallBottomY);
    wallGrad.addColorStop(0, '#4E2C16');
    wallGrad.addColorStop(0.55, '#5E361C');
    wallGrad.addColorStop(1, '#6D4022');
    ctx.fillStyle = wallGrad;
    ctx.fillRect(-2400, wallFillTopY, 6000, wallBottomY - wallFillTopY);

    // Vertical carved timber wall paneling seams
    ctx.strokeStyle = 'rgba(34, 18, 10, 0.25)';
    ctx.lineWidth = 2.2;
    for (let x = -120; x <= 1120; x += 92) {
      ctx.beginPath();
      ctx.moveTo(x, wallFillTopY);
      ctx.lineTo(x, wallBottomY);
      ctx.stroke();
    }

    // Horizontal carved oak wainscoting baseboard beam separating wall and floor
    ctx.fillStyle = '#4B2A15';
    ctx.fillRect(-1200, wallBottomY - 18, 3400, 22);
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-1200, wallBottomY - 18);
    ctx.lineTo(2200, wallBottomY - 18);
    ctx.moveTo(-1200, wallBottomY + 4);
    ctx.lineTo(2200, wallBottomY + 4);
    ctx.stroke();

    // Soft cast shadow on floor below wainscot wall
    ctx.fillStyle = 'rgba(28, 14, 8, 0.24)';
    ctx.fillRect(-1200, wallBottomY + 4, 3400, 24);

    // Warm flickering hearth & lantern ambient glow pool on the upper wall
    const flicker = 0.24 + Math.sin(timeSec * 8.5) * 0.04 + Math.sin(timeSec * 14.2) * 0.02;
    const fireGlow = ctx.createRadialGradient(
      FEAST_PLATTER_CX,
      -120,
      20,
      FEAST_PLATTER_CX,
      -140,
      360,
    );
    fireGlow.addColorStop(0, `rgba(255, 198, 92, ${(flicker + (frenzy ? 0.08 : 0)).toFixed(3)})`);
    fireGlow.addColorStop(1, 'rgba(255, 198, 92, 0)');
    ctx.fillStyle = fireGlow;
    ctx.fillRect(100, -520, 800, 760);

    // Flanking woven Scandinavian tapestry banners (left: crimson wool, right: fjord-teal wool)
    const banners: readonly [number, string, string][] = [
      [175, '#8F3340', PALETTE.gold],
      [825, '#1F6A7A', PALETTE.gold],
    ];
    for (const [bx, fabric, trim] of banners) {
      const topY = -335;
      const bw = 112;
      const bh = 188;

      // Subtle wall shadow behind tapestry
      ctx.fillStyle = 'rgba(26, 12, 8, 0.28)';
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2 + 5, topY + 6);
      ctx.lineTo(bx + bw / 2 + 5, topY + 6);
      ctx.lineTo(bx + bw / 2 + 5, topY + bh - 22);
      ctx.lineTo(bx + 5, topY + bh + 6);
      ctx.lineTo(bx - bw / 2 + 5, topY + bh - 22);
      ctx.closePath();
      ctx.fill();

      // Woven wool banner body with swallowtail bottom point
      ctx.fillStyle = fabric;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2, topY);
      ctx.lineTo(bx + bw / 2, topY);
      ctx.lineTo(bx + bw / 2, topY + bh - 28);
      ctx.lineTo(bx, topY + bh);
      ctx.lineTo(bx - bw / 2, topY + bh - 28);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Golden woven Nordic diamond & chevron border trim
      ctx.strokeStyle = trim;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(bx - bw / 2 + 12, topY + 14);
      ctx.lineTo(bx + bw / 2 - 12, topY + 14);
      ctx.moveTo(bx - bw / 2 + 12, topY + bh - 42);
      ctx.lineTo(bx + bw / 2 - 12, topY + bh - 42);
      ctx.stroke();

      // Center geometric Nordic diamond emblem
      const dy = topY + 80;
      ctx.beginPath();
      ctx.moveTo(bx, dy - 30);
      ctx.lineTo(bx + 26, dy);
      ctx.lineTo(bx, dy + 30);
      ctx.lineTo(bx - 26, dy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(bx, dy, 7, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();

      // Birch hanging rod & golden finials
      ctx.fillStyle = PALETTE.woodBirch;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.roundRect(bx - bw / 2 - 14, topY - 8, bw + 28, 12, 6);
      ctx.fill();
      ctx.stroke();
      for (const side of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(bx + side * (bw / 2 + 16), topY - 2, 7, 0, Math.PI * 2);
        ctx.fillStyle = PALETTE.gold;
        ctx.fill();
        ctx.stroke();
      }
    }

    // Two cozy brass wall sconces/lanterns casting warm pools between tapestries and hearth
    for (const lx of [324, 676]) {
      const ly = -210;
      const pulse = 0.28 + Math.sin(timeSec * 7 + lx) * 0.05;
      const glow = ctx.createRadialGradient(lx, ly, 4, lx, ly, 62);
      glow.addColorStop(0, `rgba(255, 224, 130, ${pulse.toFixed(3)})`);
      glow.addColorStop(1, 'rgba(255, 224, 130, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lx, ly, 62, 0, Math.PI * 2);
      ctx.fill();

      // Iron sconce bracket & warm lantern glass
      ctx.fillStyle = '#475569';
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.roundRect(lx - 11, ly - 16, 22, 32, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FDE68A';
      ctx.beginPath();
      ctx.roundRect(lx - 7, ly - 10, 14, 20, 4);
      ctx.fill();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(lx, ly + 1, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Central cozy Nordic stone hearth fireplace
    const hx = FEAST_PLATTER_CX;
    const hearthBaseY = wallBottomY - 6;

    // Chimney stonework rising cleanly up behind mantel
    ctx.fillStyle = '#6B7280';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(hx - 82, -395, 164, 155, 8);
    ctx.fill();
    ctx.stroke();

    // Stone fireplace surround
    ctx.fillStyle = '#7C8594';
    ctx.beginPath();
    ctx.roundRect(hx - 112, -252, 224, hearthBaseY + 252, 14);
    ctx.fill();
    ctx.stroke();

    // Subtle cobblestone masonry lines
    ctx.strokeStyle = 'rgba(44, 34, 48, 0.35)';
    ctx.lineWidth = 2;
    for (const sy of [-212, -166, -120, -78]) {
      ctx.beginPath();
      ctx.moveTo(hx - 108, sy);
      ctx.lineTo(hx + 108, sy);
      ctx.stroke();
    }

    // Carved oak mantelpiece beam
    ctx.fillStyle = PALETTE.woodPine;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(hx - 126, -264, 252, 24, 8);
    ctx.fill();
    ctx.stroke();

    // Cheerful painted wooden Viking shield mounted proudly above the hearth mantel
    art.drawWoodenShield(ctx, hx, -326, 44, '#2B6CB0', PALETTE.gold, 0.12);

    // Dark recessed firebox arch
    ctx.fillStyle = '#2B1B18';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(hx - 66, hearthBaseY);
    ctx.lineTo(hx - 66, -148);
    ctx.arc(hx, -148, 66, Math.PI, 0, false);
    ctx.lineTo(hx + 66, hearthBaseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Birch firewood logs nestled in hearth
    ctx.fillStyle = PALETTE.woodDark;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.roundRect(hx - 48, hearthBaseY - 22, 96, 16, 7);
    ctx.fill();
    ctx.stroke();

    // Cozy animated amber & golden flames
    const sway1 = Math.sin(timeSec * 7.5) * 6;
    const sway2 = Math.cos(timeSec * 9.8) * 5;
    const flameBoost = frenzy ? 1.14 : 1;

    // Outer warm orange flame
    ctx.beginPath();
    ctx.moveTo(hx - 42, hearthBaseY - 14);
    ctx.quadraticCurveTo(hx - 34, hearthBaseY - 68 * flameBoost, hx + sway1, hearthBaseY - 104 * flameBoost);
    ctx.quadraticCurveTo(hx + 34, hearthBaseY - 68 * flameBoost, hx + 42, hearthBaseY - 14);
    ctx.closePath();
    ctx.fillStyle = '#F97316';
    ctx.fill();

    // Inner bright golden flame tongue
    ctx.beginPath();
    ctx.moveTo(hx - 24, hearthBaseY - 14);
    ctx.quadraticCurveTo(hx - 16, hearthBaseY - 52 * flameBoost, hx + sway2, hearthBaseY - 76 * flameBoost);
    ctx.quadraticCurveTo(hx + 18, hearthBaseY - 52 * flameBoost, hx + 24, hearthBaseY - 14);
    ctx.closePath();
    ctx.fillStyle = '#FDE047';
    ctx.fill();

    // Gentle rising golden embers
    for (let e = 0; e < 4; e++) {
      const phase = ((timeSec * 0.7 + e * 0.27) % 1 + 1) % 1;
      const ex = hx - 26 + e * 18 + Math.sin(timeSec * 4 + e * 2) * 8;
      const ey = hearthBaseY - 38 - phase * 92;
      ctx.globalAlpha = (1 - phase) * 0.85;
      ctx.fillStyle = '#FEF08A';
      ctx.beginPath();
      ctx.arc(ex, ey, 3.2 * (1 - phase * 0.4), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Stone hearth apron slab in front of fireplace
    ctx.fillStyle = '#94A3B8';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.roundRect(hx - 96, hearthBaseY - 4, 192, 18, 6);
    ctx.fill();
    ctx.stroke();

    ctx.restore();
  }

  // Lower portrait hallway runner & cozy timber chests framing the hall above bottom pads
  if (vis.bottom > 760) {
    ctx.save();

    // Woven Nordic floor runner beneath banquet area
    ctx.fillStyle = 'rgba(28, 14, 8, 0.26)';
    ctx.beginPath();
    ctx.roundRect(268, 706, 464, 126, 18);
    ctx.fill();

    ctx.fillStyle = '#8F3340';
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(274, 700, 452, 122, 16);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#DEC9A6';
    ctx.beginPath();
    ctx.roundRect(294, 718, 412, 86, 10);
    ctx.fill();

    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([12, 8]);
    ctx.strokeRect(284, 709, 432, 104);
    ctx.setLineDash([]);

    // Cozy banded wooden Viking chests flanking the lower hall
    for (const cx of [140, 860]) {
      ctx.fillStyle = 'rgba(28, 14, 8, 0.28)';
      ctx.beginPath();
      ctx.roundRect(cx - 56, 728, 112, 74, 12);
      ctx.fill();

      ctx.fillStyle = PALETTE.woodPine;
      ctx.strokeStyle = PALETTE.outline;
      ctx.lineWidth = 2.8;
      ctx.beginPath();
      ctx.roundRect(cx - 54, 720, 108, 70, 12);
      ctx.fill();
      ctx.stroke();

      // Iron chest straps & brass clasp
      ctx.fillStyle = '#64748B';
      ctx.fillRect(cx - 34, 720, 10, 70);
      ctx.fillRect(cx + 24, 720, 10, 70);
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.roundRect(cx - 9, 746, 18, 16, 4);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }
}

export function renderFeastGrab(
  ctx: CanvasRenderingContext2D,
  state: FeastGrabState,
  view: RenderView,
  art: NorseArt,
): void {
  const t = view.timeSec;

  // Full-viewport cozy Nordic Feast Hall wooden floor & woven Scandinavian hearth rug
  drawFeastHallFloor(ctx, state.frenzy, t);

  // Portrait Nordic Great Hall hearth, woven tapestries & lower hall details (zero playfield clutter)
  drawPortraitFeastHallDiorama(ctx, art, view, state.frenzy, t);

  // Banquet table + platter
  drawBanquetTable(ctx, art, state.frenzy, t);

  // Revealed food / trap items on platter
  drawPlatterItems(ctx, art, state, t);

  // Stretchy grab arms reaching across the table
  for (const seat of state.seats) {
    drawStretchyArm(ctx, art, seat, t);
  }

  // Silver serving cloche lid on top
  drawServingCloche(ctx, state, t);

  // 4 Vikings seated at the 4 corners
  drawVikingSeats(ctx, art, state, t);

  // Fjord Frenzy golden x2 medallion above table (pure numeric symbol!)
  if (state.frenzy) {
    const pulse = 1 + Math.sin(t * 9) * 0.08;
    ctx.save();
    ctx.translate(FEAST_PLATTER_CX, 142);
    ctx.scale(pulse, pulse);
    ctx.beginPath();
    ctx.roundRect(-34, -18, 68, 36, 16);
    ctx.fillStyle = PALETTE.gold;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
    ctx.fillStyle = PALETTE.outline;
    ctx.font = '900 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('×2', 0, 1);
    ctx.restore();
  }
}

export function renderFeastGrabCardArt(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  art: NorseArt,
): void {
  // Warm wooden banquet table background
  art.drawWoodenPanel(ctx, 8, 8, w - 16, h - 16, 16);

  // Silver platter
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.64, w * 0.36, h * 0.21, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#E2E8F0';
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.restore();

  // Cheerful 4+ Viking treats (apple, honey cake, striped-straw berry juice!)
  const s = Math.min(w, h) * 0.17;
  art.drawVikingFood(ctx, 'apple', w * 0.3, h * 0.58, s);
  art.drawVikingFood(ctx, 'honeycake', w * 0.5, h * 0.62, s * 1.05);
  art.drawVikingFood(ctx, 'berryjuice', w * 0.7, h * 0.56, s);

  // Lifted silver cloche tilted cheerfully above the platter
  ctx.save();
  ctx.translate(w * 0.54, h * 0.28);
  ctx.rotate(0.18);
  ctx.beginPath();
  ctx.arc(0, 0, w * 0.22, Math.PI, 0);
  ctx.closePath();
  ctx.fillStyle = '#CBD5E1';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -w * 0.23, 5, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
