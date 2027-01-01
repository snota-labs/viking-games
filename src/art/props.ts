import { PALETTE } from './palette.ts';

export function drawFjordBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeSec: number,
): void {
  // Bright Nordic sky-to-fjord gradient
  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.36, PALETTE.skyMid);
  grad.addColorStop(0.42, PALETTE.fjordMid);
  grad.addColorStop(1, PALETTE.fjordDeep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Soft snow-capped distant mountains
  const horizonY = height * 0.4;
  ctx.save();
  ctx.fillStyle = 'rgba(215, 238, 250, 0.32)';
  ctx.beginPath();
  ctx.moveTo(0, horizonY);
  const peaks = 6;
  for (let i = 0; i <= peaks; i++) {
    const px = (width / peaks) * i;
    const peakH = (i % 2 === 0 ? 0.12 : 0.19) * height;
    ctx.lineTo(px, horizonY - (i === 0 || i === peaks ? 0.04 * height : peakH));
  }
  ctx.lineTo(width, horizonY);
  ctx.closePath();
  ctx.fill();

  // Gentle drifting Nordic clouds (each puff separate so zero right-edge path notch)
  ctx.fillStyle = 'rgba(244, 250, 253, 0.58)';
  for (let i = 0; i < 4; i++) {
    const cx = ((i * width * 0.32 + timeSec * (10 + i * 3)) % (width + 180)) - 90;
    const cy = height * (0.1 + (i % 2) * 0.08);
    ctx.beginPath();
    ctx.ellipse(cx, cy, 46, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + 24, cy - 6, 30, 14, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - 24, cy - 4, 26, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Gentle fjord water shimmer lines
  ctx.strokeStyle = 'rgba(216, 241, 252, 0.22)';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  const rows = 8;
  for (let r = 0; r < rows; r++) {
    const y = horizonY + 24 + ((height - horizonY - 36) / rows) * r;
    const drift = Math.sin(timeSec * 1.1 + r * 1.3) * 28;
    for (let c = 0; c < 5; c++) {
      const x = ((c * width) / 4.5 + drift + r * 43) % (width + 80) - 40;
      const len = 34 + (r % 3) * 14;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + len, y);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawWoodenPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 18,
): void {
  ctx.save();
  // Drop shadow
  ctx.fillStyle = PALETTE.shadow;
  ctx.beginPath();
  ctx.roundRect(x, y + 6, w, h, radius);
  ctx.fill();

  // Plank body
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, PALETTE.woodBirch);
  grad.addColorStop(1, PALETTE.woodPine);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.fill();

  // Subtle horizontal wood grain seams
  ctx.strokeStyle = 'rgba(94, 53, 27, 0.22)';
  ctx.lineWidth = 2;
  const planks = Math.max(2, Math.floor(h / 44));
  for (let i = 1; i < planks; i++) {
    const py = y + (h / planks) * i;
    ctx.beginPath();
    ctx.moveTo(x + 8, py);
    ctx.lineTo(x + w - 8, py);
    ctx.stroke();
  }

  // Top highlight
  ctx.strokeStyle = 'rgba(255, 247, 230, 0.35)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, w - 6, h - 6, Math.max(4, radius - 3));
  ctx.stroke();

  // Crisp Norse outline
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  ctx.stroke();

  // Brass corner rivets
  const inset = Math.min(16, radius * 0.85);
  const corners = [
    [x + inset, y + inset],
    [x + w - inset, y + inset],
    [x + inset, y + h - inset],
    [x + w - inset, y + h - inset],
  ] as const;
  for (const [rx, ry] of corners) {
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

export function drawWoodenShield(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  primaryColor: string,
  secondaryColor: string = PALETTE.parchment,
  rotation = 0,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);

  // Contact shadow
  ctx.beginPath();
  ctx.ellipse(0, r * 0.16, r * 1.02, r * 0.96, 0, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.shadow;
  ctx.fill();

  // Quartered Nordic shield face
  for (let q = 0; q < 4; q++) {
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, r, (q * Math.PI) / 2, ((q + 1) * Math.PI) / 2);
    ctx.closePath();
    ctx.fillStyle = q % 2 === 0 ? primaryColor : secondaryColor;
    ctx.fill();
  }

  // Rim
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.lineWidth = Math.max(3, r * 0.16);
  ctx.strokeStyle = PALETTE.woodBirch;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, r + Math.max(1.5, r * 0.08), 0, Math.PI * 2);
  ctx.lineWidth = Math.max(2, r * 0.075);
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Center brass boss
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.gold;
  ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.07);
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Specular glint
  ctx.beginPath();
  ctx.arc(-r * 0.08, -r * 0.08, r * 0.09, 0, Math.PI * 2);
  ctx.fillStyle = PALETTE.goldLight;
  ctx.fill();

  ctx.restore();
}

export function drawGlacierPlatform(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  timeSec = 0,
  floeProfile?: readonly number[],
  floeRotation = 0,
): void {
  const maxR = Math.max(rx, ry);
  const usePoly = Boolean(floeProfile && floeProfile.length >= 3);
  const verts = usePoly ? floeProfile!.length : 0;

  const traceFloe = (scale: number, ox = 0, oy = 0): void => {
    ctx.beginPath();
    if (!usePoly) {
      ctx.ellipse(cx + ox, cy + oy, Math.max(2, rx * scale), Math.max(2, ry * scale), 0, 0, Math.PI * 2);
      return;
    }
    for (let i = 0; i < verts; i++) {
      const a = floeRotation + (i / verts) * Math.PI * 2;
      const mult = (floeProfile![i] ?? 1) * scale;
      const px = cx + ox + Math.cos(a) * rx * mult;
      const py = cy + oy + Math.sin(a) * ry * mult;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  ctx.save();
  ctx.lineJoin = 'round';

  // 1. Soft translucent submerged underwater ice shelf (grounds floe into top-down fjord water)
  const shelfGrad = ctx.createRadialGradient(
    cx,
    cy + 3,
    maxR * 0.72,
    cx,
    cy + 3,
    maxR * 1.18,
  );
  shelfGrad.addColorStop(0, 'rgba(116, 214, 242, 0.44)');
  shelfGrad.addColorStop(0.65, 'rgba(82, 186, 224, 0.22)');
  shelfGrad.addColorStop(1, 'rgba(54, 152, 200, 0)');
  traceFloe(1.11, 0, 3.5);
  ctx.fillStyle = shelfGrad;
  ctx.fill();

  // 2. Gentle lapping whitewater shoreline foam hugging the ice rim
  ctx.beginPath();
  if (usePoly) {
    const subSteps = 3;
    const totalPts = verts * subSteps;
    for (let s = 0; s <= totalPts; s++) {
      const seg = Math.floor(s / subSteps) % verts;
      const nextSeg = (seg + 1) % verts;
      const frac = (s % subSteps) / subSteps;
      const a0 = floeRotation + (seg / verts) * Math.PI * 2;
      const a1 = floeRotation + (nextSeg / verts) * Math.PI * 2;
      const m0 = floeProfile![seg] ?? 1;
      const m1 = floeProfile![nextSeg] ?? 1;
      const bx = Math.cos(a0) * rx * m0 * (1 - frac) + Math.cos(a1) * rx * m1 * frac;
      const by = Math.sin(a0) * ry * m0 * (1 - frac) + Math.sin(a1) * ry * m1 * frac;
      const len = Math.hypot(bx, by) || 1;
      const ang = Math.atan2(by, bx);
      const wave =
        3.2 + Math.sin(ang * 7 + timeSec * 2.1) * 1.5 + Math.cos(ang * 4 - timeSec * 1.4) * 1.0;
      const px = cx + bx + (bx / len) * wave;
      const py = cy + by + (by / len) * wave;
      if (s === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  } else {
    const lobes = 28;
    for (let i = 0; i <= lobes; i++) {
      const a = (i / lobes) * Math.PI * 2;
      const wave =
        3 + Math.sin(a * 7 + timeSec * 2.1) * 1.6 + Math.cos(a * 4 - timeSec * 1.4) * 1.1;
      const px = cx + Math.cos(a) * (rx + wave);
      const py = cy + Math.sin(a) * (ry + wave);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
  }
  ctx.closePath();
  ctx.strokeStyle = 'rgba(232, 249, 255, 0.56)';
  ctx.lineWidth = 4.2;
  ctx.stroke();

  // 3. Slim wet waterline rim bevel (subtle top-down depth without detached 2.5D cliff overhang)
  traceFloe(1, 0, 4.5);
  ctx.fillStyle = '#6AB9DC';
  ctx.fill();

  // 4. Main glacier ice surface (exact boundary matching gameplay physics)
  const grad = ctx.createRadialGradient(
    cx - rx * 0.24,
    cy - ry * 0.24,
    maxR * 0.08,
    cx,
    cy,
    maxR * 1.08,
  );
  grad.addColorStop(0, '#F7FDFF');
  grad.addColorStop(0.58, PALETTE.glacierLight);
  grad.addColorStop(0.88, PALETTE.glacierIce);
  grad.addColorStop(1, '#92D4F0');
  traceFloe(1);
  ctx.fillStyle = grad;
  ctx.fill();

  // Subtle crystalline ice plane highlight facets on polygonal floes
  if (usePoly) {
    ctx.save();
    traceFloe(1);
    ctx.clip();
    ctx.beginPath();
    ctx.moveTo(cx - rx * 0.95, cy - ry * 0.15);
    ctx.lineTo(cx - rx * 0.18, cy - ry * 0.98);
    ctx.lineTo(cx + rx * 0.42, cy - ry * 0.42);
    ctx.lineTo(cx - rx * 0.26, cy + ry * 0.14);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.fill();
    ctx.restore();
  }

  // Subtle frosty outer bevel band (visual cue for the slippery edge)
  const bevelScale = Math.max(0.5, (maxR - 5) / Math.max(1, maxR));
  traceFloe(bevelScale);
  ctx.strokeStyle = 'rgba(130, 198, 232, 0.36)';
  ctx.lineWidth = 6;
  ctx.stroke();

  // Crisp Norse contour outline right on the playable edge
  traceFloe(1);
  ctx.lineWidth = 3.2;
  ctx.strokeStyle = PALETTE.outline;
  ctx.stroke();

  // Inner frost ring & sunlit sheen highlight
  traceFloe(0.85);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
  ctx.lineWidth = 2;
  ctx.stroke();

  if (!usePoly) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx * 0.85, ry * 0.85, 0, Math.PI * 1.06, Math.PI * 1.62);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  ctx.restore();
}

export type FoodKind = 'apple' | 'cheese' | 'fish' | 'honeycake' | 'berryjuice';

export function drawVikingFood(
  ctx: CanvasRenderingContext2D,
  kind: FoodKind,
  x: number,
  y: number,
  size: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = Math.max(2, size * 0.09);
  ctx.strokeStyle = PALETTE.outline;
  ctx.lineJoin = 'round';

  switch (kind) {
    case 'apple': {
      ctx.beginPath();
      ctx.arc(0, size * 0.08, size * 0.58, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.apple;
      ctx.fill();
      ctx.stroke();
      // Leaf
      ctx.beginPath();
      ctx.ellipse(size * 0.22, -size * 0.52, size * 0.22, size * 0.11, -0.5, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.leafGreen;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'cheese': {
      ctx.beginPath();
      ctx.moveTo(-size * 0.62, size * 0.42);
      ctx.lineTo(size * 0.66, size * 0.42);
      ctx.lineTo(size * 0.14, -size * 0.56);
      ctx.closePath();
      ctx.fillStyle = PALETTE.cheese;
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = PALETTE.goldDark;
      ctx.beginPath();
      ctx.arc(-size * 0.08, size * 0.14, size * 0.11, 0, Math.PI * 2);
      ctx.arc(size * 0.22, size * 0.22, size * 0.08, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'fish': {
      ctx.beginPath();
      ctx.ellipse(-size * 0.06, 0, size * 0.56, size * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.fishSilver;
      ctx.fill();
      ctx.stroke();
      // Tail
      ctx.beginPath();
      ctx.moveTo(size * 0.42, 0);
      ctx.lineTo(size * 0.78, -size * 0.3);
      ctx.lineTo(size * 0.78, size * 0.3);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Eye
      ctx.beginPath();
      ctx.arc(-size * 0.32, -size * 0.06, size * 0.07, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.outline;
      ctx.fill();
      break;
    }
    case 'honeycake': {
      ctx.beginPath();
      ctx.roundRect(-size * 0.56, -size * 0.36, size * 1.12, size * 0.76, size * 0.22);
      ctx.fillStyle = PALETTE.honey;
      ctx.fill();
      ctx.stroke();
      // Cream swirl on top
      ctx.beginPath();
      ctx.arc(0, -size * 0.26, size * 0.22, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.parchment;
      ctx.fill();
      ctx.stroke();
      break;
    }
    case 'berryjuice': {
      // Bright kid-friendly berry juice cup with striped straw & fresh berries (strictly 4+ non-alcoholic)
      // Striped bendy straw
      ctx.save();
      ctx.lineWidth = Math.max(3.5, size * 0.16);
      ctx.lineCap = 'round';
      ctx.strokeStyle = PALETTE.outline;
      ctx.beginPath();
      ctx.moveTo(size * 0.1, -size * 0.34);
      ctx.lineTo(size * 0.22, -size * 0.72);
      ctx.lineTo(size * 0.48, -size * 0.78);
      ctx.stroke();
      ctx.lineWidth = Math.max(2, size * 0.09);
      ctx.strokeStyle = PALETTE.berryRed;
      ctx.stroke();
      ctx.setLineDash([size * 0.12, size * 0.12]);
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();
      ctx.restore();

      // Bright pastel sky cup body
      ctx.beginPath();
      ctx.moveTo(-size * 0.44, -size * 0.34);
      ctx.lineTo(size * 0.44, -size * 0.34);
      ctx.lineTo(size * 0.32, size * 0.54);
      ctx.lineTo(-size * 0.32, size * 0.54);
      ctx.closePath();
      ctx.fillStyle = PALETTE.glacierLight;
      ctx.fill();
      ctx.stroke();

      // Cheerful berry juice fill
      ctx.beginPath();
      ctx.ellipse(0, -size * 0.34, size * 0.44, size * 0.14, 0, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.berryRed;
      ctx.fill();
      ctx.stroke();

      // Fresh berry + green leaf garnish on the cup front
      ctx.beginPath();
      ctx.ellipse(-size * 0.08, size * 0.02, size * 0.16, size * 0.09, -0.5, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.leafGreen;
      ctx.fill();
      ctx.stroke();
      for (const [bx, by] of [
        [-size * 0.12, size * 0.16],
        [size * 0.08, size * 0.16],
        [-size * 0.02, size * 0.28],
      ] as const) {
        ctx.beginPath();
        ctx.arc(bx, by, size * 0.13, 0, Math.PI * 2);
        ctx.fillStyle = PALETTE.berryPurple;
        ctx.fill();
        ctx.stroke();
      }
      break;
    }
  }
  ctx.restore();
}
