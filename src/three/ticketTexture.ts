import * as THREE from 'three';

const ACCENT_COLORS = ['#DC2626', '#1D4ED8', '#B45309', '#047857'];

export interface TicketTextureData {
  name: string;
  ticketNumber: string;
  groupName: string;
  detail?: string;
  prize?: string;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontWeight: number,
  fontFamily: string,
  startSize: number,
  minSize: number,
  maxWidth: number,
): number {
  let size = startSize;
  while (size > minSize) {
    ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
    if (ctx.measureText(text).width <= maxWidth) {
      return size;
    }
    size -= 2;
  }
  return minSize;
}

function wrapIntoTwoLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontWeight: number,
  fontFamily: string,
  startSize: number,
  minSize: number,
  maxWidth: number,
): {lines: string[]; fontSize: number} {
  ctx.font = `${fontWeight} ${startSize}px ${fontFamily}`;
  if (ctx.measureText(text).width <= maxWidth) {
    return {lines: [text], fontSize: startSize};
  }

  // Try single-line down to 76% of startSize first
  const singleLineFloor = Math.round(startSize * 0.76);
  const singleFit = fitFontSize(
    ctx,
    text,
    fontWeight,
    fontFamily,
    startSize,
    singleLineFloor,
    maxWidth,
  );
  ctx.font = `${fontWeight} ${singleFit}px ${fontFamily}`;
  if (ctx.measureText(text).width <= maxWidth) {
    return {lines: [text], fontSize: singleFit};
  }

  // Otherwise split balanced across 2 lines if multiple words exist
  const words = text.trim().split(/\s+/);
  if (words.length >= 2) {
    let bestSplit = 1;
    let bestMaxW = Infinity;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' ');
      const l2 = words.slice(i).join(' ');
      const wMax = Math.max(ctx.measureText(l1).width, ctx.measureText(l2).width);
      if (wMax < bestMaxW) {
        bestMaxW = wMax;
        bestSplit = i;
      }
    }
    const line1 = words.slice(0, bestSplit).join(' ');
    const line2 = words.slice(bestSplit).join(' ');
    let size = Math.round(startSize * 0.74);
    while (size > minSize) {
      ctx.font = `${fontWeight} ${size}px ${fontFamily}`;
      if (
        ctx.measureText(line1).width <= maxWidth &&
        ctx.measureText(line2).width <= maxWidth
      ) {
        return {lines: [line1, line2], fontSize: size};
      }
      size -= 2;
    }
    return {lines: [line1, line2], fontSize: minSize};
  }

  const fallbackSize = fitFontSize(
    ctx,
    text,
    fontWeight,
    fontFamily,
    singleLineFloor,
    minSize,
    maxWidth,
  );
  return {lines: [text], fontSize: fallbackSize};
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function createTicketTexture(
  data: TicketTextureData,
  variantIndex: number,
  maxAnisotropy: number,
  isHeroWinner = false,
  accentColorOverride?: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  // Exact Power-of-Two 2:1 dimensions so WebGL mipmaps + anisotropy stay razor-sharp
  canvas.width = isHeroWinner ? 2048 : 1024;
  canvas.height = isHeroWinner ? 1024 : 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const w = canvas.width; // 512 * s
    const h = canvas.height; // 256 * s
    const s = isHeroWinner ? 4 : 2;
    const accent =
      accentColorOverride ||
      (isHeroWinner ? '#DC2626' : ACCENT_COLORS[variantIndex % ACCENT_COLORS.length]);

    // 1. Crisp pure white archival cardstock base
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Subtle warm ivory inner ticket field
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(10 * s, 10 * s, w - 20 * s, h - 20 * s);

    // 2. Left perforated stub panel
    const stubX = 10 * s;
    const stubW = 112 * s;
    const stubRight = stubX + stubW;
    ctx.fillStyle = accent;
    ctx.fillRect(stubX, 10 * s, stubW, h - 20 * s);

    // Crisp white inner stub border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(stubX + 7 * s, 17 * s, stubW - 14 * s, h - 34 * s);

    // Stub vertical rotated label & serial number
    ctx.save();
    ctx.translate(stubX + stubW * 0.36, h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.font = `700 ${11 * s}px "Manrope", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ADMIT ONE', 0, 0);
    ctx.restore();

    ctx.save();
    ctx.translate(stubX + stubW * 0.66, h / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${21 * s}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(data.ticketNumber, 0, 0);
    ctx.restore();

    // 3. Outer crisp slate border & inner champagne brass rule
    ctx.strokeStyle = isHeroWinner ? '#0F172A' : '#334155';
    ctx.lineWidth = (isHeroWinner ? 3.5 : 2.5) * s;
    ctx.strokeRect(10 * s, 10 * s, w - 20 * s, h - 20 * s);

    ctx.strokeStyle = isHeroWinner ? '#D4A942' : '#CBD5E1';
    ctx.lineWidth = 1.5 * s;
    ctx.strokeRect(stubRight + 8 * s, 17 * s, w - stubRight - 25 * s, h - 34 * s);

    // 4. Perforated tear line with die-cut semicircular notches
    const perfX = stubRight + 2 * s;
    ctx.save();
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2 * s;
    ctx.setLineDash([5 * s, 5 * s]);
    ctx.beginPath();
    ctx.moveTo(perfX, 22 * s);
    ctx.lineTo(perfX, h - 22 * s);
    ctx.stroke();
    ctx.restore();

    // Top & bottom die-cut notches on seam
    for (const ny of [10 * s, h - 10 * s]) {
      ctx.beginPath();
      ctx.arc(perfX, ny, 9 * s, 0, Math.PI * 2);
      ctx.fillStyle = '#E2E8F0';
      ctx.fill();
      ctx.lineWidth = 2 * s;
      ctx.strokeStyle = isHeroWinner ? '#0F172A' : '#334155';
      ctx.stroke();
    }

    // 5. Main Ticket Typography Layout
    const bodyX = stubRight + 26 * s;
    const bodyRight = w - 28 * s;
    const maxTextW = bodyRight - bodyX;

    // Top header row: Kicker on left + Rectangular Group Stamp on right
    const groupText = data.groupName.toUpperCase();
    ctx.font = `800 ${12 * s}px "Manrope", system-ui, sans-serif`;
    const stampPadX = 11 * s;
    const stampTextW = Math.min(ctx.measureText(groupText).width, 130 * s);
    const stampW = stampTextW + stampPadX * 2;
    const stampH = 26 * s;
    const stampX = bodyRight - stampW;
    const stampY = 26 * s;

    drawRoundedRect(ctx, stampX, stampY, stampW, stampH, 4 * s);
    ctx.fillStyle = '#F1F5F9';
    ctx.fill();
    ctx.lineWidth = 1.5 * s;
    ctx.strokeStyle = '#0F172A';
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const stampFontSize = fitFontSize(
      ctx,
      groupText,
      800,
      '"Manrope", system-ui, sans-serif',
      11.5 * s,
      8 * s,
      stampW - 10 * s,
    );
    ctx.font = `800 ${stampFontSize}px "Manrope", system-ui, sans-serif`;
    ctx.fillText(groupText, stampX + stampW / 2, stampY + stampH / 2 + 0.5 * s);

    // Kicker text
    ctx.fillStyle = accent;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const kickerText = isHeroWinner ? 'OFFICIAL WINNER' : 'RAFFLE ENTRY';
    ctx.font = `800 ${13.5 * s}px "Manrope", system-ui, sans-serif`;
    ctx.fillText(kickerText, bodyX, stampY + stampH / 2);

    // Hairline divider below top header
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(bodyX, 62 * s);
    ctx.lineTo(bodyRight, 62 * s);
    ctx.stroke();

    // 6. Center Focal Zone: Large High-Contrast Participant Name
    const nameFamily = '"Manrope", system-ui, sans-serif';
    const nameFit = wrapIntoTwoLines(
      ctx,
      data.name,
      800,
      nameFamily,
      (isHeroWinner ? 50 : 44) * s,
      20 * s,
      maxTextW,
    );

    ctx.fillStyle = '#090D16';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = `800 ${nameFit.fontSize}px ${nameFamily}`;

    const zoneTop = 66 * s;
    const zoneBottom = 178 * s;
    const zoneMidY = (zoneTop + zoneBottom) / 2;

    if (nameFit.lines.length === 1) {
      ctx.fillText(nameFit.lines[0], bodyX, zoneMidY);
    } else {
      const lineGap = nameFit.fontSize * 1.12;
      ctx.fillText(nameFit.lines[0], bodyX, zoneMidY - lineGap * 0.48);
      ctx.fillText(nameFit.lines[1], bodyX, zoneMidY + lineGap * 0.52);
    }

    // 7. Bottom Footer Row: Prize / Detail on left + Dark Serial Pill on right
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5 * s;
    ctx.beginPath();
    ctx.moveTo(bodyX, 182 * s);
    ctx.lineTo(bodyRight, 182 * s);
    ctx.stroke();

    // Right-anchored crisp dark ticket serial box
    const serialLabel = data.ticketNumber;
    ctx.font = `700 ${14 * s}px "JetBrains Mono", ui-monospace, monospace`;
    const serialW = Math.max(76 * s, ctx.measureText(serialLabel).width + 20 * s);
    const serialH = 28 * s;
    const serialX = bodyRight - serialW;
    const serialY = 196 * s;

    drawRoundedRect(ctx, serialX, serialY, serialW, serialH, 4 * s);
    ctx.fillStyle = '#0F172A';
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(serialLabel, serialX + serialW / 2, serialY + serialH / 2 + 0.5 * s);

    // Left-aligned prize / detail text
    const footerMaxW = serialX - bodyX - 14 * s;
    const primarySub = isHeroWinner
      ? data.prize || data.detail || 'Grand Prize Winner'
      : data.detail || 'Verified Raffle Entry';

    ctx.fillStyle = '#1E293B';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const subSize = fitFontSize(
      ctx,
      primarySub,
      700,
      '"Manrope", system-ui, sans-serif',
      15.5 * s,
      11 * s,
      footerMaxW,
    );
    ctx.font = `700 ${subSize}px "Manrope", system-ui, sans-serif`;

    if (isHeroWinner && data.detail && data.prize) {
      ctx.fillText(primarySub, bodyX, 193 * s);
      ctx.fillStyle = '#475569';
      const detailSize = fitFontSize(
        ctx,
        data.detail,
        600,
        '"Manrope", system-ui, sans-serif',
        12 * s,
        9.5 * s,
        footerMaxW,
      );
      ctx.font = `600 ${detailSize}px "Manrope", system-ui, sans-serif`;
      ctx.fillText(data.detail, bodyX, 214 * s);
    } else {
      ctx.textBaseline = 'middle';
      ctx.fillText(primarySub, bodyX, serialY + serialH / 2);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = Math.min(16, maxAnisotropy || 1);
  texture.needsUpdate = true;
  return texture;
}

export function createRadialShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 124);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0.34)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.14)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createHeroGlowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const grad = ctx.createRadialGradient(256, 256, 28, 256, 256, 250);
    grad.addColorStop(0, 'rgba(245, 158, 11, 0.58)');
    grad.addColorStop(0.45, 'rgba(225, 29, 72, 0.2)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
