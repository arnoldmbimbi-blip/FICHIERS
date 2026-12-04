import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Compass,
  FileDown,
  Grid3X3,
  Layers,
  Lock,
  Move,
  Redo2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { DEFAULT_TABLES, Guest, TableElement, TableShape } from '../types';
import { exportSeatingPdf } from '../utils/pdfReports';
import {
  translateColorSwatchLabel,
  translateGuestType,
  translatePresetTitle,
  translateShapeLabel,
} from '../i18n/translations';

type ElementPresetKey =
  | 'round10'
  | 'round8'
  | 'oval10'
  | 'rect8'
  | 'imperial12'
  | 'dance'
  | 'couple'
  | 'bar'
  | 'buffet'
  | 'photobooth'
  | 'plant'
  | 'stage'
  | 'lounge';

interface PresetMeta {
  title: string;
  subtitle?: string;
  shape: TableShape;
  capacity: number;
  w: number;
  h: number;
  isCoupleTable?: boolean;
  defaultColor: string;
  section: 'tables' | 'others';
}

const ELEMENT_PRESETS: Record<ElementPresetKey, PresetMeta> = {
  round10: {
    title: 'Table ronde',
    subtitle: '10 pers.',
    shape: 'round',
    capacity: 10,
    w: 108,
    h: 108,
    defaultColor: '#f5efe6',
    section: 'tables',
  },
  round8: {
    title: 'Table ronde',
    subtitle: '8 pers.',
    shape: 'round',
    capacity: 8,
    w: 98,
    h: 98,
    defaultColor: '#f5efe6',
    section: 'tables',
  },
  oval10: {
    title: 'Table ovale',
    subtitle: '10 pers.',
    shape: 'oval',
    capacity: 10,
    w: 146,
    h: 96,
    defaultColor: '#f5efe6',
    section: 'tables',
  },
  rect8: {
    title: 'Table rectangulaire',
    subtitle: '8 pers.',
    shape: 'rect',
    capacity: 8,
    w: 148,
    h: 72,
    defaultColor: '#f5efe6',
    section: 'tables',
  },
  imperial12: {
    title: 'Table impériale',
    subtitle: '12 pers.',
    shape: 'imperial',
    capacity: 12,
    w: 192,
    h: 74,
    defaultColor: '#f5efe6',
    section: 'tables',
  },
  dance: {
    title: 'Piste de danse',
    shape: 'dance',
    capacity: 0,
    w: 330,
    h: 270,
    defaultColor: '#f7efd8',
    section: 'others',
  },
  couple: {
    title: "Table d'honneur",
    shape: 'couple',
    capacity: 2,
    w: 170,
    h: 66,
    isCoupleTable: true,
    defaultColor: '#f5efe6',
    section: 'others',
  },
  bar: {
    title: 'Bar',
    shape: 'bar',
    capacity: 0,
    w: 215,
    h: 72,
    defaultColor: '#f5efe6',
    section: 'others',
  },
  buffet: {
    title: 'Buffet',
    shape: 'buffet',
    capacity: 0,
    w: 190,
    h: 64,
    defaultColor: '#f5efe6',
    section: 'others',
  },
  photobooth: {
    title: 'Photobooth',
    shape: 'photobooth',
    capacity: 0,
    w: 108,
    h: 96,
    defaultColor: '#f5efe6',
    section: 'others',
  },
  plant: {
    title: 'Plante',
    shape: 'plant',
    capacity: 0,
    w: 50,
    h: 50,
    defaultColor: '#2e7d4f',
    section: 'others',
  },
  stage: {
    title: 'Estrade',
    shape: 'stage',
    capacity: 0,
    w: 360,
    h: 155,
    defaultColor: '#b79772',
    section: 'others',
  },
  lounge: {
    title: 'Coin Lounge',
    shape: 'lounge',
    capacity: 0,
    w: 190,
    h: 125,
    defaultColor: '#f5efe6',
    section: 'others',
  },
};

const COLOR_SWATCHES = [
  { hex: '#0d7377', label: 'Sarcelle' },
  { hex: '#f5efe6', label: 'Ivoire' },
  { hex: '#e3be68', label: 'Or champagne' },
  { hex: '#ffffff', label: 'Blanc pur' },
];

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

interface SeatPosition {
  x: number;
  y: number;
  deg: number;
}

