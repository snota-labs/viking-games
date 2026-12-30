import { getVikingSpec, PALETTE, type VikingEmblem } from './palette.ts';

export type VikingMood = 'happy' | 'focused' | 'dizzy' | 'cheer';

export interface DrawVikingOptions {
  x: number;
  y: number;
  radius: number;
  seatIndex: number;
  mood?: VikingMood;
  facingAngle?: number;
  squashX?: number;
  squashY?: number;
  blink?: boolean;
  showShadow?: boolean;
  showEmblem?: boolean;
  glow?: boolean;
}

export function drawEmblem(
  ctx: CanvasRenderingContext2D,
  emblem: VikingEmblem,
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string = PALETTE.outline,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.beginPath();
  switch (emblem) {
    case 'star': {
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const dist = i % 2 === 0 ? r : r * 0.45;
        const px = Math.cos(a) * dist;
        const py = Math.sin(a) * dist;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'triangle': {
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.92, r * 0.78);
      ctx.lineTo(-r * 0.92, r * 0.78);
      ctx.closePath();
      break;
    }
    case 'diamond': {
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.85, 0);
      ctx.lineTo(0, r);
      ctx.lineTo(-r * 0.85, 0);
      ctx.closePath();
      break;
    }
    case 'circle': {
      ctx.arc(0, 0, r * 0.82, 0, Math.PI * 2);
      break;
    }
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = Math.max(1.5, r * 0.22);
  ctx.strokeStyle = stroke;
  ctx.stroke();
  ctx.restore();
}

