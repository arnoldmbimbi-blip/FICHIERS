import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import jsQR from 'jsqr';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  Calendar,
  Camera,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  FileDown,
  KeyRound,
  Lock,
  LogIn,
  MapPin,
  QrCode,
  Redo2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Undo2,
  UserCheck,
  X,
} from 'lucide-react';
import { EntranceDeleteDialog } from '../components/EntranceDeleteDialog';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { PageScreenSkeleton } from '../components/SkeletonLoader';
import { SyncStatusButton, ThemeToggleButton } from '../components/SyncThemeControls';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { db, sha256Text, stripUndefined } from '../firebase';
import { translateCheckinResult, translateGuestType } from '../i18n/translations';
import { CheckinLog, parseQRPayload, PublicEventInfo, RsvpInvite, SyncStatus, WORKSPACE_ID } from '../types';
import { exportEntranceControlPdf } from '../utils/pdfReports';
import { EntranceSoundOutcome, playEntranceSound } from '../utils/sounds';
import {
  fetchServerPublicEvent,
  readLocalPublicEvent,
  subscribeLocalPublicEvent,
  writeLocalPublicEvent,
} from '../utils/localSettingsSync';

const ENTRANCE_KEY_STORAGE = 'acm_entrance_key';

interface ScanOutcome {
  id: number;
  kind: EntranceSoundOutcome;
  message: string;
  invite?: RsvpInvite;
}

interface CheckinUndoSnapshot {
  deletedDocs: CheckinLog[];
  resetInvites: Array<{ code: string; checkedInAt: string }>;
}

