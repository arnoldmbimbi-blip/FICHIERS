import { forwardRef, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { domToCanvas } from 'modern-screenshot';
import { buildQRPayload, getEventDayFromDate, Guest, parseEventDateParts, PublicEventInfo, WeddingSettings } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { Language, translate, translateGuestType } from '../i18n/translations';

export const MODEL_INVITE_ASSET = '/assets/aistudio/20112026_invit_4d9bc802.jpg';

const WEEK_DAYS_BY_LANG: Record<Language, string[]> = {
  fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
};

export function buildMonthGridMondayFirst(year: number, month1to12: number): Array<number | null> {
  const firstDay = new Date(year, month1to12 - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month1to12, 0).getDate();
  const cells: Array<number | null> = [];
  for (let i = 0; i < startOffset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);
  return cells;
}

function splitCoupleNames(coupleNames: string): [string, string] {
  const parts = (coupleNames || 'Jennifer & Arnold')
    .split(/&|et|\+/i)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length >= 2) return [parts[0], parts.slice(1).join(' ')];
  return [coupleNames || 'Jennifer', 'Arnold'];
}

function getMonogram(coupleNames: string): string {
  const [n1, n2] = splitCoupleNames(coupleNames);
  return `${n1.charAt(0).toUpperCase()} & ${n2.charAt(0).toUpperCase()}`;
}

async function extractModelPhotos(): Promise<{ topPhoto: string; bottomPhoto: string }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth;
        const h = img.naturalHeight;

        const topCanvas = document.createElement('canvas');
        const sx1 = Math.round(w * 0.132);
        const sy1 = Math.round(h * 0.070);
        const sw1 = Math.round(w * 0.736);
        const sh1 = Math.round(h * 0.110);
        topCanvas.width = 760;
        topCanvas.height = Math.round((760 * sh1) / sw1);
        const ctx1 = topCanvas.getContext('2d');
        ctx1?.drawImage(img, sx1, sy1, sw1, sh1, 0, 0, topCanvas.width, topCanvas.height);

        const botCanvas = document.createElement('canvas');
        const sx2 = Math.round(w * 0.175);
        const sy2 = Math.round(h * 0.844);
        const sw2 = Math.round(w * 0.650);
        const sh2 = Math.round(h * 0.154);
        botCanvas.width = 680;
        botCanvas.height = Math.round((680 * sh2) / sw2);
        const ctx2 = botCanvas.getContext('2d');
        ctx2?.drawImage(img, sx2, sy2, sw2, sh2, 0, 0, botCanvas.width, botCanvas.height);

        resolve({
          topPhoto: topCanvas.toDataURL('image/jpeg', 0.88),
          bottomPhoto: botCanvas.toDataURL('image/jpeg', 0.88),
        });
      } catch {
        resolve({ topPhoto: '', bottomPhoto: '' });
      }
    };
    img.onerror = () => resolve({ topPhoto: '', bottomPhoto: '' });
    img.src = MODEL_INVITE_ASSET;
  });
}

let cachedModelPhotosPromise: Promise<{ topPhoto: string; bottomPhoto: string }> | null = null;
function getDefaultModelPhotos() {
  if (!cachedModelPhotosPromise) {
    cachedModelPhotosPromise = extractModelPhotos();
  }
  return cachedModelPhotosPromise;
}

async function resolveImageAsDataUrl(src?: string): Promise<string> {
  const clean = String(src || '').trim();
  if (!clean) return '';
  if (clean.startsWith('data:image/')) return clean;
  try {
    const res = await fetch(clean);
    if (!res.ok) return '';
    const blob = await res.blob();
    return await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => resolve('');
      reader.readAsDataURL(blob);
    });
  } catch {
    return '';
  }
}

async function waitForImagesLoaded(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      await new Promise<void>((resolve) => {
        if (img.complete && img.naturalWidth > 0) {
          resolve();
          return;
        }
        const done = () => resolve();
        img.addEventListener('load', done, { once: true });
        img.addEventListener('error', done, { once: true });
        window.setTimeout(done, 1800);
      });
      if (typeof img.decode === 'function') {
        await img.decode().catch(() => undefined);
      }
    }),
  );
}