export function drawVikingAvatar(ctx: CanvasRenderingContext2D, opts: DrawVikingOptions): void {
  const spec = getVikingSpec(opts.seatIndex);
  const {
    x,
    y,
    radius: r,
    mood = 'happy',
    squashX = 1,
    squashY = 1,
    blink = false,
    showShadow = true,
    showEmblem = true,
    glow = false,
  } = opts;
  const lineW = Math.max(2.2, r * 0.085);

  ctx.save();
  ctx.translate(x, y);

  // Soft contact shadow
  if (showShadow) {
    ctx.beginPath();
    ctx.ellipse(0, r * 0.92, r * 0.82 * squashX, r * 0.28, 0, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.shadow;
    ctx.fill();
  }

  // Optional catch-up / leader aura
  if (glow) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.24, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = Math.max(3, r * 0.14);
    ctx.globalAlpha = 0.72;
    ctx.stroke();
    ctx.restore();
  }

  ctx.scale(squashX, squashY);

  // Cozy round cloak/shoulders
  ctx.beginPath();
  ctx.ellipse(0, r * 0.52, r * 0.78, r * 0.48, 0, Math.PI, Math.PI * 2, true);
  ctx.fillStyle = spec.color;
  ctx.fill();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Head
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.68, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.skinWarm;
  ctx.fill();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Braids / beard character flair
  if (spec.helmet === 'horns') {
    // Astrid's blonde braids
    ctx.fillStyle = spec.hairColor;
    ctx.strokeStyle = PALETTE.outline;
    ctx.lineWidth = lineW * 0.85;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * r * 0.62, r * 0.26, r * 0.16, r * 0.34, side * 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else if (spec.helmet === 'wings') {
    // Bjorn's cheerful ginger beard tuft
    ctx.beginPath();
    ctx.arc(0, r * 0.32, r * 0.44, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.fillStyle = spec.hairColor;
    ctx.fill();
    ctx.lineWidth = lineW * 0.85;
    ctx.strokeStyle = PALETTE.outline;
    ctx.stroke();
  }

  // Helmet / Hat silhouette (distinct per seat!)
  ctx.save();
  ctx.lineWidth = lineW;
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (spec.helmet === 'horns') {
    // Curved cream horns
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.56, -r * 0.28);
      ctx.quadraticCurveTo(side * r * 1.05, -r * 0.38, side * r * 0.86, -r * 0.86);
      ctx.quadraticCurveTo(side * r * 0.68, -r * 0.56, side * r * 0.46, -r * 0.48);
      ctx.closePath();
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.stroke();
    }
    // Domed helmet
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.72, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.stroke();
  } else if (spec.helmet === 'wings') {
    // Feathered white wings
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.56, -r * 0.22);
      ctx.lineTo(side * r * 1.1, -r * 0.66);
      ctx.lineTo(side * r * 0.96, -r * 0.34);
      ctx.lineTo(side * r * 1.04, -r * 0.18);
      ctx.lineTo(side * r * 0.6, -r * 0.08);
      ctx.closePath();
      ctx.fillStyle = PALETTE.snow;
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.72, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.stroke();
  } else if (spec.helmet === 'beanie') {
    // Cozy striped wool beanie + big pom-pom
    ctx.beginPath();
    ctx.arc(0, -r * 0.94, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -r * 0.14, r * 0.74, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.stroke();

    // Rim cuff
    ctx.beginPath();
    ctx.roundRect(-r * 0.76, -r * 0.28, r * 1.52, r * 0.22, r * 0.1);
    ctx.fillStyle = PALETTE.parchment;
    ctx.fill();
    ctx.stroke();
  } else {
    // Olaf's cute reindeer antler cap
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.42, -r * 0.56);
      ctx.lineTo(side * r * 0.74, -r * 1.04);
      ctx.moveTo(side * r * 0.58, -r * 0.78);
      ctx.lineTo(side * r * 0.92, -r * 0.82);
      ctx.moveTo(side * r * 0.56, -r * 0.82);
      ctx.lineTo(side * r * 0.46, -r * 1.08);
      ctx.lineWidth = lineW * 1.45;
      ctx.strokeStyle = PALETTE.woodPine;
      ctx.stroke();
    }
    ctx.lineWidth = lineW;
    ctx.strokeStyle = PALETTE.outline;
    ctx.beginPath();
    ctx.arc(0, -r * 0.12, r * 0.72, Math.PI, 0);
    ctx.closePath();
    ctx.fillStyle = spec.color;
    ctx.fill();
    ctx.stroke();
  }

  // Helmet specular arc
  ctx.beginPath();
  ctx.arc(-r * 0.18, -r * 0.44, r * 0.26, Math.PI * 1.1, Math.PI * 1.65);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = Math.max(1.5, r * 0.09);
  ctx.stroke();
  ctx.restore();

  // Rosy cheeks
  ctx.fillStyle = PALETTE.skinBlush;
  ctx.globalAlpha = 0.55;
  ctx.beginPath();
  ctx.ellipse(-r * 0.34, r * 0.18, r * 0.12, r * 0.075, 0, 0, Math.PI * 2);
  ctx.ellipse(r * 0.34, r * 0.18, r * 0.12, r * 0.075, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  // Expressive eyes
  ctx.strokeStyle = PALETTE.outline;
  ctx.fillStyle = PALETTE.outline;
  ctx.lineWidth = Math.max(2, r * 0.08);
  ctx.lineCap = 'round';
  const eyeY = r * 0.05;
  const eyeX = r * 0.23;

  if (mood === 'dizzy') {
    for (const side of [-1, 1]) {
      const cx = side * eyeX;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.08, eyeY - r * 0.08);
      ctx.lineTo(cx + r * 0.08, eyeY + r * 0.08);
      ctx.moveTo(cx + r * 0.08, eyeY - r * 0.08);
      ctx.lineTo(cx - r * 0.08, eyeY + r * 0.08);
      ctx.stroke();
    }
  } else if (blink || mood === 'cheer') {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeX, eyeY + r * 0.03, r * 0.1, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
    }
  } else {
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(side * eyeX, eyeY, r * 0.095, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(side * eyeX - r * 0.03, eyeY - r * 0.03, r * 0.035, 0, Math.PI * 2);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.fillStyle = PALETTE.outline;
    }
    if (mood === 'focused') {
      ctx.beginPath();
      ctx.moveTo(-eyeX - r * 0.1, eyeY - r * 0.14);
      ctx.lineTo(-eyeX + r * 0.1, eyeY - r * 0.09);
      ctx.moveTo(eyeX + r * 0.1, eyeY - r * 0.14);
      ctx.lineTo(eyeX - r * 0.1, eyeY - r * 0.09);
      ctx.stroke();
    }
  }

  // Cheerful mouth
  ctx.beginPath();
  if (mood === 'dizzy') {
    ctx.arc(0, r * 0.3, r * 0.09, 0, Math.PI * 2);
    ctx.stroke();
  } else if (mood === 'cheer') {
    ctx.arc(0, r * 0.22, r * 0.18, 0.05 * Math.PI, 0.95 * Math.PI);
    ctx.closePath();
    ctx.fillStyle = PALETTE.berryRed;
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.arc(0, r * 0.2, r * 0.15, 0.12 * Math.PI, 0.88 * Math.PI);
    ctx.stroke();
  }

  // Geometric emblem badge on helmet front (colorblind cue)
  if (showEmblem) {
    drawEmblem(
      ctx,
      spec.emblem,
      0,
      -r * 0.44,
      r * 0.2,
      spec.textOnColor,
      PALETTE.outline,
    );
  }

  ctx.restore();
}