function computeChairPositions(
  shape: TableShape,
  cap: number,
  tableW: number,
  tableH: number,
  margin: number,
): SeatPosition[] {
  if (cap <= 0) return [];
  const cx = margin + tableW / 2;
  const cy = margin + tableH / 2;
  const offset = 15;

  if (shape === 'couple') {
    const positions: SeatPosition[] = [];
    for (let i = 0; i < cap; i++) {
      const frac = cap === 1 ? 0.5 : 0.34 + (i / (cap - 1)) * 0.32;
      positions.push({
        x: margin + tableW * frac,
        y: margin - offset,
        deg: 0,
      });
    }
    return positions;
  }

  if (shape === 'rect' || shape === 'imperial') {
    const positions: SeatPosition[] = [];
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

  // Round or Oval parametric distribution with outward-facing chair rotation
  const rx = tableW / 2 + offset;
  const ry = tableH / 2 + offset;
  const positions: SeatPosition[] = [];
  for (let i = 0; i < cap; i++) {
    const angle = (i / cap) * Math.PI * 2 - Math.PI / 2;
    const x = cx + Math.cos(angle) * rx;
    const y = cy + Math.sin(angle) * ry;
    const deg = (angle * 180) / Math.PI + 90;
    positions.push({ x, y, deg });
  }
  return positions;
}

function getClothColors(color?: string) {
  if (color === '#0d7377') {
    return {
      bg: '#0d7377',
      border: '#095356',
      inner: 'rgba(255,255,255,0.28)',
      text: '#ffffff',
      subText: 'rgba(255,255,255,0.82)',
    };
  }
  if (color === '#e3be68') {
    return {
      bg: '#ebd08b',
      border: '#b89030',
      inner: 'rgba(255,255,255,0.45)',
      text: '#382a0a',
      subText: '#6b5314',
    };
  }
  if (color === '#ffffff') {
    return {
      bg: '#ffffff',
      border: '#d6cfc2',
      inner: 'rgba(180,165,140,0.22)',
      text: '#2d2722',
      subText: '#6c6358',
    };
  }
  return {
    bg: '#faf6ee',
    border: '#d2c5ae',
    inner: 'rgba(186,166,132,0.25)',
    text: '#2d2722',
    subText: '#6c6358',
  };
}

function FloralCenterpieceSvg({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="drop-shadow-xs">
      <circle cx="20" cy="20" r="14" fill="#6d8b5a" opacity="0.92" />
      <ellipse cx="12" cy="15" rx="6" ry="3.5" transform="rotate(-30 12 15)" fill="#547244" />
      <ellipse cx="28" cy="15" rx="6" ry="3.5" transform="rotate(30 28 15)" fill="#547244" />
      <ellipse cx="14" cy="27" rx="6" ry="3.5" transform="rotate(25 14 27)" fill="#4b683b" />
      <ellipse cx="27" cy="27" rx="6" ry="3.5" transform="rotate(-25 27 27)" fill="#4b683b" />
      <circle cx="20" cy="14" r="4.2" fill="#fffdf8" />
      <circle cx="15" cy="22" r="4" fill="#f7f2e7" />
      <circle cx="25" cy="22" r="4" fill="#fffdf8" />
      <circle cx="20" cy="20" r="3.4" fill="#f2e6cf" />
      <circle cx="20" cy="20" r="1.4" fill="#d4af37" />
    </svg>
  );
}

function PresetThumbnail({ presetKey }: { presetKey: ElementPresetKey }) {
  switch (presetKey) {
    case 'round10':
    case 'round8':
      return (
        <svg viewBox="0 0 64 64" className="w-11 h-11 mx-auto" aria-hidden="true">
          {Array.from({ length: presetKey === 'round10' ? 10 : 8 }).map((_, i, arr) => {
            const a = (i / arr.length) * Math.PI * 2;
            const x = 32 + Math.cos(a) * 21;
            const y = 32 + Math.sin(a) * 21;
            return <circle key={i} cx={x} cy={y} r="3.3" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />;
          })}
          <circle cx="32" cy="32" r="14" fill="#fdfaf4" stroke="#cabaa0" strokeWidth="1.2" />
          <circle cx="32" cy="32" r="4" fill="#779563" />
          <circle cx="32" cy="32" r="1.8" fill="#fff" />
        </svg>
      );
    case 'oval10':
      return (
        <svg viewBox="0 0 74 58" className="w-12 h-10 mx-auto" aria-hidden="true">
          {Array.from({ length: 10 }).map((_, i) => {
            const a = (i / 10) * Math.PI * 2;
            const x = 37 + Math.cos(a) * 26;
            const y = 29 + Math.sin(a) * 18;
            return <circle key={i} cx={x} cy={y} r="3" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />;
          })}
          <ellipse cx="37" cy="29" rx="19" ry="12" fill="#fdfaf4" stroke="#cabaa0" strokeWidth="1.2" />
          <circle cx="31" cy="29" r="3" fill="#779563" />
          <circle cx="43" cy="29" r="3" fill="#779563" />
        </svg>
      );
    case 'rect8':
    case 'imperial12':
      return (
        <svg viewBox="0 0 80 54" className="w-13 h-10 mx-auto" aria-hidden="true">
          {(presetKey === 'imperial12' ? [14, 27, 40, 53, 66] : [18, 33, 47, 62]).map((x, idx) => (
            <React.Fragment key={idx}>
              <rect x={x - 3} y="6" width="6" height="6" rx="1.5" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
              <rect x={x - 3} y="42" width="6" height="6" rx="1.5" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
            </React.Fragment>
          ))}
          {presetKey === 'imperial12' && (
            <>
              <rect x="4" y="24" width="6" height="6" rx="1.5" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
              <rect x="70" y="24" width="6" height="6" rx="1.5" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
            </>
          )}
          <rect x="12" y="15" width="56" height="24" rx="4" fill="#fdfaf4" stroke="#cabaa0" strokeWidth="1.2" />
          <line x1="20" y1="27" x2="60" y2="27" stroke="#779563" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'dance':
      return (
        <svg viewBox="0 0 56 56" className="w-10 h-10 mx-auto" aria-hidden="true">
          <rect x="8" y="8" width="40" height="40" rx="4" fill="#faf3e3" stroke="#e4c67a" strokeWidth="1.5" />
          <rect x="12" y="12" width="32" height="32" rx="2" fill="none" stroke="#d4af37" strokeWidth="0.9" strokeDasharray="2 2" />
          <text x="28" y="32" textAnchor="middle" fontSize="11" fontStyle="italic" fill="#9c7914" fontFamily="serif">
            J&amp;A
          </text>
        </svg>
      );
    case 'couple':
      return (
        <svg viewBox="0 0 64 52" className="w-11 h-9 mx-auto" aria-hidden="true">
          <rect x="20" y="8" width="9" height="8" rx="2" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
          <rect x="35" y="8" width="9" height="8" rx="2" fill="#efe6d5" stroke="#c3b297" strokeWidth="1" />
          <rect x="10" y="19" width="44" height="19" rx="3" fill="#fdfaf4" stroke="#cabaa0" strokeWidth="1.2" />
          <line x1="15" y1="35" x2="49" y2="35" stroke="#6d8b5a" strokeWidth="3.5" strokeLinecap="round" />
        </svg>
      );
    case 'bar':
      return (
        <svg viewBox="0 0 64 52" className="w-11 h-9 mx-auto" aria-hidden="true">
          <rect x="8" y="14" width="48" height="15" rx="3" fill="#9c7853" stroke="#6f5235" strokeWidth="1.2" />
          <rect x="10" y="16" width="44" height="10" rx="2" fill="#f7f4ee" />
          {[16, 26, 38, 48].map((x) => (
            <circle key={x} cx={x} cy="37" r="3.8" fill="#efe6d5" stroke="#9c7853" strokeWidth="1" />
          ))}
        </svg>
      );
    case 'buffet':
      return (
        <svg viewBox="0 0 64 52" className="w-11 h-9 mx-auto" aria-hidden="true">
          <rect x="8" y="15" width="48" height="22" rx="3" fill="#fdfaf4" stroke="#cabaa0" strokeWidth="1.2" />
          {[17, 32, 47].map((x) => (
            <rect key={x} x={x - 5} y="21" width="10" height="10" rx="2" fill="#d7d2c8" stroke="#999286" strokeWidth="0.9" />
          ))}
        </svg>
      );
    case 'photobooth':
      return (
        <svg viewBox="0 0 56 56" className="w-10 h-10 mx-auto" aria-hidden="true">
          <rect x="14" y="10" width="28" height="36" rx="4" fill="#f7eedd" stroke="#b68d54" strokeWidth="1.6" />
          <circle cx="28" cy="26" r="6" fill="#5c4632" />
          <circle cx="28" cy="26" r="2.6" fill="#e8d48b" />
        </svg>
      );
    case 'plant':
      return (
        <svg viewBox="0 0 52 52" className="w-10 h-10 mx-auto" aria-hidden="true">
          <circle cx="26" cy="26" r="14" fill="#4f7942" opacity="0.22" />
          <ellipse cx="26" cy="16" rx="5" ry="9" fill="#567d46" />
          <ellipse cx="26" cy="36" rx="5" ry="9" fill="#486e3a" />
          <ellipse cx="16" cy="26" rx="9" ry="5" fill="#5e8a4d" />
          <ellipse cx="36" cy="26" rx="9" ry="5" fill="#4f7942" />
          <circle cx="26" cy="26" r="4.5" fill="#3a5e2f" />
        </svg>
      );
    case 'stage':
      return (
        <svg viewBox="0 0 64 52" className="w-11 h-9 mx-auto" aria-hidden="true">
          <polygon points="8,10 56,10 56,36 48,44 16,44 8,36" fill="#b79772" stroke="#7d5f3e" strokeWidth="1.5" />
          <line x1="14" y1="20" x2="50" y2="20" stroke="#9f7f5a" strokeWidth="1" />
          <line x1="14" y1="29" x2="50" y2="29" stroke="#9f7f5a" strokeWidth="1" />
        </svg>
      );
    case 'lounge':
      return (
        <svg viewBox="0 0 64 52" className="w-11 h-9 mx-auto" aria-hidden="true">
          <rect x="8" y="22" width="30" height="18" rx="4" fill="#efe6d5" stroke="#b9a88e" strokeWidth="1.2" />
          <circle cx="46" cy="18" r="6" fill="#d9c6a8" stroke="#9f8969" strokeWidth="1" />
          <rect x="44" y="29" width="12" height="11" rx="3" fill="#efe6d5" stroke="#b9a88e" strokeWidth="1.1" />
        </svg>
      );
  }
}

export function Seating() {
  const {
    tables,
    guests,
    settings,
    upsertTable,
    renameTableWithGuests,
    deleteTable,
    clearAllTables,
    replaceTablesBatch,
    upsertGuest,
    showToast,
    confirmAction,
  } = useWedding();
  const { t, lang } = useLanguage();

  const [zoom, setZoom] = useState(0.78);
  const [is3D, setIs3D] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showSeatInitials, setShowSeatInitials] = useState(true);
  const [rightTab, setRightTab] = useState<'elements' | 'layout'>('elements');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [assignGuestId, setAssignGuestId] = useState('');

  const [dragState, setDragState] = useState<{ id: string; x: number; y: number } | null>(null);
  const [resizeState, setResizeState] = useState<{ id: string; w: number; h: number } | null>(null);
  const [rotateState, setRotateState] = useState<{ id: string; rotation: number } | null>(null);
  const [dropPreview, setDropPreview] = useState<{ x: number; y: number; presetKey: ElementPresetKey } | null>(null);
  const [undoStack, setUndoStack] = useState<TableElement[]>([]);
  const [redoStack, setRedoStack] = useState<TableElement[]>([]);

  const canvasViewportRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const pinchDistRef = useRef<number>(0);
  const draggingPresetRef = useRef<ElementPresetKey | null>(null);

  const selectedTable = useMemo(() => tables.find((t) => t.id === selectedId) || null, [tables, selectedId]);

  useEffect(() => {
    setNameDraft(selectedTable?.name || '');
  }, [selectedTable?.id, selectedTable?.name]);

  const seatingTables = useMemo(() => tables.filter((t) => !NO_SEAT_SHAPES.includes(t.shape)), [tables]);
  const totalSeats = useMemo(() => seatingTables.reduce((s, t) => s + (t.capacity || 0), 0), [seatingTables]);
  const placedCount = useMemo(() => guests.filter((g) => Boolean(g.table)).length, [guests]);
  const unassignedGuests = useMemo(() => guests.filter((g) => !g.table), [guests]);
  const coupleMonogram = useMemo(() => getCoupleMonogram(settings.coupleNames), [settings.coupleNames]);

  const sortedTables = useMemo(() => {
    // Render stages/estrades and dance floor underneath tables so Table d'honneur sits cleanly on estrade
    const rank = (shape: TableShape) => (shape === 'stage' ? 0 : shape === 'dance' ? 1 : 2);
    return [...tables].sort((a, b) => rank(a.shape) - rank(b.shape));
  }, [tables]);

  const handleZoom = (delta: number) => {
    setZoom((z) => Math.min(1.5, Math.max(0.42, Number((z + delta).toFixed(2)))));
  };

  const pushUndoSnapshot = useCallback((snapshot: TableElement) => {
    setUndoStack((prev) => [...prev.slice(-24), snapshot]);
    setRedoStack([]);
  }, []);

  const handleUndo = async () => {
    const prev = undoStack[undoStack.length - 1];
    if (!prev) return;
    const current = tables.find((tbl) => tbl.id === prev.id);
    setUndoStack((s) => s.slice(0, -1));
    if (current) setRedoStack((r) => [...r, current]);
    await upsertTable(prev);
    setSelectedId(prev.id);
    showToast(t('seating.undone'), 'info');
  };

  const handleRedo = async () => {
    const next = redoStack[redoStack.length - 1];
    if (!next) return;
    const current = tables.find((tbl) => tbl.id === next.id);
    setRedoStack((r) => r.slice(0, -1));
    if (current) setUndoStack((s) => [...s, current]);
    await upsertTable(next);
    setSelectedId(next.id);
    showToast(t('seating.redone'), 'info');
  };

  const nextAutoName = (key: ElementPresetKey, preset: PresetMeta): string => {
    if (preset.section === 'others') return translatePresetTitle(key, lang).title;
    const existingCount = seatingTables.length;
    const candidate = `Table ${existingCount + 1}`;
    const names = new Set(tables.map((tbl) => tbl.name.toLowerCase()));
    if (!names.has(candidate.toLowerCase())) return candidate;
    let n = existingCount + 2;
    while (names.has(`table ${n}`)) n++;
    return `Table ${n}`;
  };

  const addPresetAt = async (key: ElementPresetKey, dropX?: number, dropY?: number) => {
    const preset = ELEMENT_PRESETS[key];
    const idx = tables.length;
    const x =
      typeof dropX === 'number'
        ? Math.max(20, Math.min(920, Math.round(dropX - preset.w / 2)))
        : 160 + (idx % 5) * 45;
    const y =
      typeof dropY === 'number'
        ? Math.max(20, Math.min(720, Math.round(dropY - preset.h / 2)))
        : 140 + Math.floor(idx / 5) * 45;

    const created = await upsertTable({
      name: nextAutoName(key, preset),
      shape: preset.shape,
      capacity: preset.capacity,
      isCoupleTable: Boolean(preset.isCoupleTable),
      x,
      y,
      rotation: 0,
      w: preset.w,
      h: preset.h,
      color: preset.defaultColor,
      locked: false,
    });
    setSelectedId(created.id);
    showToast(t('seating.addedToRoom', { name: created.name }), 'success');
  };

  const toggleLock = async (table: TableElement) => {
    const nextLocked = !table.locked;
    pushUndoSnapshot(table);
    await upsertTable({ ...table, locked: nextLocked });
    showToast(
      t(nextLocked ? 'seating.lockedToast' : 'seating.unlockedToast', { name: table.name }),
      'info',
    );
  };

  const startDrag = (e: React.PointerEvent, table: TableElement) => {
    const targetEl = e.target as HTMLElement;
    if (
      targetEl.closest('[data-resize-handle="true"]') ||
      targetEl.closest('[data-rotate-handle="true"]') ||
      targetEl.closest('[data-lock-toggle="true"]')
    ) {
      return;
    }
    if (is3D) return;
    if (table.locked) {
      e.stopPropagation();
      setSelectedId(table.id);
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = table.x || 40;
    const origY = table.y || 40;
    let moved = false;
    let finalX = origX;
    let finalY = origY;

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / zoom;
      const dy = (ev.clientY - startY) / zoom;
      if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
      finalX = Math.max(0, Math.min(1020, Math.round(origX + dx)));
      finalY = Math.max(0, Math.min(780, Math.round(origY + dy)));
      setDragState({ id: table.id, x: finalX, y: finalY });
    };

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setDragState(null);
      setSelectedId(table.id);
      if (moved) {
        pushUndoSnapshot(table);
        await upsertTable({ ...table, x: finalX, y: finalY });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResize = (e: React.PointerEvent, table: TableElement) => {
    if (is3D || table.locked) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const origW = table.w || 110;
    const origH = table.h || 110;
    let finalW = origW;
    let finalH = origH;

    const onMove = (ev: PointerEvent) => {
      finalW = Math.max(40, Math.min(460, Math.round(origW + (ev.clientX - startX) / zoom)));
      finalH = Math.max(40, Math.min(380, Math.round(origH + (ev.clientY - startY) / zoom)));
      setResizeState({ id: table.id, w: finalW, h: finalH });
    };

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setResizeState(null);
      pushUndoSnapshot(table);
      await upsertTable({ ...table, w: finalW, h: finalH });
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startRotate = (e: React.PointerEvent, table: TableElement, boxW: number, boxH: number) => {
    if (is3D || table.locked) return;
    const rect = roomRef.current?.getBoundingClientRect();
    if (!rect) return;
    e.preventDefault();
    e.stopPropagation();
    const centerX = rect.left + ((table.x || 0) + boxW / 2) * zoom;
    const centerY = rect.top + ((table.y || 0) + boxH / 2) * zoom;
    let rotated = false;
    let finalRot = table.rotation || 0;

    const onMove = (ev: PointerEvent) => {
      const rad = Math.atan2(ev.clientY - centerY, ev.clientX - centerX);
      let deg = (rad * 180) / Math.PI + 90;
      if (ev.shiftKey) {
        deg = Math.round(deg / 15) * 15;
      } else {
        deg = Math.round(deg);
      }
      finalRot = ((deg % 360) + 360) % 360;
      rotated = true;
      setRotateState({ id: table.id, rotation: finalRot });
    };

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      setRotateState(null);
      setSelectedId(table.id);
      if (rotated && finalRot !== (table.rotation || 0)) {
        pushUndoSnapshot(table);
        await upsertTable({ ...table, rotation: finalRot });
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleAssignGuest = async () => {
    if (!selectedTable || !assignGuestId) return;
    const guest = guests.find((g) => g.id === assignGuestId);
    if (!guest) return;
    const occ = guests.filter((g) => g.table === selectedTable.name);
    const usedSeats = seatSlotsForGuests(occ).length;
    const need = guest.type === 'Couple' || guest.type === 'Mariés' || guest.type === 'Maries' ? 2 : 1;
    if (usedSeats + need > (selectedTable.capacity || 0)) {
      showToast(t('seating.notEnoughSeats'), 'error');
      return;
    }
    await upsertGuest({ ...guest, table: selectedTable.name });
    setAssignGuestId('');
    showToast(t('seating.assignedToast', { name: guest.name, table: selectedTable.name }), 'success');
  };

  const handleApplyModelLayout = async () => {
    const ok = await confirmAction({
      title: t('seating.modelTitle'),
      message: t('seating.modelMsg'),
      confirmLabel: t('seating.modelConfirm'),
    });
    if (!ok) return;
    await replaceTablesBatch(DEFAULT_TABLES);
    setSelectedId(null);
    showToast(t('seating.modelApplied'), 'success');
  };

  const handleCommitRename = async () => {
    if (!selectedTable) return;
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === selectedTable.name) {
      setNameDraft(selectedTable.name);
      return;
    }
    pushUndoSnapshot(selectedTable);
    await renameTableWithGuests(selectedTable, trimmed);
    showToast(t('seating.renamedToast', { name: trimmed }), 'success');
  };

  const roomDropCoords = (e: React.DragEvent): { x: number; y: number } => {
    const rect = roomRef.current?.getBoundingClientRect();
    if (!rect) return { x: 400, y: 300 };
    return {
      x: (e.clientX - rect.left) / zoom,
      y: (e.clientY - rect.top) / zoom,
    };
  };

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-luxury-title text-2xl sm:text-3xl font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('seating.title')}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('seating.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleApplyModelLayout}
            className="btn-secondary !min-h-[40px] !border-[#B88952]/55 !bg-gradient-to-b !from-[#FAF4EC] !to-[#F0E2CF] dark:!from-[#2F241E] dark:!to-[#211A17] !text-[#8F6534] dark:!text-[#D9B8A7]"
          >
            <Sparkles className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
            {t('seating.modelBtn')}
          </button>

          <button
            type="button"
            onClick={() => {
              exportSeatingPdf(settings.coupleNames, tables, guests, lang);
              showToast(t('seating.pdfToast'), 'success');
            }}
            className="btn-secondary !min-h-[40px]"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {t('common.exportPdf')}
          </button>

          <div
            role="group"
            aria-label={is3D ? t('seating.view3d') : t('seating.view2d')}
            className="inline-flex rounded-xl border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-[#F4EDE5]/80 dark:bg-[#1C1716] p-1 shadow-xs"
          >
            <button
              type="button"
              onClick={() => setIs3D(false)}
              aria-pressed={!is3D}
              className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                !is3D
                  ? 'acm-luxury-gradient text-[#F4EDE5] shadow-xs'
                  : 'text-[#6D5145] dark:text-[#D9B8A7] hover:text-[#171515] dark:hover:text-white'
              }`}
            >
              {t('seating.view2d')}
            </button>
            <button
              type="button"
              onClick={() => setIs3D(true)}
              aria-pressed={is3D}
              className={`min-h-[32px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-all cursor-pointer ${
                is3D
                  ? 'acm-terracotta-gradient text-white shadow-xs'
                  : 'text-[#6D5145] dark:text-[#D9B8A7] hover:text-[#171515] dark:hover:text-white'
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              {t('seating.view3d')}
            </button>
          </div>

          {tables.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  title: t('seating.clearTitle'),
                  message: t('seating.clearMsg', { count: tables.length }),
                  danger: true,
                });
                if (ok) {
                  await clearAllTables();
                  setSelectedId(null);
                  showToast(t('seating.cleared'), 'info');
                }
              }}
              className="btn-danger-outline !min-h-[40px] !px-3"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('seating.clear')}
            </button>
          )}
        </div>
      </div>

      {/* Main Split Workspace: Left Controls + Architectural Room + Right Catalog/Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Canvas Zone (8 cols) */}
        <div className="xl:col-span-8 space-y-4">
          <div className="relative rounded-2xl border border-[#D9B8A7]/70 dark:border-[#6D5145]/60 bg-gradient-to-br from-[#F9F4ED] via-[#F2E8DC] to-[#E8D8C6] dark:from-[#1D1816] dark:via-[#171515] dark:to-[#121010] overflow-hidden shadow-sm">
            {/* Floating Left Vertical Control Rail (desktop) / Top strip (mobile) */}
            <div className="flex sm:flex-col items-center justify-between sm:justify-start gap-2 sm:gap-3 p-2.5 sm:p-3 bg-gradient-to-b from-white/95 to-[#F4EDE5]/95 dark:from-[#29211F]/95 dark:to-[#171515]/95 backdrop-blur-md border-b sm:border-b-0 sm:border border-[#D9B8A7]/70 dark:border-[#6D5145]/60 sm:rounded-2xl sm:shadow-lg sm:absolute sm:left-3 sm:top-3 sm:z-30 sm:w-[96px] text-center">
              <div className="hidden sm:flex flex-col items-center gap-1 pb-2 border-b border-[#D9B8A7]/40 dark:border-[#6D5145]/40 w-full">
                <div className="h-8 w-8 rounded-lg bg-[#B88952]/15 flex items-center justify-center text-[#8F6534] dark:text-[#D9B8A7]">
                  <Move className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="text-[10px] leading-tight text-[#6D5145] dark:text-[#D9B8A7]/80">
                  {t('seating.dragHint')}
                </span>
              </div>

              <div className="flex sm:flex-col items-center gap-1.5 sm:pb-2 sm:border-b sm:border-[#D9B8A7]/40 sm:dark:border-[#6D5145]/40 sm:w-full">
                <span className="hidden sm:block text-[10px] font-semibold text-[#6D5145] dark:text-[#D9B8A7] uppercase tracking-wider">
                  {t('seating.zoom')}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleZoom(-0.1)}
                    aria-label={t('seating.zoomOut')}
                    className="h-8 w-8 rounded-lg border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-white dark:bg-[#1A1615] flex items-center justify-center hover:border-[#B88952] active:scale-95 transition cursor-pointer"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleZoom(0.1)}
                    aria-label={t('seating.zoomIn')}
                    className="h-8 w-8 rounded-lg border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-white dark:bg-[#1A1615] flex items-center justify-center hover:border-[#B88952] active:scale-95 transition cursor-pointer"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <span className="font-mono-code text-[11px] font-semibold text-[#171515] dark:text-[#F4EDE5]">
                  {Math.round(zoom * 100)}%
                </span>
              </div>

              <div className="flex sm:flex-col items-center gap-1.5 sm:w-full">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  className="min-h-[34px] sm:w-full inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#171515] dark:text-[#F4EDE5] hover:bg-[#D9B8A7]/25 dark:hover:bg-[#6D5145]/30 disabled:opacity-35 cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('seating.undo')}</span>
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  className="min-h-[34px] sm:w-full inline-flex items-center justify-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#171515] dark:text-[#F4EDE5] hover:bg-[#D9B8A7]/25 dark:hover:bg-[#6D5145]/30 disabled:opacity-35 cursor-pointer"
                >
                  <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t('seating.redo')}</span>
                </button>
              </div>
            </div>

            {/* Scrollable Floor Canvas Viewport */}
            <div
              ref={canvasViewportRef}
              className="w-full h-[500px] sm:h-[620px] overflow-auto p-4 sm:pl-[116px] sm:pt-5 touch-pan-x touch-pan-y"
              style={{ perspective: is3D ? '1300px' : 'none' }}
              onTouchStart={(e) => {
                if (e.touches.length === 2) {
                  pinchDistRef.current = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY,
                  );
                }
              }}
              onTouchMove={(e) => {
                if (e.touches.length === 2) {
                  const dist = Math.hypot(
                    e.touches[0].clientX - e.touches[1].clientX,
                    e.touches[0].clientY - e.touches[1].clientY,
                  );
                  if (pinchDistRef.current > 0) {
                    handleZoom((dist - pinchDistRef.current) / 260);
                  }
                  pinchDistRef.current = dist;
                }
              }}
            >
              <div
                style={{
                  width: 1080 * zoom,
                  height: 840 * zoom,
                  transition: 'transform 350ms ease',
                  transform: is3D ? 'rotateX(36deg) scale(0.92)' : 'none',
                  transformStyle: 'preserve-3d',
                }}
                className="mx-auto"
              >
                {/* Architectural Hardwood Room */}
                <div
                  ref={roomRef}
                  onDragOver={(e) => {
                    const hasPreset =
                      Boolean(draggingPresetRef.current) ||
                      e.dataTransfer.types.includes('application/x-acm-preset');
                    if (hasPreset) {
                      e.preventDefault();
                      const pos = roomDropCoords(e);
                      setDropPreview({
                        x: pos.x,
                        y: pos.y,
                        presetKey: draggingPresetRef.current || 'round10',
                      });
                    }
                  }}
                  onDragLeave={() => setDropPreview(null)}
                  onDrop={async (e) => {
                    e.preventDefault();
                    setDropPreview(null);
                    const preset = (e.dataTransfer.getData('application/x-acm-preset') ||
                      e.dataTransfer.getData('text/plain') ||
                      draggingPresetRef.current) as ElementPresetKey;
                    draggingPresetRef.current = null;
                    if (preset && ELEMENT_PRESETS[preset]) {
                      const pos = roomDropCoords(e);
                      await addPresetAt(preset, pos.x, pos.y);
                    }
                  }}
                  onClick={() => setSelectedId(null)}
                  style={{
                    width: 1080,
                    height: 840,
                    transform: `scale(${zoom})`,
                    transformOrigin: '0 0',
                    backgroundColor: '#e4cfb1',
                    backgroundImage: showGrid
                      ? 'linear-gradient(90deg, rgba(105,78,48,0.12) 1px, transparent 1px), linear-gradient(rgba(105,78,48,0.12) 1px, transparent 1px), repeating-linear-gradient(90deg, rgba(162,126,84,0.09) 0px, rgba(162,126,84,0.09) 1px, transparent 1px, transparent 42px)'
                      : 'repeating-linear-gradient(90deg, rgba(154,118,76,0.11) 0px, rgba(154,118,76,0.11) 1px, transparent 1px, transparent 44px), repeating-linear-gradient(0deg, rgba(255,255,255,0.08) 0px, rgba(255,255,255,0.08) 1px, transparent 1px, transparent 120px)',
                    backgroundSize: showGrid ? '40px 40px, 40px 40px, 44px 100%' : '44px 100%, 100% 120px',
                    boxShadow: 'inset 0 0 65px rgba(72,50,28,0.28), 0 18px 40px rgba(0,0,0,0.18)',
                  }}
                  className="relative border-[10px] border-[#4c4036] select-none overflow-hidden"
                >
                  {/* Architectural Perimeter Windows, Doors & Warm Wall Sconces */}
                  <div className="pointer-events-none absolute inset-0 z-0">
                    {/* Top wall windows & double entrance doors behind estrade */}
                    <div className="absolute top-0 left-[210px] w-24 h-2 bg-[#f5efe6] border-x border-b border-stone-500" />
                    <div className="absolute top-0 right-[210px] w-24 h-2 bg-[#f5efe6] border-x border-b border-stone-500" />
                    {/* Back double doors */}
                    <svg className="absolute top-0 left-1/2 -translate-x-1/2" width="110" height="46" viewBox="0 0 110 46">
                      <line x1="15" y1="2" x2="55" y2="2" stroke="#4c4036" strokeWidth="3" />
                      <path d="M15,2 A40,40 0 0,0 55,42" fill="none" stroke="#78634d" strokeWidth="1.2" strokeDasharray="3 2" />
                      <path d="M95,2 A40,40 0 0,1 55,42" fill="none" stroke="#78634d" strokeWidth="1.2" strokeDasharray="3 2" />
                      <line x1="55" y1="2" x2="55" y2="42" stroke="#78634d" strokeWidth="1.5" />
                    </svg>

                    {/* Left wall double entrance door swing */}
                    <svg className="absolute left-0 top-[210px]" width="48" height="106" viewBox="0 0 48 106">
                      <path d="M2,10 A40,40 0 0,1 42,50" fill="none" stroke="#78634d" strokeWidth="1.3" />
                      <path d="M2,96 A40,40 0 0,0 42,56" fill="none" stroke="#78634d" strokeWidth="1.3" />
                      <line x1="2" y1="53" x2="42" y2="53" stroke="#78634d" strokeWidth="1.2" strokeDasharray="3 3" />
                    </svg>

                    {/* Right wall tall window & bottom double doors */}
                    <div className="absolute right-0 bottom-[120px] w-2 h-28 bg-[#f5efe6] border-y border-l border-stone-500" />
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-36 h-2 bg-[#f5efe6]/80 border-x border-t border-stone-600" />

                    {/* Warm perimeter sconce light dots */}
                    {[
                      { top: 10, left: 165 },
                      { top: 10, left: 325 },
                      { top: 10, right: 325 },
                      { top: 10, right: 165 },
                      { bottom: 10, left: 260 },
                      { bottom: 10, left: 460 },
                      { bottom: 10, right: 390 },
                      { left: 10, top: 135 },
                      { left: 10, top: 380 },
                      { left: 10, top: 530 },
                      { right: 10, top: 135 },
                      { right: 10, top: 360 },
                      { right: 10, top: 530 },
                    ].map((pos, idx) => (
                      <span
                        key={idx}
                        style={pos}
                        className="absolute h-2.5 w-2.5 rounded-full bg-[#fff8dc] shadow-[0_0_16px_6px_rgba(255,220,130,0.85)]"
                      />
                    ))}
                  </div>

                  {/* Drag-from-catalog luxury gold drop preview */}
                  {dropPreview && (
                    <div
                      style={{
                        left: dropPreview.x - ELEMENT_PRESETS[dropPreview.presetKey].w / 2,
                        top: dropPreview.y - ELEMENT_PRESETS[dropPreview.presetKey].h / 2,
                        width: ELEMENT_PRESETS[dropPreview.presetKey].w,
                        height: ELEMENT_PRESETS[dropPreview.presetKey].h,
                        borderRadius:
                          ELEMENT_PRESETS[dropPreview.presetKey].shape === 'round' ||
                          ELEMENT_PRESETS[dropPreview.presetKey].shape === 'oval'
                            ? '9999px'
                            : '12px',
                      }}
                      className="pointer-events-none absolute z-40 bg-[#B88952]/35 border-2 border-dashed border-[#B88952] shadow-lg"
                    />
                  )}

                  {/* Floor Plan Items */}
                  {sortedTables.map((tbl) => {
                    const isSelected = tbl.id === selectedId;
                    const posX = dragState?.id === tbl.id ? dragState.x : tbl.x;
                    const posY = dragState?.id === tbl.id ? dragState.y : tbl.y;
                    const tableW = resizeState?.id === tbl.id ? resizeState.w : tbl.w || 110;
                    const tableH = resizeState?.id === tbl.id ? resizeState.h : tbl.h || 110;
                    const isNoSeat = NO_SEAT_SHAPES.includes(tbl.shape);
                    const margin = isNoSeat ? 22 : 40;
                    const boxW = tableW + margin * 2;
                    const boxH = tableH + margin * 2;
                    const cap = isNoSeat ? 0 : tbl.capacity || 0;
                    const occ = guests.filter((g) => g.table === tbl.name);
                    const slots = seatSlotsForGuests(occ);
                    const chairs = computeChairPositions(tbl.shape, cap, tableW, tableH, margin);
                    const cloth = getClothColors(tbl.color);

                    const isLocked = Boolean(tbl.locked);
                    const currentRot = rotateState?.id === tbl.id ? rotateState.rotation : tbl.rotation || 0;
                    const zClass = isSelected
                      ? 'z-30'
                      : tbl.shape === 'stage'
                        ? 'z-[5]'
                        : tbl.shape === 'dance'
                          ? 'z-[8]'
                          : 'z-10';

                    return (
                      <div
                        key={tbl.id}
                        role="button"
                        tabIndex={0}
                        aria-label={`${tbl.name}${!isNoSeat ? ` (${slots.length}/${cap})` : ''}${isLocked ? ` · ${t('seating.lockedBadge')}` : ''}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(tbl.id);
                        }}
                        onPointerDown={(e) => startDrag(e, tbl)}
                        onWheel={(e) => {
                          if (is3D || isLocked) return;
                          e.preventDefault();
                          const nextRot = ((tbl.rotation || 0) + (e.deltaY > 0 ? 15 : -15) + 360) % 360;
                          pushUndoSnapshot(tbl);
                          upsertTable({ ...tbl, rotation: nextRot });
                        }}
                        style={{
                          left: posX,
                          top: posY,
                          width: boxW,
                          height: boxH,
                          transform: `rotate(${currentRot}deg)`,
                        }}
                        className={`absolute touch-none ${
                          isLocked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
                        } rounded-2xl transition-shadow ${zClass} ${
                          isSelected
                            ? isLocked
                              ? 'ring-2 ring-amber-500 bg-amber-500/10'
                              : 'ring-2 ring-[#B88952] bg-[#B88952]/12'
                            : ''
                        }`}
                      >
                        {/* 1. ESTRADE / STAGE */}
                        {tbl.shape === 'stage' && (
                          <div
                            style={{
                              left: margin,
                              top: margin,
                              width: tableW,
                              height: tableH,
                              clipPath: 'polygon(0 0, 100% 0, 100% 78%, 92% 100%, 8% 100%, 0 78%)',
                              background:
                                'repeating-linear-gradient(0deg, #b89872 0px, #b89872 16px, #a5845f 17px, #b89872 18px)',
                            }}
                            className="absolute border-2 border-[#7b5d3f] shadow-lg pointer-events-none flex items-end justify-between px-4 pb-2"
                          >
                            {/* Decorative floral garlands flanking top edge */}
                            <div className="absolute top-1.5 left-4 flex gap-1 opacity-90">
                              <span className="h-3.5 w-16 rounded-full bg-[#4e6f3d] border border-[#3a572c] block" />
                              <span className="h-2.5 w-2.5 rounded-full bg-white -ml-3 mt-0.5 block" />
                            </div>
                            <div className="absolute top-1.5 right-4 flex gap-1 opacity-90">
                              <span className="h-2.5 w-2.5 rounded-full bg-white -mr-3 mt-0.5 z-10 block" />
                              <span className="h-3.5 w-16 rounded-full bg-[#4e6f3d] border border-[#3a572c] block" />
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-widest text-[#3b2917]/75 mx-auto">
                              {tbl.name}
                            </span>
                          </div>
                        )}

                        {/* 2. DANCE FLOOR WITH FAIRY LIGHTS & COUPLE MONOGRAM */}
                        {tbl.shape === 'dance' && (
                          <div
                            style={{
                              left: margin,
                              top: margin,
                              width: tableW,
                              height: tableH,
                              background:
                                'radial-gradient(circle at center, #fdf9ef 0%, #f5ebd4 70%, #eadbb9 100%)',
                              boxShadow: '0 0 28px rgba(255,228,150,0.55), inset 0 0 24px rgba(201,162,39,0.18)',
                            }}
                            className="absolute rounded-md border border-[#d6b56d] pointer-events-none flex flex-col items-center justify-center overflow-hidden"
                          >
                            {/* Fairy light perimeter dots */}
                            <div className="absolute inset-1.5 border border-[#e3c373]/70 rounded-xs" />
                            {Array.from({ length: 14 }).map((_, i) => (
                              <React.Fragment key={`tb-${i}`}>
                                <span
                                  style={{ left: `${4 + i * 7.1}%`, top: 2 }}
                                  className="absolute h-2 w-2 rounded-full bg-[#fffbe6] shadow-[0_0_8px_3px_rgba(255,214,102,0.9)]"
                                />
                                <span
                                  style={{ left: `${4 + i * 7.1}%`, bottom: 2 }}
                                  className="absolute h-2 w-2 rounded-full bg-[#fffbe6] shadow-[0_0_8px_3px_rgba(255,214,102,0.9)]"
                                />
                              </React.Fragment>
                            ))}
                            {Array.from({ length: 10 }).map((_, i) => (
                              <React.Fragment key={`lr-${i}`}>
                                <span
                                  style={{ top: `${7 + i * 9.5}%`, left: 2 }}
                                  className="absolute h-2 w-2 rounded-full bg-[#fffbe6] shadow-[0_0_8px_3px_rgba(255,214,102,0.9)]"
                                />
                                <span
                                  style={{ top: `${7 + i * 9.5}%`, right: 2 }}
                                  className="absolute h-2 w-2 rounded-full bg-[#fffbe6] shadow-[0_0_8px_3px_rgba(255,214,102,0.9)]"
                                />
                              </React.Fragment>
                            ))}

                            <div className="font-script text-4xl sm:text-5xl text-[#9c7914] tracking-wide drop-shadow-xs">
                              {coupleMonogram}
                            </div>
                            <svg width="110" height="14" viewBox="0 0 110 14" aria-hidden="true" className="mt-1 opacity-80">
                              <path d="M5,7 Q30,2 55,7 Q80,12 105,7" fill="none" stroke="#b6902e" strokeWidth="1.3" />
                              <circle cx="55" cy="7" r="2.2" fill="#b6902e" />
                            </svg>
                          </div>
                        )}

                        {/* 3. BAR WITH STOOLS */}
                        {tbl.shape === 'bar' && (
                          <div
                            style={{ left: margin, top: margin, width: tableW, height: tableH }}
                            className="absolute pointer-events-none"
                          >
                            <div className="h-[58%] w-full rounded-md bg-[#7c5d41] border-2 border-[#593f28] p-1 shadow-md flex items-center justify-between px-3">
                              <div className="h-full w-full rounded-xs bg-[#f7f4ee] flex items-center justify-around px-2">
                                <span className="h-4 w-4 rounded-full border border-amber-700/40 bg-amber-100/70" />
                                <span className="h-3.5 w-3.5 rounded-full border border-emerald-700/40 bg-emerald-100/70" />
                                <span className="text-[10px] font-bold uppercase tracking-wider text-stone-700">
                                  {tbl.name}
                                </span>
                                <span className="h-4 w-4 rounded-full border border-amber-700/40 bg-amber-100/70" />
                                <span className="h-3.5 w-6 rounded-sm bg-stone-200 border border-stone-300" />
                              </div>
                            </div>
                            {/* 4 Bar stools */}
                            <div className="flex justify-around px-4 mt-1.5">
                              {[0, 1, 2, 3].map((s) => (
                                <span
                                  key={s}
                                  className="h-5 w-5 rounded-full bg-[#efe6d5] border-2 border-[#7c5d41] shadow-xs block"
                                />
                              ))}
                            </div>
                          </div>
                        )}

                        {/* 4. BUFFET */}
                        {tbl.shape === 'buffet' && (
                          <div
                            style={{ left: margin, top: margin, width: tableW, height: tableH, backgroundColor: cloth.bg }}
                            className="absolute rounded-md border-2 border-[#cabaa0] shadow-md pointer-events-none flex items-center justify-around px-3"
                          >
                            {[0, 1, 2].map((i) => (
                              <div key={i} className="h-7 w-10 rounded-xs bg-stone-200 border border-stone-400 shadow-inner" />
                            ))}
                            <span className="absolute -bottom-4 text-[10px] font-bold text-stone-700 bg-white/80 px-1.5 rounded">
                              {tbl.name}
                            </span>
                          </div>
                        )}

                        {/* 5. PHOTOBOOTH */}
                        {tbl.shape === 'photobooth' && (
                          <div
                            style={{ left: margin, top: margin, width: tableW, height: tableH }}
                            className="absolute rounded-lg bg-[#f8f1e4]/90 border-2 border-[#8f6d47] shadow-md pointer-events-none flex flex-col items-center justify-center p-2"
                          >
                            <div className="w-full h-2.5 rounded-full bg-[#6d4f32] mb-1.5" />
                            <div className="h-8 w-8 rounded-full bg-stone-800 border-2 border-[#c9a227] flex items-center justify-center">
                              <span className="h-3 w-3 rounded-full bg-[#e8d48b] block" />
                            </div>
                            <span className="text-[10px] font-bold text-stone-800 mt-1">{tbl.name}</span>
                          </div>
                        )}

                        {/* 6. LOUNGE NOOK */}
                        {tbl.shape === 'lounge' && (
                          <div
                            style={{ left: margin, top: margin, width: tableW, height: tableH }}
                            className="absolute pointer-events-none"
                          >
                            {/* Rug */}
                            <div className="absolute inset-0 rounded-xl bg-[#f1e7d6]/70 border border-[#cbb99b]" />
                            {/* Cream Sofa */}
                            <div className="absolute left-2 bottom-2 w-[62%] h-[48%] rounded-lg bg-[#f9f4eb] border-2 border-[#bfa98a] shadow-sm">
                              <div className="h-2.5 w-full bg-[#e5d8c3] rounded-t-md" />
                            </div>
                            {/* Coffee Table */}
                            <div className="absolute right-8 top-3 h-11 w-11 rounded-full bg-[#c9b18f] border-2 border-[#8c704c] shadow-sm" />
                            {/* Accent Armchair */}
                            <div className="absolute right-2 bottom-3 h-11 w-11 rounded-lg bg-[#f9f4eb] border-2 border-[#bfa98a] shadow-sm" />
                            <span className="absolute top-1.5 left-3 text-[9px] font-bold uppercase tracking-wider text-stone-600">
                              {tbl.name}
                            </span>
                          </div>
                        )}

                        {/* 7. PLANT */}
                        {tbl.shape === 'plant' && (
                          <div
                            style={{ left: margin, top: margin, width: tableW, height: tableH }}
                            className="absolute pointer-events-none flex items-center justify-center"
                          >
                            <svg viewBox="0 0 60 60" className="w-full h-full drop-shadow-sm" aria-hidden="true">
                              <circle cx="30" cy="30" r="24" fill="#3a5f2d" opacity="0.25" />
                              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, idx) => (
                                <ellipse
                                  key={idx}
                                  cx="30"
                                  cy="14"
                                  rx="7"
                                  ry="13"
                                  transform={`rotate(${deg} 30 30)`}
                                  fill={idx % 2 === 0 ? '#4e7b3f' : '#3d6831'}
                                />
                              ))}
                              <circle cx="30" cy="30" r="6" fill="#2d4c23" />
                            </svg>
                          </div>
                        )}

                        {/* 8. SEATING TABLES (round, oval, rect, imperial, couple) */}
                        {!isNoSeat && (
                          <>
                            {/* Chairs positioned around the table */}
                            {chairs.map((ch, idx) => {
                              const guest = slots[idx];
                              const isCoupleGuest =
                                guest && (guest.type === 'Couple' || guest.type === 'Mariés' || guest.type === 'Maries');
                              const seatBg = guest
                                ? isCoupleGuest
                                  ? '#b91c1c'
                                  : '#15803d'
                                : '#f7f1e6';
                              const seatBorder = guest
                                ? isCoupleGuest
                                  ? '#7f1d1d'
                                  : '#14532d'
                                : '#c4b397';

                              return (
                                <div
                                  key={idx}
                                  title={guest ? `${guest.name} (${translateGuestType(guest.type, lang)})` : t('seating.freeLegend')}
                                  style={{
                                    left: ch.x - 10,
                                    top: ch.y - 10,
                                    width: 20,
                                    height: 20,
                                    transform: `rotate(${ch.deg}deg)`,
                                    backgroundColor: seatBg,
                                    borderColor: seatBorder,
                                  }}
                                  className="absolute rounded-b-md rounded-t-full border-2 shadow-xs pointer-events-none flex items-center justify-center"
                                >
                                  {/* Chair backrest bar */}
                                  <span
                                    style={{ backgroundColor: seatBorder }}
                                    className="absolute -top-0.5 left-1 right-1 h-1 rounded-full block"
                                  />
                                  {guest && showSeatInitials && (
                                    <span
                                      style={{ transform: `rotate(${-ch.deg}deg)` }}
                                      className="text-[8px] font-bold text-white leading-none"
                                    >
                                      {guest.name.charAt(0).toUpperCase()}
                                    </span>
                                  )}
                                </div>
                              );
                            })}

                            {/* Draped Tablecloth Surface */}
                            <div
                              style={{
                                left: margin,
                                top: margin,
                                width: tableW,
                                height: tableH,
                                backgroundColor: cloth.bg,
                                borderColor: cloth.border,
                                borderRadius:
                                  tbl.shape === 'round' || tbl.shape === 'oval'
                                    ? '9999px'
                                    : tbl.shape === 'couple'
                                      ? '6px'
                                      : '8px',
                                boxShadow: '0 6px 14px rgba(60,42,20,0.22)',
                              }}
                              className="absolute border-2 flex flex-col items-center justify-center pointer-events-none overflow-hidden"
                            >
                              {/* Inner tablecloth fold border */}
                              <div
                                style={{
                                  borderColor: cloth.inner,
                                  borderRadius:
                                    tbl.shape === 'round' || tbl.shape === 'oval' ? '9999px' : '4px',
                                }}
                                className="absolute inset-1.5 border"
                              />

                              {/* Centerpiece Floral Design */}
                              {tbl.shape === 'round' && (
                                <div className="opacity-85">
                                  <FloralCenterpieceSvg size={38} />
                                </div>
                              )}
                              {tbl.shape === 'oval' && (
                                <div className="flex items-center gap-3 opacity-85">
                                  <FloralCenterpieceSvg size={30} />
                                  <FloralCenterpieceSvg size={30} />
                                </div>
                              )}
                              {(tbl.shape === 'rect' || tbl.shape === 'imperial') && (
                                <div className="flex items-center gap-2 opacity-85">
                                  <FloralCenterpieceSvg size={26} />
                                  <FloralCenterpieceSvg size={28} />
                                  {tbl.shape === 'imperial' && <FloralCenterpieceSvg size={26} />}
                                </div>
                              )}
                              {tbl.shape === 'couple' && (
                                <div className="absolute bottom-1 left-4 right-4 h-3 rounded-full bg-[#5b7b48]/85 flex items-center justify-around px-2">
                                  <span className="h-2 w-2 rounded-full bg-white block" />
                                  <span className="h-2.5 w-2.5 rounded-full bg-[#fff7e6] block" />
                                  <span className="h-2 w-2 rounded-full bg-white block" />
                                  <span className="h-2.5 w-2.5 rounded-full bg-[#fff7e6] block" />
                                  <span className="h-2 w-2 rounded-full bg-white block" />
                                </div>
                              )}

                              {/* Crisp Table Name & Seat Counter */}
                              <div
                                style={{
                                  backgroundColor:
                                    tbl.color === '#0d7377' ? 'rgba(9,83,86,0.78)' : 'rgba(255,253,248,0.88)',
                                }}
                                className="relative z-10 px-2 py-0.5 rounded-md text-center max-w-[90%] shadow-2xs"
                              >
                                <div
                                  style={{ color: cloth.text }}
                                  className="text-[11px] font-bold leading-tight truncate"
                                >
                                  {tbl.name}
                                </div>
                                <div
                                  style={{ color: cloth.subText }}
                                  className="text-[9px] font-mono-code font-semibold leading-tight"
                                >
                                  {slots.length}/{cap}
                                </div>
                              </div>
                            </div>
                          </>
                        )}

                        {/* Lock indicator badge on locked elements */}
                        {isLocked && (
                          <button
                            type="button"
                            data-lock-toggle="true"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLock(tbl);
                            }}
                            title={t('seating.unlockElement')}
                            aria-label={`${t('seating.unlockElement')} ${tbl.name}`}
                            style={{ transform: `rotate(${-currentRot}deg)` }}
                            className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-amber-500 text-stone-950 border-2 border-white shadow-md flex items-center justify-center z-40 cursor-pointer hover:bg-amber-400 transition"
                          >
                            <Lock className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}

                        {/* Interactive Rotation Handle & Resize Handle when selected and unlocked */}
                        {isSelected && !is3D && !isLocked && (
                          <>
                            {/* Top Rotation Stem + Knob */}
                            <div
                              className="absolute left-1/2 -translate-x-1/2 -top-8 flex flex-col items-center z-40"
                            >
                              {rotateState?.id === tbl.id && (
                                <span
                                  style={{ transform: `rotate(${-currentRot}deg)` }}
                                  className="mb-1 px-1.5 py-0.5 rounded bg-stone-900 text-white text-[10px] font-mono-code font-bold shadow pointer-events-none"
                                >
                                  {currentRot}°
                                </span>
                              )}
                              <button
                                type="button"
                                data-rotate-handle="true"
                                onPointerDown={(e) => startRotate(e, tbl, boxW, boxH)}
                                title={t('seating.dragToRotate')}
                                aria-label={t('seating.dragToRotate')}
                                className="h-6 w-6 rounded-full bg-[#B88952] hover:bg-[#A66E4F] text-[#171515] border-2 border-white shadow-md flex items-center justify-center cursor-grab active:cursor-grabbing touch-none"
                              >
                                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <div className="w-0.5 h-2.5 bg-[#B88952]" />
                            </div>

                            {/* Quick Lock Button on top-left when selected */}
                            <button
                              type="button"
                              data-lock-toggle="true"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLock(tbl);
                              }}
                              title={t('seating.lockElement')}
                              aria-label={`${t('seating.lockElement')} ${tbl.name}`}
                              style={{ transform: `rotate(${-currentRot}deg)` }}
                              className="absolute -top-2 -left-2 h-6 w-6 rounded-full bg-white text-[#171515] border border-[#D9B8A7] shadow-md flex items-center justify-center z-40 cursor-pointer hover:border-[#B88952] hover:text-[#8F6534] transition"
                            >
                              <Unlock className="h-3 w-3" aria-hidden="true" />
                            </button>

                            {/* Resize Handle */}
                            <div
                              data-resize-handle="true"
                              onPointerDown={(e) => startResize(e, tbl)}
                              style={{
                                left: margin + tableW - 10,
                                top: margin + tableH - 10,
                              }}
                              className="absolute h-5 w-5 rounded-full bg-[#6D5145] border-2 border-white shadow cursor-nwse-resize touch-none z-40"
                            />
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Summary Bar */}
          <div className="acm-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7] uppercase tracking-wider font-semibold">{t('seating.room')}</div>
                <div className="font-luxury-title text-base font-bold tabular-nums text-[#171515] dark:text-[#F4EDE5]">120 m²</div>
              </div>
              <div className="h-7 w-px bg-[#D9B8A7]/50 dark:bg-[#6D5145]/50" />
              <div>
                <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7] uppercase tracking-wider font-semibold">{t('seating.placed')}</div>
                <div className="font-luxury-title text-base font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                  {placedCount} / {totalSeats}
                </div>
              </div>
              <div className="h-7 w-px bg-[#D9B8A7]/50 dark:bg-[#6D5145]/50" />
              <div>
                <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7] uppercase tracking-wider font-semibold">{t('seating.tables')}</div>
                <div className="font-luxury-title text-base font-bold tabular-nums text-[#171515] dark:text-[#F4EDE5]">{seatingTables.length}</div>
              </div>
              <div className="h-7 w-px bg-[#D9B8A7]/50 dark:bg-[#6D5145]/50 hidden sm:block" />
              <div className="hidden sm:block">
                <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7] uppercase tracking-wider font-semibold">{t('seating.toPlace')}</div>
                <div className="font-luxury-title text-base font-bold tabular-nums text-[#8F6534] dark:text-[#D9B8A7]">
                  {unassignedGuests.length}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs text-[#6D5145] dark:text-[#D9B8A7]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-700" /> {t('seating.coupleLegend')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-700" /> {t('seating.singleLegend')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#efe6d5] border border-stone-400" /> {t('seating.freeLegend')}
              </span>
            </div>
          </div>
        </div>

        {/* Right Panel: Catalog Tabs + Selected Table Inspector (4 cols) */}
        <aside className="xl:col-span-4 space-y-4">
          <div className="acm-card overflow-hidden">
            {/* Tabs: Éléments | Disposition */}
            <div className="grid grid-cols-2 border-b border-[#D9B8A7]/50 dark:border-[#6D5145]/50">
              <button
                type="button"
                onClick={() => setRightTab('elements')}
                className={`min-h-[44px] text-sm font-semibold border-b-2 transition cursor-pointer ${
                  rightTab === 'elements'
                    ? 'border-[#B88952] text-[#8F6534] dark:text-[#D9B8A7] bg-[#B88952]/8'
                    : 'border-transparent text-[#6D5145] dark:text-[#D9B8A7]/70 hover:text-[#171515] dark:hover:text-[#F4EDE5]'
                }`}
              >
                {t('seating.tabElements')}
              </button>
              <button
                type="button"
                onClick={() => setRightTab('layout')}
                className={`min-h-[44px] text-sm font-semibold border-b-2 transition cursor-pointer ${
                  rightTab === 'layout'
                    ? 'border-[#B88952] text-[#8F6534] dark:text-[#D9B8A7] bg-[#B88952]/8'
                    : 'border-transparent text-[#6D5145] dark:text-[#D9B8A7]/70 hover:text-[#171515] dark:hover:text-[#F4EDE5]'
                }`}
              >
                {t('seating.tabLayout')}
              </button>
            </div>

            {rightTab === 'elements' ? (
              <div className="p-4 space-y-5 max-h-[430px] overflow-y-auto">
                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7] mb-2.5">
                    {t('seating.tables')}
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.entries(ELEMENT_PRESETS) as Array<[ElementPresetKey, PresetMeta]>)
                      .filter(([, meta]) => meta.section === 'tables')
                      .map(([key]) => {
                        const loc = translatePresetTitle(key, lang);
                        return (
                          <button
                            key={key}
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              draggingPresetRef.current = key;
                              e.dataTransfer.setData('application/x-acm-preset', key);
                              e.dataTransfer.setData('text/plain', key);
                            }}
                            onDragEnd={() => {
                              draggingPresetRef.current = null;
                              setDropPreview(null);
                            }}
                            onClick={() => addPresetAt(key)}
                            className="rounded-xl border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] hover:border-[#B88952] p-2 text-center active:scale-[0.98] transition cursor-pointer group"
                          >
                            <PresetThumbnail presetKey={key} />
                            <div className="mt-1 text-[11px] font-semibold text-[#171515] dark:text-[#F4EDE5] leading-tight">
                              {loc.title}
                            </div>
                            {loc.subtitle && (
                              <div className="text-[10px] text-[#6D5145] dark:text-[#D9B8A7]/75">{loc.subtitle}</div>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>

                <div>
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7] mb-2.5">
                    {t('seating.others')}
                  </h2>
                  <div className="grid grid-cols-3 gap-2">
                    {(Object.entries(ELEMENT_PRESETS) as Array<[ElementPresetKey, PresetMeta]>)
                      .filter(([, meta]) => meta.section === 'others')
                      .map(([key]) => {
                        const loc = translatePresetTitle(key, lang);
                        return (
                          <button
                            key={key}
                            type="button"
                            draggable
                            onDragStart={(e) => {
                              draggingPresetRef.current = key;
                              e.dataTransfer.setData('application/x-acm-preset', key);
                              e.dataTransfer.setData('text/plain', key);
                            }}
                            onDragEnd={() => {
                              draggingPresetRef.current = null;
                              setDropPreview(null);
                            }}
                            onClick={() => addPresetAt(key)}
                            className="rounded-xl border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] hover:border-[#B88952] p-2 text-center active:scale-[0.98] transition cursor-pointer"
                          >
                            <PresetThumbnail presetKey={key} />
                            <div className="mt-1 text-[11px] font-semibold text-[#171515] dark:text-[#F4EDE5] leading-tight">
                              {loc.title}
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-4 space-y-4">
                <div className="rounded-xl border border-[#B88952]/45 bg-gradient-to-br from-[#FAF3E8] to-[#F1DFC6] dark:from-[#32261C] dark:to-[#221A15] p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#8F6534] dark:text-[#D9B8A7]">
                    <Layers className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                    {t('seating.layoutTitle')}
                  </div>
                  <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
                    {t('seating.layoutDesc')}
                  </p>
                  <button
                    type="button"
                    onClick={handleApplyModelLayout}
                    className="btn-primary !w-full !min-h-[40px] !text-xs"
                  >
                    {t('seating.applyModel')}
                  </button>
                </div>

                <div className="space-y-2.5">
                  <label className="flex items-center justify-between gap-2 text-sm cursor-pointer">
                    <span className="inline-flex items-center gap-2 text-[#171515] dark:text-[#F4EDE5]">
                      <Grid3X3 className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                      {t('seating.showGrid')}
                    </span>
                    <input
                      type="checkbox"
                      checked={showGrid}
                      onChange={(e) => setShowGrid(e.target.checked)}
                      className="h-4 w-4 accent-[#B88952]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-sm cursor-pointer">
                    <span className="inline-flex items-center gap-2 text-[#171515] dark:text-[#F4EDE5]">
                      <Users className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                      {t('seating.showInitials')}
                    </span>
                    <input
                      type="checkbox"
                      checked={showSeatInitials}
                      onChange={(e) => setShowSeatInitials(e.target.checked)}
                      className="h-4 w-4 accent-[#B88952]"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setZoom(0.78)}
                    className="btn-secondary !w-full !min-h-[38px] !text-xs"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('seating.resetZoom')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Selected Table / Element Inspector */}
          <div className="acm-card p-4 space-y-4">
            {!selectedTable ? (
              <div className="py-6 text-center space-y-2 text-[#6D5145] dark:text-[#D9B8A7]/75">
                <Users className="h-7 w-7 mx-auto opacity-45 text-[#B88952]" aria-hidden="true" />
                <p className="text-xs">
                  {t('seating.emptyInspector')}
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2 border-b border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pb-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-luxury-title text-sm font-bold text-[#171515] dark:text-[#F4EDE5] truncate">
                        {t('seating.selectedTable')}
                      </span>
                      {selectedTable.locked && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 text-[10px] font-bold">
                          <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                          {t('seating.lockedBadge')}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
                      {translateShapeLabel(selectedTable.shape, selectedTable.capacity, lang)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleLock(selectedTable)}
                      title={selectedTable.locked ? t('seating.unlockElement') : t('seating.lockElement')}
                      aria-label={selectedTable.locked ? t('seating.unlockElement') : t('seating.lockElement')}
                      aria-pressed={Boolean(selectedTable.locked)}
                      className={`btn-icon !p-1.5 border transition ${
                        selectedTable.locked
                          ? 'border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                          : 'border-[#D9B8A7]/80 dark:border-[#6D5145]/75 hover:border-[#B88952]'
                      }`}
                    >
                      {selectedTable.locked ? (
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedTable.locked)}
                      onClick={() => {
                        pushUndoSnapshot(selectedTable);
                        upsertTable({ ...selectedTable, rotation: ((selectedTable.rotation || 0) - 15 + 360) % 360 });
                      }}
                      title={t('seating.rotateLeft')}
                      aria-label={t('seating.rotateLeft')}
                      className="btn-icon !p-1.5 border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 hover:border-[#B88952] disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedTable.locked)}
                      onClick={() => {
                        pushUndoSnapshot(selectedTable);
                        upsertTable({ ...selectedTable, rotation: ((selectedTable.rotation || 0) + 15) % 360 });
                      }}
                      title={t('seating.rotateRight')}
                      aria-label={t('seating.rotateRight')}
                      className="btn-icon !p-1.5 border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 hover:border-[#B88952] disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(selectedTable.locked)}
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: t('seating.deleteTitle', { name: selectedTable.name }),
                          message: t('seating.deleteMsg'),
                          danger: true,
                        });
                        if (ok) {
                          await deleteTable(selectedTable);
                          setSelectedId(null);
                          showToast(t('seating.deletedToast', { name: selectedTable.name }), 'info');
                        }
                      }}
                      aria-label={`${t('common.delete')} ${selectedTable.name}`}
                      className="btn-icon !p-1.5 border border-red-200 dark:border-red-900 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-35 disabled:cursor-not-allowed"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {selectedTable.locked && (
                  <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                    <span className="leading-snug">{t('seating.lockedNotice')}</span>
                    <button
                      type="button"
                      onClick={() => toggleLock(selectedTable)}
                      className="shrink-0 font-bold underline cursor-pointer"
                    >
                      {t('seating.unlockElement')}
                    </button>
                  </div>
                )}

                {/* Rotation slider + quick angle control for ALL elements */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#6D5145] dark:text-[#D9B8A7]">
                      {t('seating.rotationAngle')}
                    </span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-code text-xs font-bold text-[#171515] dark:text-[#F4EDE5]">
                        {selectedTable.rotation || 0}°
                      </span>
                      <button
                        type="button"
                        disabled={Boolean(selectedTable.locked) || (selectedTable.rotation || 0) === 0}
                        onClick={() => {
                          pushUndoSnapshot(selectedTable);
                          upsertTable({ ...selectedTable, rotation: 0 });
                        }}
                        className="rounded-md border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 px-1.5 py-0.5 text-[10px] font-semibold hover:border-[#B88952] disabled:opacity-35 cursor-pointer"
                      >
                        {t('seating.resetRotation')}
                      </button>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    disabled={Boolean(selectedTable.locked)}
                    value={selectedTable.rotation || 0}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      upsertTable({ ...selectedTable, rotation: next });
                    }}
                    className="w-full accent-[#B88952] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    aria-label={t('seating.rotationAngle')}
                  />
                </div>

                {/* Nom de la table */}
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="table-name-input" className="text-xs font-medium text-[#6D5145] dark:text-[#D9B8A7]">
                    {t('seating.elementName')}
                  </label>
                  <input
                    id="table-name-input"
                    type="text"
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    onBlur={handleCommitRename}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleCommitRename();
                      }
                    }}
                    className="acm-input !w-40 !min-h-[36px] !px-3 text-xs font-semibold"
                  />
                </div>

                {!NO_SEAT_SHAPES.includes(selectedTable.shape) && (
                  <>
                    {/* Nombre de places (- 10 +) */}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[#6D5145] dark:text-[#D9B8A7]">{t('seating.seatCount')}</span>
                      <div className="inline-flex items-center rounded-xl border border-[#D9B8A7]/80 dark:border-[#6D5145]/75 overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.max(1, (selectedTable.capacity || 2) - 1);
                            pushUndoSnapshot(selectedTable);
                            upsertTable({ ...selectedTable, capacity: next });
                          }}
                          aria-label="-1"
                          className="h-9 w-9 flex items-center justify-center hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25 text-sm font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <span className="w-10 text-center text-xs font-bold font-mono-code">
                          {selectedTable.capacity}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = Math.min(30, (selectedTable.capacity || 2) + 1);
                            pushUndoSnapshot(selectedTable);
                            upsertTable({ ...selectedTable, capacity: next });
                          }}
                          aria-label="+1"
                          className="h-9 w-9 flex items-center justify-center hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25 text-sm font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    {/* Couleur / Style Swatches */}
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[#6D5145] dark:text-[#D9B8A7]">{t('seating.colorStyle')}</span>
                      <div className="flex items-center gap-2">
                        {COLOR_SWATCHES.map((sw) => {
                          const active = (selectedTable.color || '#f5efe6').toLowerCase() === sw.hex;
                          const colorName = translateColorSwatchLabel(sw.hex, lang);
                          return (
                            <button
                              key={sw.hex}
                              type="button"
                              title={colorName}
                              aria-label={colorName}
                              aria-pressed={active}
                              onClick={() => {
                                pushUndoSnapshot(selectedTable);
                                upsertTable({ ...selectedTable, color: sw.hex });
                              }}
                              style={{ backgroundColor: sw.hex }}
                              className={`h-7 w-7 rounded-full border-2 transition cursor-pointer ${
                                active
                                  ? 'ring-2 ring-[#B88952] ring-offset-2 border-white dark:ring-offset-[#171515]'
                                  : 'border-[#D9B8A7] dark:border-[#6D5145]'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    {/* Assign guest */}
                    <div className="pt-2 border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 space-y-2">
                      <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
                        {t('seating.assignGuest')}
                      </label>
                      <div className="flex gap-2">
                        <select
                          value={assignGuestId}
                          onChange={(e) => setAssignGuestId(e.target.value)}
                          className="acm-select flex-1 !min-h-[38px] !px-2.5 text-xs"
                        >
                          <option value="">{t('seating.chooseGuest')}</option>
                          {unassignedGuests.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({translateGuestType(g.type, lang)})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!assignGuestId}
                          onClick={handleAssignGuest}
                          className="btn-primary !min-h-[38px] !px-3 !text-xs"
                        >
                          {t('seating.place')}
                        </button>
                      </div>
                    </div>

                    {/* Occupants */}
                    <div>
                      <div className="text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1.5">
                        {t('seating.occupants', {
                          used: seatSlotsForGuests(guests.filter((g) => g.table === selectedTable.name)).length,
                          cap: selectedTable.capacity,
                        })}
                      </div>
                      <div className="divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35 max-h-40 overflow-y-auto">
                        {guests.filter((g) => g.table === selectedTable.name).length === 0 ? (
                          <p className="text-xs italic text-[#6D5145]/60 py-1.5">{t('seating.noOccupant')}</p>
                        ) : (
                          guests
                            .filter((g) => g.table === selectedTable.name)
                            .map((g) => {
                              const isC = g.type === 'Couple' || g.type === 'Mariés' || g.type === 'Maries';
                              return (
                                <div key={g.id} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                                  <div className="flex items-center gap-2 min-w-0">
                                    <span
                                      className={`h-2 w-2 rounded-full shrink-0 ${
                                        isC ? 'bg-red-700' : 'bg-emerald-700'
                                      }`}
                                    />
                                    <span className="truncate font-medium">{g.name}</span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await upsertGuest({ ...g, table: '' });
                                      showToast(t('seating.seatFreed'), 'info');
                                    }}
                                    className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                                  >
                                    {t('seating.removeGuest')}
                                  </button>
                                </div>
                              );
                            })
                        )}
                      </div>
                    </div>
                  </>
                )}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