async function captureExactSheetCanvas(sheetElement: HTMLElement): Promise<HTMLCanvasElement> {
  if (document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 1800)),
    ]);
  }
  await getDefaultModelPhotos();
  await waitForImagesLoaded(sheetElement);

  const renderedWidth = Math.max(
    320,
    sheetElement.offsetWidth || Math.round(sheetElement.getBoundingClientRect().width) || 420,
  );

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = `${renderedWidth}px`;
  wrapper.style.height = 'auto';
  wrapper.style.overflow = 'visible';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.colorScheme = 'light';
  wrapper.style.zIndex = '-1';
  wrapper.style.pointerEvents = 'none';

  const clone = sheetElement.cloneNode(true) as HTMLElement;
  clone.style.width = `${renderedWidth}px`;
  clone.style.maxWidth = 'none';
  clone.style.margin = '0';
  clone.style.height = 'auto';
  clone.style.maxHeight = 'none';
  clone.style.transform = 'none';
  clone.style.boxShadow = 'none';
  clone.style.colorScheme = 'light';
  wrapper.appendChild(clone);
  document.body.appendChild(wrapper);

  try {
    await waitForImagesLoaded(clone);
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    const targetHeight = Math.max(
      clone.scrollHeight,
      Math.ceil(clone.getBoundingClientRect().height),
    );

    try {
      return await domToCanvas(clone, {
        scale: 2.5,
        width: renderedWidth,
        height: targetHeight,
        backgroundColor: '#ffffff',
      });
    } catch {
      return await domToCanvas(clone, {
        scale: 1.5,
        width: renderedWidth,
        height: targetHeight,
        backgroundColor: '#ffffff',
        font: false,
      });
    }
  } finally {
    wrapper.remove();
  }
}

export interface GenerateInvitationPdfOptions {
  sheetElement?: HTMLElement | null;
  save?: boolean;
  lang?: Language;
}

export interface GeneratedPdfResult {
  filename: string;
  blob: Blob;
}

