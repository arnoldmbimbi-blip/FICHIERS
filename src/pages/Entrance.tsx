import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import jsQR from 'jsqr';
import {
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  FileDown,
  Globe,
  KeyRound,
  MapPin,
  QrCode,
  Redo2,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import { EntranceDeleteDialog } from '../components/EntranceDeleteDialog';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { translateCheckinResult, translateGuestType } from '../i18n/translations';
import { buildQRPayload, CheckinLog, Guest, parseQRPayload, PUBLIC_ENTRANCE_PATH, PUBLIC_HOSTING_URL } from '../types';
import { exportEntranceControlPdf } from '../utils/pdfReports';
import { EntranceSoundOutcome, playEntranceSound } from '../utils/sounds';

interface ScanOutcome {
  id: number;
  ok: boolean;
  kind: EntranceSoundOutcome;
  message: string;
  guest?: Guest;
}

interface CheckinUndoSnapshot {
  deletedDocs: CheckinLog[];
  resetGuests: Array<{ code: string; checkedInAt: string }>;
}

export function Entrance({ standalone = false }: { standalone?: boolean }) {
  const {
    guests,
    checkins,
    settings,
    upsertGuest,
    addCheckin,
    deleteCheckins,
    restoreCheckins,
    updateSettings,
    showToast,
  } = useWedding();
  const { lang, t } = useLanguage();

  const [scanInput, setScanInput] = useState('');
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('');
  const [usePublicDomain, setUsePublicDomain] = useState(true);
  const [externalLinkOpen, setExternalLinkOpen] = useState(false);
  const [showHiddenUnvalidated, setShowHiddenUnvalidated] = useState(false);
  const [blinkingTarget, setBlinkingTarget] = useState<{ code: string; nonce: number } | null>(null);
  const [accessCodeDraft, setAccessCodeDraft] = useState(settings.entranceAccessCode || 'JA2026');
  const [savingCode, setSavingCode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [undoStack, setUndoStack] = useState<CheckinUndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CheckinUndoSnapshot[]>([]);

  useEffect(() => {
    if (settings.entranceAccessCode) {
      setAccessCodeDraft(settings.entranceAccessCode);
    }
  }, [settings.entranceAccessCode]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    if (!blinkingTarget) return;
    const rowEl = rowRefs.current[blinkingTarget.code];
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => setBlinkingTarget(null), 5200);
    return () => window.clearTimeout(timer);
  }, [blinkingTarget]);

  const validatedCheckins = useMemo(() => {
    const seen = new Set<string>();
    const base: CheckinLog[] = [];
    for (const c of checkins) {
      if (c.result !== 'Entrée validée') continue;
      const upper = c.code.toUpperCase();
      if (seen.has(upper)) continue;
      seen.add(upper);
      base.push(c);
    }
    const extras: CheckinLog[] = guests
      .filter((g) => g.checkedIn && !seen.has(g.code.toUpperCase()))
      .map((g) => ({
        id: `checked_${g.id}`,
        workspaceId: g.workspaceId,
        allowedUids: g.allowedUids,
        time: g.checkedInAt
          ? new Date(g.checkedInAt).toLocaleTimeString(lang === 'en' ? 'en-US' : 'fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          : '—',
        code: g.code,
        guest: g.name,
        table: g.table || '—',
        result: 'Entrée validée',
      }));
    return [...base, ...extras];
  }, [checkins, guests, lang]);

  const validatedCodes = useMemo(
    () => new Set(validatedCheckins.map((c) => c.code.toUpperCase())),
    [validatedCheckins],
  );

  const hiddenUnvalidatedCheckins = useMemo(
    () =>
      checkins.filter(
        (c) => c.result === 'Entrée non validée' && !validatedCodes.has(c.code.toUpperCase()),
      ),
    [checkins, validatedCodes],
  );

  const refusedCheckins = useMemo(
    () => checkins.filter((c) => c.result !== 'Entrée validée'),
    [checkins],
  );

  const stats = useMemo(() => {
    const validated = validatedCheckins.length;
    const refused = refusedCheckins.length;
    return { validated, refused, total: validated + refused };
  }, [validatedCheckins.length, refusedCheckins.length]);

  const activeSelectedIds = useMemo(() => {
    const validIds = new Set([
      ...validatedCheckins.map((c) => c.id),
      ...hiddenUnvalidatedCheckins.map((c) => c.id),
    ]);
    return Array.from(selectedIds).filter((id) => validIds.has(id));
  }, [selectedIds, validatedCheckins, hiddenUnvalidatedCheckins]);

  const allValidatedSelected =
    validatedCheckins.length > 0 && validatedCheckins.every((c) => selectedIds.has(c.id));

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllValidated = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allValidatedSelected) {
        validatedCheckins.forEach((c) => next.delete(c.id));
      } else {
        validatedCheckins.forEach((c) => next.add(c.id));
      }
      return next;
    });
  };

  const handleDeleteSelected = async () => {
    const selSet = new Set(activeSelectedIds);
    if (selSet.size === 0) return;

    const selectedValidated = validatedCheckins.filter((c) => selSet.has(c.id));
    const selectedHidden = hiddenUnvalidatedCheckins.filter((c) => selSet.has(c.id));

    const validatedCodesToRemove = new Set(selectedValidated.map((c) => c.code.toUpperCase()));
    const docIdsToDelete = new Set<string>(selectedHidden.map((c) => c.id));
    for (const c of checkins) {
      if (selSet.has(c.id)) {
        docIdsToDelete.add(c.id);
      } else if (c.result === 'Entrée validée' && validatedCodesToRemove.has(c.code.toUpperCase())) {
        docIdsToDelete.add(c.id);
      }
    }

    const deletedDocs = checkins.filter((c) => docIdsToDelete.has(c.id));
    const resetGuests = guests
      .filter((g) => g.checkedIn && validatedCodesToRemove.has(g.code.toUpperCase()))
      .map((g) => ({ code: g.code, checkedInAt: g.checkedInAt || '' }));

    setDeletingBusy(true);
    try {
      await deleteCheckins(
        deletedDocs.map((d) => d.id),
        resetGuests.map((g) => g.code),
      );
      setUndoStack((prev) => [...prev, { deletedDocs, resetGuests }]);
      setRedoStack([]);
      setSelectedIds(new Set());
      setDeleteModalOpen(false);
      showToast(t('ent.deletedSelectedToast', { count: selSet.size }), 'info');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleDeleteAll = async () => {
    const deletedDocs = [...checkins];
    const resetGuests = guests
      .filter((g) => g.checkedIn)
      .map((g) => ({ code: g.code, checkedInAt: g.checkedInAt || '' }));

    if (deletedDocs.length === 0 && resetGuests.length === 0) {
      setDeleteModalOpen(false);
      return;
    }

    setDeletingBusy(true);
    try {
      await deleteCheckins(
        deletedDocs.map((d) => d.id),
        resetGuests.map((g) => g.code),
      );
      setUndoStack((prev) => [...prev, { deletedDocs, resetGuests }]);
      setRedoStack([]);
      setSelectedIds(new Set());
      setDeleteModalOpen(false);
      showToast(t('ent.cleared'), 'info');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleUndoDelete = async () => {
    if (undoStack.length === 0 || deletingBusy) return;
    const snap = undoStack[undoStack.length - 1];
    setDeletingBusy(true);
    try {
      await restoreCheckins(snap.deletedDocs, snap.resetGuests);
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev, snap]);
      showToast(t('ent.restoredToast'), 'success');
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleRedoDelete = async () => {
    if (redoStack.length === 0 || deletingBusy) return;
    const snap = redoStack[redoStack.length - 1];
    setDeletingBusy(true);
    try {
      await deleteCheckins(
        snap.deletedDocs.map((d) => d.id),
        snap.resetGuests.map((g) => g.code),
      );
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev, snap]);
      setSelectedIds(new Set());
      showToast(t('ent.reappliedDeleteToast'), 'info');
    } finally {
      setDeletingBusy(false);
    }
  };

  const triggerSound = useCallback(
    (kind: EntranceSoundOutcome, force = false) => {
      if (!force && settings.entranceSound === false) return;
      playEntranceSound(kind);
    },
    [settings.entranceSound],
  );

  const verifyCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        triggerSound('invalid');
        showToast(t('ent.noInputToast'), 'error');
        return;
      }

      const parsed = parseQRPayload(trimmed);
      const codeUpper = (parsed?.code || '').toUpperCase();
      const now = new Date();
      const timeStr = now.toLocaleTimeString(lang === 'en' ? 'en-US' : 'fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const foundByCode = guests.find((g) => g.code.toUpperCase() === codeUpper);
      const invalidToken =
        Boolean(parsed?.token) &&
        Boolean(foundByCode?.qrToken) &&
        foundByCode?.qrToken !== parsed?.token;

      let result = 'Entrée non validée';
      let reason = '';
      let guestName = lang === 'en' ? 'Unknown code' : 'Code inconnu';
      let tableName = '—';
      let logCode = codeUpper || trimmed;
      const outcomeId = Date.now();

      if (!foundByCode) {
        triggerSound('invalid');
        reason = t('ent.reasonUnknown');
        setOutcome({
          id: outcomeId,
          ok: false,
          kind: 'invalid',
          message: t('ent.msgUnknown', { code: logCode }),
        });
      } else if (invalidToken) {
        triggerSound('invalid');
        reason = t('ent.reasonInvalidQr');
        guestName = `${foundByCode.name} (QR)`;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        setOutcome({
          id: outcomeId,
          ok: false,
          kind: 'invalid',
          message: t('ent.msgInvalidQr', { name: foundByCode.name }),
          guest: foundByCode,
        });
      } else if (foundByCode.checkedIn) {
        triggerSound('already');
        result = 'Doublon refusé';
        reason = t('ent.reasonAlready');
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        setOutcome({
          id: outcomeId,
          ok: false,
          kind: 'already',
          message: t('ent.msgAlready', { name: foundByCode.name }),
          guest: foundByCode,
        });
        setBlinkingTarget({ code: foundByCode.code.toUpperCase(), nonce: Date.now() });
      } else if (foundByCode.rsvp !== 'Oui') {
        triggerSound('denied');
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        const why = foundByCode.rsvp === 'Non' ? t('ent.reasonDeclined') : t('ent.reasonUnconfirmed');
        reason = why;
        setOutcome({
          id: outcomeId,
          ok: false,
          kind: 'denied',
          message: t('ent.msgDenied', { reason: why, name: foundByCode.name }),
          guest: foundByCode,
        });
      } else {
        triggerSound('granted');
        result = 'Entrée validée';
        guestName = foundByCode.name;
        tableName = foundByCode.table || '—';
        logCode = foundByCode.code;
        await upsertGuest({
          ...foundByCode,
          checkedIn: true,
          checkedInAt: now.toISOString(),
        });
        setOutcome({
          id: outcomeId,
          ok: true,
          kind: 'granted',
          message: t('ent.msgWelcome', { name: foundByCode.name }),
          guest: foundByCode,
        });
      }

      await addCheckin({
        time: timeStr,
        code: logCode,
        guest: guestName,
        table: tableName,
        result,
        reason,
        payload: trimmed,
      });
      setScanInput('');
    },
    [guests, triggerSound, showToast, upsertGuest, addCheckin, lang, t],
  );

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setCameraOpen(false);
  }, []);

  useEffect(() => () => stopCamera(), [stopCamera]);

  const startCamera = async () => {
    setCameraOpen(true);
    setCameraStatus(t('ent.camRequest'));
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraStatus(t('ent.camActive'));

      let detector: { detect: (source: HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>> } | null = null;
      const win = window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => {
          detect: (s: HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
        };
      };
      if (win.BarcodeDetector) {
        try {
          detector = new win.BarcodeDetector({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      let locked = false;
      const tick = async () => {
        if (!streamRef.current || locked) return;
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (video && canvas && video.readyState >= 2) {
          const w = video.videoWidth || 640;
          const h = video.videoHeight || 480;
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            let value: string | null = null;
            if (detector) {
              try {
                const codes = await detector.detect(canvas);
                if (codes?.[0]?.rawValue) value = codes[0].rawValue;
              } catch {
                // fallback jsQR
              }
            }
            if (!value) {
              const imgData = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
              if (decoded?.data) value = decoded.data;
            }
            if (value) {
              locked = true;
              stopCamera();
              showToast(t('ent.qrDetected'), 'success');
              await verifyCode(value);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      setCameraStatus(t('ent.camUnavailable'));
      showToast(t('ent.camToastError'), 'error');
    }
  };

  const simulateScan = async () => {
    const candidates = guests.filter((g) => g.rsvp === 'Oui' && !g.checkedIn);
    if (candidates.length === 0) {
      showToast(t('ent.noSimCandidate'), 'error');
      return;
    }
    const g = candidates[Math.floor(Math.random() * candidates.length)];
    await verifyCode(buildQRPayload(g));
  };

  const activeCode = (settings.entranceAccessCode || 'JA2026').trim().toUpperCase();
  const externalPathWithKey = `${PUBLIC_ENTRANCE_PATH}?key=${encodeURIComponent(activeCode)}`;
  const externalPublicUrl = `${PUBLIC_HOSTING_URL}${externalPathWithKey}`;
  const externalPreviewUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${externalPathWithKey}` : externalPublicUrl;
  const displayedExternalUrl = usePublicDomain ? externalPublicUrl : externalPreviewUrl;

  const handleSaveAccessCode = async (overrideCode?: string) => {
    const clean = (overrideCode ?? accessCodeDraft).trim().toUpperCase().replace(/\s+/g, '');
    if (clean.length < 4) {
      showToast(t('pubEnt.gateInvalidCode'), 'error');
      return;
    }
    setSavingCode(true);
    try {
      setAccessCodeDraft(clean);
      await updateSettings({ entranceAccessCode: clean });
      showToast(t('ent.codeSavedToast'), 'success');
    } finally {
      setSavingCode(false);
    }
  };

  const handleRegenAccessCode = async () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = 'JA';
    for (let i = 0; i < 4; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    await handleSaveAccessCode(code);
  };

  const handleExportPdf = () => {
    if (validatedCheckins.length === 0 && refusedCheckins.length === 0) {
      showToast(t('ent.noScansToExport'), 'error');
      return;
    }
    exportEntranceControlPdf({
      coupleNames: settings.coupleNames,
      eventDate: settings.eventDate,
      venue: settings.partyPlace || settings.venue,
      validatedEntries: validatedCheckins,
      refusedEntries: refusedCheckins,
      lang,
    });
    showToast(t('ent.exportPdfToast'), 'success');
  };

  const coupleNames = settings.coupleNames || 'Jennifer & Arnold';
  const portraitPhoto = settings.photoUrl || settings.venuePhotoUrl || '';

  return (
    <div className="space-y-6">
      {/* Welcome Luxury Banner */}
      <section className="relative overflow-hidden rounded-2xl acm-dark-surface text-[#F4EDE5] border border-[#B88952]/35 shadow-[0_20px_50px_-16px_rgba(23,21,21,0.55),inset_0_1px_0_rgba(244,237,229,0.08)] p-5 sm:p-7">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_75%_at_88%_15%,rgba(184,137,82,0.22),transparent_65%)] pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_60%_at_8%_95%,rgba(201,130,103,0.14),transparent_65%)] pointer-events-none" />

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            {portraitPhoto && (
              <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-full p-0.5 bg-gradient-to-br from-[#F4EDE5] via-[#B88952] to-[#C98267] shadow-lg shrink-0">
                <img
                  src={portraitPhoto}
                  alt={coupleNames}
                  referrerPolicy="no-referrer"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
            )}
            <div className="min-w-0 space-y-1">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-[#D9B8A7]">
                <Sparkles className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                {t('ent.title')}
              </div>
              <h1 className="font-luxury-title text-xl sm:text-3xl font-bold text-[#F4EDE5] leading-tight">
                {t('ent.welcomeTitle', { couple: coupleNames })}
              </h1>
              <p className="text-xs sm:text-sm text-[#D9B8A7]/85">{t('ent.welcomeSubtitle')}</p>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#D9B8A7]/80 pt-0.5">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                  {settings.eventDate}
                </span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#C98267]" aria-hidden="true" />
                  {settings.partyPlace || settings.venue}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="btn-crimson self-start md:self-auto shrink-0"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {t('ent.exportPdf')}
          </button>
        </div>
      </section>

      {/* KPI */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('ent.validated')}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 hidden sm:inline" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {stats.validated}
          </div>
        </div>
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('ent.refused')}</span>
            <ShieldAlert className="h-4 w-4 text-red-600 dark:text-red-400 hidden sm:inline" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-red-700 dark:text-red-400 tabular-nums">
            {stats.refused}
          </div>
        </div>
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('ent.totalScans')}</span>
            <QrCode className="h-4 w-4 text-[#B88952] hidden sm:inline" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-[#171515] dark:text-[#F4EDE5] tabular-nums">
            {stats.total}
          </div>
        </div>
      </div>

      {/* External Gate Link Card (collapsed by default — click title to toggle) */}
      {!standalone && (
        <section className="rounded-2xl border border-[#B88952]/40 bg-gradient-to-br from-[#FAF5EF] via-[#F4EDE5] to-white dark:from-[#29211F] dark:via-[#1F1A19] dark:to-[#171515] overflow-hidden shadow-xs">
          <button
            type="button"
            onClick={() => setExternalLinkOpen((v) => !v)}
            aria-expanded={externalLinkOpen}
            className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#B88952]/10 transition cursor-pointer"
          >
            <span className="text-sm font-bold text-[#171515] dark:text-[#F4EDE5] flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#B88952] shrink-0" aria-hidden="true" />
              {t('ent.externalLinkTitle')}
            </span>
            <ChevronDown
              className={`h-4 w-4 text-[#6D5145] dark:text-[#D9B8A7] transition-transform duration-200 shrink-0 ${
                externalLinkOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>

          <AnimatePresence initial={false}>
            {externalLinkOpen && (
              <motion.div
                key="external-link-body"
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: 'easeOut' }}
                className="overflow-hidden"
              >
                <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-1 border-t border-[#B88952]/20 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80">{t('ent.externalLinkDesc')}</p>
                    <button
                      type="button"
                      onClick={() => setUsePublicDomain((v) => !v)}
                      className="min-h-[30px] inline-flex items-center gap-1.5 rounded-lg border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-white dark:bg-[#171515] px-2.5 text-[11px] font-semibold text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952] transition cursor-pointer"
                    >
                      <Globe className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                      {usePublicDomain ? t('guests.domainPublic') : t('guests.domainPreview')}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
                    <div className="lg:col-span-7 space-y-1">
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={displayedExternalUrl}
                          aria-label={t('ent.externalLinkTitle')}
                          className="acm-input !min-h-[40px] flex-1 !text-xs font-mono-code select-all"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard?.writeText(displayedExternalUrl);
                            showToast(t('ent.linkCopied'), 'success');
                          }}
                          className="btn-primary !min-h-[40px] !px-3.5 !text-xs shrink-0"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('ent.copyExternalLink')}
                        </button>
                        <a
                          href={externalPreviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-secondary !min-h-[40px] !px-3 !text-xs shrink-0"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          {t('ent.openExternalLink')}
                        </a>
                      </div>
                    </div>

                    <div className="lg:col-span-5 flex items-end gap-1.5">
                      <div className="flex-1">
                        <label
                          htmlFor="entrance-access-code-input"
                          className="block text-[11px] font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1"
                        >
                          {t('ent.accessCodeLabel')}
                        </label>
                        <div className="relative">
                          <KeyRound
                            className="h-3.5 w-3.5 text-[#A66E4F]/70 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                            aria-hidden="true"
                          />
                          <input
                            id="entrance-access-code-input"
                            type="text"
                            value={accessCodeDraft}
                            onChange={(e) => setAccessCodeDraft(e.target.value.toUpperCase())}
                            className="acm-input !min-h-[40px] !pl-8 !pr-2.5 !text-xs font-mono-code font-bold tracking-wider"
                          />
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={savingCode}
                        onClick={() => handleSaveAccessCode()}
                        title={t('ent.saveCodeBtn')}
                        className="btn-secondary !min-h-[40px] !px-3 !text-xs shrink-0"
                      >
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="hidden sm:inline">{t('ent.saveCodeBtn')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={savingCode}
                        onClick={handleRegenAccessCode}
                        title={t('ent.regenCodeBtn')}
                        aria-label={t('ent.regenCodeBtn')}
                        className="btn-secondary !min-h-[40px] !px-2.5 shrink-0"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      )}

      {/* QR Scan Zone & Guest Validation Card (sound buttons hidden, sounds remain active) */}
      <section className="acm-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-luxury-title text-base font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('ent.verifyTitle')}
          </h2>
          <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">{t('ent.subtitle')}</p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <button type="button" onClick={startCamera} className="btn-primary !min-h-[44px]">
            <Camera className="h-4 w-4" aria-hidden="true" />
            {t('ent.scanCamera')}
          </button>
          {!standalone && (
            <button type="button" onClick={simulateScan} className="btn-secondary !min-h-[44px]">
              <Sparkles className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
              {t('ent.simulate')}
            </button>
          )}
          <input
            type="text"
            value={scanInput}
            onChange={(e) => setScanInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') verifyCode(scanInput);
            }}
            placeholder={t('ent.inputPlaceholder')}
            className="acm-input !min-h-[44px] flex-1 font-mono-code"
          />
          <button
            type="button"
            onClick={() => verifyCode(scanInput)}
            className="btn-emerald !min-h-[44px] !px-5"
          >
            <QrCode className="h-4 w-4" aria-hidden="true" />
            {t('ent.verifyBtn')}
          </button>
        </div>

        <AnimatePresence mode="wait">
          {outcome && (
            <motion.div
              key={outcome.id}
              initial={{ opacity: 0, y: 8, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.98 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              role="status"
              className={`rounded-2xl p-4 sm:p-5 border shadow-sm space-y-3 ${
                outcome.kind === 'granted'
                  ? 'bg-gradient-to-r from-emerald-50 to-emerald-100/60 dark:from-emerald-950/60 dark:to-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                  : outcome.kind === 'already'
                    ? 'bg-gradient-to-r from-amber-50 to-amber-100/60 dark:from-amber-950/60 dark:to-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    : outcome.kind === 'denied'
                      ? 'bg-gradient-to-r from-rose-50 to-rose-100/60 dark:from-rose-950/60 dark:to-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-200'
                      : 'bg-gradient-to-r from-red-50 to-red-100/60 dark:from-red-950/60 dark:to-red-950/30 border-red-200 dark:border-red-800 text-red-900 dark:text-red-200'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  {outcome.kind === 'granted' ? (
                    <CheckCircle2 className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div>
                    <div className="font-luxury-title text-sm sm:text-base font-bold">{outcome.message}</div>
                    {outcome.kind === 'already' && (
                      <div className="text-xs opacity-85 mt-0.5">{t('ent.alreadyBlinkingHint')}</div>
                    )}
                  </div>
                </div>
                <span className="rounded-lg bg-white/75 dark:bg-black/25 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider shrink-0">
                  {outcome.kind === 'granted'
                    ? t('ent.statusGranted')
                    : outcome.kind === 'already'
                      ? t('ent.statusDuplicate')
                      : outcome.kind === 'denied'
                        ? t('ent.statusDenied')
                        : t('ent.statusInvalid')}
                </span>
              </div>

              {outcome.guest && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-current/15 text-xs">
                  <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.colGuest')}</div>
                    <div className="font-bold text-sm flex items-center gap-1.5 mt-0.5">
                      <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{outcome.guest.name}</span>
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.assignedTableLabel')}</div>
                    <div className="font-bold text-sm mt-0.5">
                      {outcome.guest.table || '—'} · {translateGuestType(outcome.guest.type, lang)}
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                    <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.validationStatusLabel')}</div>
                    <div className="font-mono-code font-bold text-sm mt-0.5">{outcome.guest.code}</div>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      {/* Check-in audit log (ONLY validated entries displayed) */}
      <section className="acm-card overflow-hidden">
        <div className="px-5 py-4 border-b border-[#D9B8A7]/45 dark:border-[#6D5145]/45 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="font-luxury-title text-base font-bold truncate">{t('ent.logTitle')}</h2>
            {activeSelectedIds.length > 0 && (
              <span className="text-xs font-semibold text-[#A66E4F] dark:text-[#D9B8A7] shrink-0 tabular-nums">
                · {t('ent.selectedCount', { count: activeSelectedIds.length })}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleUndoDelete}
              disabled={undoStack.length === 0 || deletingBusy}
              title={t('ent.undoDelete')}
              aria-label={t('ent.undoDelete')}
              className="btn-icon !min-h-[34px] !min-w-[34px] border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952] disabled:opacity-35 disabled:pointer-events-none"
            >
              <Undo2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={handleRedoDelete}
              disabled={redoStack.length === 0 || deletingBusy}
              title={t('ent.redoDelete')}
              aria-label={t('ent.redoDelete')}
              className="btn-icon !min-h-[34px] !min-w-[34px] border border-[#D9B8A7]/70 dark:border-[#6D5145]/70 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952] disabled:opacity-35 disabled:pointer-events-none"
            >
              <Redo2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setDeleteModalOpen(true)}
              disabled={(validatedCheckins.length === 0 && checkins.length === 0) || deletingBusy}
              title={t('ent.deleteBtnTitle')}
              aria-label={t('ent.deleteBtnTitle')}
              className="btn-icon !min-h-[34px] !min-w-[34px] border border-red-200 dark:border-red-900 bg-gradient-to-b from-red-50 to-red-100/80 dark:from-red-950/50 dark:to-red-950/25 text-red-700 dark:text-red-300 hover:from-red-100 dark:hover:from-red-950/70 disabled:opacity-35 disabled:pointer-events-none"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="acm-table-head">
              <tr>
                <th className="w-10 px-3 py-3">
                  <input
                    type="checkbox"
                    checked={allValidatedSelected}
                    disabled={validatedCheckins.length === 0}
                    onChange={toggleSelectAllValidated}
                    aria-label={t('ent.selectAll')}
                    className="h-4 w-4 rounded border-[#D9B8A7] accent-[#B88952] cursor-pointer disabled:opacity-40"
                  />
                </th>
                <th className="px-4 py-3 font-semibold">{t('ent.colTime')}</th>
                <th className="px-4 py-3 font-semibold">{t('ent.colCode')}</th>
                <th className="px-4 py-3 font-semibold">{t('ent.colGuest')}</th>
                <th className="px-4 py-3 font-semibold hidden sm:table-cell">{t('ent.colTable')}</th>
                <th className="px-4 py-3 font-semibold">{t('ent.colResult')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9B8A7]/30 dark:divide-[#6D5145]/30">
              {validatedCheckins.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[#6D5145] dark:text-[#D9B8A7]/75">
                    {t('ent.empty')}
                  </td>
                </tr>
              ) : (
                validatedCheckins.map((c) => {
                  const codeUpper = c.code.toUpperCase();
                  const isBlinking = blinkingTarget?.code === codeUpper;
                  const isSelected = selectedIds.has(c.id);
                  return (
                    <tr
                      key={`${c.id}-${isBlinking ? blinkingTarget?.nonce : 'idle'}`}
                      ref={(el) => {
                        if (el) rowRefs.current[codeUpper] = el;
                      }}
                      onClick={() => toggleSelectRow(c.id)}
                      className={`cursor-pointer transition-colors ${
                        isBlinking
                          ? 'acm-row-blink'
                          : isSelected
                            ? 'bg-[#B88952]/15 dark:bg-[#B88952]/20'
                            : 'hover:bg-[#FAF5EF] dark:hover:bg-[#3B2C27]/35'
                      }`}
                    >
                      <td className="w-10 px-3 py-3" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectRow(c.id)}
                          aria-label={`${t('ent.selectRow')} ${c.guest}`}
                          className="h-4 w-4 rounded border-[#D9B8A7] accent-[#B88952] cursor-pointer"
                        />
                      </td>
                      <td className="px-4 py-3 font-mono-code text-xs">{c.time}</td>
                      <td className="px-4 py-3 font-mono-code text-xs font-bold">{c.code}</td>
                      <td className="px-4 py-3 font-medium">{c.guest}</td>
                      <td className="px-4 py-3 hidden sm:table-cell">{c.table || '—'}</td>
                      <td className="px-4 py-3">
                        <span className="inline-flex rounded-md px-2.5 py-1 text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          {translateCheckinResult(c.result, lang)}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Hidden Vault for Unvalidated Entries (hidden until validated or clicked) */}
        {hiddenUnvalidatedCheckins.length > 0 && (
          <div className="border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 bg-[#FAF5EF]/70 dark:bg-[#171515]/50">
            <button
              type="button"
              onClick={() => setShowHiddenUnvalidated((v) => !v)}
              aria-expanded={showHiddenUnvalidated}
              className="w-full px-5 py-2.5 flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] hover:text-[#171515] dark:hover:text-[#F4EDE5] transition cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                {showHiddenUnvalidated ? (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {t('ent.hiddenUnvalidatedBtn', { count: hiddenUnvalidatedCheckins.length })}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform duration-200 ${
                  showHiddenUnvalidated ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>
            {showHiddenUnvalidated && (
              <div className="px-5 pb-4 space-y-2">
                <p className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">
                  {t('ent.hiddenUnvalidatedDesc')}
                </p>
                <div className="overflow-x-auto rounded-xl border border-[#D9B8A7]/50 dark:border-[#6D5145]/50 bg-white dark:bg-[#241D1B]">
                  <table className="w-full text-left text-xs">
                    <tbody className="divide-y divide-[#D9B8A7]/25 dark:divide-[#6D5145]/25">
                      {hiddenUnvalidatedCheckins.map((c) => {
                        const isSelected = selectedIds.has(c.id);
                        return (
                          <tr
                            key={c.id}
                            onClick={() => toggleSelectRow(c.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#B88952]/15 dark:bg-[#B88952]/20 text-[#171515] dark:text-[#F4EDE5]'
                                : 'text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#FAF5EF] dark:hover:bg-[#3B2C27]/35'
                            }`}
                          >
                            <td className="w-9 px-3 py-2" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleSelectRow(c.id)}
                                aria-label={`${t('ent.selectRow')} ${c.guest}`}
                                className="h-3.5 w-3.5 rounded border-[#D9B8A7] accent-[#B88952] cursor-pointer"
                              />
                            </td>
                            <td className="px-3 py-2 font-mono-code">{c.time}</td>
                            <td className="px-3 py-2 font-mono-code font-bold">{c.code}</td>
                            <td className="px-3 py-2">{c.guest}</td>
                            <td className="px-3 py-2 hidden sm:table-cell">{c.table || '—'}</td>
                            <td className="px-3 py-2">
                              <span className="inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300">
                                {c.reason || translateCheckinResult(c.result, lang)}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      <EntranceDeleteDialog
        open={deleteModalOpen}
        selectedCount={activeSelectedIds.length}
        totalCount={Math.max(validatedCheckins.length + hiddenUnvalidatedCheckins.length, checkins.length)}
        busy={deletingBusy}
        onDeleteSelected={handleDeleteSelected}
        onDeleteAll={handleDeleteAll}
        onClose={() => setDeleteModalOpen(false)}
      />

      {/* Camera Scanner Modal */}
      <AnimatePresence>
        {cameraOpen && (
          <motion.div
            key="camera-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-md acm-modal p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-luxury-title text-base font-bold">{t('ent.camModalTitle')}</h2>
                <button
                  type="button"
                  onClick={stopCamera}
                  aria-label={t('common.close')}
                  className="btn-icon !min-h-[34px] !min-w-[34px]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="relative rounded-xl overflow-hidden bg-black aspect-[3/4]">
                <video ref={videoRef} playsInline autoPlay muted className="w-full h-full object-cover" />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-[14%] border-2 border-[#B88952] rounded-xl pointer-events-none" />
              </div>
              <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80 text-center">
                {cameraStatus || t('ent.camInit')}
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