function getCheckinSortMs(c: CheckinLog): number {
  const ts = c.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function sortCheckinsList(docs: CheckinLog[]): CheckinLog[] {
  return [...docs].sort((a, b) => {
    const diff = getCheckinSortMs(b) - getCheckinSortMs(a);
    if (diff !== 0) return diff;
    return (b.time || '').localeCompare(a.time || '');
  });
}

export function PublicEntrance() {
  const { lang, t } = useLanguage();
  const { isDark, toggleDark, loginWithGoogle, showToast } = useWedding();

  const [loading, setLoading] = useState(true);
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(() => readLocalPublicEvent());
  const [verifiedHash, setVerifiedHash] = useState('');
  const [accessInput, setAccessInput] = useState('');
  const [gateError, setGateError] = useState('');
  const [unlocking, setUnlocking] = useState(false);

  const [syncStatus, setSyncStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced',
  );
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  const [scanInput, setScanInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('');
  const [showHiddenUnvalidated, setShowHiddenUnvalidated] = useState(false);
  const [blinkingTarget, setBlinkingTarget] = useState<{ code: string; nonce: number } | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [undoStack, setUndoStack] = useState<CheckinUndoSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<CheckinUndoSnapshot[]>([]);
  const [couplePhotoError, setCouplePhotoError] = useState(false);

  const [logs, setLogs] = useState<CheckinLog[]>([]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const rowRefs = useRef<Record<string, HTMLTableRowElement | null>>({});

  useEffect(() => {
    const onOffline = () => setSyncStatus('offline');
    const onOnline = () => setSyncStatus('synced');
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  useEffect(() => {
    if (!blinkingTarget) return;
    const rowEl = rowRefs.current[blinkingTarget.code];
    if (rowEl) {
      rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    const timer = window.setTimeout(() => setBlinkingTarget(null), 5200);
    return () => window.clearTimeout(timer);
  }, [blinkingTarget]);

  const syncEntranceHashFromEvent = useCallback(
    async (ev: PublicEventInfo | null, isActive: () => boolean) => {
      if (!ev?.entranceKeyHash) return;
      const params = new URLSearchParams(window.location.search);
      const urlKey = (params.get('key') || params.get('access') || '').trim();
      let savedKey = '';
      try {
        savedKey = localStorage.getItem(ENTRANCE_KEY_STORAGE) || '';
      } catch {
        savedKey = '';
      }

      let matchedHash = '';
      for (const candidate of [urlKey, savedKey]) {
        if (!candidate) continue;
        const h = await sha256Text(candidate);
        if (!isActive()) return;
        if (h === ev.entranceKeyHash) {
          matchedHash = h;
          try {
            localStorage.setItem(ENTRANCE_KEY_STORAGE, candidate.trim().toUpperCase());
          } catch {
            // ignore
          }
          break;
        }
      }
      setVerifiedHash((prev) => {
        if (matchedHash) return matchedHash;
        if (prev && prev === ev.entranceKeyHash) return prev;
        return '';
      });
    },
    [],
  );

  // Real-time listener on local public event + Firestore publicEvent/main
  useEffect(() => {
    let active = true;
    let firestoreEventArrived = false;

    const initialLocal = readLocalPublicEvent();
    if (initialLocal) {
      syncEntranceHashFromEvent(initialLocal, () => active).catch(() => undefined);
    }

    const unsubLocal = subscribeLocalPublicEvent((localEv) => {
      if (!active) return;
      setEventInfo(localEv);
      syncEntranceHashFromEvent(localEv, () => active).catch(() => undefined);
      setLoading(false);
    });

    fetchServerPublicEvent()
      .then((serverEv) => {
        if (!active) return;
        if (serverEv && !firestoreEventArrived) {
          setEventInfo(serverEv);
          writeLocalPublicEvent(serverEv);
          syncEntranceHashFromEvent(serverEv, () => active).catch(() => undefined);
        }
        if (serverEv) setLoading(false);
      })
      .catch(() => undefined);

    const unsub = onSnapshot(
      doc(db, 'publicEvent', 'main'),
      { includeMetadataChanges: true },
      async (snap) => {
        if (!active) return;
        if (snap.exists() && !snap.metadata.fromCache) {
          firestoreEventArrived = true;
        }
        const ev = snap.exists() ? (snap.data() as PublicEventInfo) : readLocalPublicEvent();
        setEventInfo(ev);
        if (snap.exists()) {
          writeLocalPublicEvent(snap.data() as PublicEventInfo);
        }
        if (!snap.metadata.fromCache) {
          setLastSavedAt(new Date());
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
        }
        await syncEntranceHashFromEvent(ev, () => active);
        if (active) setLoading(false);
      },
      () => {
        if (active) {
          setSyncStatus('error');
          setLoading(false);
        }
      },
    );
    return () => {
      active = false;
      unsubLocal();
      unsub();
    };
  }, [syncEntranceHashFromEvent]);

  // Real-time Firestore listener on checkins synchronized with ACM Wedding Manager
  useEffect(() => {
    if (!verifiedHash) {
      setLogs([]);
      return;
    }

    const q = query(
      collection(db, 'checkins'),
      where('workspaceId', '==', WORKSPACE_ID),
      where('submittedEntranceHash', '==', verifiedHash),
    );

    const unsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const list = sortCheckinsList(snap.docs.map((d) => d.data() as CheckinLog));
        setLogs(list);
        if (snap.metadata.hasPendingWrites) {
          setSyncStatus('saving');
        } else if (!snap.metadata.fromCache) {
          setLastSavedAt(new Date());
          setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
        }
      },
      () => {
        setSyncStatus('error');
      },
    );

    return () => unsub();
  }, [verifiedHash]);

  const handleSyncNow = useCallback(async () => {
    setSyncStatus('saving');
    try {
      const retryServer = async <T,>(fn: () => Promise<T>): Promise<T> => {
        let lastErr: unknown;
        const delays = [0, 320, 750];
        for (let i = 0; i < delays.length; i++) {
          if (delays[i] > 0) await new Promise((r) => window.setTimeout(r, delays[i]));
          try {
            return await fn();
          } catch (err) {
            lastErr = err;
            const code = (err as { code?: string })?.code ?? '';
            const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
            const isTransient =
              code === 'unavailable' ||
              code === 'deadline-exceeded' ||
              code === 'aborted' ||
              code === 'internal' ||
              msg.includes('client is offline') ||
              msg.includes('unavailable') ||
              msg.includes('network');
            if (!isTransient || (typeof navigator !== 'undefined' && !navigator.onLine)) {
              throw err;
            }
          }
        }
        throw lastErr;
      };

      const evSnap = await retryServer(() => getDocFromServer(doc(db, 'publicEvent', 'main')));
      if (evSnap.exists()) {
        setEventInfo(evSnap.data() as PublicEventInfo);
      }
      if (verifiedHash) {
        const q = query(
          collection(db, 'checkins'),
          where('workspaceId', '==', WORKSPACE_ID),
          where('submittedEntranceHash', '==', verifiedHash),
        );
        const snap = await retryServer(() => getDocsFromServer(q));
        setLogs(sortCheckinsList(snap.docs.map((d) => d.data() as CheckinLog)));
      }
      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      showToast(t('sync.toastOk'), 'success');
    } catch {
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      showToast(t('sync.toastFail'), 'error');
    }
  }, [verifiedHash, showToast, t]);

  const validatedLogs = useMemo(() => {
    const seen = new Set<string>();
    const out: CheckinLog[] = [];
    for (const c of logs) {
      if (c.result !== 'Entrée validée') continue;
      const upper = c.code.toUpperCase();
      if (seen.has(upper)) continue;
      seen.add(upper);
      out.push(c);
    }
    return out;
  }, [logs]);

  const validatedCodes = useMemo(
    () => new Set(validatedLogs.map((c) => c.code.toUpperCase())),
    [validatedLogs],
  );

  const hiddenUnvalidatedLogs = useMemo(
    () =>
      logs.filter(
        (c) => c.result === 'Entrée non validée' && !validatedCodes.has(c.code.toUpperCase()),
      ),
    [logs, validatedCodes],
  );

  const refusedLogs = useMemo(
    () => logs.filter((c) => c.result !== 'Entrée validée'),
    [logs],
  );

  const stats = useMemo(() => {
    const validated = validatedLogs.length;
    const refused = refusedLogs.length;
    return { validated, refused, total: validated + refused };
  }, [validatedLogs.length, refusedLogs.length]);

  const selectableIds = useMemo(
    () => new Set([...validatedLogs.map((c) => c.id), ...hiddenUnvalidatedLogs.map((c) => c.id)]),
    [validatedLogs, hiddenUnvalidatedLogs],
  );

  const activeSelectedIds = useMemo(
    () => Array.from(selectedIds).filter((id) => selectableIds.has(id)),
    [selectedIds, selectableIds],
  );

  const allValidatedSelected =
    validatedLogs.length > 0 && validatedLogs.every((c) => selectedIds.has(c.id));

  const toggleSelectRow = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleSelectAllValidated = useCallback(() => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (validatedLogs.length > 0 && validatedLogs.every((c) => next.has(c.id))) {
        validatedLogs.forEach((c) => next.delete(c.id));
      } else {
        validatedLogs.forEach((c) => next.add(c.id));
      }
      return next;
    });
  }, [validatedLogs]);

  const deleteCheckinsFromFirestore = useCallback(
    async (idsToDelete: string[], codesToReset: string[]): Promise<Array<{ code: string; checkedInAt: string }>> => {
      if (!verifiedHash) return [];
      const resetMeta: Array<{ code: string; checkedInAt: string }> = [];
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      const uniqueIds = Array.from(new Set(idsToDelete)).filter(Boolean);
      uniqueIds.forEach((id) => {
        ops.push((b) => b.delete(doc(db, 'checkins', id)));
      });

      const uniqueCodes = Array.from(new Set(codesToReset.map((c) => c.toUpperCase()).filter(Boolean)));
      for (const code of uniqueCodes) {
        try {
          const snap = await getDoc(doc(db, 'rsvpInvites', code));
          if (snap.exists()) {
            const inv = snap.data() as RsvpInvite;
            if (inv.locked && inv.rsvp === 'Oui' && inv.checkedIn) {
              resetMeta.push({ code: inv.code, checkedInAt: inv.checkedInAt || '' });
              ops.push((b) =>
                b.update(doc(db, 'rsvpInvites', inv.code), {
                  checkedIn: false,
                  checkedInAt: '',
                  submittedEntranceHash: verifiedHash,
                  updatedAt: serverTimestamp(),
                }),
              );
            }
          }
        } catch {
          // ignore unavailable invite doc
        }
      }

      for (let i = 0; i < ops.length; i += 350) {
        const batch = writeBatch(db);
        ops.slice(i, i + 350).forEach((fn) => fn(batch));
        await batch.commit();
      }
      return resetMeta;
    },
    [verifiedHash],
  );

  const restoreCheckinsToFirestore = useCallback(
    async (entries: CheckinLog[], resetInvites: Array<{ code: string; checkedInAt: string }>) => {
      if (!verifiedHash) return;
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];

      entries.forEach((entry) => {
        if (!entry.id) return;
        ops.push((b) =>
          b.set(
            doc(db, 'checkins', entry.id),
            stripUndefined({
              id: entry.id,
              workspaceId: WORKSPACE_ID,
              allowedUids: entry.allowedUids?.length ? entry.allowedUids : ['entrance'],
              time: entry.time,
              code: entry.code,
              guest: entry.guest,
              table: entry.table ?? '—',
              result: entry.result,
              reason: (entry.reason ?? '').slice(0, 200),
              payload: (entry.payload ?? '').slice(0, 200),
              submittedEntranceHash: verifiedHash,
              createdAt: serverTimestamp(),
            }),
          ),
        );
      });

      for (const item of resetInvites) {
        try {
          const snap = await getDoc(doc(db, 'rsvpInvites', item.code));
          if (snap.exists()) {
            const inv = snap.data() as RsvpInvite;
            if (inv.locked && inv.rsvp === 'Oui' && !inv.checkedIn) {
              ops.push((b) =>
                b.update(doc(db, 'rsvpInvites', inv.code), {
                  checkedIn: true,
                  checkedInAt: item.checkedInAt || new Date().toISOString(),
                  submittedEntranceHash: verifiedHash,
                  updatedAt: serverTimestamp(),
                }),
              );
            }
          }
        } catch {
          // ignore unavailable invite doc
        }
      }

      for (let i = 0; i < ops.length; i += 350) {
        const batch = writeBatch(db);
        ops.slice(i, i + 350).forEach((fn) => fn(batch));
        await batch.commit();
      }
    },
    [verifiedHash],
  );

  const handleDeleteSelected = useCallback(async () => {
    const selSet = new Set(activeSelectedIds);
    if (selSet.size === 0) return;

    const selectedValidated = validatedLogs.filter((c) => selSet.has(c.id));
    const selectedHidden = hiddenUnvalidatedLogs.filter((c) => selSet.has(c.id));
    const validatedCodesToRemove = new Set(selectedValidated.map((c) => c.code.toUpperCase()));

    const docIdsToDelete = new Set<string>(selectedHidden.map((c) => c.id));
    for (const c of logs) {
      if (selSet.has(c.id)) {
        docIdsToDelete.add(c.id);
      } else if (c.result === 'Entrée validée' && validatedCodesToRemove.has(c.code.toUpperCase())) {
        docIdsToDelete.add(c.id);
      }
    }

    const deletedDocs = logs.filter((c) => docIdsToDelete.has(c.id));
    setDeletingBusy(true);
    setSyncStatus('saving');
    try {
      const resetInvites = await deleteCheckinsFromFirestore(
        deletedDocs.map((d) => d.id),
        Array.from(validatedCodesToRemove),
      );
      setUndoStack((prev) => [...prev.slice(-19), { deletedDocs, resetInvites }]);
      setRedoStack([]);
      setSelectedIds(new Set());
      setDeleteModalOpen(false);
      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      showToast(t('ent.deletedSelectedToast', { count: selSet.size }), 'info');
    } catch {
      setSyncStatus('error');
      showToast(t('pubEnt.offlineErr'), 'error');
    } finally {
      setDeletingBusy(false);
    }
  }, [activeSelectedIds, validatedLogs, hiddenUnvalidatedLogs, logs, deleteCheckinsFromFirestore, showToast, t]);

  const handleDeleteAll = useCallback(async () => {
    if (logs.length === 0) {
      setDeleteModalOpen(false);
      return;
    }
    const deletedDocs = [...logs];
    const codesToReset = Array.from(validatedCodes);

    setDeletingBusy(true);
    setSyncStatus('saving');
    try {
      const resetInvites = await deleteCheckinsFromFirestore(
        deletedDocs.map((d) => d.id),
        codesToReset,
      );
      setUndoStack((prev) => [...prev.slice(-19), { deletedDocs, resetInvites }]);
      setRedoStack([]);
      setSelectedIds(new Set());
      setDeleteModalOpen(false);
      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      showToast(t('ent.cleared'), 'info');
    } catch {
      setSyncStatus('error');
      showToast(t('pubEnt.offlineErr'), 'error');
    } finally {
      setDeletingBusy(false);
    }
  }, [logs, validatedCodes, deleteCheckinsFromFirestore, showToast, t]);

  const handleUndoDelete = useCallback(async () => {
    if (undoStack.length === 0 || deletingBusy) return;
    const snap = undoStack[undoStack.length - 1];
    setDeletingBusy(true);
    setSyncStatus('saving');
    try {
      await restoreCheckinsToFirestore(snap.deletedDocs, snap.resetInvites);
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev.slice(-19), snap]);
      setSelectedIds(new Set());
      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      showToast(t('ent.restoredToast'), 'success');
    } catch {
      setSyncStatus('error');
      showToast(t('pubEnt.offlineErr'), 'error');
    } finally {
      setDeletingBusy(false);
    }
  }, [undoStack, deletingBusy, restoreCheckinsToFirestore, showToast, t]);

  const handleRedoDelete = useCallback(async () => {
    if (redoStack.length === 0 || deletingBusy) return;
    const snap = redoStack[redoStack.length - 1];
    setDeletingBusy(true);
    setSyncStatus('saving');
    try {
      await deleteCheckinsFromFirestore(
        snap.deletedDocs.map((d) => d.id),
        snap.resetInvites.map((r) => r.code),
      );
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev.slice(-19), snap]);
      setSelectedIds(new Set());
      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      showToast(t('ent.reappliedDeleteToast'), 'info');
    } catch {
      setSyncStatus('error');
      showToast(t('pubEnt.offlineErr'), 'error');
    } finally {
      setDeletingBusy(false);
    }
  }, [redoStack, deletingBusy, deleteCheckinsFromFirestore, showToast, t]);

  const triggerSound = useCallback(
    (kind: EntranceSoundOutcome) => {
      if (eventInfo?.entranceSound === false) return;
      playEntranceSound(kind);
    },
    [eventInfo?.entranceSound],
  );

  const handleUnlockGate = async (e: React.FormEvent) => {
    e.preventDefault();
    setGateError('');
    const candidate = accessInput.trim();
    if (!candidate) {
      setGateError(t('pubEnt.gateInvalidCode'));
      return;
    }
    setUnlocking(true);
    try {
      let ev = eventInfo;
      if (!ev?.entranceKeyHash) {
        const snap = await getDocFromServer(doc(db, 'publicEvent', 'main')).catch(() =>
          getDoc(doc(db, 'publicEvent', 'main')),
        );
        if (snap.exists()) {
          ev = snap.data() as PublicEventInfo;
          setEventInfo(ev);
        }
      }
      if (!ev?.entranceKeyHash) {
        setGateError(t('pubEnt.offlineErr'));
        return;
      }
      const hashed = await sha256Text(candidate);
      if (hashed !== ev.entranceKeyHash) {
        setGateError(t('pubEnt.gateInvalidCode'));
        return;
      }
      setVerifiedHash(hashed);
      try {
        localStorage.setItem(ENTRANCE_KEY_STORAGE, candidate.toUpperCase());
      } catch {
        // ignore
      }
      setAccessInput('');
    } catch {
      setGateError(t('pubEnt.offlineErr'));
    } finally {
      setUnlocking(false);
    }
  };

  const handleLockGate = () => {
    setVerifiedHash('');
    setOutcome(null);
    setLogs([]);
    setSelectedIds(new Set());
    setUndoStack([]);
    setRedoStack([]);
    try {
      localStorage.removeItem(ENTRANCE_KEY_STORAGE);
    } catch {
      // ignore
    }
  };

  const verifyCode = useCallback(
    async (rawCode: string) => {
      const trimmed = rawCode.trim();
      if (!trimmed) {
        triggerSound('invalid');
        showToast(t('ent.noInputToast'), 'error');
        return;
      }
      if (!verifiedHash) return;

      setVerifying(true);
      setSyncStatus('saving');
      try {
        const parsed = parseQRPayload(trimmed);
        const codeUpper = (parsed?.code || '').toUpperCase();
        const now = new Date();
        const timeStr = now.toLocaleTimeString(lang === 'en' ? 'en-US' : 'fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        let inv: RsvpInvite | null = null;
        if (codeUpper) {
          const snap = await getDocFromServer(doc(db, 'rsvpInvites', codeUpper)).catch(() =>
            getDoc(doc(db, 'rsvpInvites', codeUpper)),
          );
          if (snap.exists()) {
            inv = snap.data() as RsvpInvite;
          }
        }

        const invalidToken =
          Boolean(parsed?.token) &&
          Boolean(inv?.qrToken) &&
          inv?.qrToken !== parsed?.token;

        let result = 'Entrée non validée';
        let reason = '';
        let guestName = lang === 'en' ? 'Unknown code' : 'Code inconnu';
        let tableName = '—';
        let logCode = codeUpper || trimmed;
        const outcomeId = Date.now();
        let shouldMarkCheckedIn = false;

        if (!inv) {
          triggerSound('invalid');
          reason = t('ent.reasonUnknown');
          setOutcome({
            id: outcomeId,
            kind: 'invalid',
            message: t('ent.msgUnknown', { code: logCode }),
          });
        } else if (invalidToken) {
          triggerSound('invalid');
          reason = t('ent.reasonInvalidQr');
          guestName = `${inv.name} (QR)`;
          tableName = inv.table || '—';
          logCode = inv.code;
          setOutcome({
            id: outcomeId,
            kind: 'invalid',
            message: t('ent.msgInvalidQr', { name: inv.name }),
            invite: inv,
          });
        } else if (inv.checkedIn) {
          triggerSound('already');
          result = 'Doublon refusé';
          reason = t('ent.reasonAlready');
          guestName = inv.name;
          tableName = inv.table || '—';
          logCode = inv.code;
          const invCodeUpper = inv.code.toUpperCase();
          setOutcome({
            id: outcomeId,
            kind: 'already',
            message: t('ent.msgAlready', { name: inv.name }),
            invite: inv,
          });
          setBlinkingTarget({ code: invCodeUpper, nonce: Date.now() });
        } else if (inv.rsvp !== 'Oui') {
          triggerSound('denied');
          guestName = inv.name;
          tableName = inv.table || '—';
          logCode = inv.code;
          const why = inv.rsvp === 'Non' ? t('ent.reasonDeclined') : t('ent.reasonUnconfirmed');
          reason = why;
          setOutcome({
            id: outcomeId,
            kind: 'denied',
            message: t('ent.msgDenied', { reason: why, name: inv.name }),
            invite: inv,
          });
        } else {
          triggerSound('granted');
          result = 'Entrée validée';
          guestName = inv.name;
          tableName = inv.table || '—';
          logCode = inv.code;
          shouldMarkCheckedIn = true;

          setOutcome({
            id: outcomeId,
            kind: 'granted',
            message: t('ent.msgWelcome', { name: inv.name }),
            invite: { ...inv, checkedIn: true, checkedInAt: now.toISOString() },
          });
        }

        const logId = `ch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const checkinPayload = {
          id: logId,
          workspaceId: WORKSPACE_ID,
          allowedUids: ['entrance'],
          time: timeStr.slice(0, 30),
          code: logCode.slice(0, 60),
          guest: guestName.slice(0, 140),
          table: tableName.slice(0, 80),
          result: result.slice(0, 80),
          reason: reason.slice(0, 200),
          payload: trimmed.slice(0, 200),
          submittedEntranceHash: verifiedHash,
          createdAt: serverTimestamp(),
        };

        if (shouldMarkCheckedIn && inv) {
          const batch = writeBatch(db);
          batch.update(doc(db, 'rsvpInvites', inv.code), {
            checkedIn: true,
            checkedInAt: now.toISOString(),
            submittedEntranceHash: verifiedHash,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'checkins', logId), checkinPayload);
          await batch.commit();
        } else {
          await setDoc(doc(db, 'checkins', logId), checkinPayload);
        }

        setLastSavedAt(new Date());
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
        setScanInput('');
      } catch {
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
        showToast(t('pubEnt.offlineErr'), 'error');
      } finally {
        setVerifying(false);
      }
    },
    [verifiedHash, triggerSound, showToast, lang, t],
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

  const couplePhoto = eventInfo?.photoUrl || eventInfo?.venuePhotoUrl || '';

  useEffect(() => {
    setCouplePhotoError(false);
  }, [couplePhoto]);

  if (loading) {
    return <PageScreenSkeleton />;
  }

  const coupleNames = eventInfo?.coupleNames || 'Jennifer & Arnold';
  const eventDate = eventInfo?.eventDate || '24 - 12 - 2026';

  if (!verifiedHash) {
    return (
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex flex-col items-center justify-center p-4 relative transition-colors">
        <div className="absolute top-4 right-4 flex items-center gap-1.5 sm:gap-2">
          <LanguageSwitcher variant={isDark ? 'dark' : 'default'} />
          <SyncStatusButton
            syncStatus={syncStatus}
            lastSavedAt={lastSavedAt}
            onSync={handleSyncNow}
            compact
          />
          <ThemeToggleButton isDark={isDark} onToggle={toggleDark} />
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.24, ease: 'easeOut' }}
          className="w-full max-w-md acm-modal p-7 space-y-6"
        >
          <div className="text-center space-y-2.5">
            {couplePhoto && !couplePhotoError ? (
              <div className="mx-auto h-24 w-24 rounded-full p-0.5 bg-gradient-to-br from-[#F4EDE5] via-[#B88952] to-[#C98267] shadow-lg ring-4 ring-[#B88952]/15">
                <img
                  src={couplePhoto}
                  alt={coupleNames}
                  referrerPolicy="no-referrer"
                  onError={() => setCouplePhotoError(true)}
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
            ) : (
              <div className="mx-auto h-12 w-12 rounded-2xl acm-gold-gradient text-[#171515] flex items-center justify-center shadow-md">
                <QrCode className="h-6 w-6" aria-hidden="true" />
              </div>
            )}
            <div className="text-[11px] font-bold uppercase tracking-widest text-[#A66E4F] dark:text-[#D9B8A7]">
              {coupleNames} · {eventDate}
            </div>
            <h1 className="font-luxury-title text-2xl font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('pubEnt.gateTitle')}
            </h1>
            <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">{t('pubEnt.gateDesc')}</p>
          </div>

          <form onSubmit={handleUnlockGate} className="space-y-4">
            <div>
              <label htmlFor="gate-access-code" className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1.5">
                {t('pubEnt.gateCodeLabel')}
              </label>
              <div className="relative">
                <KeyRound
                  className="h-4 w-4 text-[#A66E4F]/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="gate-access-code"
                  type="text"
                  required
                  value={accessInput}
                  onChange={(e) => setAccessInput(e.target.value)}
                  placeholder={t('pubEnt.gateCodePlaceholder')}
                  className="acm-input !min-h-[46px] !pl-10 font-mono-code tracking-wider"
                />
              </div>
            </div>

            {gateError && (
              <div
                role="alert"
                className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-200 flex items-center gap-2"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 text-red-500 dark:text-red-400" aria-hidden="true" />
                <span>{gateError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={unlocking}
              className="w-full btn-crimson !min-h-[46px]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              {unlocking ? t('common.loading') : t('pubEnt.gateUnlockBtn')}
            </button>
          </form>

          <div className="border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pt-4 text-center space-y-2.5">
            <p className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">{t('pubEnt.gateOrAdmin')}</p>
            <button
              type="button"
              onClick={loginWithGoogle}
              className="w-full btn-secondary !min-h-[42px] !text-xs"
            >
              <LogIn className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
              {t('pubEnt.gateAdminLogin')}
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex flex-col">
      {/* Standalone Top Header */}
      <header className="sticky top-0 z-30 border-b border-[#D9B8A7]/55 dark:border-[#6D5145]/45 acm-header-glass backdrop-blur-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {couplePhoto && !couplePhotoError ? (
              <img
                src={couplePhoto}
                alt={coupleNames}
                referrerPolicy="no-referrer"
                onError={() => setCouplePhotoError(true)}
                className="h-10 w-10 rounded-full object-cover border-2 border-[#B88952] shrink-0 shadow-xs"
              />
            ) : (
              <div className="h-9 w-9 rounded-xl acm-gold-gradient text-[#171515] flex items-center justify-center shrink-0 shadow-xs">
                <QrCode className="h-5 w-5" aria-hidden="true" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-luxury-title font-bold text-sm sm:text-base truncate">{coupleNames}</span>
                <span className="hidden sm:inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                  <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
                  {t('pubEnt.sessionBadge')}
                </span>
              </div>
              <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75 truncate">
                {eventInfo?.partyPlace || t('ent.standaloneBadge')} · {eventDate}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <LanguageSwitcher />
            <SyncStatusButton
              syncStatus={syncStatus}
              lastSavedAt={lastSavedAt}
              onSync={handleSyncNow}
            />
            <ThemeToggleButton isDark={isDark} onToggle={toggleDark} />
            <button
              type="button"
              onClick={handleLockGate}
              title={t('pubEnt.changeKey')}
              aria-label={t('pubEnt.changeKey')}
              className="btn-secondary !min-h-[38px] !px-3 !text-xs"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">{t('pubEnt.changeKey')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Welcome Luxury Banner */}
        <section className="relative overflow-hidden rounded-2xl acm-dark-surface text-[#F4EDE5] border border-[#B88952]/35 shadow-[0_20px_50px_-16px_rgba(23,21,21,0.55),inset_0_1px_0_rgba(244,237,229,0.08)] p-5 sm:p-7">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_70%_75%_at_88%_15%,rgba(184,137,82,0.22),transparent_65%)] pointer-events-none" />
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_60%_at_8%_95%,rgba(201,130,103,0.14),transparent_65%)] pointer-events-none" />

          <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              {couplePhoto && !couplePhotoError && (
                <div className="h-16 w-16 sm:h-20 sm:w-20 rounded-full p-0.5 bg-gradient-to-br from-[#F4EDE5] via-[#B88952] to-[#C98267] shadow-lg shrink-0">
                  <img
                    src={couplePhoto}
                    alt={coupleNames}
                    referrerPolicy="no-referrer"
                    onError={() => setCouplePhotoError(true)}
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
                    {eventDate}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-[#C98267]" aria-hidden="true" />
                    {eventInfo?.partyPlace || eventInfo?.venue || t('ent.standaloneBadge')}
                  </span>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                if (validatedLogs.length === 0 && refusedLogs.length === 0) {
                  showToast(t('ent.noScansToExport'), 'error');
                  return;
                }
                exportEntranceControlPdf({
                  coupleNames,
                  eventDate,
                  venue: eventInfo?.partyPlace || eventInfo?.venue,
                  validatedEntries: validatedLogs,
                  refusedEntries: refusedLogs,
                  lang,
                });
                showToast(t('ent.exportPdfToast'), 'success');
              }}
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

        {/* Verification Box (sound buttons hidden, sounds remain active) */}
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
              disabled={verifying}
              onClick={() => verifyCode(scanInput)}
              className="btn-emerald !min-h-[44px] !px-5 disabled:opacity-60"
            >
              <QrCode className="h-4 w-4" aria-hidden="true" />
              {verifying ? t('common.loading') : t('ent.verifyBtn')}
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

                {outcome.invite && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-current/15 text-xs">
                    <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                      <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.colGuest')}</div>
                      <div className="font-bold text-sm flex items-center gap-1.5 mt-0.5">
                        <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{outcome.invite.name}</span>
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                      <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.assignedTableLabel')}</div>
                      <div className="font-bold text-sm mt-0.5">
                        {outcome.invite.table || '—'} · {translateGuestType(outcome.invite.type, lang)}
                      </div>
                    </div>
                    <div className="rounded-xl bg-white/60 dark:bg-black/20 px-3 py-2">
                      <div className="text-[10px] uppercase tracking-wider opacity-75">{t('ent.validationStatusLabel')}</div>
                      <div className="font-mono-code font-bold text-sm mt-0.5">{outcome.invite.code}</div>
                    </div>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        {/* Real-Time Check-in Audit Log (ONLY validated entries displayed) */}
        <section className="acm-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D9B8A7]/45 dark:border-[#6D5145]/45 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-luxury-title text-base font-bold truncate">{t('ent.logTitle')}</h2>
                {activeSelectedIds.length > 0 && (
                  <span className="text-xs font-semibold text-[#A66E4F] dark:text-[#D9B8A7] shrink-0 tabular-nums">
                    · {t('ent.selectedCount', { count: activeSelectedIds.length })}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">{t('pubEnt.sessionLogNote')}</p>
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
                disabled={logs.length === 0 || deletingBusy}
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
                      disabled={validatedLogs.length === 0}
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
                {validatedLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-[#6D5145] dark:text-[#D9B8A7]/75">
                      {t('ent.empty')}
                    </td>
                  </tr>
                ) : (
                  validatedLogs.map((c) => {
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
          {hiddenUnvalidatedLogs.length > 0 && (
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
                  {t('ent.hiddenUnvalidatedBtn', { count: hiddenUnvalidatedLogs.length })}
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
                        {hiddenUnvalidatedLogs.map((c) => {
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
      </main>

      <EntranceDeleteDialog
        open={deleteModalOpen}
        selectedCount={activeSelectedIds.length}
        totalCount={Math.max(validatedLogs.length + hiddenUnvalidatedLogs.length, logs.length)}
        busy={deletingBusy}
        onDeleteSelected={handleDeleteSelected}
        onDeleteAll={handleDeleteAll}
        onClose={() => setDeleteModalOpen(false)}
      />

      {/* Camera Scanner Modal */}
      <AnimatePresence>
        {cameraOpen && (
          <motion.div
            key="pub-camera-modal-backdrop"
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