export async function generateSinglePageInvitationPdf(
  guest: Pick<Guest, 'id' | 'code' | 'name' | 'type' | 'table' | 'qrToken'>,
  s: Partial<WeddingSettings & PublicEventInfo>,
  options?: GenerateInvitationPdfOptions,
): Promise<GeneratedPdfResult> {
  const safeName = (guest.name || 'invite').replace(/[^a-zA-Z0-9_-]/g, '_');
  const filename = `Invitation-${guest.code}-${safeName}.pdf`;
  const shouldSave = options?.save !== false;
  const pdfLang: Language = options?.lang || 'fr';

  // 1. Primary path: 100% pixel-identical capture of the displayed InvitationSheet
  if (options?.sheetElement) {
    try {
      const canvas = await captureExactSheetCanvas(options.sheetElement);
      if (canvas.width > 0 && canvas.height > 0) {
        const W = 140;
        const H = Math.max(160, Number(((canvas.height / canvas.width) * W).toFixed(2)));
        const pdf = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: [W, H],
          compress: true,
        });
        const imgData = canvas.toDataURL('image/jpeg', 0.94);
        pdf.addImage(imgData, 'JPEG', 0, 0, W, H, undefined, 'FAST');
        const blob = pdf.output('blob');
        if (shouldSave) {
          pdf.save(filename);
        }
        return { filename, blob };
      }
    } catch (err) {
      console.warn('Exact DOM invitation capture fell back to vector renderer:', err);
    }
  }

  // 2. Vector fallback if called headless without a mounted InvitationSheet
  const W = 140;
  const H = 760;
  const cx = W / 2;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [W, H],
    compress: true,
  });

  const [name1, name2] = splitCoupleNames(s.coupleNames || 'Jennifer & Arnold');
  const monogram = getMonogram(s.coupleNames || 'Jennifer & Arnold');
  const { day, month, year } = parseEventDateParts(s.eventDate || '24 - 12 - 2026');
  const calendarCells = buildMonthGridMondayFirst(year, month);
  const qrPayload = buildQRPayload(guest);

  const [modelPhotos, qrUrl, resolvedTop, resolvedBottom] = await Promise.all([
    getDefaultModelPhotos(),
    QRCode.toDataURL(qrPayload, {
      width: 420,
      margin: 1,
      color: { dark: '#1a1816', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    }),
    resolveImageAsDataUrl(s.photoUrl),
    resolveImageAsDataUrl(s.venuePhotoUrl),
  ]);

  const topPhoto = resolvedTop || modelPhotos.topPhoto;
  const bottomPhoto = resolvedBottom || modelPhotos.bottomPhoto;

  pdf.setFillColor(255, 255, 255);
  pdf.rect(0, 0, W, H, 'F');

  pdf.setDrawColor(232, 206, 206);
  pdf.setLineWidth(0.35);
  pdf.line(0, 95, 18, 99);
  pdf.line(18, 99, 10, 220);

  pdf.setFont('times', 'italic');
  pdf.setFontSize(68);
  pdf.setTextColor(242, 232, 232);
  pdf.text(monogram, cx, 34, { align: 'center' });

  pdf.setFont('times', 'bold');
  pdf.setFontSize(26);
  pdf.setTextColor(125, 10, 10);
  pdf.text(translate(pdfLang, 'sheet.invitation'), cx, 19, { align: 'center' });
  pdf.text(translate(pdfLang, 'sheet.wedding'), cx, 29, { align: 'center' });
  pdf.setFont('times', 'italic');
  pdf.setFontSize(20);
  pdf.setTextColor(26, 24, 22);
  pdf.text(translate(pdfLang, 'sheet.religious'), cx, 38, { align: 'center' });

  let y = 44;
  if (topPhoto) {
    try {
      const props = pdf.getImageProperties(topPhoto);
      const maxW = 104;
      const maxH = 74;
      const ratio = Math.min(maxW / props.width, maxH / props.height);
      const drawW = props.width * ratio;
      const drawH = props.height * ratio;
      pdf.addImage(topPhoto, props.fileType || 'JPEG', cx - drawW / 2, y, drawW, drawH);
      y += drawH + 11;
    } catch {
      y += 74;
    }
  } else {
    y += 14;
  }

  pdf.setFont('times', 'italic');
  pdf.setFontSize(22);
  pdf.setTextColor(26, 24, 22);
  pdf.text(name1, cx - 12, y, { align: 'right' });
  pdf.text(name2, cx + 12, y, { align: 'left' });

  pdf.setDrawColor(175, 18, 18);
  pdf.setLineWidth(0.9);
  pdf.circle(cx - 2.6, y - 2.4, 3.6, 'S');
  pdf.circle(cx + 2.6, y - 2.4, 3.6, 'S');
  pdf.setFillColor(220, 38, 38);
  pdf.circle(cx + 3.2, y - 6.3, 0.9, 'F');

  y += 10;

  const t1Lines = pdf.splitTextToSize(s.inviteText1 || '', W - 26);
  const t2Lines = s.inviteText2 ? pdf.splitTextToSize(s.inviteText2, W - 26) : [];
  const bandH = Math.max(44, 14 + (t1Lines.length + t2Lines.length) * 4.5 + (t2Lines.length ? 4 : 0));

  pdf.setFillColor(125, 10, 10);
  pdf.rect(0, y, W, bandH, 'F');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.setTextColor(255, 255, 255);
  let textY = y + 9;
  pdf.text(t1Lines, cx, textY, { align: 'center' });
  textY += t1Lines.length * 4.5 + 3.5;
  if (t2Lines.length > 0) {
    pdf.text(t2Lines, cx, textY, { align: 'center' });
  }

  y += bandH + 14;

  pdf.setFont('times', 'italic');
  pdf.setFontSize(22);
  pdf.setTextColor(26, 24, 22);
  pdf.text('Save the Date', cx, y, { align: 'center' });
  y += 13;

  pdf.setFont('times', 'bold');
  pdf.setFontSize(22);
  pdf.setTextColor(26, 24, 22);
  pdf.text(s.eventDate || '24 - 12 - 2026', cx, y, { align: 'center' });
  y += 12;

  const resolvedPdfDay = getEventDayFromDate(s.eventDate || '24 - 12 - 2026', pdfLang) || s.eventDay || 'JEUDI';
  pdf.setFont('times', 'bold');
  pdf.setFontSize(20);
  pdf.setTextColor(125, 10, 10);
  pdf.text(resolvedPdfDay.toUpperCase(), cx, y, { align: 'center' });
  y += 6;

  const calX = 18;
  const calW = 104;
  const calH = 66;
  pdf.setFillColor(255, 255, 255);
  pdf.setDrawColor(125, 10, 10);
  pdf.setLineWidth(0.35);
  pdf.roundedRect(calX, y, calW, calH, 4, 4, 'FD');

  pdf.setFillColor(125, 10, 10);
  pdf.rect(calX + 3, y + 2, calW - 6, 8, 'F');

  const cellW = (calW - 8) / 7;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(8.5);
  pdf.setTextColor(255, 255, 255);
  WEEK_DAYS_BY_LANG[pdfLang].forEach((wd, i) => {
    pdf.text(wd, calX + 4 + i * cellW + cellW / 2, y + 7.2, { align: 'center' });
  });

  calendarCells.forEach((cellDay, idx) => {
    if (!cellDay) return;
    const col = idx % 7;
    const row = Math.floor(idx / 7);
    const cellX = calX + 4 + col * cellW + cellW / 2;
    const cellY = y + 18 + row * 9;
    if (cellDay === day) {
      pdf.setDrawColor(165, 15, 15);
      pdf.setLineWidth(0.75);
      pdf.circle(cellX, cellY - 1.5, 4.6, 'S');
      pdf.setFont('times', 'bold');
      pdf.setFontSize(13);
      pdf.setTextColor(145, 10, 10);
    } else {
      pdf.setFont('times', 'bold');
      pdf.setFontSize(11);
      pdf.setTextColor(26, 24, 22);
    }
    pdf.text(String(cellDay), cellX, cellY, { align: 'center' });
  });

  y += calH + 12;

  const cardX = 12;
  const cardW = 116;
  const cardH = 128;
  pdf.setFillColor(125, 10, 10);
  pdf.roundedRect(cardX, y, cardW, cardH, 10, 10, 'F');

  pdf.setDrawColor(102, 8, 8);
  pdf.setLineWidth(1.8);
  pdf.circle(cardX + 22, y + 32, 18, 'S');
  pdf.circle(cardX + cardW - 18, y + 96, 20, 'S');

  pdf.setDrawColor(255, 255, 255);
  pdf.setLineWidth(0.5);
  pdf.line(cx, y + 10, cx, y + 14);
  pdf.line(cx - 1.5, y + 11.5, cx + 1.5, y + 11.5);
  pdf.triangle(cx - 5, y + 19, cx + 5, y + 19, cx, y + 14, 'S');
  pdf.rect(cx - 5, y + 19, 10, 7, 'S');
  pdf.rect(cx - 1.5, y + 22, 3, 4, 'S');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  pdf.setTextColor(255, 255, 255);
  pdf.text(translate(pdfLang, 'sheet.blessing'), cx, y + 34, { align: 'center' });

  pdf.setFont('times', 'bold');
  pdf.setFontSize(18);
  pdf.text(s.ceremonyTime || "12H00'", cx, y + 43, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text(s.ceremonyPlace || 'Eglise M.I.R.E.I', cx, y + 50, { align: 'center' });
  const cerAddrLines = pdf.splitTextToSize(s.ceremonyAddress || '', cardW - 18);
  pdf.text(cerAddrLines, cx, y + 55.5, { align: 'center' });

  pdf.setDrawColor(255, 225, 225);
  pdf.setLineWidth(0.35);
  pdf.line(cx - 30, y + 68, cx - 8, y + 68);
  pdf.line(cx + 8, y + 68, cx + 30, y + 68);
  pdf.setFillColor(255, 255, 255);
  pdf.circle(cx, y + 68, 1.3, 'F');

  pdf.circle(cx - 2.4, y + 76.5, 1.5, 'F');
  pdf.circle(cx + 2.4, y + 77.2, 1.4, 'F');
  pdf.setLineWidth(0.8);
  pdf.line(cx - 2.4, y + 78, cx - 3.5, y + 86);
  pdf.line(cx + 2.4, y + 78.6, cx + 4, y + 86);
  pdf.line(cx - 2, y + 80, cx + 2, y + 80.5);

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10.5);
  pdf.text(translate(pdfLang, 'sheet.party'), cx, y + 94, { align: 'center' });

  pdf.setFont('times', 'bold');
  pdf.setFontSize(18);
  pdf.text(s.partyTime || "19H00'", cx, y + 103, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9.5);
  pdf.text(s.partyPlace || s.venue || 'Salle des fêtes EXODUS', cx, y + 110, { align: 'center' });
  const parAddrLines = pdf.splitTextToSize(s.partyAddress || s.address || '', cardW - 18);
  pdf.text(parAddrLines, cx, y + 115.5, { align: 'center' });

  y += cardH + 6;

  const qrCardX = 20;
  const qrCardW = 100;
  const qrCardH = 92;
  pdf.setFillColor(250, 244, 238);
  pdf.roundedRect(qrCardX, y, qrCardW, qrCardH, 3, 3, 'F');

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(14);
  pdf.setTextColor(75, 50, 22);
  pdf.text((guest.name || '').slice(0, 32), cx, y + 10, { align: 'center' });

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(9);
  pdf.setTextColor(90, 75, 62);
  pdf.text(
    `${translateGuestType(guest.type || 'Singleton', pdfLang)} • ${
      guest.table ? `Table ${guest.table}` : translate(pdfLang, 'sheet.tableToAssign')
    }`,
    cx,
    y + 16.5,
    { align: 'center' },
  );

  pdf.setFillColor(255, 255, 255);
  pdf.roundedRect(cx - 28, y + 21, 56, 56, 2, 2, 'F');
  pdf.addImage(qrUrl, 'PNG', cx - 26, y + 23, 52, 52);

  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10);
  pdf.setTextColor(186, 118, 60);
  pdf.text(guest.code, cx, y + 85, { align: 'center' });

  y += qrCardH + 6;

  pdf.setFillColor(125, 10, 10);
  pdf.circle(cx, y + 98, 98, 'F');
  pdf.rect(0, y + 98, W, H - (y + 98), 'F');

  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(10);
  pdf.setTextColor(255, 255, 255);
  const footLines = pdf.splitTextToSize(
    s.footerText || 'Merci pour votre présence. Que Dieu vous bénisse abondamment!',
    92,
  );
  pdf.text(footLines, cx, y + 19, { align: 'center' });

  if (bottomPhoto) {
    try {
      const bProps = pdf.getImageProperties(bottomPhoto);
      const maxBW = 84;
      const maxBH = Math.max(60, H - (y + 34));
      const ratio = Math.min(maxBW / bProps.width, maxBH / bProps.height);
      const drawW = bProps.width * ratio;
      const drawH = bProps.height * ratio;
      pdf.addImage(bottomPhoto, bProps.fileType || 'JPEG', cx - drawW / 2, H - drawH, drawW, drawH);
    } catch {
      // ignore invalid bottom photo
    }
  }

  const blob = pdf.output('blob');
  if (shouldSave) {
    pdf.save(filename);
  }
  return { filename, blob };
}

