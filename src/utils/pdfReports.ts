import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { buildQRPayload, Guest, TableElement, TableShape, formatMoney } from '../types';
import { Language, translate, translateCheckinResult, translateGuestType, translateRsvpStatus } from '../i18n/translations';

export function exportSimpleTablePdf(
  title: string,
  subtitle: string,
  headers: string[],
  rows: string[][],
  filename: string,
) {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  let y = 18;

  pdf.setFillColor(22, 20, 18);
  pdf.rect(0, 0, W, 28, 'F');
  pdf.setTextColor(232, 212, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(title, 14, 13);
  pdf.setTextColor(215, 210, 200);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.text(subtitle, 14, 21);

  y = 36;
  const colW = (W - 28) / Math.max(1, headers.length);

  const drawHeader = () => {
    pdf.setFillColor(245, 240, 232);
    pdf.rect(14, y - 5, W - 28, 8, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(26, 24, 22);
    headers.forEach((h, idx) => {
      pdf.text(h.slice(0, 24), 16 + idx * colW, y);
    });
    y += 7;
  };

  drawHeader();

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.setTextColor(55, 50, 46);

  const maxChars = headers.length <= 3 ? 38 : 28;
  for (const row of rows) {
    if (y > 278) {
      pdf.addPage();
      y = 20;
      drawHeader();
    }
    row.forEach((cell, idx) => {
      const text = String(cell || '—').slice(0, maxChars);
      pdf.text(text, 16 + idx * colW, y);
    });
    pdf.setDrawColor(235, 230, 222);
    pdf.line(14, y + 2, W - 14, y + 2);
    y += 7;
  }

  pdf.save(filename);
}

export async function exportBulkQRCodesPdf(coupleNames: string, guests: Guest[], lang: Language = 'fr') {
  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const cols = 3;
  const cardW = 58;
  const cardH = 74;
  const startX = 14;
  const gapX = 4;
  const gapY = 6;

  let pageIndex = 0;
  for (let i = 0; i < guests.length; i++) {
    const slot = i % 9;
    if (slot === 0) {
      if (pageIndex > 0) pdf.addPage();
      pageIndex++;
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(26, 24, 22);
      pdf.text(translate(lang, 'pdf.qrTitle', { couple: coupleNames }), 14, 14);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(120, 110, 100);
      pdf.text(translate(lang, 'pdf.qrSubtitle', { count: guests.length, page: pageIndex }), W - 14, 14, {
        align: 'right',
      });
    }

    const g = guests[i];
    const col = slot % cols;
    const row = Math.floor(slot / cols);
    const x = startX + col * (cardW + gapX);
    const y = 20 + row * (cardH + gapY);

    pdf.setFillColor(253, 250, 244);
    pdf.setDrawColor(201, 162, 39);
    pdf.setLineWidth(0.4);
    pdf.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'FD');

    const payload = buildQRPayload(g);
    const qrUrl = await QRCode.toDataURL(payload, { width: 220, margin: 1 });
    pdf.addImage(qrUrl, 'PNG', x + 9, y + 5, 40, 40);

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(26, 24, 22);
    pdf.text(g.name.slice(0, 24), x + cardW / 2, y + 52, { align: 'center' });

    pdf.setFont('courier', 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(156, 121, 20);
    pdf.text(g.code, x + cardW / 2, y + 58, { align: 'center' });

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.5);
    pdf.setTextColor(90, 85, 80);
    pdf.text(`${translateGuestType(g.type, lang)} · Table : ${g.table || '—'}`, x + cardW / 2, y + 64, {
      align: 'center',
    });
    pdf.text(`RSVP : ${translateRsvpStatus(g.rsvp, lang)}`, x + cardW / 2, y + 69, { align: 'center' });
  }

  pdf.save(`QR-Invites-${coupleNames.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`);
}

// ---------- Visual Architectural Floor Plan PDF Renderer ----------

const NO_SEAT_SHAPES: TableShape[] = ['dance', 'stage', 'bar', 'buffet', 'photobooth', 'lounge', 'plant'];

function seatSlotsForGuests(occupants: Guest[]): Guest[] {
  const slots: Guest[] = [];
  for (const g of occupants) {
    const isCouple = g.type === 'Couple' || g.type === 'Mariés' || g.type === 'Maries';
    slots.push(g);
    if (isCouple) slots.push(g);
  }
  return slots;
}

function getCoupleMonogram(coupleNames: string): string {
  const parts = (coupleNames || 'Jennifer & Arnold')
    .split(/&|et|\+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0].charAt(0).toUpperCase()} & ${parts[1].charAt(0).toUpperCase()}`;
  }
  return 'J & A';
}

function computeChairPositionsForPdf(
  shape: TableShape,
  cap: number,
  tableW: number,
  tableH: number,
  margin: number,
) {
  if (cap <= 0) return [];
  const cx = margin + tableW / 2;
  const cy = margin + tableH / 2;
  const offset = 15;

  if (shape === 'couple') {
    const positions: Array<{ x: number; y: number; deg: number }> = [];
    for (let i = 0; i < cap; i++) {
      const frac = cap === 1 ? 0.5 : 0.34 + (i / (cap - 1)) * 0.32;
      positions.push({ x: margin + tableW * frac, y: margin - offset, deg: 0 });
    }
    return positions;
  }

  if (shape === 'rect' || shape === 'imperial') {
    const positions: Array<{ x: number; y: number; deg: number }> = [];
    const hasEnds = shape === 'imperial' && cap >= 4;
    const sideTotal = hasEnds ? cap - 2 : cap;
    const topCount = Math.ceil(sideTotal / 2);
    const bottomCount = sideTotal - topCount;
    for (let i = 0; i < topCount; i++) {
      const x = margin + ((i + 0.5) / Math.max(1, topCount)) * tableW;
      positions.push({ x, y: margin - offset, deg: 0 });
    }
    for (let i = 0; i < bottomCount; i++) {
      const x = margin + ((i + 0.5) / Math.max(1, bottomCount)) * tableW;
      positions.push({ x, y: margin + tableH + offset, deg: 180 });
    }
    if (hasEnds) {
      positions.push({ x: margin - offset, y: cy, deg: -90 });
      positions.push({ x: margin + tableW + offset, y: cy, deg: 90 });
    }
    return positions;
  }

  const rx = tableW / 2 + offset;
  const ry = tableH / 2 + offset;
  const positions: Array<{ x: number; y: number; deg: number }> = [];
  for (let i = 0; i < cap; i++) {
    const angle = (i / cap) * Math.PI * 2 - Math.PI / 2;
    positions.push({
      x: cx + Math.cos(angle) * rx,
      y: cy + Math.sin(angle) * ry,
      deg: (angle * 180) / Math.PI + 90,
    });
  }
  return positions;
}

function getClothColorsForPdf(color?: string) {
  if (color === '#0d7377') {
    return { bg: '#0d7377', border: '#095356', inner: 'rgba(255,255,255,0.28)', text: '#ffffff', subText: 'rgba(255,255,255,0.85)', badgeBg: 'rgba(9,83,86,0.82)' };
  }
  if (color === '#e3be68') {
    return { bg: '#ebd08b', border: '#b89030', inner: 'rgba(255,255,255,0.45)', text: '#382a0a', subText: '#6b5314', badgeBg: 'rgba(255,253,248,0.88)' };
  }
  if (color === '#ffffff') {
    return { bg: '#ffffff', border: '#d6cfc2', inner: 'rgba(180,165,140,0.22)', text: '#2d2722', subText: '#6c6358', badgeBg: 'rgba(255,253,248,0.92)' };
  }
  return { bg: '#faf6ee', border: '#d2c5ae', inner: 'rgba(186,166,132,0.25)', text: '#2d2722', subText: '#6c6358', badgeBg: 'rgba(255,253,248,0.9)' };
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawFloralCenterpiece(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const r = size * 0.36;
  ctx.save();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = '#6d8b5a';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  const petals = [
    { dx: -r * 0.45, dy: -r * 0.35, color: '#547244' },
    { dx: r * 0.45, dy: -r * 0.35, color: '#547244' },
    { dx: -r * 0.35, dy: r * 0.4, color: '#4b683b' },
    { dx: r * 0.35, dy: r * 0.4, color: '#4b683b' },
  ];
  petals.forEach((p) => {
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(cx + p.dx, cy + p.dy, r * 0.34, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#fffdf8';
  ctx.beginPath();
  ctx.arc(cx, cy - r * 0.32, r * 0.28, 0, Math.PI * 2);
  ctx.arc(cx - r * 0.28, cy + r * 0.16, r * 0.27, 0, Math.PI * 2);
  ctx.arc(cx + r * 0.28, cy + r * 0.16, r * 0.27, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d4af37';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.12, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function renderFloorPlanCanvas(coupleNames: string, tables: TableElement[], guests: Guest[]): string {
  const ROOM_W = 1080;
  const ROOM_H = 840;
  const SCALE = 2;
  const canvas = document.createElement('canvas');
  canvas.width = ROOM_W * SCALE;
  canvas.height = ROOM_H * SCALE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.scale(SCALE, SCALE);

  // Hardwood floor background
  ctx.fillStyle = '#e4cfb1';
  ctx.fillRect(0, 0, ROOM_W, ROOM_H);

  // Wood plank vertical & horizontal grain
  ctx.strokeStyle = 'rgba(154, 118, 76, 0.14)';
  ctx.lineWidth = 1;
  for (let x = 44; x < ROOM_W; x += 44) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, ROOM_H);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  for (let y = 120; y < ROOM_H; y += 120) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(ROOM_W, y);
    ctx.stroke();
  }

  // Subtle room inset vignette
  const grad = ctx.createRadialGradient(ROOM_W / 2, ROOM_H / 2, 220, ROOM_W / 2, ROOM_H / 2, 660);
  grad.addColorStop(0, 'rgba(72,50,28,0)');
  grad.addColorStop(1, 'rgba(72,50,28,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, ROOM_W, ROOM_H);

  // Architectural outer wall border (10px)
  ctx.strokeStyle = '#4c4036';
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, ROOM_W - 10, ROOM_H - 10);

  // Top wall windows
  ctx.fillStyle = '#f5efe6';
  ctx.strokeStyle = '#78716c';
  ctx.lineWidth = 1;
  ctx.fillRect(210, 0, 96, 8);
  ctx.strokeRect(210, 0, 96, 8);
  ctx.fillRect(ROOM_W - 210 - 96, 0, 96, 8);
  ctx.strokeRect(ROOM_W - 210 - 96, 0, 96, 8);

  // Back double door swing arcs (top center)
  ctx.save();
  ctx.translate(ROOM_W / 2 - 55, 0);
  ctx.strokeStyle = '#78634d';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([3, 2]);
  ctx.beginPath();
  ctx.arc(15, 2, 40, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(95, 2, 40, Math.PI / 2, Math.PI);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(55, 2);
  ctx.lineTo(55, 42);
  ctx.stroke();
  ctx.restore();

  // Left wall double entrance door swing
  ctx.save();
  ctx.translate(0, 210);
  ctx.strokeStyle = '#78634d';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(2, 10, 40, 0, Math.PI / 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(2, 96, 40, -Math.PI / 2, 0);
  ctx.stroke();
  ctx.restore();

  // Right tall window & bottom double doors
  ctx.fillStyle = '#f5efe6';
  ctx.strokeStyle = '#78716c';
  ctx.fillRect(ROOM_W - 8, ROOM_H - 120 - 112, 8, 112);
  ctx.strokeRect(ROOM_W - 8, ROOM_H - 120 - 112, 8, 112);
  ctx.fillRect(ROOM_W / 2 - 72, ROOM_H - 8, 144, 8);
  ctx.strokeRect(ROOM_W / 2 - 72, ROOM_H - 8, 144, 8);

  // Warm perimeter sconces
  const sconces = [
    [165, 14], [325, 14], [ROOM_W - 325, 14], [ROOM_W - 165, 14],
    [260, ROOM_H - 14], [460, ROOM_H - 14], [ROOM_W - 390, ROOM_H - 14],
    [14, 135], [14, 380], [14, 530],
    [ROOM_W - 14, 135], [ROOM_W - 14, 360], [ROOM_W - 14, 530],
  ];
  sconces.forEach(([sx, sy]) => {
    const glow = ctx.createRadialGradient(sx, sy, 2, sx, sy, 16);
    glow.addColorStop(0, 'rgba(255,248,220,0.95)');
    glow.addColorStop(0.4, 'rgba(255,220,130,0.55)');
    glow.addColorStop(1, 'rgba(255,220,130,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(sx, sy, 16, 0, Math.PI * 2);
    ctx.fill();
  });

  // Sort z-order identically to Seating.tsx
  const rank = (shape: TableShape) => (shape === 'stage' ? 0 : shape === 'dance' ? 1 : 2);
  const sortedTables = [...tables].sort((a, b) => rank(a.shape) - rank(b.shape));
  const monogram = getCoupleMonogram(coupleNames);

  for (const t of sortedTables) {
    const isNoSeat = NO_SEAT_SHAPES.includes(t.shape);
    const margin = isNoSeat ? 22 : 40;
    const tableW = t.w || 110;
    const tableH = t.h || 110;
    const boxW = tableW + margin * 2;
    const boxH = tableH + margin * 2;
    const rotRad = ((t.rotation || 0) * Math.PI) / 180;

    ctx.save();
    ctx.translate(t.x + boxW / 2, t.y + boxH / 2);
    ctx.rotate(rotRad);
    ctx.translate(-boxW / 2, -boxH / 2);

    if (t.shape === 'stage') {
      ctx.save();
      ctx.translate(margin, margin);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(tableW, 0);
      ctx.lineTo(tableW, tableH * 0.78);
      ctx.lineTo(tableW * 0.92, tableH);
      ctx.lineTo(tableW * 0.08, tableH);
      ctx.lineTo(0, tableH * 0.78);
      ctx.closePath();
      ctx.fillStyle = '#b89872';
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.strokeStyle = '#a5845f';
      ctx.lineWidth = 1;
      for (let py = 17; py < tableH; py += 18) {
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(tableW, py);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = '#7b5d3f';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Floral garlands
      ctx.fillStyle = '#4e6f3d';
      drawRoundedRect(ctx, 16, 6, 64, 14, 7);
      ctx.fill();
      drawRoundedRect(ctx, tableW - 80, 6, 64, 14, 7);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(72, 13, 5, 0, Math.PI * 2);
      ctx.arc(tableW - 72, 13, 5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(59,41,23,0.8)';
      ctx.font = 'bold 10px Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.name.toUpperCase(), tableW / 2, tableH - 10);
      ctx.restore();
    } else if (t.shape === 'dance') {
      ctx.save();
      ctx.translate(margin, margin);
      const dGrad = ctx.createRadialGradient(tableW / 2, tableH / 2, 10, tableW / 2, tableH / 2, Math.max(tableW, tableH) * 0.7);
      dGrad.addColorStop(0, '#fdf9ef');
      dGrad.addColorStop(0.7, '#f5ebd4');
      dGrad.addColorStop(1, '#eadbb9');
      ctx.fillStyle = dGrad;
      drawRoundedRect(ctx, 0, 0, tableW, tableH, 6);
      ctx.fill();
      ctx.strokeStyle = '#d6b56d';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.strokeStyle = 'rgba(227,195,115,0.7)';
      ctx.lineWidth = 1;
      drawRoundedRect(ctx, 6, 6, tableW - 12, tableH - 12, 3);
      ctx.stroke();

      // Fairy lights
      ctx.fillStyle = '#fffbe6';
      for (let i = 0; i < 14; i++) {
        const lx = 14 + (i / 13) * (tableW - 28);
        ctx.beginPath();
        ctx.arc(lx, 6, 3, 0, Math.PI * 2);
        ctx.arc(lx, tableH - 6, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 10; i++) {
        const ly = 18 + (i / 9) * (tableH - 36);
        ctx.beginPath();
        ctx.arc(6, ly, 3, 0, Math.PI * 2);
        ctx.arc(tableW - 6, ly, 3, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.fillStyle = '#9c7914';
      ctx.font = 'italic bold 40px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(monogram, tableW / 2, tableH / 2 - 4);
      ctx.font = 'bold 10px Helvetica, sans-serif';
      ctx.fillStyle = '#785e10';
      ctx.fillText(t.name.toUpperCase(), tableW / 2, tableH / 2 + 26);
      ctx.restore();
    } else if (t.shape === 'bar') {
      ctx.save();
      ctx.translate(margin, margin);
      const barH = tableH * 0.58;
      ctx.fillStyle = '#7c5d41';
      ctx.strokeStyle = '#593f28';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 0, 0, tableW, barH, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#f7f4ee';
      drawRoundedRect(ctx, 8, 5, tableW - 16, barH - 10, 3);
      ctx.fill();

      ctx.fillStyle = '#2d2722';
      ctx.font = 'bold 10px Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.name.toUpperCase(), tableW / 2, barH / 2);

      // 4 Bar stools
      for (let s = 0; s < 4; s++) {
        const sx = ((s + 0.5) / 4) * (tableW - 24) + 12;
        ctx.fillStyle = '#efe6d5';
        ctx.strokeStyle = '#7c5d41';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, barH + 14, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else if (t.shape === 'buffet') {
      ctx.save();
      ctx.translate(margin, margin);
      ctx.fillStyle = '#faf6ee';
      ctx.strokeStyle = '#cabaa0';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 0, 0, tableW, tableH, 6);
      ctx.fill();
      ctx.stroke();
      for (let i = 0; i < 3; i++) {
        const dx = ((i + 0.5) / 3) * (tableW - 20) + 10;
        ctx.fillStyle = '#e7e5e4';
        ctx.strokeStyle = '#a8a29e';
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, dx - 20, tableH / 2 - 14, 40, 28, 3);
        ctx.fill();
        ctx.stroke();
      }
      ctx.fillStyle = '#2d2722';
      ctx.font = 'bold 10px Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.name, tableW / 2, tableH + 13);
      ctx.restore();
    } else if (t.shape === 'photobooth') {
      ctx.save();
      ctx.translate(margin, margin);
      ctx.fillStyle = 'rgba(248,241,228,0.92)';
      ctx.strokeStyle = '#8f6d47';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 0, 0, tableW, tableH, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#6d4f32';
      drawRoundedRect(ctx, 10, 12, tableW - 20, 9, 4);
      ctx.fill();
      ctx.fillStyle = '#292524';
      ctx.strokeStyle = '#c9a227';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(tableW / 2, tableH / 2 + 2, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e8d48b';
      ctx.beginPath();
      ctx.arc(tableW / 2, tableH / 2 + 2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d2722';
      ctx.font = 'bold 10px Helvetica, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(t.name, tableW / 2, tableH - 10);
      ctx.restore();
    } else if (t.shape === 'lounge') {
      ctx.save();
      ctx.translate(margin, margin);
      ctx.fillStyle = 'rgba(241,231,214,0.78)';
      ctx.strokeStyle = '#cbb99b';
      ctx.lineWidth = 1.5;
      drawRoundedRect(ctx, 0, 0, tableW, tableH, 10);
      ctx.fill();
      ctx.stroke();

      // Sofa
      ctx.fillStyle = '#f9f4eb';
      ctx.strokeStyle = '#bfa98a';
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 8, tableH * 0.45, tableW * 0.62, tableH * 0.46, 8);
      ctx.fill();
      ctx.stroke();

      // Coffee table
      ctx.fillStyle = '#c9b18f';
      ctx.strokeStyle = '#8c704c';
      ctx.beginPath();
      ctx.arc(tableW - 46, 30, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Armchair
      ctx.fillStyle = '#f9f4eb';
      ctx.strokeStyle = '#bfa98a';
      drawRoundedRect(ctx, tableW - 48, tableH - 48, 40, 40, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#57534e';
      ctx.font = 'bold 9px Helvetica, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(t.name.toUpperCase(), 10, 16);
      ctx.restore();
    } else if (t.shape === 'plant') {
      ctx.save();
      ctx.translate(margin + tableW / 2, margin + tableH / 2);
      ctx.fillStyle = 'rgba(58,95,45,0.22)';
      ctx.beginPath();
      ctx.arc(0, 0, tableW * 0.42, 0, Math.PI * 2);
      ctx.fill();
      for (let idx = 0; idx < 8; idx++) {
        ctx.save();
        ctx.rotate((idx * Math.PI) / 4);
        ctx.fillStyle = idx % 2 === 0 ? '#4e7b3f' : '#3d6831';
        ctx.beginPath();
        ctx.ellipse(0, -tableH * 0.25, tableW * 0.11, tableH * 0.22, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = '#2d4c23';
      ctx.beginPath();
      ctx.arc(0, 0, tableW * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else {
      // SEATING TABLES (round, oval, rect, imperial, couple)
      const cap = t.capacity || 0;
      const occ = guests.filter((g) => g.table === t.name);
      const slots = seatSlotsForGuests(occ);
      const chairs = computeChairPositionsForPdf(t.shape, cap, tableW, tableH, margin);
      const cloth = getClothColorsForPdf(t.color);

      // Chairs
      chairs.forEach((ch, idx) => {
        const guest = slots[idx];
        const isCoupleGuest =
          guest && (guest.type === 'Couple' || guest.type === 'Mariés' || guest.type === 'Maries');
        const seatBg = guest ? (isCoupleGuest ? '#b91c1c' : '#15803d') : '#f7f1e6';
        const seatBorder = guest ? (isCoupleGuest ? '#7f1d1d' : '#14532d') : '#c4b397';

        ctx.save();
        ctx.translate(ch.x, ch.y);
        ctx.rotate((ch.deg * Math.PI) / 180);
        ctx.fillStyle = seatBg;
        ctx.strokeStyle = seatBorder;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, Math.PI, 0);
        ctx.lineTo(9.5, 7.5);
        ctx.quadraticCurveTo(9.5, 9.5, 6.5, 9.5);
        ctx.lineTo(-6.5, 9.5);
        ctx.quadraticCurveTo(-9.5, 9.5, -9.5, 7.5);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Backrest bar
        ctx.fillStyle = seatBorder;
        drawRoundedRect(ctx, -6, -11, 12, 3, 1.5);
        ctx.fill();

        if (guest) {
          ctx.rotate((-ch.deg * Math.PI) / 180);
          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 8px Helvetica, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(guest.name.charAt(0).toUpperCase(), 0, 0.5);
        }
        ctx.restore();
      });

      // Tablecloth
      ctx.save();
      ctx.translate(margin, margin);
      ctx.shadowColor = 'rgba(60,42,20,0.22)';
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;

      ctx.fillStyle = cloth.bg;
      ctx.strokeStyle = cloth.border;
      ctx.lineWidth = 2;
      if (t.shape === 'round') {
        ctx.beginPath();
        ctx.arc(tableW / 2, tableH / 2, Math.min(tableW, tableH) / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.stroke();
        ctx.strokeStyle = cloth.inner;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(tableW / 2, tableH / 2, Math.min(tableW, tableH) / 2 - 5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (t.shape === 'oval') {
        ctx.beginPath();
        ctx.ellipse(tableW / 2, tableH / 2, tableW / 2, tableH / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.stroke();
        ctx.strokeStyle = cloth.inner;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(tableW / 2, tableH / 2, tableW / 2 - 5, tableH / 2 - 5, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const rad = t.shape === 'couple' ? 6 : 8;
        drawRoundedRect(ctx, 0, 0, tableW, tableH, rad);
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.stroke();
        ctx.strokeStyle = cloth.inner;
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, 5, 5, tableW - 10, tableH - 10, Math.max(2, rad - 3));
        ctx.stroke();
      }

      // Floral Centerpieces
      if (t.shape === 'round') {
        drawFloralCenterpiece(ctx, tableW / 2, tableH / 2, 38);
      } else if (t.shape === 'oval') {
        drawFloralCenterpiece(ctx, tableW / 2 - 20, tableH / 2, 30);
        drawFloralCenterpiece(ctx, tableW / 2 + 20, tableH / 2, 30);
      } else if (t.shape === 'rect' || t.shape === 'imperial') {
        drawFloralCenterpiece(ctx, tableW / 2 - 28, tableH / 2, 26);
        drawFloralCenterpiece(ctx, tableW / 2, tableH / 2, 28);
        if (t.shape === 'imperial') {
          drawFloralCenterpiece(ctx, tableW / 2 + 28, tableH / 2, 26);
        }
      } else if (t.shape === 'couple') {
        ctx.fillStyle = 'rgba(91,123,72,0.85)';
        drawRoundedRect(ctx, 16, tableH - 15, tableW - 32, 10, 5);
        ctx.fill();
      }

      // Label Badge
      ctx.font = 'bold 10.5px Helvetica, sans-serif';
      const nameW = Math.min(tableW * 0.86, Math.max(46, ctx.measureText(t.name).width + 14));
      const badgeH = 26;
      ctx.fillStyle = cloth.badgeBg;
      drawRoundedRect(ctx, tableW / 2 - nameW / 2, tableH / 2 - badgeH / 2, nameW, badgeH, 5);
      ctx.fill();

      ctx.fillStyle = cloth.text;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t.name.slice(0, 16), tableW / 2, tableH / 2 - 4);

      ctx.fillStyle = cloth.subText;
      ctx.font = 'bold 9px Courier, monospace';
      ctx.fillText(`${slots.length}/${cap}`, tableW / 2, tableH / 2 + 7);

      ctx.restore();
    }

    ctx.restore();
  }

  return canvas.toDataURL('image/png');
}

export function exportSeatingPdf(coupleNames: string, tables: TableElement[], guests: Guest[], lang: Language = 'fr') {
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4', compress: true });
  const W = 297;
  const H = 210;

  const seatingTables = tables.filter((t) => !NO_SEAT_SHAPES.includes(t.shape));
  const totalSeats = seatingTables.reduce((sum, t) => sum + (t.capacity || 0), 0);
  const placedCount = guests.filter((g) => Boolean(g.table)).length;

  // Header Bar
  pdf.setFillColor(22, 20, 18);
  pdf.rect(0, 0, W, 20, 'F');
  pdf.setTextColor(232, 212, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(13);
  pdf.text(translate(lang, 'pdf.seatingTitle', { couple: coupleNames }), 12, 10);
  pdf.setTextColor(215, 210, 200);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  pdf.text(
    translate(lang, 'pdf.seatingStats', {
      tables: seatingTables.length,
      placed: placedCount,
      seats: totalSeats,
      elements: tables.length,
    }),
    W - 12,
    10,
    { align: 'right' },
  );
  pdf.text(translate(lang, 'pdf.seatingSubtitle'), 12, 16);

  // Render & embed architectural floor plan diagram
  const floorPlanImg = renderFloorPlanCanvas(coupleNames, tables, guests);
  if (floorPlanImg) {
    const availW = W - 24;
    const availH = H - 38;
    const ratio = Math.min(availW / 1080, availH / 840);
    const drawW = 1080 * ratio;
    const drawH = 840 * ratio;
    const drawX = (W - drawW) / 2;
    const drawY = 23 + (availH - drawH) / 2;
    pdf.addImage(floorPlanImg, 'PNG', drawX, drawY, drawW, drawH);
  }

  // Bottom Legend Bar on Page 1
  const legY = H - 9;
  pdf.setFillColor(248, 244, 236);
  pdf.rect(12, legY - 4.5, W - 24, 8, 'F');
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8);
  pdf.setTextColor(55, 50, 46);

  const legendItems: Array<{ label: string; color: [number, number, number]; x: number }> = [
    { label: translate(lang, 'pdf.legendCouple'), color: [185, 28, 28], x: 18 },
    { label: translate(lang, 'pdf.legendSingle'), color: [21, 128, 61], x: 82 },
    { label: translate(lang, 'pdf.legendFree'), color: [224, 210, 186], x: 136 },
  ];
  legendItems.forEach((item) => {
    pdf.setFillColor(...item.color);
    pdf.circle(item.x, legY - 0.6, 1.8, 'F');
    pdf.text(item.label, item.x + 4, legY);
  });
  pdf.setFont('helvetica', 'normal');
  pdf.setTextColor(100, 92, 84);
  pdf.text(translate(lang, 'pdf.legendInitial'), W - 16, legY, { align: 'right' });

  // Page 2: Guest assignment directory per table
  if (seatingTables.length > 0) {
    pdf.addPage('a4', 'portrait');
    const PW = 210;
    let y = 18;
    pdf.setFillColor(22, 20, 18);
    pdf.rect(0, 0, PW, 24, 'F');
    pdf.setTextColor(232, 212, 139);
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(13);
    pdf.text(translate(lang, 'pdf.repartitionTitle', { couple: coupleNames }), 14, 12);
    pdf.setTextColor(215, 210, 200);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.text(translate(lang, 'pdf.repartitionStats', { tables: seatingTables.length, placed: placedCount }), 14, 19);

    y = 32;
    const drawTableHeader = () => {
      pdf.setFillColor(245, 240, 232);
      pdf.rect(14, y - 5, PW - 28, 8, 'F');
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(8.5);
      pdf.setTextColor(26, 24, 22);
      pdf.text(translate(lang, 'pdf.colTable'), 16, y);
      pdf.text(translate(lang, 'pdf.colSeats'), 64, y);
      pdf.text(translate(lang, 'pdf.colGuest'), 96, y);
      pdf.text(translate(lang, 'pdf.colType'), 165, y);
      y += 7;
    };
    drawTableHeader();

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.5);
    pdf.setTextColor(55, 50, 46);

    seatingTables.forEach((t) => {
      const occ = guests.filter((g) => g.table === t.name);
      const slots = seatSlotsForGuests(occ);
      const rows = occ.length
        ? occ.map((g, idx) => [
            idx === 0 ? t.name : '',
            idx === 0 ? `${slots.length}/${t.capacity}` : '',
            g.name,
            translateGuestType(g.type, lang),
          ])
        : [[t.name, `0/${t.capacity}`, translate(lang, 'pdf.noGuestAssigned'), '—']];

      rows.forEach((r) => {
        if (y > 278) {
          pdf.addPage('a4', 'portrait');
          y = 20;
          drawTableHeader();
        }
        pdf.text(r[0].slice(0, 22), 16, y);
        pdf.text(r[1].slice(0, 12), 64, y);
        pdf.text(r[2].slice(0, 34), 96, y);
        pdf.text(r[3].slice(0, 14), 165, y);
        pdf.setDrawColor(235, 230, 222);
        pdf.line(14, y + 2, PW - 14, y + 2);
        y += 7;
      });
    });
  }

  pdf.save(lang === 'en' ? 'Floor-Plan.pdf' : 'Plan-de-salle.pdf');
}

export function exportBudgetPdf(
  coupleNames: string,
  planned: number,
  totalSpent: number,
  expenses: Array<{ name: string; category: string; amount: number }>,
  lang: Language = 'fr',
) {
  const rows = expenses.map((e) => [e.name, e.category, formatMoney(e.amount, lang)]);
  exportSimpleTablePdf(
    translate(lang, 'pdf.budgetTitle', { couple: coupleNames }),
    translate(lang, 'pdf.budgetStats', {
      planned: formatMoney(planned, lang),
      spent: formatMoney(totalSpent, lang),
      rem: formatMoney(planned - totalSpent, lang),
    }),
    [translate(lang, 'pdf.budgetColItem'), translate(lang, 'pdf.budgetColCat'), translate(lang, 'pdf.budgetColAmount')],
    rows,
    lang === 'en' ? 'Wedding-Budget.pdf' : 'Budget-Mariage.pdf',
  );
}

export interface EntrancePdfEntry {
  time: string;
  code: string;
  guest: string;
  table?: string;
  result: string;
  reason?: string;
}

export function exportEntranceControlPdf(params: {
  coupleNames: string;
  eventDate?: string;
  venue?: string;
  validatedEntries: EntrancePdfEntry[];
  refusedEntries: EntrancePdfEntry[];
  lang?: Language;
}) {
  const {
    coupleNames,
    eventDate = '',
    venue = '',
    validatedEntries,
    refusedEntries,
    lang = 'fr',
  } = params;

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = 210;
  const nowStr = new Date().toLocaleString(lang === 'en' ? 'en-US' : 'fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Top Header Banner
  pdf.setFillColor(22, 20, 18);
  pdf.rect(0, 0, W, 30, 'F');
  pdf.setTextColor(232, 212, 139);
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.text(translate(lang, 'pdf.entTitle', { couple: coupleNames || 'Jennifer & Arnold' }), 14, 13);

  pdf.setTextColor(215, 210, 200);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.5);
  const subParts = [
    eventDate,
    venue,
    translate(lang, 'pdf.entGeneratedAt', { date: nowStr }),
  ].filter(Boolean);
  pdf.text(subParts.join(' · ').slice(0, 96), 14, 21.5);

  const dupCount = refusedEntries.filter((e) => e.result === 'Doublon refusé').length;
  const unvalCount = refusedEntries.length - dupCount;
  const totalCount = validatedEntries.length + refusedEntries.length;

  // KPI Strip
  let y = 36;
  const kpis: Array<{
    label: string;
    value: string;
    fill: [number, number, number];
    text: [number, number, number];
  }> = [
    {
      label: translate(lang, 'ent.validated'),
      value: String(validatedEntries.length),
      fill: [236, 253, 245],
      text: [4, 120, 87],
    },
    {
      label: translate(lang, 'ent.refused'),
      value: String(unvalCount + dupCount),
      fill: [254, 242, 242],
      text: [185, 28, 28],
    },
    {
      label: translate(lang, 'ent.soundAlready'),
      value: String(dupCount),
      fill: [255, 251, 235],
      text: [180, 83, 9],
    },
    {
      label: translate(lang, 'ent.totalScans'),
      value: String(totalCount),
      fill: [245, 244, 241],
      text: [28, 25, 23],
    },
  ];

  const cardGap = 3;
  const cardW = (W - 28 - cardGap * 3) / 4;
  kpis.forEach((k, idx) => {
    const cx = 14 + idx * (cardW + cardGap);
    pdf.setFillColor(...k.fill);
    pdf.setDrawColor(230, 224, 214);
    pdf.roundedRect(cx, y, cardW, 15, 2, 2, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.2);
    pdf.setTextColor(100, 92, 84);
    pdf.text(k.label.slice(0, 22), cx + 3, y + 5.2);
    pdf.setFontSize(12);
    pdf.setTextColor(...k.text);
    pdf.text(k.value, cx + 3, y + 12.2);
  });

  y += 23;

  // Section 1: Validated Entries
  const drawValidatedBanner = () => {
    pdf.setFillColor(236, 253, 245);
    pdf.setDrawColor(167, 243, 208);
    pdf.roundedRect(14, y - 5, W - 28, 8.5, 1.5, 1.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(6, 95, 70);
    pdf.text(
      translate(lang, 'pdf.entValidatedSection', { count: validatedEntries.length }),
      17,
      y + 0.5,
    );
    y += 9;
  };

  const drawValidatedHeader = () => {
    pdf.setFillColor(245, 240, 232);
    pdf.rect(14, y - 4.8, W - 28, 7.5, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(26, 24, 22);
    pdf.text(translate(lang, 'ent.colTime'), 16, y);
    pdf.text(translate(lang, 'ent.colCode'), 39, y);
    pdf.text(translate(lang, 'ent.colGuest'), 66, y);
    pdf.text(translate(lang, 'ent.colTable'), 134, y);
    pdf.text(translate(lang, 'pdf.entColStatus'), 166, y);
    y += 7;
  };

  drawValidatedBanner();
  drawValidatedHeader();

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8.2);
  pdf.setTextColor(55, 50, 46);

  if (validatedEntries.length === 0) {
    pdf.setFont('helvetica', 'italic');
    pdf.setTextColor(120, 113, 108);
    pdf.text(translate(lang, 'pdf.entNoValidated'), 16, y);
    y += 9;
  } else {
    for (const c of validatedEntries) {
      if (y > 276) {
        pdf.addPage();
        y = 18;
        drawValidatedHeader();
      }
      pdf.setFont('courier', 'normal');
      pdf.setTextColor(55, 50, 46);
      pdf.text(String(c.time || '—').slice(0, 12), 16, y);
      pdf.setFont('courier', 'bold');
      pdf.text(String(c.code || '—').slice(0, 14), 39, y);
      pdf.setFont('helvetica', 'normal');
      pdf.text(String(c.guest || '—').slice(0, 34), 66, y);
      pdf.text(String(c.table || '—').slice(0, 16), 134, y);
      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(4, 120, 87);
      pdf.text(translateCheckinResult(c.result, lang).slice(0, 18), 166, y);

      pdf.setDrawColor(235, 230, 222);
      pdf.line(14, y + 2, W - 14, y + 2);
      y += 7;
    }
  }

  y += 6;
  if (y > 250) {
    pdf.addPage();
    y = 20;
  }

  // Section 2: Refusals & Unvalidated Entries
  const drawRefusedBanner = () => {
    pdf.setFillColor(254, 242, 242);
    pdf.setDrawColor(254, 202, 202);
    pdf.roundedRect(14, y - 5, W - 28, 8.5, 1.5, 1.5, 'FD');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(153, 27, 27);
    pdf.text(
      translate(lang, 'pdf.entRefusedSection', { count: refusedEntries.length }),
      17,
      y + 0.5,
    );
    y += 9;
  };

  const drawRefusedHeader = () => {
    pdf.setFillColor(245, 240, 232);
    pdf.rect(14, y - 4.8, W - 28, 7.5, 'F');
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(26, 24, 22);
    pdf.text(translate(lang, 'ent.colTime'), 16, y);
    pdf.text(translate(lang, 'ent.colCode'), 37, y);
    pdf.text(translate(lang, 'ent.colGuest'), 62, y);
    pdf.text(translate(lang, 'ent.colTable'), 112, y);
    pdf.text(translate(lang, 'pdf.entColReason'), 136, y);
    y += 7;
  };

  drawRefusedBanner();
  drawRefusedHeader();

  if (refusedEntries.length === 0) {
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(8.2);
    pdf.setTextColor(120, 113, 108);
    pdf.text(translate(lang, 'pdf.entNoRefused'), 16, y);
    y += 8;
  } else {
    for (const c of refusedEntries) {
      const reasonText =
        c.reason ||
        (c.result === 'Doublon refusé'
          ? translate(lang, 'ent.reasonAlready')
          : c.guest?.includes('(QR)')
            ? translate(lang, 'ent.reasonInvalidQr')
            : c.guest === 'Code inconnu' || c.guest === 'Unknown code'
              ? translate(lang, 'ent.reasonUnknown')
              : translateCheckinResult(c.result, lang));

      const reasonLines = pdf.splitTextToSize(String(reasonText), 58) as string[];
      const rowHeight = Math.max(7, reasonLines.length * 4.5 + 2.5);

      if (y + rowHeight > 280) {
        pdf.addPage();
        y = 18;
        drawRefusedHeader();
      }

      pdf.setFont('courier', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(55, 50, 46);
      pdf.text(String(c.time || '—').slice(0, 12), 16, y);
      pdf.setFont('courier', 'bold');
      pdf.text(String(c.code || '—').slice(0, 13), 37, y);
      pdf.setFont('helvetica', 'normal');
      pdf.text(String(c.guest || '—').slice(0, 26), 62, y);
      pdf.text(String(c.table || '—').slice(0, 12), 112, y);

      pdf.setFont('helvetica', 'bold');
      pdf.setTextColor(c.result === 'Doublon refusé' ? 180 : 185, c.result === 'Doublon refusé' ? 83 : 28, c.result === 'Doublon refusé' ? 9 : 28);
      reasonLines.forEach((line, li) => {
        pdf.text(line, 136, y + li * 4.2);
      });

      pdf.setDrawColor(235, 230, 222);
      pdf.line(14, y + rowHeight - 4.8, W - 14, y + rowHeight - 4.8);
      y += rowHeight;
    }
  }

  const safeCouple = (coupleNames || 'Mariage').replace(/[^a-zA-Z0-9]/g, '_');
  pdf.save(lang === 'en' ? `Entrance-Control-${safeCouple}.pdf` : `Controle-Entree-${safeCouple}.pdf`);
}
