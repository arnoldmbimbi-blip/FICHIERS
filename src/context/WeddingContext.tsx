import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  DocumentData,
  DocumentReference,
  Query,
  QueryConstraint,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sha256Digits,
  sha256Text,
  stripUndefined,
  testConnection,
} from '../firebase';
import {
  AdminUser,
  BudgetExpense,
  CategoryScope,
  CheckinLog,
  ConsumptionItem,
  CustomCategory,
  DEFAULT_BUDGET,
  DEFAULT_CATEGORIES,
  DEFAULT_CHECKINS,
  DEFAULT_CONSUMPTION,
  DEFAULT_GUESTS,
  DEFAULT_INVOICES,
  DEFAULT_PROGRAMS,
  DEFAULT_PROVIDERS,
  DEFAULT_SETTINGS,
  DEFAULT_TABLES,
  Guest,
  Invoice,
  PRIMARY_ADMIN_EMAIL,
  ProgramItem,
  Provider,
  RsvpInvite,
  SyncStatus,
  TableElement,
  WeddingSettings,
  WORKSPACE_ID,
  findDuplicateGuest,
  getRsvpDeadlineDate,
  normalizeGuestName,
  phonesMatch,
} from '../types';
import { ensureAudioUnlocked, playRsvpNotificationSound } from '../utils/sounds';
import {
  buildPublicEventSnapshot,
  clearLocalSettings,
  fetchServerLocalSettings,
  pushServerLocalSettings,
  readLocalSettings,
  subscribeLocalSettings,
  writeLocalPublicEvent,
  writeLocalSettings,
} from '../utils/localSettingsSync';
import { useLanguage } from './LanguageContext';

export interface ToastMessage {
  id: string;
  message: string;
  variant: 'info' | 'success' | 'error' | 'gold';
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
}

interface WeddingContextValue {
  user: User | null;
  authLoading: boolean;
  isAuthorizedAdmin: boolean;
  dataLoading: boolean;
  syncStatus: SyncStatus;
  lastSavedAt: Date | null;
  isDark: boolean;
  toggleDark: () => void;
  loginWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  settings: WeddingSettings;
  programs: ProgramItem[];
  guests: Guest[];
  tables: TableElement[];
  budget: BudgetExpense[];
  plannedBudget: number;
  invoices: Invoice[];
  providers: Provider[];
  consumption: ConsumptionItem[];
  checkins: CheckinLog[];
  categories: CustomCategory[];
  admins: AdminUser[];
  toasts: ToastMessage[];
  showToast: (message: string, variant?: ToastMessage['variant']) => void;
  dismissToast: (id: string) => void;
  unseenRsvpIds: string[];
  markRsvpSeen: (guestIdOrCode: string) => void;
  markAllRsvpsSeen: () => void;
  confirmState: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
  // Auto-saved mutations
  updateSettings: (partial: Partial<WeddingSettings>) => Promise<void>;
  syncNow: () => Promise<boolean>;
  registerPendingSettingsFlush: (fn: (() => WeddingSettings | null) | null) => void;
  upsertProgram: (item: Partial<ProgramItem> & { id?: string; time: string; label: string; order: number }) => Promise<void>;
  deleteProgram: (id: string) => Promise<void>;
  upsertGuest: (guest: Partial<Guest> & { name: string }) => Promise<Guest>;
  markRsvpLinkSent: (guestId: string) => Promise<void>;
  deleteGuest: (guest: Guest) => Promise<void>;
  deleteAllGuests: () => Promise<void>;
  importGuestsBatch: (rows: Array<Partial<Guest> & { name: string }>) => Promise<{ added: number; skipped: number }>;
  upsertTable: (table: Partial<TableElement> & { id?: string; name: string }) => Promise<TableElement>;
  renameTableWithGuests: (table: TableElement, newName: string) => Promise<void>;
  deleteTable: (table: TableElement) => Promise<void>;
  clearAllTables: () => Promise<void>;
  replaceTablesBatch: (nextTables: Array<Omit<TableElement, 'workspaceId' | 'allowedUids'>>) => Promise<void>;
  upsertBudgetExpense: (item: Partial<BudgetExpense> & { id?: string; name: string; category: string; amount: number }) => Promise<void>;
  deleteBudgetExpense: (id: string) => Promise<void>;
  updatePlannedBudget: (amount: number) => Promise<void>;
  upsertInvoice: (inv: Partial<Invoice> & { id?: string; vendor: string; total: number; remaining: number; status: Invoice['status'] }) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  upsertProvider: (prov: Partial<Provider> & { id?: string; name: string; status: Provider['status'] }) => Promise<void>;
  deleteProvider: (id: string) => Promise<void>;
  upsertConsumption: (item: Partial<ConsumptionItem> & { id?: string; name: string; unit: string; planned: number; consumed: number }) => Promise<void>;
  deleteConsumption: (id: string) => Promise<void>;
  addCheckin: (entry: Omit<CheckinLog, 'id' | 'workspaceId' | 'allowedUids' | 'createdAt'>) => Promise<void>;
  clearCheckins: () => Promise<void>;
  deleteCheckins: (ids: string[], guestCodesToReset?: string[]) => Promise<void>;
  restoreCheckins: (
    entries: CheckinLog[],
    guestCodesToRestore?: Array<{ code: string; checkedInAt: string }>,
  ) => Promise<void>;
  upsertCategory: (cat: Partial<CustomCategory> & { id?: string; scope: CategoryScope; label: string }) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  addCollaboratorAdmin: (uid: string, email: string, displayName: string, role?: 'admin' | 'staff') => Promise<void>;
  removeCollaboratorAdmin: (uid: string) => Promise<void>;
  resetWorkspaceData: () => Promise<void>;
}

const WeddingContext = createContext<WeddingContextValue | null>(null);

