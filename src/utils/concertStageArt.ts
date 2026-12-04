import type { Point2D } from './stringInstrumentLogic';

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(245, 158, 11, ${alpha})`;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  alpha: number
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color === '#FFFFFF' ? `rgba(255,255,255,${alpha})` : hexToRgba(color, alpha);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : r * 0.25;
    const a = (i * Math.PI) / 4;
    if (i === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
    else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function buildCapsulePath(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D,
  rA: number,
  rB: number
): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  ctx.beginPath();
  ctx.moveTo(a.x + nx * rA, a.y + ny * rA);
  ctx.lineTo(b.x + nx * rB, b.y + ny * rB);
  ctx.arc(b.x, b.y, rB, Math.atan2(ny, nx), Math.atan2(-ny, -nx), false);
  ctx.lineTo(a.x - nx * rA, a.y - ny * rA);
  ctx.arc(a.x, a.y, rA, Math.atan2(-ny, -nx), Math.atan2(ny, nx), false);
  ctx.closePath();
}

export function drawTaperedLimb(
  ctx: CanvasRenderingContext2D,
  a: Point2D,
  b: Point2D,
  rA: number,
  rB: number,
  rimColor: string
): void {
  buildCapsulePath(ctx, a, b, rA, rB);
  ctx.fillStyle = '#04040A';
  ctx.fill();
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 1.35;
  ctx.stroke();
}

/**
 * Draws a seamlessly articulated 2-bone arm (shoulder -> elbow -> hand)
 * with a unified outer rim contour so all joints stay tightly linked with zero seam gaps.
 */
export function drawArticulatedArm(
  ctx: CanvasRenderingContext2D,
  shoulder: Point2D,
  elbow: Point2D,
  hand: Point2D,
  rShoulder: number,
  rElbow: number,
  rWrist: number,
  rimColor: string
): void {
  ctx.strokeStyle = rimColor;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  buildCapsulePath(ctx, shoulder, elbow, rShoulder, rElbow);
  ctx.stroke();

  buildCapsulePath(ctx, elbow, hand, rElbow, rWrist);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(elbow.x, elbow.y, rElbow, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#04040A';
  buildCapsulePath(ctx, shoulder, elbow, rShoulder, rElbow);
  ctx.fill();

  buildCapsulePath(ctx, elbow, hand, rElbow, rWrist);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(elbow.x, elbow.y, rElbow, 0, Math.PI * 2);
  ctx.fill();
}

export interface ConcertBackdropOptions {
  /** 'stage' includes horizontal reflective concert floor; 'overhead' centers radial sunburst for top-down drum kit */
  mode?: 'stage' | 'overhead';
}

/**
 * Builds a cached offscreen canvas of the signature concert stage backdrop shared by
 * Guitarra, Baixo, Piano, and Bateria: deep midnight-indigo sky, golden-amber / rose-magenta /
 * electric-cyan radial lightburst, crisp light rays, bokeh circles, and subtle stage floor spill.
 */
export function buildConcertStageBackdrop(
  width: number,
  height: number,
  dpr: number,
  options: ConcertBackdropOptions = {}
): HTMLCanvasElement {
  const mode = options.mode ?? 'stage';
  const off = document.createElement('canvas');
  off.width = Math.max(1, Math.floor(width * dpr));
  off.height = Math.max(1, Math.floor(height * dpr));
  const bctx = off.getContext('2d');
  if (!bctx) return off;

  bctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const cx = width * 0.5;
  const burstY = mode === 'overhead' ? height * 0.48 : height * 0.52;
  const floorY = height * 0.875;
  const unit = Math.min(height, width * 0.78);

  // 1. Deep dark concert navy-indigo gradient base
  const bgGrad = bctx.createLinearGradient(0, 0, width, height);
  bgGrad.addColorStop(0, '#09091E');
  bgGrad.addColorStop(0.45, '#151030');
  bgGrad.addColorStop(1, '#080818');
  bctx.fillStyle = bgGrad;
  bctx.fillRect(0, 0, width, height);

  // 2. Signature tri-tone concert sunburst glows (amber left, rose-magenta center, cyan-blue right)
  bctx.save();
  bctx.globalCompositeOperation = 'lighter';

  const glowIntensity = mode === 'overhead' ? 0.72 : 1.0;

  const amberGlow = bctx.createRadialGradient(
    cx - unit * 0.22,
    burstY + unit * 0.06,
    4,
    cx - unit * 0.2,
    burstY + unit * 0.04,
    unit * 0.62
  );
  amberGlow.addColorStop(0, `rgba(251, 191, 36, ${0.58 * glowIntensity})`);
  amberGlow.addColorStop(0.35, `rgba(245, 130, 32, ${0.34 * glowIntensity})`);
  amberGlow.addColorStop(0.7, `rgba(217, 70, 239, ${0.12 * glowIntensity})`);
  amberGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  bctx.fillStyle = amberGlow;
  bctx.fillRect(0, 0, width, height);

  const magentaGlow = bctx.createRadialGradient(
    cx + unit * 0.06,
    burstY + unit * 0.04,
    4,
    cx + unit * 0.06,
    burstY + unit * 0.04,
    unit * 0.56
  );
  magentaGlow.addColorStop(0, `rgba(244, 114, 182, ${0.46 * glowIntensity})`);
  magentaGlow.addColorStop(0.42, `rgba(192, 38, 211, ${0.24 * glowIntensity})`);
  magentaGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  bctx.fillStyle = magentaGlow;
  bctx.fillRect(0, 0, width, height);

  const cyanGlow = bctx.createRadialGradient(
    cx + unit * 0.26,
    burstY - unit * 0.14,
    4,
    cx + unit * 0.24,
    burstY - unit * 0.12,
    unit * 0.52
  );
  cyanGlow.addColorStop(0, `rgba(56, 189, 248, ${0.48 * glowIntensity})`);
  cyanGlow.addColorStop(0.45, `rgba(99, 102, 241, ${0.22 * glowIntensity})`);
  cyanGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  bctx.fillStyle = cyanGlow;
  bctx.fillRect(0, 0, width, height);

  // 3. Crisp radial concert light rays fanning out from center behind musician
  const rayCount = 26;
  for (let i = 0; i < rayCount; i++) {
    const angle = (i / rayCount) * Math.PI * 2 + 0.17;
    const len = unit * (0.58 + ((i * 37) % 10) * 0.055);
    const x2 = cx + Math.cos(angle) * len;
    const y2 = burstY + Math.sin(angle) * len;
    const color =
      Math.cos(angle) < -0.2
        ? `rgba(253, 224, 71, ${0.22 * glowIntensity})`
        : Math.sin(angle) < 0
          ? `rgba(125, 211, 252, ${0.22 * glowIntensity})`
          : `rgba(244, 114, 182, ${0.2 * glowIntensity})`;
    const rg = bctx.createLinearGradient(cx, burstY, x2, y2);
    rg.addColorStop(0, color);
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.beginPath();
    bctx.moveTo(cx, burstY);
    bctx.lineTo(x2, y2);
    bctx.strokeStyle = rg;
    bctx.lineWidth = i % 3 === 0 ? 1.8 : 1.0;
    bctx.stroke();
  }

  // 4. Translucent overlapping bokeh circles + delicate orbital rings
  const bokehSpecs = [
    { dx: -0.26, dy: 0.08, r: 0.17, c: 'rgba(251, 191, 36, 0.20)' },
    { dx: -0.14, dy: 0.01, r: 0.12, c: 'rgba(254, 240, 138, 0.18)' },
    { dx: 0.16, dy: 0.05, r: 0.18, c: 'rgba(244, 114, 182, 0.20)' },
    { dx: 0.24, dy: -0.12, r: 0.15, c: 'rgba(56, 189, 248, 0.22)' },
    { dx: 0.31, dy: 0.03, r: 0.11, c: 'rgba(129, 140, 248, 0.18)' },
    { dx: -0.34, dy: -0.12, r: 0.09, c: 'rgba(251, 146, 60, 0.14)' },
  ];

  for (const bk of bokehSpecs) {
    const bx = cx + bk.dx * unit;
    const by = burstY + bk.dy * unit;
    const br = bk.r * unit;
    bctx.beginPath();
    bctx.arc(bx, by, br, 0, Math.PI * 2);
    bctx.fillStyle = bk.c;
    bctx.fill();
  }

  // Subtle concentric halo rings
  bctx.strokeStyle = `rgba(253, 230, 138, ${0.14 * glowIntensity})`;
  bctx.lineWidth = 1;
  bctx.beginPath();
  bctx.arc(cx - unit * 0.18, burstY + unit * 0.04, unit * 0.25, 0, Math.PI * 2);
  bctx.stroke();

  bctx.strokeStyle = `rgba(125, 211, 252, ${0.14 * glowIntensity})`;
  bctx.beginPath();
  bctx.arc(cx + unit * 0.18, burstY - unit * 0.03, unit * 0.23, 0, Math.PI * 2);
  bctx.stroke();

  // Crisp ambient dust dots & tiny 4-point stage glints
  for (let i = 0; i < 36; i++) {
    const s1 = Math.sin(i * 19.31 + 0.7) * 43758.5453;
    const s2 = Math.sin(i * 73.17 + 2.3) * 29431.1234;
    const rx = (s1 - Math.floor(s1) - 0.5) * unit * 1.15;
    const ry = (s2 - Math.floor(s2) - 0.5) * unit * 0.85;
    const px = cx + rx;
    const py = burstY + ry;
    if (mode === 'stage' && py > floorY - 6) continue;
    const dotR = 1.0 + (i % 3) * 0.9;
    bctx.beginPath();
    bctx.arc(px, py, dotR, 0, Math.PI * 2);
    bctx.fillStyle =
      i % 3 === 0
        ? 'rgba(254, 240, 138, 0.58)'
        : i % 3 === 1
          ? 'rgba(186, 230, 253, 0.52)'
          : 'rgba(249, 168, 212, 0.52)';
    bctx.fill();
  }
  bctx.restore();

  // 5. Reflective concert floor (stage mode) OR circular drum riser vignette (overhead mode)
  if (mode === 'stage') {
    const floorGrad = bctx.createLinearGradient(0, floorY, 0, height);
    floorGrad.addColorStop(0, '#0D0B1D');
    floorGrad.addColorStop(0.4, '#070712');
    floorGrad.addColorStop(1, '#04040A');
    bctx.fillStyle = floorGrad;
    bctx.fillRect(0, floorY, width, height - floorY);

    bctx.save();
    bctx.globalCompositeOperation = 'lighter';
    const spillL = bctx.createRadialGradient(
      cx - unit * 0.12,
      floorY,
      4,
      cx - unit * 0.12,
      floorY + unit * 0.04,
      unit * 0.34
    );
    spillL.addColorStop(0, 'rgba(245, 158, 11, 0.32)');
    spillL.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = spillL;
    bctx.fillRect(0, floorY, width, height - floorY);

    const spillR = bctx.createRadialGradient(
      cx + unit * 0.18,
      floorY,
      4,
      cx + unit * 0.18,
      floorY + unit * 0.04,
      unit * 0.32
    );
    spillR.addColorStop(0, 'rgba(236, 72, 153, 0.24)');
    spillR.addColorStop(1, 'rgba(0, 0, 0, 0)');
    bctx.fillStyle = spillR;
    bctx.fillRect(0, floorY, width, height - floorY);
    bctx.restore();

    // Subtle horizon seam line
    bctx.beginPath();
    bctx.moveTo(0, floorY);
    bctx.lineTo(width, floorY);
    bctx.strokeStyle = 'rgba(244, 180, 140, 0.18)';
    bctx.lineWidth = 1;
    bctx.stroke();
  } else {
    // Overhead circular dark stage riser platform under the drum kit for clear contrast
    const riserR = unit * 0.56;
    const riserGrad = bctx.createRadialGradient(cx, burstY, riserR * 0.25, cx, burstY, riserR * 1.15);
    riserGrad.addColorStop(0, 'rgba(7, 7, 18, 0.56)');
    riserGrad.addColorStop(0.72, 'rgba(6, 6, 16, 0.42)');
    riserGrad.addColorStop(1, 'rgba(4, 4, 12, 0.0)');
    bctx.fillStyle = riserGrad;
    bctx.beginPath();
    bctx.arc(cx, burstY, riserR * 1.15, 0, Math.PI * 2);
    bctx.fill();

    // Subtle rim-lit circular drum riser border
    bctx.beginPath();
    bctx.arc(cx, burstY, riserR * 0.88, 0, Math.PI * 2);
    bctx.strokeStyle = 'rgba(248, 175, 132, 0.16)';
    bctx.lineWidth = 1.2;
    bctx.stroke();
  }

  return off;
}