interface InvitationSheetProps {
  guest: Pick<Guest, 'id' | 'code' | 'name' | 'type' | 'table' | 'qrToken' | 'rsvp'>;
  eventInfo: Partial<WeddingSettings & PublicEventInfo>;
  qrDataUrl?: string;
  lang?: Language;
}

export const InvitationSheet = forwardRef<HTMLElement, InvitationSheetProps>(function InvitationSheet(
  { guest, eventInfo, qrDataUrl, lang: langProp },
  ref,
) {
  const { lang: ctxLang } = useLanguage();
  const effectiveLang = langProp || ctxLang;
  const [localQr, setLocalQr] = useState(qrDataUrl || '');
  const [modelPhotos, setModelPhotos] = useState<{ topPhoto: string; bottomPhoto: string }>({
    topPhoto: '',
    bottomPhoto: '',
  });

  const qrPayload = buildQRPayload(guest);
  const [name1, name2] = splitCoupleNames(eventInfo.coupleNames || 'Jennifer & Arnold');
  const monogram = getMonogram(eventInfo.coupleNames || 'Jennifer & Arnold');
  const { day, month, year } = parseEventDateParts(eventInfo.eventDate || '24 - 12 - 2026');
  const calendarCells = buildMonthGridMondayFirst(year, month);

  useEffect(() => {
    getDefaultModelPhotos().then(setModelPhotos);
  }, []);

  useEffect(() => {
    if (qrDataUrl) {
      setLocalQr(qrDataUrl);
      return;
    }
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 340,
      margin: 1,
      color: { dark: '#1a1816', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setLocalQr(url);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [qrPayload, qrDataUrl]);

  const topPhoto = eventInfo.photoUrl || modelPhotos.topPhoto;
  const bottomPhoto = eventInfo.venuePhotoUrl || modelPhotos.bottomPhoto;

  return (
    <article
      ref={ref}
      style={{ colorScheme: 'light' }}
      className="print-only-sheet mx-auto w-full max-w-[420px] bg-white text-stone-900 shadow-xl overflow-hidden relative select-text"
    >
      {/* Subtle decorative curve accent */}
      <svg
        viewBox="0 0 420 1200"
        className="pointer-events-none absolute inset-0 w-full h-full opacity-45"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M 410 30 Q 260 120 330 280 T 60 540 T 20 900"
          fill="none"
          stroke="#d9b4b4"
          strokeWidth="1.2"
        />
      </svg>

      {/* Top Header with faint script monogram */}
      <div className="relative pt-7 pb-4 px-6 text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none font-script text-7xl text-[#800000]/10 leading-none select-none mb-[-42px]"
        >
          {monogram}
        </div>
        <h3 className="font-serif-display text-3xl sm:text-4xl font-bold text-[#800000] leading-[1.05] tracking-tight">
          {translate(effectiveLang, 'sheet.invitation')}
          <br />
          {translate(effectiveLang, 'sheet.wedding')}
        </h3>
        <div className="font-script text-3xl text-stone-900 -mt-1">{translate(effectiveLang, 'sheet.religious')}</div>
      </div>

      {/* Studio Portrait Photo */}
      {topPhoto && (
        <div className="px-8 pb-4">
          <img
            src={topPhoto}
            alt={eventInfo.coupleNames || 'Jennifer & Arnold'}
            referrerPolicy="no-referrer"
            className="w-full max-h-[290px] object-cover object-top mx-auto shadow-xs"
          />
        </div>
      )}

      {/* Couple Names with Intertwined Crimson Wedding Rings */}
      <div className="px-4 py-2 flex items-center justify-center gap-3 text-center">
        <span className="font-script text-3xl sm:text-4xl text-stone-900">{name1}</span>
        <svg width="42" height="28" viewBox="0 0 42 28" aria-hidden="true" className="shrink-0">
          <circle cx="15" cy="15" r="8.5" fill="none" stroke="#b91c1c" strokeWidth="2.4" />
          <circle cx="27" cy="15" r="8.5" fill="none" stroke="#b91c1c" strokeWidth="2.4" />
          <polygon points="27,3 30,6 27,8.5 24,6" fill="#dc2626" />
        </svg>
        <span className="font-script text-3xl sm:text-4xl text-stone-900">{name2}</span>
      </div>

      {/* Deep Burgundy Invitation Prose Banner */}
      <div className="relative bg-[#7d0a0a] text-white px-6 py-5 text-center space-y-3 overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-script text-8xl text-white/[0.06] select-none"
        >
          {monogram}
        </div>
        <p className="relative text-xs sm:text-[13px] leading-relaxed">{eventInfo.inviteText1}</p>
        {eventInfo.inviteText2 && (
          <p className="relative text-xs sm:text-[13px] leading-relaxed">{eventInfo.inviteText2}</p>
        )}
      </div>

      {/* Save the Date & Monthly Calendar */}
      <div className="px-7 py-6 text-center space-y-2 relative">
        <div className="font-script text-3xl text-stone-900">Save the Date</div>
        <div className="font-serif-display text-2xl sm:text-3xl font-bold tracking-wider text-stone-950">
          {eventInfo.eventDate || '24 - 12 - 2026'}
        </div>
        <div className="font-serif-display text-2xl font-bold tracking-widest text-[#800000] uppercase">
          {getEventDayFromDate(eventInfo.eventDate || '24 - 12 - 2026', effectiveLang) || eventInfo.eventDay || 'JEUDI'}
        </div>

        <div className="mt-3 mx-auto max-w-[300px] rounded-2xl border border-[#7d0a0a] bg-white p-3 shadow-xs">
          <div className="grid grid-cols-7 bg-[#7d0a0a] text-white text-[11px] font-semibold py-1.5 px-1 rounded-xs mb-2">
            {WEEK_DAYS_BY_LANG[effectiveLang].map((wd) => (
              <span key={wd}>{wd}</span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-y-1.5 text-center font-serif-display font-bold text-sm text-stone-900">
            {calendarCells.map((cellDay, idx) =>
              cellDay ? (
                <span
                  key={idx}
                  className={`h-7 w-7 mx-auto flex items-center justify-center rounded-full ${
                    cellDay === day
                      ? 'border-2 border-[#a50f0f] text-[#800000] text-base font-extrabold'
                      : ''
                  }`}
                >
                  {cellDay}
                </span>
              ) : (
                <span key={idx} />
              ),
            )}
          </div>
        </div>
      </div>

      {/* Burgundy Rounded Program & Venue Card */}
      <div className="px-6 pb-2">
        <div className="rounded-[28px] bg-[#7d0a0a] text-white px-6 py-7 text-center space-y-5 shadow-md relative overflow-hidden">
          <div className="space-y-1">
            <svg width="34" height="34" viewBox="0 0 36 36" className="mx-auto mb-1" aria-hidden="true">
              <path d="M18 4 V10 M15 7 H21" stroke="white" strokeWidth="1.6" strokeLinecap="round" />
              <path d="M10 18 L18 11 L26 18 V30 H10 Z" fill="none" stroke="white" strokeWidth="1.6" />
              <path d="M15 30 V23 H21 V30" fill="none" stroke="white" strokeWidth="1.4" />
            </svg>
            <div className="text-xs tracking-[0.14em] uppercase font-medium">
              {translate(effectiveLang, 'sheet.blessing')}
            </div>
            <div className="font-serif-display text-2xl font-bold">{eventInfo.ceremonyTime || "12H00'"}</div>
            <div className="text-xs font-medium">{eventInfo.ceremonyPlace || 'Eglise M.I.R.E.I'}</div>
            <div className="text-xs text-white/90">{eventInfo.ceremonyAddress}</div>
          </div>

          <div className="flex items-center justify-center gap-3 opacity-80">
            <span className="h-px w-16 bg-white/60" />
            <span className="text-xs">❧</span>
            <span className="h-px w-16 bg-white/60" />
          </div>

          <div className="space-y-1">
            <svg width="32" height="32" viewBox="0 0 32 32" className="mx-auto mb-1" aria-hidden="true">
              <circle cx="12" cy="7" r="2.3" fill="white" />
              <circle cx="20" cy="8" r="2.2" fill="white" />
              <path d="M12 10 L9 24 M12 12 L19 14 L23 24 M19 11 L15 24" stroke="white" strokeWidth="2" strokeLinecap="round" />
            </svg>
            <div className="text-xs tracking-[0.14em] uppercase font-medium">
              {translate(effectiveLang, 'sheet.party')}
            </div>
            <div className="font-serif-display text-2xl font-bold">{eventInfo.partyTime || "19H00'"}</div>
            <div className="text-xs font-medium">
              {eventInfo.partyPlace || eventInfo.venue || 'Salle des fêtes EXODUS'}
            </div>
            <div className="text-xs text-white/90">{eventInfo.partyAddress || eventInfo.address}</div>
          </div>
        </div>
      </div>

      {/* Personalized Guest & QR Card */}
      <div id="rsvp-qr-section" className="px-10 pt-2 pb-4 scroll-mt-20">
        <div className="bg-[#faf4ee] rounded-xl px-5 py-5 text-center space-y-3 border border-[#efe4d8]">
          <div>
            <div className="text-lg font-bold text-[#4b3216]">{guest.name}</div>
            <div className="text-xs text-stone-600 mt-0.5">
              {translateGuestType(guest.type || 'Singleton', effectiveLang)} •{' '}
              {guest.table ? `Table ${guest.table}` : translate(effectiveLang, 'sheet.tableToAssign')}
            </div>
          </div>

          {localQr ? (
            <img
              src={localQr}
              alt={`QR code ${guest.code}`}
              className="mx-auto h-40 w-40 rounded-md bg-white p-1.5 shadow-2xs"
            />
          ) : (
            <div className="mx-auto h-40 w-40 rounded-md bg-stone-200 animate-pulse" />
          )}

          <div className="font-mono-code text-xs font-bold tracking-wider text-[#ba763c]">{guest.code}</div>
        </div>
      </div>

      {/* Circular / Arched Burgundy Footer Dome */}
      <div className="relative bg-[#7d0a0a] text-white rounded-t-[220px] pt-8 px-6 text-center overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-12 font-script text-8xl text-white/10 select-none"
        >
          {monogram}
        </div>
        <p className="relative text-xs sm:text-[13px] leading-relaxed max-w-[260px] mx-auto mb-4">
          {eventInfo.footerText || 'Merci pour votre présence. Que Dieu vous bénisse abondamment!'}
        </p>
        {bottomPhoto && (
          <img
            src={bottomPhoto}
            alt={eventInfo.coupleNames || 'Les mariés'}
            referrerPolicy="no-referrer"
            className="relative mx-auto w-[250px] max-w-full rounded-t-3xl object-cover object-top"
          />
        )}
      </div>
    </article>
  );
});