function makeId(prefix: string): string {
  const rnd =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rnd}`;
}

function clampStr(value: unknown, maxLen: number): string {
  const str = typeof value === 'string' ? value : String(value ?? '');
  return str.length > maxLen ? str.slice(0, maxLen) : str;
}

function finiteNum(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function clampNum(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function isValidDocId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id);
}

function isValidDocCode(code: string): boolean {
  return /^[a-zA-Z0-9_-]{3,30}$/.test(code);
}

async function commitBatchedOps(
  ops: Array<(batch: ReturnType<typeof writeBatch>) => void>,
  chunkSize = 350,
): Promise<void> {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch = writeBatch(db);
    ops.slice(i, i + chunkSize).forEach((fn) => fn(batch));
    await batch.commit();
  }
}

function isPermDeniedError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    code === 'permission-denied' ||
    msg.includes('Missing or insufficient permissions') ||
    msg.includes('PERMISSION_DENIED')
  );
}

function isTransientFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string })?.code ?? '';
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    code === 'aborted' ||
    code === 'internal' ||
    code === 'resource-exhausted' ||
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('deadline') ||
    msg.includes('network')
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function getDocServerWithRetry<AppModelType, DbModelType extends DocumentData>(
  ref: DocumentReference<AppModelType, DbModelType>,
) {
  let lastErr: unknown;
  const delays = [0, 320, 750];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) await sleepMs(delays[i]);
    try {
      return await getDocFromServer(ref);
    } catch (err) {
      lastErr = err;
      if (!isTransientFirestoreError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

async function getDocsServerWithRetry<AppModelType, DbModelType extends DocumentData>(
  q: Query<AppModelType, DbModelType>,
) {
  let lastErr: unknown;
  const delays = [0, 320, 750];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) await sleepMs(delays[i]);
    try {
      return await getDocsFromServer(q);
    } catch (err) {
      lastErr = err;
      if (!isTransientFirestoreError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        throw err;
      }
    }
  }
  throw lastErr;
}

function getCheckinSortMs(c: CheckinLog): number {
  const ts = c.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
  if (ts && typeof ts.toMillis === 'function') return ts.toMillis();
  if (ts && typeof ts.seconds === 'number') return ts.seconds * 1000;
  return 0;
}

function isGuestSubmittedConfirmation(inv: RsvpInvite): boolean {
  return Boolean(
    inv.locked &&
      (inv.rsvp === 'Oui' || inv.rsvp === 'Non') &&
      typeof inv.submittedPhoneHash === 'string' &&
      inv.submittedPhoneHash.trim().length > 0,
  );
}

function getGuestConfirmationSignature(inv: RsvpInvite): string {
  return `${inv.rsvp}:${inv.rsvpDate || ''}:${inv.rsvpTime || ''}:${inv.submittedPhoneHash || ''}`;
}

function reconcileGuestsWithInvites(baseGuests: Guest[], invites: RsvpInvite[]): Guest[] {
  if (!baseGuests.length) return [];
  if (!invites.length) return [...baseGuests].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
  const byGuestId = new Map<string, RsvpInvite>();
  const byCode = new Map<string, RsvpInvite>();
  for (const inv of invites) {
    if (inv.guestId) byGuestId.set(inv.guestId, inv);
    if (inv.code) byCode.set(inv.code.toUpperCase(), inv);
  }
  return baseGuests
    .map((g) => {
      const inv = byGuestId.get(g.id) || byCode.get((g.code || '').toUpperCase());
      if (!inv) return g;
      const hasInvChecked = typeof inv.checkedIn === 'boolean';
      const nextCheckedIn = hasInvChecked ? Boolean(inv.checkedIn) : Boolean(g.checkedIn);
      const nextCheckedInAt = nextCheckedIn ? (inv.checkedInAt || g.checkedInAt || '') : '';
      if (!inv.locked || (inv.rsvp !== 'Oui' && inv.rsvp !== 'Non')) {
        if (nextCheckedIn === Boolean(g.checkedIn) && nextCheckedInAt === (g.checkedInAt || '')) {
          return g;
        }
        return { ...g, checkedIn: nextCheckedIn, checkedInAt: nextCheckedInAt };
      }
      return {
        ...g,
        rsvp: inv.rsvp,
        message: inv.message ?? '',
        locked: true,
        invitationActive: inv.rsvp === 'Oui',
        rsvpDate: inv.rsvpDate ?? g.rsvpDate ?? '',
        rsvpTime: inv.rsvpTime ?? g.rsvpTime ?? '',
        checkedIn: nextCheckedIn,
        checkedInAt: nextCheckedInAt,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

function buildSettingsDoc(s: WeddingSettings, allowedUids: string[]) {
  return stripUndefined({
    id: 'main',
    workspaceId: WORKSPACE_ID,
    allowedUids,
    coupleNames: clampStr(s.coupleNames, 120).trim() || 'Jennifer & Arnold',
    eventDate: clampStr(s.eventDate, 60).trim() || '24 - 12 - 2026',
    eventDay: clampStr(s.eventDay ?? '', 40),
    eventTime: clampStr(s.eventTime ?? '', 40),
    heroTitle: clampStr(s.heroTitle ?? '', 120),
    heroSubtitle: clampStr(s.heroSubtitle ?? '', 200),
    venue: clampStr(s.venue ?? '', 160),
    address: clampStr(s.address ?? '', 240),
    venueLat: finiteNum(s.venueLat),
    venueLng: finiteNum(s.venueLng),
    venuePlaceId: clampStr(s.venuePlaceId ?? '', 200),
    timezone: clampStr(s.timezone ?? 'Africa/Kinshasa', 80),
    photoUrl: clampStr(s.photoUrl ?? '', 950000),
    venuePhotoUrl: clampStr(s.venuePhotoUrl ?? '', 950000),
    ceremonyTime: clampStr(s.ceremonyTime ?? '', 40),
    ceremonyPlace: clampStr(s.ceremonyPlace ?? '', 160),
    ceremonyAddress: clampStr(s.ceremonyAddress ?? '', 240),
    ceremonyLat: finiteNum(s.ceremonyLat),
    ceremonyLng: finiteNum(s.ceremonyLng),
    partyTime: clampStr(s.partyTime ?? '', 40),
    partyPlace: clampStr(s.partyPlace ?? '', 160),
    partyAddress: clampStr(s.partyAddress ?? '', 240),
    inviteText1: clampStr(s.inviteText1 ?? '', 1000),
    inviteText2: clampStr(s.inviteText2 ?? '', 1000),
    footerText: clampStr(s.footerText ?? '', 400),
    emailEnabled: Boolean(s.emailEnabled),
    notifySound: s.notifySound !== false,
    entranceSound: s.entranceSound !== false,
    emailProvider:
      s.emailProvider === 'emailjs' || s.emailProvider === 'webhook' ? s.emailProvider : 'mailto',
    emailNotifyTo: clampStr(s.emailNotifyTo ?? '', 200),
    emailPublicKey: clampStr(s.emailPublicKey ?? '', 120),
    emailServiceId: clampStr(s.emailServiceId ?? '', 120),
    emailTemplateId: clampStr(s.emailTemplateId ?? '', 120),
    emailWebhookUrl: clampStr(s.emailWebhookUrl ?? '', 400),
    entranceAccessCode: clampStr(s.entranceAccessCode ?? '', 64),
    rsvpMusicEnabled: Boolean(s.rsvpMusicEnabled),
    rsvpMusicUrl: clampStr(s.rsvpMusicUrl ?? '', 500),
    rsvpMusicTitle: clampStr(s.rsvpMusicTitle ?? '', 160),
    rsvpMusicMime: clampStr(s.rsvpMusicMime ?? '', 80),
    rsvpMusicVolume: Math.min(1, Math.max(0, typeof s.rsvpMusicVolume === 'number' && Number.isFinite(s.rsvpMusicVolume) ? s.rsvpMusicVolume : 0.7)),
    updatedAt: serverTimestamp(),
  });
}

function buildPublicEventDoc(s: WeddingSettings, entranceKeyHash?: string) {
  return stripUndefined({
    id: 'main',
    coupleNames: clampStr(s.coupleNames, 120).trim() || 'Jennifer & Arnold',
    eventDate: clampStr(s.eventDate, 60).trim() || '24 - 12 - 2026',
    eventDay: clampStr(s.eventDay ?? '', 40),
    venue: clampStr(s.venue ?? '', 160),
    address: clampStr(s.address ?? '', 240),
    venueLat: finiteNum(s.venueLat),
    venueLng: finiteNum(s.venueLng),
    ceremonyTime: clampStr(s.ceremonyTime ?? '', 40),
    ceremonyPlace: clampStr(s.ceremonyPlace ?? '', 160),
    ceremonyAddress: clampStr(s.ceremonyAddress ?? '', 240),
    ceremonyLat: finiteNum(s.ceremonyLat),
    ceremonyLng: finiteNum(s.ceremonyLng),
    partyTime: clampStr(s.partyTime ?? '', 40),
    partyPlace: clampStr(s.partyPlace ?? '', 160),
    partyAddress: clampStr(s.partyAddress ?? '', 240),
    photoUrl: clampStr(s.photoUrl ?? '', 950000),
    venuePhotoUrl: clampStr(s.venuePhotoUrl ?? '', 950000),
    inviteText1: clampStr(s.inviteText1 ?? '', 1000),
    inviteText2: clampStr(s.inviteText2 ?? '', 1000),
    footerText: clampStr(s.footerText ?? '', 400),
    entranceKeyHash: clampStr(entranceKeyHash ?? '', 128),
    entranceSound: s.entranceSound !== false,
    rsvpMusicEnabled: Boolean(s.rsvpMusicEnabled),
    rsvpMusicUrl: clampStr(s.rsvpMusicUrl ?? '', 500),
    rsvpMusicTitle: clampStr(s.rsvpMusicTitle ?? '', 160),
    rsvpMusicMime: clampStr(s.rsvpMusicMime ?? '', 80),
    rsvpMusicVolume: Math.min(1, Math.max(0, typeof s.rsvpMusicVolume === 'number' && Number.isFinite(s.rsvpMusicVolume) ? s.rsvpMusicVolume : 0.7)),
    updatedAt: serverTimestamp(),
  });
}

function doesPublicEventNeedSync(
  current: Record<string, unknown> | null,
  expected: Record<string, unknown>,
): boolean {
  if (!current) return true;
  const strKeys = [
    'coupleNames',
    'eventDate',
    'eventDay',
    'venue',
    'address',
    'ceremonyTime',
    'ceremonyPlace',
    'ceremonyAddress',
    'partyTime',
    'partyPlace',
    'partyAddress',
    'photoUrl',
    'venuePhotoUrl',
    'inviteText1',
    'inviteText2',
    'footerText',
    'entranceKeyHash',
    'rsvpMusicUrl',
    'rsvpMusicTitle',
    'rsvpMusicMime',
  ];
  for (const key of strKeys) {
    if (String(current[key] ?? '') !== String(expected[key] ?? '')) {
      return true;
    }
  }
  const numKeys = ['venueLat', 'venueLng', 'ceremonyLat', 'ceremonyLng', 'rsvpMusicVolume'];
  for (const key of numKeys) {
    const curVal = typeof current[key] === 'number' && Number.isFinite(current[key]) ? current[key] : undefined;
    const expVal = typeof expected[key] === 'number' && Number.isFinite(expected[key]) ? expected[key] : undefined;
    if (curVal !== expVal) return true;
  }
  if (Boolean(current.entranceSound !== false) !== Boolean(expected.entranceSound !== false)) {
    return true;
  }
  if (Boolean(current.rsvpMusicEnabled) !== Boolean(expected.rsvpMusicEnabled)) {
    return true;
  }
  return false;
}

export function WeddingProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isAuthorizedAdmin, setIsAuthorizedAdmin] = useState(false);
  const [dataLoading, setDataLoading] = useState(true);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('acm_theme');
      if (saved === 'dark') return true;
      if (saved === 'light') return false;
      return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
    } catch {
      return false;
    }
  });

  const [settings, setSettings] = useState<WeddingSettings>(() => {
    const local = readLocalSettings();
    if (local) return local;
    return {
      ...DEFAULT_SETTINGS,
      workspaceId: WORKSPACE_ID,
      allowedUids: ['primary'],
    };
  });
  const [programs, setPrograms] = useState<ProgramItem[]>([]);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [tables, setTables] = useState<TableElement[]>([]);
  const [budget, setBudget] = useState<BudgetExpense[]>([]);
  const [plannedBudget, setPlannedBudget] = useState<number>(3500);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [providers, setProviders] = useState<Provider[]>([]);
  const [consumption, setConsumption] = useState<ConsumptionItem[]>([]);
  const [checkins, setCheckins] = useState<CheckinLog[]>([]);
  const [categories, setCategories] = useState<CustomCategory[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const { t } = useLanguage();
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);
  const [unseenRsvpIds, setUnseenRsvpIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('acm_unseen_rsvps');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const seededRef = useRef(false);
  const entranceCodeSyncedRef = useRef(false);
  const publicEventSyncedRef = useRef(false);
  const localServerSyncedRef = useRef(false);
  const guestsRef = useRef<Guest[]>([]);
  guestsRef.current = guests;
  const rawGuestsRef = useRef<Guest[]>([]);
  const rsvpInvitesRef = useRef<RsvpInvite[]>([]);
  const inFlightReconcileIdsRef = useRef<Set<string>>(new Set());
  const inFlightHashSyncIdsRef = useRef<Set<string>>(new Set());
  const checkinsRef = useRef<CheckinLog[]>([]);
  checkinsRef.current = checkins;
  const settingsRef = useRef<WeddingSettings>(settings);
  settingsRef.current = settings;
  const tRef = useRef(t);
  tRef.current = t;
  const inFlightSettingsWritesRef = useRef(0);
  const settingsWriteSeqRef = useRef(0);
  const activeSettingsWriteRef = useRef<Promise<void> | null>(null);
  const pendingSettingsFlushRef = useRef<(() => WeddingSettings | null) | null>(null);

  useEffect(() => {
    ensureAudioUnlocked();
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('acm_unseen_rsvps', JSON.stringify(unseenRsvpIds));
    } catch {
      // ignore storage failure
    }
  }, [unseenRsvpIds]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'acm_unseen_rsvps') {
        try {
          const parsed = e.newValue ? JSON.parse(e.newValue) : [];
          setUnseenRsvpIds(
            Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [],
          );
        } catch {
          setUnseenRsvpIds([]);
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const markRsvpSeen = useCallback((guestIdOrCode: string) => {
    const match = guestsRef.current.find(
      (g) => g.id === guestIdOrCode || g.code === guestIdOrCode,
    );
    const removeSet = new Set([guestIdOrCode]);
    if (match) {
      removeSet.add(match.id);
      removeSet.add(match.code);
    }
    setUnseenRsvpIds((prev) => prev.filter((id) => !removeSet.has(id)));
  }, []);

  const markAllRsvpsSeen = useCallback(() => {
    setUnseenRsvpIds([]);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('acm_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [isDark]);

  const toggleDark = useCallback(() => {
    setIsDark((prev) => !prev);
  }, []);

  const showToast = useCallback((message: string, variant: ToastMessage['variant'] = 'info') => {
    const id = makeId('t');
    setToasts((prev) => [...prev.slice(-3), { id, message, variant }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const confirmAction = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmState({
        ...opts,
        resolve: (ok: boolean) => {
          setConfirmState(null);
          resolve(ok);
        },
      });
    });
  }, []);

  // Online / offline status detection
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

  // Initial Firestore server check + Auth observer
  useEffect(() => {
    testConnection().catch(() => undefined);
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      if (!fbUser) {
        setIsAuthorizedAdmin(false);
        setAuthLoading(false);
        setDataLoading(false);
        return;
      }
      try {
        if (fbUser.email === PRIMARY_ADMIN_EMAIL && fbUser.emailVerified) {
          setIsAuthorizedAdmin(true);
        } else if (fbUser.emailVerified) {
          const adminDoc = await getDoc(doc(db, 'admins', fbUser.uid));
          setIsAuthorizedAdmin(adminDoc.exists());
        } else {
          setIsAuthorizedAdmin(false);
        }
      } catch {
        setIsAuthorizedAdmin(fbUser.email === PRIMARY_ADMIN_EMAIL && fbUser.emailVerified);
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, []);

  const currentAllowedUids = useMemo(() => {
    const set = new Set<string>();
    if (user?.uid) set.add(user.uid);
    admins.forEach((a) => {
      if (typeof a.uid === 'string' && a.uid.trim()) set.add(a.uid.trim());
    });
    if (settings.allowedUids) {
      settings.allowedUids.forEach((u) => {
        if (typeof u === 'string' && u.trim() && u !== 'primary') set.add(u.trim());
      });
    }
    if (set.size === 0) set.add('primary');
    return Array.from(set).slice(0, 10);
  }, [user?.uid, admins, settings.allowedUids]);

  const buildSettingsPayload = useCallback(
    (s: WeddingSettings) => buildSettingsDoc(s, currentAllowedUids),
    [currentAllowedUids],
  );

  const buildPublicEventPayload = useCallback(
    async (s: WeddingSettings) => {
      const code = s.entranceAccessCode ?? DEFAULT_SETTINGS.entranceAccessCode ?? 'JA2026';
      const hash = await sha256Text(code);
      return buildPublicEventDoc(s, hash);
    },
    [],
  );

  const buildGuestPayload = useCallback(
    (g: Guest) =>
      stripUndefined({
        id: g.id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        code: clampStr(g.code, 30),
        name: clampStr(g.name, 140).trim() || 'Invité',
        phone: clampStr(g.phone ?? '', 40),
        type: g.type || 'Singleton',
        category: clampStr(g.category ?? '', 60),
        table: clampStr(g.table ?? '', 80),
        rsvp: g.rsvp || 'En attente',
        rsvpDate: clampStr(g.rsvpDate ?? '', 30),
        rsvpTime: clampStr(g.rsvpTime ?? '', 30),
        message: clampStr(g.message ?? '', 500),
        locked: Boolean(g.locked),
        invitationActive: Boolean(g.invitationActive),
        invitationSent: Boolean(g.invitationSent),
        invitationSentAt: clampStr(g.invitationSentAt ?? '', 60),
        linkSent: Boolean(g.linkSent),
        linkSentAt: clampStr(g.linkSentAt ?? '', 60),
        qrToken: clampStr(g.qrToken ?? '', 64),
        checkedIn: Boolean(g.checkedIn),
        checkedInAt: clampStr(g.checkedInAt ?? '', 60),
        updatedAt: serverTimestamp(),
      }),
    [currentAllowedUids],
  );

  const buildRsvpInvitePayload = useCallback(
    async (g: Guest, eventDateOverride?: string, preservedSubmittedPhoneHash?: string) => {
      const phoneHash = await sha256Digits(g.phone);
      const deadline = getRsvpDeadlineDate(eventDateOverride || settings.eventDate);
      return stripUndefined({
        code: clampStr(g.code, 30),
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        guestId: g.id,
        name: clampStr(g.name, 140).trim() || 'Invité',
        type: g.type || 'Singleton',
        table: clampStr(g.table ?? '', 80),
        phoneHash,
        rsvp: g.rsvp || 'En attente',
        rsvpDate: clampStr(g.rsvpDate ?? '', 30),
        rsvpTime: clampStr(g.rsvpTime ?? '', 30),
        message: clampStr(g.message ?? '', 500),
        locked: Boolean(g.locked),
        invitationActive: Boolean(g.invitationActive ?? g.rsvp === 'Oui'),
        qrToken: clampStr(g.qrToken ?? '', 64),
        submittedPhoneHash:
          Boolean(g.locked) && preservedSubmittedPhoneHash
            ? clampStr(preservedSubmittedPhoneHash, 128)
            : undefined,
        checkedIn: Boolean(g.checkedIn),
        checkedInAt: clampStr(g.checkedInAt ?? '', 60),
        expiresAt: Timestamp.fromDate(deadline),
        updatedAt: serverTimestamp(),
      });
    },
    [currentAllowedUids, settings.eventDate],
  );

  const seedInitialWorkspace = useCallback(
    async (uid: string, options?: { onlyIfMissing?: boolean }) => {
      const onlyIfMissing = options?.onlyIfMissing ?? true;
      const uids = [uid];
      const localFallback = readLocalSettings();
      const initialSettings: WeddingSettings = {
        ...DEFAULT_SETTINGS,
        ...(localFallback ?? {}),
        id: 'main',
        workspaceId: WORKSPACE_ID,
        allowedUids: uids,
      };
      const entranceKeyHash = await sha256Text(initialSettings.entranceAccessCode || 'JA2026');

      const writeSingleDocSafe = async (
        colName: string,
        docId: string,
        payload: Record<string, unknown>,
        skipIfExists: boolean,
      ) => {
        const ref = doc(db, colName, docId);
        if (skipIfExists) {
          try {
            const existingSnap = await getDocFromServer(ref);
            if (existingSnap.exists()) return;
          } catch {
            // proceed to write attempt
          }
        }
        try {
          await setDoc(ref, payload);
        } catch (err) {
          if (isPermDeniedError(err)) {
            await deleteDoc(ref).catch(() => undefined);
            await setDoc(ref, payload);
          } else {
            throw err;
          }
        }
      };

      const seedCollectionSafe = async (
        colName: string,
        items: Array<{ id: string; data: Record<string, unknown> }>,
      ) => {
        if (items.length === 0) return;
        if (onlyIfMissing) {
          try {
            const existingSnap = await getDocsFromServer(
              query(collection(db, colName), where('workspaceId', '==', WORKSPACE_ID), limit(1)),
            );
            if (!existingSnap.empty) return;
          } catch {
            // fall through to per-doc safety
          }
        }
        try {
          const batch = writeBatch(db);
          for (const item of items) {
            batch.set(doc(db, colName, item.id), item.data);
          }
          await batch.commit();
        } catch (err) {
          if (!isPermDeniedError(err)) throw err;
          for (const item of items) {
            await writeSingleDocSafe(colName, item.id, item.data, onlyIfMissing);
          }
        }
      };

      try {
        await writeSingleDocSafe(
          'settings',
          'main',
          buildSettingsDoc(initialSettings, uids),
          false,
        );
        await writeSingleDocSafe(
          'publicEvent',
          'main',
          buildPublicEventDoc(initialSettings, entranceKeyHash),
          onlyIfMissing,
        );
        await writeSingleDocSafe(
          'budgetPlanned',
          'bp1',
          { id: 'bp1', workspaceId: WORKSPACE_ID, allowedUids: uids, amount: 3500, updatedAt: serverTimestamp() },
          onlyIfMissing,
        );

        await seedCollectionSafe(
          'programs',
          DEFAULT_PROGRAMS.map((p) => ({
            id: p.id,
            data: { ...p, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'tables',
          DEFAULT_TABLES.map((t) => ({
            id: t.id,
            data: { ...t, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'budget',
          DEFAULT_BUDGET.map((b) => ({
            id: b.id,
            data: { ...b, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'invoices',
          DEFAULT_INVOICES.map((inv) => ({
            id: inv.id,
            data: { ...inv, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'providers',
          DEFAULT_PROVIDERS.map((pr) => ({
            id: pr.id,
            data: { ...pr, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'consumption',
          DEFAULT_CONSUMPTION.map((c) => ({
            id: c.id,
            data: { ...c, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );
        await seedCollectionSafe(
          'categories',
          DEFAULT_CATEGORIES.map((cat) => ({
            id: cat.id,
            data: { ...cat, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() },
          })),
        );

        let shouldSeedGuests = true;
        if (onlyIfMissing) {
          try {
            const existingGuests = await getDocsFromServer(
              query(collection(db, 'guests'), where('workspaceId', '==', WORKSPACE_ID), limit(1)),
            );
            if (!existingGuests.empty) {
              shouldSeedGuests = false;
            }
          } catch {
            shouldSeedGuests = true;
          }
        }
        if (shouldSeedGuests) {
          const guestItems = DEFAULT_GUESTS.map((g) => ({
            id: g.id,
            data: stripUndefined({ ...g, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() }),
          }));
          const inviteItems = await Promise.all(
            DEFAULT_GUESTS.map(async (g) => {
              const phoneHash = await sha256Digits(g.phone);
              return {
                id: g.code,
                data: stripUndefined({
                  code: g.code,
                  workspaceId: WORKSPACE_ID,
                  allowedUids: uids,
                  guestId: g.id,
                  name: g.name,
                  type: g.type,
                  table: g.table ?? '',
                  phoneHash,
                  rsvp: g.rsvp,
                  rsvpDate: g.rsvpDate ?? '',
                  rsvpTime: g.rsvpTime ?? '',
                  message: g.message ?? '',
                  locked: Boolean(g.locked),
                  invitationActive: Boolean(g.invitationActive),
                  qrToken: g.qrToken ?? '',
                  checkedIn: Boolean(g.checkedIn),
                  checkedInAt: g.checkedInAt ?? '',
                  expiresAt: Timestamp.fromDate(getRsvpDeadlineDate(DEFAULT_SETTINGS.eventDate)),
                  updatedAt: serverTimestamp(),
                }),
              };
            }),
          );
          await seedCollectionSafe('guests', guestItems);
          await seedCollectionSafe('rsvpInvites', inviteItems);
        }

        let shouldSeedCheckins = true;
        if (onlyIfMissing) {
          try {
            const existingCheckins = await getDocsFromServer(
              query(collection(db, 'checkins'), where('workspaceId', '==', WORKSPACE_ID), limit(1)),
            );
            if (!existingCheckins.empty) {
              shouldSeedCheckins = false;
            }
          } catch {
            shouldSeedCheckins = true;
          }
        }
        if (shouldSeedCheckins) {
          for (const ch of DEFAULT_CHECKINS) {
            await writeSingleDocSafe(
              'checkins',
              ch.id,
              {
                ...ch,
                workspaceId: WORKSPACE_ID,
                allowedUids: uids,
                submittedEntranceHash: entranceKeyHash,
                createdAt: serverTimestamp(),
              },
              true,
            );
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'workspace/seed');
      }
    },
    [],
  );

  const persistReconciledGuests = useCallback(async (baseGuests: Guest[], invites: RsvpInvite[]) => {
    if (!baseGuests.length || !invites.length) return;
    const byGuestId = new Map<string, RsvpInvite>();
    const byCode = new Map<string, RsvpInvite>();
    for (const inv of invites) {
      if (inv.guestId) byGuestId.set(inv.guestId, inv);
      if (inv.code) byCode.set(inv.code.toUpperCase(), inv);
    }
    const updates: Array<{ guest: Guest; inv: RsvpInvite }> = [];
    for (const g of baseGuests) {
      const inv = byGuestId.get(g.id) || byCode.get((g.code || '').toUpperCase());
      if (!inv || !inv.locked) continue;
      if (inv.rsvp !== 'Oui' && inv.rsvp !== 'Non') continue;
      const hasInvChecked = typeof inv.checkedIn === 'boolean';
      const nextCheckedIn = hasInvChecked ? Boolean(inv.checkedIn) : Boolean(g.checkedIn);
      const nextCheckedInAt = nextCheckedIn ? (inv.checkedInAt || g.checkedInAt || '') : '';
      const needsSync =
        !g.locked ||
        g.rsvp !== inv.rsvp ||
        (inv.message || '') !== (g.message || '') ||
        (inv.rsvpDate || '') !== (g.rsvpDate || '') ||
        (inv.rsvpTime || '') !== (g.rsvpTime || '') ||
        Boolean(g.invitationActive) !== (inv.rsvp === 'Oui') ||
        (hasInvChecked && nextCheckedIn !== Boolean(g.checkedIn));
      if (needsSync && !inFlightReconcileIdsRef.current.has(g.id)) {
        updates.push({ guest: g, inv: { ...inv, checkedIn: nextCheckedIn, checkedInAt: nextCheckedInAt } });
      }
    }
    for (const { guest, inv } of updates) {
      inFlightReconcileIdsRef.current.add(guest.id);
      try {
        await updateDoc(doc(db, 'guests', guest.id), {
          rsvp: inv.rsvp,
          message: clampStr(inv.message ?? '', 500),
          locked: true,
          invitationActive: inv.rsvp === 'Oui',
          rsvpDate: clampStr(inv.rsvpDate ?? '', 30),
          rsvpTime: clampStr(inv.rsvpTime ?? '', 30),
          checkedIn: Boolean(inv.checkedIn),
          checkedInAt: clampStr(inv.checkedInAt ?? '', 60),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        console.warn(`Guest RSVP sync failed for ${guest.id}:`, err);
      } finally {
        inFlightReconcileIdsRef.current.delete(guest.id);
      }
    }
  }, []);

  const syncCheckinHashes = useCallback(async (items: CheckinLog[], accessCode?: string) => {
    if (!items.length) return;
    const code = (accessCode || settingsRef.current.entranceAccessCode || DEFAULT_SETTINGS.entranceAccessCode || 'JA2026').trim();
    const targetHash = await sha256Text(code);
    if (!targetHash) return;
    const mismatched = items.filter(
      (c) =>
        c.id &&
        !c.id.startsWith('checked_') &&
        c.submittedEntranceHash !== targetHash &&
        !inFlightHashSyncIdsRef.current.has(c.id),
    );
    if (mismatched.length === 0) return;
    mismatched.forEach((c) => inFlightHashSyncIdsRef.current.add(c.id));
    try {
      for (let i = 0; i < mismatched.length; i += 350) {
        const batch = writeBatch(db);
        mismatched.slice(i, i + 350).forEach((c) => {
          batch.update(doc(db, 'checkins', c.id), { submittedEntranceHash: targetHash });
        });
        await batch.commit();
      }
    } catch (err) {
      console.warn('Checkin hash sync failed:', err);
    } finally {
      mismatched.forEach((c) => inFlightHashSyncIdsRef.current.delete(c.id));
    }
  }, []);

  // Real-time multi-device Firestore listeners when authorized admin is signed in
  useEffect(() => {
    if (!user || !isAuthorizedAdmin) {
      rawGuestsRef.current = [];
      rsvpInvitesRef.current = [];
      return;
    }

    setDataLoading(true);
    const constraints: QueryConstraint[] = [where('workspaceId', '==', WORKSPACE_ID)];
    if (user.email !== PRIMARY_ADMIN_EMAIL) {
      constraints.push(where('allowedUids', 'array-contains', user.uid));
    }

    const qFor = (colName: string) => query(collection(db, colName), ...constraints);

    const unsubs: Array<() => void> = [];

    // 1. Settings (and auto-seed once if confirmed absent on server)
    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'main'),
        async (snap) => {
          if (!snap.exists()) {
            if (snap.metadata.fromCache) {
              if (typeof navigator !== 'undefined' && !navigator.onLine) {
                setDataLoading(false);
              }
              return;
            }
            if (!seededRef.current && user.email === PRIMARY_ADMIN_EMAIL) {
              seededRef.current = true;
              try {
                const serverSnap = await getDocFromServer(doc(db, 'settings', 'main'));
                if (!serverSnap.exists()) {
                  await seedInitialWorkspace(user.uid, { onlyIfMissing: true });
                } else {
                  setSettings({ ...DEFAULT_SETTINGS, ...(serverSnap.data() as WeddingSettings) });
                }
              } catch (err) {
                console.error('Workspace verification/seed failed:', err);
                setSyncStatus('error');
              }
            }
            setDataLoading(false);
            return;
          }
          seededRef.current = true;
          const snapData = snap.data() as WeddingSettings;
          const mergedSettings: WeddingSettings = { ...DEFAULT_SETTINGS, ...snapData };
          if (inFlightSettingsWritesRef.current === 0 && !snap.metadata.hasPendingWrites) {
            settingsRef.current = mergedSettings;
            setSettings(mergedSettings);
            if (!snap.metadata.fromCache) {
              writeLocalSettings(mergedSettings);
              sha256Text(mergedSettings.entranceAccessCode ?? DEFAULT_SETTINGS.entranceAccessCode ?? 'JA2026')
                .then((h) => writeLocalPublicEvent(buildPublicEventSnapshot(mergedSettings, h)))
                .catch(() => undefined);
              if (!localServerSyncedRef.current) {
                localServerSyncedRef.current = true;
                user
                  .getIdToken()
                  .then((token) => pushServerLocalSettings(token, mergedSettings))
                  .catch(() => undefined);
              }
            }
          }
          if (
            !snapData.entranceAccessCode &&
            !entranceCodeSyncedRef.current &&
            !snap.metadata.fromCache &&
            user.email === PRIMARY_ADMIN_EMAIL
          ) {
            entranceCodeSyncedRef.current = true;
            const defaultCode = DEFAULT_SETTINGS.entranceAccessCode || 'JA2026';
            sha256Text(defaultCode)
              .then(async (hash) => {
                await updateDoc(doc(db, 'settings', 'main'), {
                  entranceAccessCode: defaultCode,
                  updatedAt: serverTimestamp(),
                });
                await updateDoc(doc(db, 'publicEvent', 'main'), {
                  entranceKeyHash: hash,
                  updatedAt: serverTimestamp(),
                });
              })
              .catch(() => undefined);
          }
          if (
            !publicEventSyncedRef.current &&
            !snap.metadata.fromCache &&
            !snap.metadata.hasPendingWrites &&
            inFlightSettingsWritesRef.current === 0 &&
            user.email === PRIMARY_ADMIN_EMAIL
          ) {
            getDocServerWithRetry(doc(db, 'publicEvent', 'main'))
              .then(async (pubSnap) => {
                const pub = pubSnap.exists() ? (pubSnap.data() as Record<string, unknown>) : null;
                const expectedPayload = await buildPublicEventPayload(mergedSettings);
                const needsRepair = doesPublicEventNeedSync(pub, expectedPayload);
                if (needsRepair && inFlightSettingsWritesRef.current === 0) {
                  const pubRef = doc(db, 'publicEvent', 'main');
                  try {
                    await setDoc(pubRef, expectedPayload);
                  } catch (err) {
                    if (isPermDeniedError(err)) {
                      await deleteDoc(pubRef).catch(() => undefined);
                      await setDoc(pubRef, expectedPayload);
                    } else {
                      throw err;
                    }
                  }
                }
                publicEventSyncedRef.current = true;
              })
              .catch(() => undefined);
          }
          setDataLoading(false);
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'settings/main'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('programs'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as ProgramItem).sort((a, b) => a.order - b.order);
          setPrograms(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'programs'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('guests'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as Guest);
          rawGuestsRef.current = list;
          setGuests(reconcileGuestsWithInvites(list, rsvpInvitesRef.current));
          persistReconciledGuests(list, rsvpInvitesRef.current).catch(() => undefined);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'guests'),
      ),
    );

    // Real-time reconciliation from public RSVP submissions into guests directory + new submission alerts
    unsubs.push(
      onSnapshot(
        qFor('rsvpInvites'),
        (snap) => {
          const invites = snap.docs.map((d) => d.data() as RsvpInvite);
          rsvpInvitesRef.current = invites;

          // 1. Immediately reflect locked OUI/NON answers in React state (zero delay across Invités & Suivi RSVP)
          if (rawGuestsRef.current.length > 0) {
            setGuests(reconcileGuestsWithInvites(rawGuestsRef.current, invites));
          }

          // 2. Detect newly submitted RSVP confirmations FROM GUESTS ONLY & notify instantly
          try {
            const knownRaw = localStorage.getItem('acm_known_locked_rsvps');
            const isFirstBaseline = knownRaw === null;

            // Avoid locking in an empty/stale cache baseline before the first server snapshot arrives
            if (!isFirstBaseline || !snap.metadata.fromCache) {
              const knownMap: Record<string, string> = knownRaw ? JSON.parse(knownRaw) : {};
              const newlyLocked: RsvpInvite[] = [];
              const validConfirmedInvitesByKey = new Map<string, string>();
              const activeCodes = new Set<string>();

              for (const inv of invites) {
                activeCodes.add(inv.code);
                if (isGuestSubmittedConfirmation(inv)) {
                  const canonicalId = inv.guestId || inv.code;
                  if (inv.guestId) validConfirmedInvitesByKey.set(inv.guestId, canonicalId);
                  if (inv.code) validConfirmedInvitesByKey.set(inv.code, canonicalId);

                  const sig = getGuestConfirmationSignature(inv);
                  if (isFirstBaseline) {
                    knownMap[inv.code] = sig;
                  } else if (knownMap[inv.code] !== sig) {
                    knownMap[inv.code] = sig;
                    newlyLocked.push(inv);
                  }
                } else if (knownMap[inv.code]) {
                  delete knownMap[inv.code];
                }
              }

              // Clean deleted/removed invites from knownMap once confirmed by server
              if (!snap.metadata.fromCache) {
                for (const code of Object.keys(knownMap)) {
                  if (!activeCodes.has(code)) {
                    delete knownMap[code];
                  }
                }
              }

              localStorage.setItem('acm_known_locked_rsvps', JSON.stringify(knownMap));

              setUnseenRsvpIds((prev) => {
                const next = new Set<string>();
                if (!snap.metadata.fromCache || invites.length > 0) {
                  for (const id of prev) {
                    const canonical = validConfirmedInvitesByKey.get(id);
                    if (canonical) next.add(canonical);
                  }
                } else {
                  for (const id of prev) next.add(id);
                }
                for (const inv of newlyLocked) {
                  next.add(inv.guestId || inv.code);
                }
                const arr = Array.from(next);
                if (arr.length === prev.length && arr.every((v, idx) => v === prev[idx])) {
                  return prev;
                }
                return arr;
              });

              if (newlyLocked.length > 0) {
                const latest = newlyLocked[newlyLocked.length - 1];
                if (settingsRef.current.notifySound !== false) {
                  playRsvpNotificationSound(latest.rsvp === 'Oui' ? 'yes' : 'no');
                }
                newlyLocked.slice(-2).forEach((inv) => {
                  showToast(
                    tRef.current(inv.rsvp === 'Oui' ? 'rsvpAlert.toastYes' : 'rsvpAlert.toastNo', {
                      name: inv.name,
                    }),
                    'gold',
                  );
                });
              }
            }
          } catch {
            // ignore storage errors
          }

          // 3. Persist reconciled RSVP status to Firestore guests collection
          persistReconciledGuests(rawGuestsRef.current, invites).catch(() => undefined);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'rsvpInvites'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('tables'),
        (snap) => {
          setTables(snap.docs.map((d) => d.data() as TableElement));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'tables'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('budget'),
        (snap) => {
          setBudget(snap.docs.map((d) => d.data() as BudgetExpense));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'budget'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('budgetPlanned'),
        (snap) => {
          const first = snap.docs[0]?.data() as { amount?: number } | undefined;
          if (typeof first?.amount === 'number') setPlannedBudget(first.amount);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'budgetPlanned'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('invoices'),
        (snap) => {
          setInvoices(snap.docs.map((d) => d.data() as Invoice));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'invoices'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('providers'),
        (snap) => {
          setProviders(snap.docs.map((d) => d.data() as Provider));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'providers'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('consumption'),
        (snap) => {
          setConsumption(snap.docs.map((d) => d.data() as ConsumptionItem));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'consumption'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('checkins'),
        (snap) => {
          const list = snap.docs
            .map((d) => d.data() as CheckinLog)
            .sort((a, b) => {
              const diff = getCheckinSortMs(b) - getCheckinSortMs(a);
              if (diff !== 0) return diff;
              return (b.time || '').localeCompare(a.time || '');
            });
          setCheckins(list);
          if (!snap.metadata.fromCache) {
            syncCheckinHashes(list).catch(() => undefined);
          }
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'checkins'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('categories'),
        (snap) => {
          const list = snap.docs.map((d) => d.data() as CustomCategory).sort((a, b) => a.order - b.order);
          setCategories(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'categories'),
      ),
    );

    unsubs.push(
      onSnapshot(
        qFor('admins'),
        (snap) => {
          setAdmins(snap.docs.map((d) => d.data() as AdminUser));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'admins'),
      ),
    );

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [user, isAuthorizedAdmin, seedInitialWorkspace, persistReconciledGuests, syncCheckinHashes]);

  // Local settings management & cross-tab sharing for authorized admins
  useEffect(() => {
    if (!user || !isAuthorizedAdmin) {
      localServerSyncedRef.current = false;
      return;
    }
    let active = true;

    const unsubLocal = subscribeLocalSettings((nextLocal) => {
      if (!active || inFlightSettingsWritesRef.current > 0) return;
      settingsRef.current = nextLocal;
      setSettings(nextLocal);
    });

    user
      .getIdToken()
      .then((token) => fetchServerLocalSettings(token))
      .then(async (serverLocal) => {
        if (!active || !serverLocal || inFlightSettingsWritesRef.current > 0) return;
        if (!seededRef.current) {
          settingsRef.current = serverLocal;
          setSettings(serverLocal);
          writeLocalSettings(serverLocal);
          const hash = await sha256Text(
            serverLocal.entranceAccessCode ?? DEFAULT_SETTINGS.entranceAccessCode ?? 'JA2026',
          );
          if (active) {
            writeLocalPublicEvent(buildPublicEventSnapshot(serverLocal, hash));
          }
        }
      })
      .catch(() => undefined);

    return () => {
      active = false;
      unsubLocal();
    };
  }, [user, isAuthorizedAdmin]);

  const runSave = useCallback(async <T,>(fn: () => Promise<T>): Promise<T> => {
    setSyncStatus('saving');
    try {
      const res = await fn();
      setLastSavedAt(new Date());
      setSyncStatus(navigator.onLine ? 'synced' : 'offline');
      return res;
    } catch (err) {
      setSyncStatus('error');
      throw err;
    }
  }, []);

  const loginWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      if (code !== 'auth/popup-closed-by-user') {
        showToast(tRef.current('auth.loginError'), 'error');
      }
    }
  }, [showToast]);

  const logout = useCallback(async () => {
    clearLocalSettings();
    await signOut(auth);
  }, []);

  const registerPendingSettingsFlush = useCallback(
    (fn: (() => WeddingSettings | null) | null) => {
      pendingSettingsFlushRef.current = fn;
    },
    [],
  );

  const writeSingletonWithRetry = useCallback(
    async (colName: 'settings' | 'publicEvent', payload: Record<string, unknown>) => {
      const ref = doc(db, colName, 'main');
      const delays = [0, 350];
      let lastErr: unknown;
      for (let i = 0; i < delays.length; i++) {
        if (delays[i] > 0) await sleepMs(delays[i]);
        try {
          await setDoc(ref, payload);
          return;
        } catch (err) {
          if (isPermDeniedError(err) && isAuthorizedAdmin) {
            seededRef.current = true;
            await deleteDoc(ref).catch(() => undefined);
            await setDoc(ref, payload);
            return;
          }
          lastErr = err;
          if (!isTransientFirestoreError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
            throw err;
          }
        }
      }
      throw lastErr;
    },
    [isAuthorizedAdmin],
  );

  const updateSettings = useCallback(
    async (partial: Partial<WeddingSettings>) => {
      const mySeq = ++settingsWriteSeqRef.current;
      const prev = settingsRef.current;
      const next: WeddingSettings = { ...prev, ...partial, id: 'main', workspaceId: WORKSPACE_ID };
      const dateChanged = Boolean(partial.eventDate && partial.eventDate !== prev.eventDate);
      settingsRef.current = next;
      setSettings(next);

      // Immediately persist and broadcast locally so the app shares photos & settings instantaneously
      writeLocalSettings(next);
      sha256Text(next.entranceAccessCode ?? DEFAULT_SETTINGS.entranceAccessCode ?? 'JA2026')
        .then((hash) => writeLocalPublicEvent(buildPublicEventSnapshot(next, hash)))
        .catch(() => undefined);

      const priorWrite = activeSettingsWriteRef.current;
      const runCurrentWrite = (async () => {
        if (priorWrite) {
          await priorWrite.catch(() => undefined);
        }

        const settingsPayload = buildSettingsPayload(next);
        const publicPayload = await buildPublicEventPayload(next);
        writeLocalPublicEvent(
          buildPublicEventSnapshot(next, String(publicPayload.entranceKeyHash ?? '')),
        );

        let savedOnLocalServer = false;
        if (user) {
          try {
            const token = await user.getIdToken();
            savedOnLocalServer = await pushServerLocalSettings(token, next);
            if (savedOnLocalServer) localServerSyncedRef.current = true;
          } catch {
            savedOnLocalServer = false;
          }
        }

        inFlightSettingsWritesRef.current += 1;
        try {
          await runSave(async () => {
            // Write settings/main and publicEvent/main independently to avoid ~1.6MB single-RPC batch limits when photos are attached
            try {
              await writeSingletonWithRetry('settings', settingsPayload);
            } catch (settingsErr) {
              handleFirestoreError(settingsErr, OperationType.WRITE, 'settings/main');
            }

            try {
              await writeSingletonWithRetry('publicEvent', publicPayload);
              publicEventSyncedRef.current = true;
            } catch (publicErr) {
              handleFirestoreError(publicErr, OperationType.WRITE, 'publicEvent/main');
            }

            if (dateChanged && guestsRef.current.length > 0) {
              try {
                const chunk = 350;
                const currentGuests = guestsRef.current;
                const inviteByCode = new Map(
                  rsvpInvitesRef.current.map((inv) => [inv.code.toUpperCase(), inv]),
                );
                for (let i = 0; i < currentGuests.length; i += chunk) {
                  const syncBatch = writeBatch(db);
                  for (const g of currentGuests.slice(i, i + chunk)) {
                    if (!g.code) continue;
                    const existingInv = inviteByCode.get(g.code.toUpperCase());
                    const preserved = g.locked ? existingInv?.submittedPhoneHash : undefined;
                    syncBatch.set(
                      doc(db, 'rsvpInvites', g.code),
                      await buildRsvpInvitePayload(g, next.eventDate, preserved),
                    );
                  }
                  await syncBatch.commit();
                }
              } catch (err) {
                console.error('rsvpInvites deadline sync failed:', err);
              }
            }
            if (
              partial.entranceAccessCode !== undefined &&
              partial.entranceAccessCode !== prev.entranceAccessCode &&
              checkinsRef.current.length > 0
            ) {
              await syncCheckinHashes(checkinsRef.current, next.entranceAccessCode);
            }
          });
        } catch (err) {
          const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
          if (isOffline || savedOnLocalServer) {
            setSyncStatus(isOffline ? 'offline' : 'error');
            setLastSavedAt(new Date());
            if (!isOffline) throw err;
            return;
          }
          if (settingsWriteSeqRef.current === mySeq) {
            settingsRef.current = prev;
            setSettings(prev);
          }
          throw err;
        } finally {
          inFlightSettingsWritesRef.current = Math.max(0, inFlightSettingsWritesRef.current - 1);
        }
      })();

      activeSettingsWriteRef.current = runCurrentWrite;
      try {
        await runCurrentWrite;
      } finally {
        if (activeSettingsWriteRef.current === runCurrentWrite) {
          activeSettingsWriteRef.current = null;
        }
      }
    },
    [
      user,
      runSave,
      buildSettingsPayload,
      buildPublicEventPayload,
      writeSingletonWithRetry,
      buildRsvpInvitePayload,
      syncCheckinHashes,
    ],
  );

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!user || !isAuthorizedAdmin) return false;
    setSyncStatus('saving');
    try {
      // Wait for any active photo/settings write before reading server state so we never clobber in-flight uploads
      if (activeSettingsWriteRef.current) {
        await activeSettingsWriteRef.current.catch(() => undefined);
      }

      const flushed = pendingSettingsFlushRef.current?.() ?? null;
      if (flushed) {
        await updateSettings(flushed);
      }

      const constraints: QueryConstraint[] = [where('workspaceId', '==', WORKSPACE_ID)];
      if (user.email !== PRIMARY_ADMIN_EMAIL) {
        constraints.push(where('allowedUids', 'array-contains', user.uid));
      }

      const [settingsSnap, publicSnap, guestsSnap, invitesSnap, checkinsSnap] = await Promise.all([
        getDocServerWithRetry(doc(db, 'settings', 'main')),
        getDocServerWithRetry(doc(db, 'publicEvent', 'main')),
        getDocsServerWithRetry(query(collection(db, 'guests'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'rsvpInvites'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'checkins'), ...constraints)),
      ]);

      const latestSettings: WeddingSettings = settingsSnap.exists()
        ? { ...DEFAULT_SETTINGS, ...(settingsSnap.data() as WeddingSettings) }
        : settingsRef.current;

      if (!settingsSnap.exists()) {
        await writeSingletonWithRetry('settings', buildSettingsPayload(latestSettings));
      } else if (inFlightSettingsWritesRef.current === 0) {
        settingsRef.current = latestSettings;
        setSettings(latestSettings);
      }

      const expectedPublic = await buildPublicEventPayload(latestSettings);
      const currentPublic = publicSnap.exists() ? (publicSnap.data() as Record<string, unknown>) : null;
      if (doesPublicEventNeedSync(currentPublic, expectedPublic)) {
        await writeSingletonWithRetry('publicEvent', expectedPublic);
      }
      publicEventSyncedRef.current = true;

      writeLocalSettings(latestSettings);
      writeLocalPublicEvent(
        buildPublicEventSnapshot(latestSettings, String(expectedPublic.entranceKeyHash ?? '')),
      );
      user
        .getIdToken()
        .then((token) => pushServerLocalSettings(token, latestSettings))
        .catch(() => undefined);

      const serverGuests = guestsSnap.docs.map((d) => d.data() as Guest);
      const serverInvites = invitesSnap.docs.map((d) => d.data() as RsvpInvite);
      rawGuestsRef.current = serverGuests;
      rsvpInvitesRef.current = serverInvites;
      setGuests(reconcileGuestsWithInvites(serverGuests, serverInvites));
      persistReconciledGuests(serverGuests, serverInvites).catch(() => undefined);

      const serverCheckins = checkinsSnap.docs
        .map((d) => d.data() as CheckinLog)
        .sort((a, b) => {
          const diff = getCheckinSortMs(b) - getCheckinSortMs(a);
          if (diff !== 0) return diff;
          return (b.time || '').localeCompare(a.time || '');
        });
      setCheckins(serverCheckins);

      // Refresh secondary collections in best-effort mode so manual sync keeps every tab fresh
      const secondary = await Promise.allSettled([
        getDocsServerWithRetry(query(collection(db, 'programs'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'tables'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'budget'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'budgetPlanned'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'invoices'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'providers'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'consumption'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'categories'), ...constraints)),
        getDocsServerWithRetry(query(collection(db, 'admins'), ...constraints)),
      ]);

      if (secondary[0].status === 'fulfilled') {
        setPrograms(secondary[0].value.docs.map((d) => d.data() as ProgramItem).sort((a, b) => a.order - b.order));
      }
      if (secondary[1].status === 'fulfilled') {
        setTables(secondary[1].value.docs.map((d) => d.data() as TableElement));
      }
      if (secondary[2].status === 'fulfilled') {
        setBudget(secondary[2].value.docs.map((d) => d.data() as BudgetExpense));
      }
      if (secondary[3].status === 'fulfilled') {
        const first = secondary[3].value.docs[0]?.data() as { amount?: number } | undefined;
        if (typeof first?.amount === 'number') setPlannedBudget(first.amount);
      }
      if (secondary[4].status === 'fulfilled') {
        setInvoices(secondary[4].value.docs.map((d) => d.data() as Invoice));
      }
      if (secondary[5].status === 'fulfilled') {
        setProviders(secondary[5].value.docs.map((d) => d.data() as Provider));
      }
      if (secondary[6].status === 'fulfilled') {
        setConsumption(secondary[6].value.docs.map((d) => d.data() as ConsumptionItem));
      }
      if (secondary[7].status === 'fulfilled') {
        setCategories(secondary[7].value.docs.map((d) => d.data() as CustomCategory).sort((a, b) => a.order - b.order));
      }
      if (secondary[8].status === 'fulfilled') {
        setAdmins(secondary[8].value.docs.map((d) => d.data() as AdminUser));
      }

      setLastSavedAt(new Date());
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced');
      return true;
    } catch (err) {
      console.error('Synchronization failed:', err);
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'error');
      return false;
    }
  }, [
    user,
    isAuthorizedAdmin,
    updateSettings,
    buildSettingsPayload,
    buildPublicEventPayload,
    writeSingletonWithRetry,
    persistReconciledGuests,
  ]);

  const upsertProgram = useCallback(
    async (item: Partial<ProgramItem> & { id?: string; time: string; label: string; order: number }) => {
      const id = item.id && isValidDocId(item.id) ? item.id : makeId('p');
      const payload = stripUndefined({
        id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        time: clampStr(item.time, 30).trim() || '12:00',
        label: clampStr(item.label, 160).trim() || 'Programme',
        order: Math.round(clampNum(item.order, 0, 500, 0)),
        updatedAt: serverTimestamp(),
      });
      await runSave(async () => {
        try {
          await setDoc(doc(db, 'programs', id), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `programs/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const deleteProgram = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'programs', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `programs/${id}`);
        }
      });
    },
    [runSave],
  );

  const upsertGuest = useCallback(
    async (input: Partial<Guest> & { name: string }): Promise<Guest> => {
      const existingGuest = input.id ? guests.find((g) => g.id === input.id) : undefined;
      const id = existingGuest?.id || input.id || makeId('g');
      const nextPhone = input.phone ?? existingGuest?.phone ?? '';
      const identityChanged =
        !existingGuest ||
        normalizeGuestName(input.name) !== normalizeGuestName(existingGuest.name) ||
        !phonesMatch(nextPhone, existingGuest.phone || '');

      if (identityChanged) {
        const dup = findDuplicateGuest(
          { id, name: input.name, phone: nextPhone, code: input.code },
          guests,
        );
        if (dup) {
          const tFn = tRef.current;
          if (dup.reason === 'identical') {
            throw new Error(tFn('guests.dupIdentical', { name: dup.guest.name, code: dup.guest.code }));
          }
          if (dup.reason === 'phone') {
            throw new Error(
              tFn('guests.dupPhone', {
                phone: nextPhone.trim(),
                name: dup.guest.name,
                code: dup.guest.code,
              }),
            );
          }
          if (dup.reason === 'code') {
            throw new Error(tFn('guests.dupCode', { code: dup.guest.code, name: dup.guest.name }));
          }
          throw new Error(tFn('guests.dupName', { name: dup.guest.name, code: dup.guest.code }));
        }
      }

      const usedCodes = new Set(guests.filter((g) => g.id !== id).map((g) => g.code.toUpperCase()));
      const usedQrTokens = new Set(
        guests.filter((g) => g.id !== id && g.qrToken).map((g) => (g.qrToken || '').toUpperCase()),
      );
      const rawCode = (input.code || existingGuest?.code || '').trim().toUpperCase();
      const code =
        rawCode && isValidDocCode(rawCode) && !usedCodes.has(rawCode)
          ? rawCode
          : (() => {
              const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
              for (let i = 0; i < 60; i++) {
                let s = '';
                for (let j = 0; j < 3; j++) s += chars[Math.floor(Math.random() * chars.length)];
                const c = `JA-${s}`;
                if (!usedCodes.has(c)) return c;
              }
              return `JA-${Date.now().toString(36).toUpperCase().slice(-3)}`;
            })();

      const genUniqueQrToken = () => {
        for (let i = 0; i < 40; i++) {
          const candidate =
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
              : Math.random().toString(36).slice(2, 14).toUpperCase();
          if (!usedQrTokens.has(candidate)) return candidate;
        }
        return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.toUpperCase().slice(0, 12);
      };

      const rawToken = (input.qrToken || existingGuest?.qrToken || '').trim().toUpperCase();
      const qrToken = rawToken && !usedQrTokens.has(rawToken) ? rawToken : genUniqueQrToken();

      const merged: Guest = {
        id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        code,
        name: input.name.trim(),
        phone: input.phone ?? existingGuest?.phone ?? '',
        type: input.type || existingGuest?.type || 'Singleton',
        category: input.category ?? existingGuest?.category ?? '',
        table: input.table ?? existingGuest?.table ?? '',
        rsvp: input.rsvp || existingGuest?.rsvp || 'En attente',
        rsvpDate: input.rsvpDate ?? existingGuest?.rsvpDate ?? '',
        rsvpTime: input.rsvpTime ?? existingGuest?.rsvpTime ?? '',
        message: input.message ?? existingGuest?.message ?? '',
        locked: input.locked ?? existingGuest?.locked ?? false,
        invitationActive: input.invitationActive ?? (input.rsvp || existingGuest?.rsvp) === 'Oui',
        invitationSent: input.invitationSent ?? existingGuest?.invitationSent ?? false,
        invitationSentAt: input.invitationSentAt ?? existingGuest?.invitationSentAt ?? '',
        linkSent: input.linkSent ?? existingGuest?.linkSent ?? false,
        linkSentAt: input.linkSentAt ?? existingGuest?.linkSentAt ?? '',
        qrToken,
        checkedIn: input.checkedIn ?? existingGuest?.checkedIn ?? false,
        checkedInAt: input.checkedInAt ?? existingGuest?.checkedInAt ?? '',
      };

      const existingInvite = rsvpInvitesRef.current.find(
        (inv) => inv.code.toUpperCase() === merged.code.toUpperCase() || inv.guestId === merged.id,
      );
      const preservedSubmittedPhoneHash =
        merged.locked && existingInvite?.submittedPhoneHash
          ? existingInvite.submittedPhoneHash
          : undefined;

      if (!merged.locked) {
        try {
          const raw = localStorage.getItem('acm_known_locked_rsvps');
          if (raw) {
            const knownMap = JSON.parse(raw) as Record<string, string>;
            if (knownMap[merged.code]) {
              delete knownMap[merged.code];
              localStorage.setItem('acm_known_locked_rsvps', JSON.stringify(knownMap));
            }
          }
        } catch {
          // ignore storage errors
        }
        setUnseenRsvpIds((prev) => prev.filter((item) => item !== merged.id && item !== merged.code));
      }

      const invitePayload = await buildRsvpInvitePayload(merged, undefined, preservedSubmittedPhoneHash);
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'guests', id), buildGuestPayload(merged));
          batch.set(doc(db, 'rsvpInvites', merged.code), invitePayload);
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `guests/${id}`);
        }
      });
      return merged;
    },
    [guests, currentAllowedUids, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const markRsvpLinkSent = useCallback(async (guestId: string) => {
    try {
      await updateDoc(doc(db, 'guests', guestId), {
        linkSent: true,
        linkSentAt: clampStr(new Date().toISOString(), 60),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore non-critical telemetry update
    }
  }, []);

  const deleteGuest = useCallback(
    async (guest: Guest) => {
      try {
        const raw = localStorage.getItem('acm_known_locked_rsvps');
        if (raw && guest.code) {
          const knownMap = JSON.parse(raw) as Record<string, string>;
          if (knownMap[guest.code]) {
            delete knownMap[guest.code];
            localStorage.setItem('acm_known_locked_rsvps', JSON.stringify(knownMap));
          }
        }
      } catch {
        // ignore storage errors
      }
      setUnseenRsvpIds((prev) => prev.filter((id) => id !== guest.id && id !== guest.code));
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          batch.delete(doc(db, 'guests', guest.id));
          if (guest.code) batch.delete(doc(db, 'rsvpInvites', guest.code));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `guests/${guest.id}`);
        }
      });
    },
    [runSave],
  );

  const deleteAllGuests = useCallback(async () => {
    try {
      localStorage.setItem('acm_known_locked_rsvps', '{}');
    } catch {
      // ignore storage errors
    }
    setUnseenRsvpIds([]);
    await runSave(async () => {
      try {
        const chunk = 200;
        for (let i = 0; i < guests.length; i += chunk) {
          const batch = writeBatch(db);
          guests.slice(i, i + chunk).forEach((g) => {
            batch.delete(doc(db, 'guests', g.id));
            if (g.code) batch.delete(doc(db, 'rsvpInvites', g.code));
          });
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'guests');
      }
    });
  }, [guests, runSave]);

  const importGuestsBatch = useCallback(
    async (rows: Array<Partial<Guest> & { name: string }>): Promise<{ added: number; skipped: number }> => {
      const usedCodes = new Set(guests.map((g) => g.code.toUpperCase()));
      const usedQrTokens = new Set(guests.filter((g) => g.qrToken).map((g) => (g.qrToken || '').toUpperCase()));
      const acceptedGuests: Guest[] = [...guests];
      let added = 0;
      let skipped = 0;
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          for (const row of rows) {
            const name = clampStr(row.name, 140).trim();
            if (!name) continue;
            if (findDuplicateGuest({ name, phone: row.phone ?? '', code: row.code }, acceptedGuests)) {
              skipped++;
              continue;
            }
            const id = makeId('g');
            let code = (row.code || '').trim().toUpperCase();
            if (!code || !isValidDocCode(code) || usedCodes.has(code)) {
              const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
              do {
                let s = '';
                for (let j = 0; j < 3; j++) s += chars[Math.floor(Math.random() * chars.length)];
                code = `JA-${s}`;
              } while (usedCodes.has(code));
            }
            usedCodes.add(code);
            let qrToken = '';
            do {
              qrToken =
                typeof crypto !== 'undefined' && crypto.randomUUID
                  ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
                  : Math.random().toString(36).slice(2, 14).toUpperCase();
            } while (usedQrTokens.has(qrToken));
            usedQrTokens.add(qrToken);

            const guest: Guest = {
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              code,
              name,
              phone: clampStr(row.phone ?? '', 40),
              type: row.type || 'Singleton',
              category: clampStr(row.category ?? '', 60),
              table: clampStr(row.table ?? '', 80),
              rsvp: row.rsvp || 'En attente',
              rsvpDate: '',
              rsvpTime: '',
              message: '',
              locked: false,
              invitationActive: row.rsvp === 'Oui',
              invitationSent: false,
              invitationSentAt: '',
              linkSent: false,
              linkSentAt: '',
              qrToken,
              checkedIn: false,
              checkedInAt: '',
            };
            acceptedGuests.push(guest);
            const guestPayload = buildGuestPayload(guest);
            const invitePayload = await buildRsvpInvitePayload(guest);
            ops.push((b) => b.set(doc(db, 'guests', id), guestPayload));
            ops.push((b) => b.set(doc(db, 'rsvpInvites', code), invitePayload));
            added++;
          }
          if (ops.length > 0) {
            await commitBatchedOps(ops);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'guests/import');
        }
      });
      return { added, skipped };
    },
    [guests, currentAllowedUids, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const upsertTable = useCallback(
    async (input: Partial<TableElement> & { id?: string; name: string }): Promise<TableElement> => {
      const existingTable = input.id ? tables.find((t) => t.id === input.id) : undefined;
      const id =
        existingTable?.id || (input.id && isValidDocId(input.id) ? input.id : makeId('t'));
      const merged: TableElement = {
        id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        name: clampStr(input.name, 80).trim() || existingTable?.name || 'Table',
        shape: input.shape || existingTable?.shape || 'round',
        capacity: Math.round(clampNum(input.capacity ?? existingTable?.capacity, 0, 30, 10)),
        isCoupleTable: input.isCoupleTable ?? existingTable?.isCoupleTable ?? false,
        x: Math.round(clampNum(input.x ?? existingTable?.x, 0, 5000, 80)),
        y: Math.round(clampNum(input.y ?? existingTable?.y, 0, 5000, 80)),
        rotation: clampNum(input.rotation ?? existingTable?.rotation, -360, 360, 0),
        w: Math.round(clampNum(input.w ?? existingTable?.w, 20, 1000, 110)),
        h: Math.round(clampNum(input.h ?? existingTable?.h, 20, 1000, 110)),
        color: clampStr(input.color ?? existingTable?.color ?? '#f5efe6', 30),
        locked: Boolean(input.locked !== undefined ? input.locked : existingTable?.locked ?? false),
      };
      const payload = stripUndefined({
        ...merged,
        updatedAt: serverTimestamp(),
      });
      await runSave(async () => {
        try {
          await setDoc(doc(db, 'tables', id), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `tables/${id}`);
        }
      });
      return merged;
    },
    [tables, currentAllowedUids, runSave],
  );

  const renameTableWithGuests = useCallback(
    async (table: TableElement, newName: string) => {
      const trimmed = clampStr(newName.trim(), 80);
      if (!trimmed || trimmed === table.name) return;
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          const tablePayload = stripUndefined({
            ...table,
            workspaceId: WORKSPACE_ID,
            allowedUids: currentAllowedUids,
            name: trimmed,
            capacity: Math.round(clampNum(table.capacity, 0, 30, 10)),
            x: Math.round(clampNum(table.x, 0, 5000, 80)),
            y: Math.round(clampNum(table.y, 0, 5000, 80)),
            rotation: clampNum(table.rotation, -360, 360, 0),
            w: Math.round(clampNum(table.w, 20, 1000, 110)),
            h: Math.round(clampNum(table.h, 20, 1000, 110)),
            color: clampStr(table.color ?? '#f5efe6', 30),
            updatedAt: serverTimestamp(),
          });
          ops.push((b) => b.set(doc(db, 'tables', table.id), tablePayload));
          const affected = guests.filter((g) => g.table === table.name);
          const inviteByCode = new Map(
            rsvpInvitesRef.current.map((inv) => [inv.code.toUpperCase(), inv]),
          );
          for (const g of affected) {
            const updatedGuest = { ...g, table: trimmed };
            const guestPayload = buildGuestPayload(updatedGuest);
            ops.push((b) => b.set(doc(db, 'guests', g.id), guestPayload));
            if (g.code && isValidDocCode(g.code)) {
              const existingInv = inviteByCode.get(g.code.toUpperCase());
              const preserved = g.locked ? existingInv?.submittedPhoneHash : undefined;
              const invitePayload = await buildRsvpInvitePayload(updatedGuest, undefined, preserved);
              ops.push((b) => b.set(doc(db, 'rsvpInvites', g.code), invitePayload));
            }
          }
          await commitBatchedOps(ops);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `tables/${table.id}`);
        }
      });
    },
    [guests, currentAllowedUids, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const deleteTable = useCallback(
    async (table: TableElement) => {
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          ops.push((b) => b.delete(doc(db, 'tables', table.id)));
          const affected = guests.filter((g) => g.table === table.name);
          const inviteByCode = new Map(
            rsvpInvitesRef.current.map((inv) => [inv.code.toUpperCase(), inv]),
          );
          for (const g of affected) {
            const updatedGuest = { ...g, table: '' };
            const guestPayload = buildGuestPayload(updatedGuest);
            ops.push((b) => b.set(doc(db, 'guests', g.id), guestPayload));
            if (g.code && isValidDocCode(g.code)) {
              const existingInv = inviteByCode.get(g.code.toUpperCase());
              const preserved = g.locked ? existingInv?.submittedPhoneHash : undefined;
              const invitePayload = await buildRsvpInvitePayload(updatedGuest, undefined, preserved);
              ops.push((b) => b.set(doc(db, 'rsvpInvites', g.code), invitePayload));
            }
          }
          await commitBatchedOps(ops);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `tables/${table.id}`);
        }
      });
    },
    [guests, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const clearAllTables = useCallback(async () => {
    await runSave(async () => {
      try {
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        tables.forEach((t) => ops.push((b) => b.delete(doc(db, 'tables', t.id))));
        const inviteByCode = new Map(
          rsvpInvitesRef.current.map((inv) => [inv.code.toUpperCase(), inv]),
        );
        for (const g of guests.filter((item) => item.table)) {
          const updatedGuest = { ...g, table: '' };
          const guestPayload = buildGuestPayload(updatedGuest);
          ops.push((b) => b.set(doc(db, 'guests', g.id), guestPayload));
          if (g.code && isValidDocCode(g.code)) {
            const existingInv = inviteByCode.get(g.code.toUpperCase());
            const preserved = g.locked ? existingInv?.submittedPhoneHash : undefined;
            const invitePayload = await buildRsvpInvitePayload(updatedGuest, undefined, preserved);
            ops.push((b) => b.set(doc(db, 'rsvpInvites', g.code), invitePayload));
          }
        }
        if (ops.length > 0) {
          await commitBatchedOps(ops);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'tables');
      }
    });
  }, [tables, guests, buildGuestPayload, buildRsvpInvitePayload, runSave]);

  const replaceTablesBatch = useCallback(
    async (nextTables: Array<Omit<TableElement, 'workspaceId' | 'allowedUids'>>) => {
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          const normalizedTables = nextTables.map((t) => ({
            ...t,
            id: isValidDocId(t.id) ? t.id : makeId('t'),
            name: clampStr(t.name, 80).trim() || 'Table',
            capacity: Math.round(clampNum(t.capacity, 0, 30, 10)),
            x: Math.round(clampNum(t.x, 0, 5000, 80)),
            y: Math.round(clampNum(t.y, 0, 5000, 80)),
            rotation: clampNum(t.rotation, -360, 360, 0),
            w: Math.round(clampNum(t.w, 20, 1000, 110)),
            h: Math.round(clampNum(t.h, 20, 1000, 110)),
            color: clampStr(t.color ?? '#f5efe6', 30),
          }));
          const nextIds = new Set(normalizedTables.map((t) => t.id));
          const nextNames = new Set(normalizedTables.map((t) => t.name));
          tables.forEach((t) => {
            if (!nextIds.has(t.id)) ops.push((b) => b.delete(doc(db, 'tables', t.id)));
          });
          normalizedTables.forEach((t) => {
            ops.push((b) =>
              b.set(
                doc(db, 'tables', t.id),
                stripUndefined({
                  ...t,
                  workspaceId: WORKSPACE_ID,
                  allowedUids: currentAllowedUids,
                  updatedAt: serverTimestamp(),
                }),
              ),
            );
          });
          const inviteByCode = new Map(
            rsvpInvitesRef.current.map((inv) => [inv.code.toUpperCase(), inv]),
          );
          for (const g of guests.filter((item) => item.table && !nextNames.has(item.table))) {
            const updatedGuest = { ...g, table: '' };
            const guestPayload = buildGuestPayload(updatedGuest);
            ops.push((b) => b.set(doc(db, 'guests', g.id), guestPayload));
            if (g.code && isValidDocCode(g.code)) {
              const existingInv = inviteByCode.get(g.code.toUpperCase());
              const preserved = g.locked ? existingInv?.submittedPhoneHash : undefined;
              const invitePayload = await buildRsvpInvitePayload(updatedGuest, undefined, preserved);
              ops.push((b) => b.set(doc(db, 'rsvpInvites', g.code), invitePayload));
            }
          }
          if (ops.length > 0) {
            await commitBatchedOps(ops);
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'tables/batch');
        }
      });
    },
    [tables, guests, currentAllowedUids, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const upsertBudgetExpense = useCallback(
    async (item: Partial<BudgetExpense> & { id?: string; name: string; category: string; amount: number }) => {
      const id = item.id && isValidDocId(item.id) ? item.id : makeId('b');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'budget', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: clampStr(item.name, 140).trim() || 'Dépense',
              category: clampStr(item.category, 60).trim() || 'Autre',
              amount: clampNum(item.amount, 0, 100000000, 0),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `budget/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const deleteBudgetExpense = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'budget', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `budget/${id}`);
        }
      });
    },
    [runSave],
  );

  const updatePlannedBudget = useCallback(
    async (amount: number) => {
      await runSave(async () => {
        try {
          await setDoc(doc(db, 'budgetPlanned', 'bp1'), {
            id: 'bp1',
            workspaceId: WORKSPACE_ID,
            allowedUids: currentAllowedUids,
            amount: clampNum(amount, 0, 100000000, 0),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'budgetPlanned/bp1');
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const upsertInvoice = useCallback(
    async (inv: Partial<Invoice> & { id?: string; vendor: string; total: number; remaining: number; status: Invoice['status'] }) => {
      const id = inv.id && isValidDocId(inv.id) ? inv.id : makeId('i');
      const total = clampNum(inv.total, 0, 100000000, 0);
      const remaining = clampNum(inv.remaining, 0, total, 0);
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'invoices', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              vendor: clampStr(inv.vendor, 140).trim() || 'Prestataire',
              category: clampStr(inv.category ?? '', 60),
              due: clampStr(inv.due ?? '', 60),
              total,
              remaining,
              status: remaining === 0 ? 'Payée' : inv.status,
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `invoices/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const deleteInvoice = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'invoices', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `invoices/${id}`);
        }
      });
    },
    [runSave],
  );

  const upsertProvider = useCallback(
    async (prov: Partial<Provider> & { id?: string; name: string; status: Provider['status'] }) => {
      const id = prov.id && isValidDocId(prov.id) ? prov.id : makeId('pr');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'providers', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: clampStr(prov.name, 140).trim() || 'Prestataire',
              category: clampStr(prov.category ?? '', 60),
              status: prov.status,
              phone: clampStr(prov.phone ?? '', 40),
              notes: clampStr(prov.notes ?? '', 800),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `providers/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const deleteProvider = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'providers', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `providers/${id}`);
        }
      });
    },
    [runSave],
  );

  const upsertConsumption = useCallback(
    async (item: Partial<ConsumptionItem> & { id?: string; name: string; unit: string; planned: number; consumed: number }) => {
      const id = item.id && isValidDocId(item.id) ? item.id : makeId('c');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'consumption', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: clampStr(item.name, 140).trim() || 'Article',
              category: clampStr(item.category ?? '', 60),
              unit: clampStr(item.unit, 40).trim() || 'Unités',
              planned: clampNum(item.planned, 0, 1000000, 0),
              consumed: clampNum(item.consumed, 0, 1000000, 0),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `consumption/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const deleteConsumption = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'consumption', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `consumption/${id}`);
        }
      });
    },
    [runSave],
  );

  const addCheckin = useCallback(
    async (entry: Omit<CheckinLog, 'id' | 'workspaceId' | 'allowedUids' | 'createdAt'>) => {
      const id = makeId('ch');
      const entranceKeyHash = await sha256Text(
        settingsRef.current.entranceAccessCode || DEFAULT_SETTINGS.entranceAccessCode || 'JA2026',
      );
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'checkins', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              time: clampStr(entry.time, 30).trim() || new Date().toLocaleTimeString('fr-FR'),
              code: clampStr(entry.code, 60).trim() || '—',
              guest: clampStr(entry.guest, 140).trim() || 'Invité',
              table: clampStr(entry.table ?? '—', 80),
              result: clampStr(entry.result, 80).trim() || 'Vérifié',
              reason: clampStr(entry.reason ?? '', 200),
              payload: clampStr(entry.payload ?? '', 200),
              submittedEntranceHash: entranceKeyHash,
              createdAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `checkins/${id}`);
        }
      });
    },
    [currentAllowedUids, runSave],
  );

  const clearCheckins = useCallback(async () => {
    await runSave(async () => {
      try {
        const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
        checkins.forEach((c) => {
          ops.push((b) => b.delete(doc(db, 'checkins', c.id)));
        });
        const knownInviteCodes = new Set(rsvpInvitesRef.current.map((inv) => inv.code.toUpperCase()));
        guests
          .filter((g) => g.checkedIn)
          .forEach((g) => {
            ops.push((b) =>
              b.update(doc(db, 'guests', g.id), {
                checkedIn: false,
                checkedInAt: '',
                updatedAt: serverTimestamp(),
              }),
            );
            if (g.code && knownInviteCodes.has(g.code.toUpperCase())) {
              ops.push((b) =>
                b.update(doc(db, 'rsvpInvites', g.code), {
                  checkedIn: false,
                  checkedInAt: '',
                  updatedAt: serverTimestamp(),
                }),
              );
            }
          });
        for (let i = 0; i < ops.length; i += 350) {
          const batch = writeBatch(db);
          ops.slice(i, i + 350).forEach((fn) => fn(batch));
          await batch.commit();
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'checkins');
      }
    });
  }, [checkins, guests, runSave]);

  const deleteCheckins = useCallback(
    async (ids: string[], guestCodesToReset: string[] = []) => {
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          const uniqueIds = Array.from(new Set(ids)).filter((id) => id && !id.startsWith('checked_'));
          uniqueIds.forEach((id) => {
            ops.push((b) => b.delete(doc(db, 'checkins', id)));
          });

          const resetSet = new Set(guestCodesToReset.map((c) => c.toUpperCase()));
          const knownInviteCodes = new Set(rsvpInvitesRef.current.map((inv) => inv.code.toUpperCase()));
          if (resetSet.size > 0) {
            guests
              .filter((g) => resetSet.has(g.code.toUpperCase()) && g.checkedIn)
              .forEach((g) => {
                ops.push((b) =>
                  b.update(doc(db, 'guests', g.id), {
                    checkedIn: false,
                    checkedInAt: '',
                    updatedAt: serverTimestamp(),
                  }),
                );
                if (g.code && knownInviteCodes.has(g.code.toUpperCase())) {
                  ops.push((b) =>
                    b.update(doc(db, 'rsvpInvites', g.code), {
                      checkedIn: false,
                      checkedInAt: '',
                      updatedAt: serverTimestamp(),
                    }),
                  );
                }
              });
          }

          for (let i = 0; i < ops.length; i += 350) {
            const batch = writeBatch(db);
            ops.slice(i, i + 350).forEach((fn) => fn(batch));
            await batch.commit();
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, 'checkins/selected');
        }
      });
    },
    [guests, runSave],
  );

  const restoreCheckins = useCallback(
    async (
      entries: CheckinLog[],
      guestCodesToRestore: Array<{ code: string; checkedInAt: string }> = [],
    ) => {
      const defaultHash = await sha256Text(
        settingsRef.current.entranceAccessCode || DEFAULT_SETTINGS.entranceAccessCode || 'JA2026',
      );
      await runSave(async () => {
        try {
          const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
          entries
            .filter((entry) => entry.id && !entry.id.startsWith('checked_') && isValidDocId(entry.id))
            .forEach((entry) => {
              ops.push((b) =>
                b.set(
                  doc(db, 'checkins', entry.id),
                  stripUndefined({
                    id: entry.id,
                    workspaceId: WORKSPACE_ID,
                    allowedUids: currentAllowedUids,
                    time: clampStr(entry.time, 30).trim() || '00:00',
                    code: clampStr(entry.code, 60).trim() || '—',
                    guest: clampStr(entry.guest, 140).trim() || 'Invité',
                    table: clampStr(entry.table ?? '—', 80),
                    result: clampStr(entry.result, 80).trim() || 'Vérifié',
                    reason: clampStr(entry.reason ?? '', 200),
                    payload: clampStr(entry.payload ?? '', 200),
                    submittedEntranceHash: defaultHash,
                    createdAt: serverTimestamp(),
                  }),
                ),
              );
            });

          const restoreMap = new Map<string, string>();
          guestCodesToRestore.forEach((item) => {
            restoreMap.set(item.code.toUpperCase(), item.checkedInAt);
          });
          const knownInviteCodes = new Set(rsvpInvitesRef.current.map((inv) => inv.code.toUpperCase()));

          if (restoreMap.size > 0) {
            guests
              .filter((g) => restoreMap.has(g.code.toUpperCase()))
              .forEach((g) => {
                const ts = clampStr(restoreMap.get(g.code.toUpperCase()) || new Date().toISOString(), 60);
                ops.push((b) =>
                  b.update(doc(db, 'guests', g.id), {
                    checkedIn: true,
                    checkedInAt: ts,
                    updatedAt: serverTimestamp(),
                  }),
                );
                if (g.code && knownInviteCodes.has(g.code.toUpperCase())) {
                  ops.push((b) =>
                    b.update(doc(db, 'rsvpInvites', g.code), {
                      checkedIn: true,
                      checkedInAt: ts,
                      updatedAt: serverTimestamp(),
                    }),
                  );
                }
              });
          }

          await commitBatchedOps(ops);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'checkins/restore');
        }
      });
    },
    [guests, currentAllowedUids, runSave],
  );

  const upsertCategory = useCallback(
    async (cat: Partial<CustomCategory> & { id?: string; scope: CategoryScope; label: string }) => {
      const id = cat.id && isValidDocId(cat.id) ? cat.id : makeId('cat');
      const existingCat = categories.find((c) => c.id === id);
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'categories', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              scope: cat.scope,
              label: clampStr(cat.label, 60).trim() || 'Catégorie',
              color: clampStr(cat.color ?? existingCat?.color ?? '#c9a227', 30),
              order: Math.round(clampNum(cat.order ?? existingCat?.order ?? categories.length + 1, 0, 500, 0)),
              updatedAt: serverTimestamp(),
            }),
          );
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `categories/${id}`);
        }
      });
    },
    [categories, currentAllowedUids, runSave],
  );

  const deleteCategory = useCallback(
    async (id: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'categories', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `categories/${id}`);
        }
      });
    },
    [runSave],
  );

  const propagateAllowedUids = useCallback(
    async (nextUids: string[]) => {
      const ops: Array<(batch: ReturnType<typeof writeBatch>) => void> = [];
      ops.push((b) =>
        b.set(
          doc(db, 'settings', 'main'),
          stripUndefined({ ...buildSettingsDoc(settingsRef.current, nextUids) }),
        ),
      );
      ops.push((b) =>
        b.set(
          doc(db, 'budgetPlanned', 'bp1'),
          {
            id: 'bp1',
            workspaceId: WORKSPACE_ID,
            allowedUids: nextUids,
            amount: plannedBudget,
            updatedAt: serverTimestamp(),
          },
        ),
      );
      guestsRef.current.forEach((g) => {
        ops.push((b) => b.update(doc(db, 'guests', g.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
      });
      rsvpInvitesRef.current.forEach((inv) => {
        if (inv.code) {
          ops.push((b) => b.update(doc(db, 'rsvpInvites', inv.code), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
        }
      });
      tables.forEach((t) =>
        ops.push((b) => b.update(doc(db, 'tables', t.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      programs.forEach((p) =>
        ops.push((b) => b.update(doc(db, 'programs', p.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      budget.forEach((bItem) =>
        ops.push((b) => b.update(doc(db, 'budget', bItem.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      invoices.forEach((i) =>
        ops.push((b) => b.update(doc(db, 'invoices', i.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      providers.forEach((pr) =>
        ops.push((b) => b.update(doc(db, 'providers', pr.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      consumption.forEach((c) =>
        ops.push((b) => b.update(doc(db, 'consumption', c.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      categories.forEach((cat) =>
        ops.push((b) => b.update(doc(db, 'categories', cat.id), { allowedUids: nextUids, updatedAt: serverTimestamp() })),
      );
      checkinsRef.current.forEach((ch) => {
        if (ch.id && !ch.id.startsWith('checked_')) {
          ops.push((b) => b.update(doc(db, 'checkins', ch.id), { allowedUids: nextUids }));
        }
      });

      for (let i = 0; i < ops.length; i += 350) {
        const batch = writeBatch(db);
        ops.slice(i, i + 350).forEach((fn) => fn(batch));
        await batch.commit();
      }

      // Propagate updated allowedUids to existing RSVP audio tracks so collaborator admins can list & manage them
      try {
        const tracksSnap = await getDocsFromServer(
          query(collection(db, 'rsvpAudioTracks'), where('workspaceId', '==', WORKSPACE_ID)),
        );
        if (!tracksSnap.empty) {
          for (let i = 0; i < tracksSnap.docs.length; i += 350) {
            const audioBatch = writeBatch(db);
            tracksSnap.docs.slice(i, i + 350).forEach((tDoc) => {
              audioBatch.update(tDoc.ref, { allowedUids: nextUids, updatedAt: serverTimestamp() });
            });
            await audioBatch.commit();
          }
        }
      } catch {
        // Non-blocking if audio library is empty or unavailable
      }
    },
    [plannedBudget, tables, programs, budget, invoices, providers, consumption, categories],
  );

  const addCollaboratorAdmin = useCallback(
    async (uid: string, email: string, displayName: string, role: 'admin' | 'staff' = 'admin') => {
      const cleanUid = uid.trim();
      if (!isValidDocId(cleanUid)) {
        throw new Error('Identifiant UID invalide (caractères alphanumériques, _ ou - uniquement).');
      }
      const cleanEmail = clampStr(email.trim(), 200);
      if (cleanEmail.length < 3 || !cleanEmail.includes('@')) {
        throw new Error('Adresse e-mail administrateur invalide.');
      }
      const cleanDisplayName = clampStr(displayName.trim() || cleanEmail.split('@')[0] || 'Admin', 120);
      const nextUids = Array.from(new Set([...currentAllowedUids, cleanUid])).slice(0, 10);
      await runSave(async () => {
        try {
          const adminRef = doc(db, 'admins', cleanUid);
          const existingAdmin = await getDoc(adminRef);
          if (existingAdmin.exists()) {
            await updateDoc(adminRef, {
              email: cleanEmail,
              displayName: cleanDisplayName,
              role,
              allowedUids: nextUids,
            });
          } else {
            await setDoc(adminRef, {
              uid: cleanUid,
              email: cleanEmail,
              displayName: cleanDisplayName,
              role,
              workspaceId: WORKSPACE_ID,
              allowedUids: nextUids,
              createdAt: serverTimestamp(),
            });
          }
          await propagateAllowedUids(nextUids);
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `admins/${cleanUid}`);
        }
      });
    },
    [currentAllowedUids, runSave, propagateAllowedUids],
  );

  const removeCollaboratorAdmin = useCallback(
    async (uid: string) => {
      const cleanUid = uid.trim();
      if (!isValidDocId(cleanUid)) return;
      const filtered = currentAllowedUids.filter((id) => id !== cleanUid);
      const nextUids = filtered.length > 0 ? filtered : [user?.uid || 'primary'];
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'admins', cleanUid));
          await propagateAllowedUids(nextUids);
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `admins/${cleanUid}`);
        }
      });
    },
    [currentAllowedUids, user?.uid, runSave, propagateAllowedUids],
  );

  const resetWorkspaceData = useCallback(async () => {
    if (!user?.uid) return;
    await runSave(async () => {
      if (checkins.length > 0) {
        try {
          const delOps = checkins.map((c) => (b: ReturnType<typeof writeBatch>) =>
            b.delete(doc(db, 'checkins', c.id)),
          );
          await commitBatchedOps(delOps);
        } catch {
          // ignore if already removed
        }
      }
      try {
        localStorage.setItem('acm_known_locked_rsvps', '{}');
        setUnseenRsvpIds([]);
      } catch {
        // ignore storage error
      }
      await seedInitialWorkspace(user.uid, { onlyIfMissing: false });
    });
  }, [user?.uid, checkins, runSave, seedInitialWorkspace]);

  const value: WeddingContextValue = {
    user,
    authLoading,
    isAuthorizedAdmin,
    dataLoading,
    syncStatus,
    lastSavedAt,
    isDark,
    toggleDark,
    loginWithGoogle,
    logout,
    settings,
    programs,
    guests,
    tables,
    budget,
    plannedBudget,
    invoices,
    providers,
    consumption,
    checkins,
    categories,
    admins,
    toasts,
    showToast,
    dismissToast,
    unseenRsvpIds,
    markRsvpSeen,
    markAllRsvpsSeen,
    confirmState,
    confirmAction,
    updateSettings,
    syncNow,
    registerPendingSettingsFlush,
    upsertProgram,
    deleteProgram,
    upsertGuest,
    markRsvpLinkSent,
    deleteGuest,
    deleteAllGuests,
    importGuestsBatch,
    upsertTable,
    renameTableWithGuests,
    deleteTable,
    clearAllTables,
    replaceTablesBatch,
    upsertBudgetExpense,
    deleteBudgetExpense,
    updatePlannedBudget,
    upsertInvoice,
    deleteInvoice,
    upsertProvider,
    deleteProvider,
    upsertConsumption,
    deleteConsumption,
    addCheckin,
    clearCheckins,
    deleteCheckins,
    restoreCheckins,
    upsertCategory,
    deleteCategory,
    addCollaboratorAdmin,
    removeCollaboratorAdmin,
    resetWorkspaceData,
  };

  return <WeddingContext.Provider value={value}>{children}</WeddingContext.Provider>;
}

export function useWedding(): WeddingContextValue {
  const ctx = useContext(WeddingContext);
  if (!ctx) throw new Error('useWedding must be used within WeddingProvider');
  return ctx;
}
