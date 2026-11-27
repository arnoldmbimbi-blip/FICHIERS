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
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
  QueryConstraint,
} from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  sha256Digits,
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
  getRsvpDeadlineDate,
} from '../types';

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
  confirmState: (ConfirmOptions & { resolve: (ok: boolean) => void }) | null;
  confirmAction: (opts: ConfirmOptions) => Promise<boolean>;
  // Auto-saved mutations
  updateSettings: (partial: Partial<WeddingSettings>) => Promise<void>;
  syncNow: () => Promise<boolean>;
  registerPendingSettingsFlush: (fn: (() => WeddingSettings | null) | null) => void;
  upsertProgram: (item: Partial<ProgramItem> & { id?: string; time: string; label: string; order: number }) => Promise<void>;
  deleteProgram: (id: string) => Promise<void>;
  upsertGuest: (guest: Partial<Guest> & { name: string }) => Promise<Guest>;
  deleteGuest: (guest: Guest) => Promise<void>;
  deleteAllGuests: () => Promise<void>;
  importGuestsBatch: (rows: Array<Partial<Guest> & { name: string }>) => Promise<number>;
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
    updatedAt: serverTimestamp(),
  });
}

function buildPublicEventDoc(s: WeddingSettings) {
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
    updatedAt: serverTimestamp(),
  });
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

  const [settings, setSettings] = useState<WeddingSettings>({
    ...DEFAULT_SETTINGS,
    workspaceId: WORKSPACE_ID,
    allowedUids: ['primary'],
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
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [confirmState, setConfirmState] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  const seededRef = useRef(false);
  const guestsRef = useRef<Guest[]>([]);
  guestsRef.current = guests;
  const settingsRef = useRef<WeddingSettings>(settings);
  settingsRef.current = settings;
  const inFlightSettingsWritesRef = useRef(0);
  const pendingSettingsFlushRef = useRef<(() => WeddingSettings | null) | null>(null);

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
      if (a.uid) set.add(a.uid);
    });
    if (settings.allowedUids) {
      settings.allowedUids.forEach((u) => {
        if (u && u !== 'primary') set.add(u);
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
    (s: WeddingSettings) => buildPublicEventDoc(s),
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
    async (g: Guest, eventDateOverride?: string) => {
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
        expiresAt: Timestamp.fromDate(deadline),
        updatedAt: serverTimestamp(),
      });
    },
    [currentAllowedUids, settings.eventDate],
  );

  const seedInitialWorkspace = useCallback(
    async (uid: string) => {
      const uids = [uid];
      const batch = writeBatch(db);
      const initialSettings: WeddingSettings = {
        ...DEFAULT_SETTINGS,
        workspaceId: WORKSPACE_ID,
        allowedUids: uids,
      };
      batch.set(doc(db, 'settings', 'main'), buildSettingsDoc(initialSettings, uids));
      batch.set(doc(db, 'publicEvent', 'main'), buildPublicEventDoc(initialSettings));
      batch.set(
        doc(db, 'budgetPlanned', 'bp1'),
        { id: 'bp1', workspaceId: WORKSPACE_ID, allowedUids: uids, amount: 3500, updatedAt: serverTimestamp() },
      );

      for (const p of DEFAULT_PROGRAMS) {
        batch.set(doc(db, 'programs', p.id), { ...p, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const t of DEFAULT_TABLES) {
        batch.set(doc(db, 'tables', t.id), { ...t, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const b of DEFAULT_BUDGET) {
        batch.set(doc(db, 'budget', b.id), { ...b, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const inv of DEFAULT_INVOICES) {
        batch.set(doc(db, 'invoices', inv.id), { ...inv, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const pr of DEFAULT_PROVIDERS) {
        batch.set(doc(db, 'providers', pr.id), { ...pr, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const c of DEFAULT_CONSUMPTION) {
        batch.set(doc(db, 'consumption', c.id), { ...c, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const ch of DEFAULT_CHECKINS) {
        let exists = false;
        try {
          exists = (await getDoc(doc(db, 'checkins', ch.id))).exists();
        } catch {
          exists = false;
        }
        if (!exists) {
          batch.set(doc(db, 'checkins', ch.id), { ...ch, workspaceId: WORKSPACE_ID, allowedUids: uids, createdAt: serverTimestamp() });
        }
      }
      for (const cat of DEFAULT_CATEGORIES) {
        batch.set(doc(db, 'categories', cat.id), { ...cat, workspaceId: WORKSPACE_ID, allowedUids: uids, updatedAt: serverTimestamp() });
      }
      for (const g of DEFAULT_GUESTS) {
        const guestFull: Guest = { ...g, workspaceId: WORKSPACE_ID, allowedUids: uids };
        batch.set(doc(db, 'guests', g.id), stripUndefined({ ...guestFull, updatedAt: serverTimestamp() }));
        const phoneHash = await sha256Digits(g.phone);
        batch.set(
          doc(db, 'rsvpInvites', g.code),
          stripUndefined({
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
            expiresAt: Timestamp.fromDate(getRsvpDeadlineDate(DEFAULT_SETTINGS.eventDate)),
            updatedAt: serverTimestamp(),
          }),
        );
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, 'workspace/seed');
      }
    },
    [],
  );

  // Real-time multi-device Firestore listeners when authorized admin is signed in
  useEffect(() => {
    if (!user || !isAuthorizedAdmin) {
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
                  await seedInitialWorkspace(user.uid);
                } else {
                  setSettings({ ...DEFAULT_SETTINGS, ...(serverSnap.data() as WeddingSettings) });
                }
              } catch (err) {
                console.error('Workspace verification/seed failed:', err);
              }
            }
            setDataLoading(false);
            return;
          }
          seededRef.current = true;
          if (inFlightSettingsWritesRef.current === 0 && !snap.metadata.hasPendingWrites) {
            setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as WeddingSettings) });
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
          const list = snap.docs.map((d) => d.data() as Guest).sort((a, b) => a.name.localeCompare(b.name, 'fr'));
          setGuests(list);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'guests'),
      ),
    );

    // Real-time reconciliation from public RSVP submissions into guests directory
    unsubs.push(
      onSnapshot(
        qFor('rsvpInvites'),
        async (snap) => {
          const currentGuests = guestsRef.current;
          if (!currentGuests.length) return;
          for (const d of snap.docs) {
            const inv = d.data() as RsvpInvite;
            if (!inv.locked) continue;
            const g = currentGuests.find((item) => item.id === inv.guestId || item.code === inv.code);
            if (g && (!g.locked || g.rsvp !== inv.rsvp || (inv.message || '') !== (g.message || ''))) {
              try {
                await setDoc(
                  doc(db, 'guests', g.id),
                  stripUndefined({
                    ...g,
                    rsvp: inv.rsvp,
                    message: inv.message ?? '',
                    locked: true,
                    invitationActive: inv.rsvp === 'Oui',
                    rsvpDate: inv.rsvpDate ?? '',
                    rsvpTime: inv.rsvpTime ?? '',
                    updatedAt: serverTimestamp(),
                  }),
                );
              } catch {
                // ignore transient conflict
              }
            }
          }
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
            .sort((a, b) => (b.time || '').localeCompare(a.time || ''));
          setCheckins(list);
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
  }, [user, isAuthorizedAdmin, seedInitialWorkspace]);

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
        showToast('Connexion Google impossible. Vérifiez la fenêtre popup.', 'error');
      }
    }
  }, [showToast]);

  const logout = useCallback(async () => {
    await signOut(auth);
  }, []);

  const registerPendingSettingsFlush = useCallback(
    (fn: (() => WeddingSettings | null) | null) => {
      pendingSettingsFlushRef.current = fn;
    },
    [],
  );

  const updateSettings = useCallback(
    async (partial: Partial<WeddingSettings>) => {
      const prev = settingsRef.current;
      const next: WeddingSettings = { ...prev, ...partial, id: 'main', workspaceId: WORKSPACE_ID };
      const dateChanged = Boolean(partial.eventDate && partial.eventDate !== prev.eventDate);
      settingsRef.current = next;
      setSettings(next);

      const settingsPayload = buildSettingsPayload(next);
      const publicPayload = buildPublicEventPayload(next);

      const isPermDeniedError = (err: unknown) => {
        const code = (err as { code?: string })?.code ?? '';
        const msg = err instanceof Error ? err.message : String(err);
        return (
          code === 'permission-denied' ||
          msg.includes('Missing or insufficient permissions') ||
          msg.includes('PERMISSION_DENIED')
        );
      };

      const writeSingleton = async (colName: 'settings' | 'publicEvent', payload: Record<string, unknown>) => {
        const ref = doc(db, colName, 'main');
        try {
          await setDoc(ref, payload);
        } catch (err) {
          if (isPermDeniedError(err) && isAuthorizedAdmin) {
            // Migrate legacy singleton docs that may have obsolete keys or mismatched id/workspaceId
            seededRef.current = true;
            await deleteDoc(ref);
            await setDoc(ref, payload);
          } else {
            throw err;
          }
        }
      };

      inFlightSettingsWritesRef.current += 1;
      try {
        await runSave(async () => {
          try {
            const batch = writeBatch(db);
            batch.set(doc(db, 'settings', 'main'), settingsPayload);
            batch.set(doc(db, 'publicEvent', 'main'), publicPayload);
            await batch.commit();
          } catch (err) {
            if (isPermDeniedError(err) && isAuthorizedAdmin) {
              try {
                await writeSingleton('settings', settingsPayload);
              } catch (settingsErr) {
                handleFirestoreError(settingsErr, OperationType.WRITE, 'settings/main');
              }
              try {
                await writeSingleton('publicEvent', publicPayload);
              } catch (publicErr) {
                handleFirestoreError(publicErr, OperationType.WRITE, 'publicEvent/main');
              }
            } else {
              handleFirestoreError(err, OperationType.WRITE, 'settings/main');
            }
          }

          if (dateChanged && guestsRef.current.length > 0) {
            try {
              const chunk = 350;
              const currentGuests = guestsRef.current;
              for (let i = 0; i < currentGuests.length; i += chunk) {
                const syncBatch = writeBatch(db);
                for (const g of currentGuests.slice(i, i + chunk)) {
                  if (!g.code) continue;
                  syncBatch.set(doc(db, 'rsvpInvites', g.code), await buildRsvpInvitePayload(g, next.eventDate));
                }
                await syncBatch.commit();
              }
            } catch (err) {
              console.error('rsvpInvites deadline sync failed:', err);
            }
          }
        });
      } finally {
        inFlightSettingsWritesRef.current = Math.max(0, inFlightSettingsWritesRef.current - 1);
      }
    },
    [isAuthorizedAdmin, runSave, buildSettingsPayload, buildPublicEventPayload, buildRsvpInvitePayload],
  );

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!user || !isAuthorizedAdmin) return false;
    try {
      const flushed = pendingSettingsFlushRef.current?.() ?? null;
      const target = flushed ?? settingsRef.current;
      await updateSettings(target);
      await getDocFromServer(doc(db, 'settings', 'main'));
      return true;
    } catch {
      return false;
    }
  }, [user, isAuthorizedAdmin, updateSettings]);

  const upsertProgram = useCallback(
    async (item: Partial<ProgramItem> & { id?: string; time: string; label: string; order: number }) => {
      const id = item.id || makeId('p');
      const payload = stripUndefined({
        id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        time: item.time,
        label: item.label,
        order: Number(item.order) || 0,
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
      const usedCodes = new Set(guests.map((g) => g.code.toUpperCase()));
      const code = (input.code || existingGuest?.code || '').trim().toUpperCase() || (() => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        for (let i = 0; i < 60; i++) {
          let s = '';
          for (let j = 0; j < 3; j++) s += chars[Math.floor(Math.random() * chars.length)];
          const c = `JA-${s}`;
          if (!usedCodes.has(c)) return c;
        }
        return `JA-${Date.now().toString(36).toUpperCase().slice(-3)}`;
      })();
      const qrToken =
        input.qrToken ||
        existingGuest?.qrToken ||
        (typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
          : Math.random().toString(36).slice(2, 14).toUpperCase());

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

      const invitePayload = await buildRsvpInvitePayload(merged);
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

  const deleteGuest = useCallback(
    async (guest: Guest) => {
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
    async (rows: Array<Partial<Guest> & { name: string }>): Promise<number> => {
      const usedCodes = new Set(guests.map((g) => g.code.toUpperCase()));
      let count = 0;
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          for (const row of rows) {
            const name = row.name.trim();
            if (!name) continue;
            const id = makeId('g');
            let code = (row.code || '').trim().toUpperCase();
            if (!code || usedCodes.has(code)) {
              const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
              do {
                let s = '';
                for (let j = 0; j < 3; j++) s += chars[Math.floor(Math.random() * chars.length)];
                code = `JA-${s}`;
              } while (usedCodes.has(code));
            }
            usedCodes.add(code);
            const qrToken =
              typeof crypto !== 'undefined' && crypto.randomUUID
                ? crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase()
                : Math.random().toString(36).slice(2, 14).toUpperCase();

            const guest: Guest = {
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              code,
              name,
              phone: row.phone ?? '',
              type: row.type || 'Singleton',
              category: row.category ?? '',
              table: row.table ?? '',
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
            batch.set(doc(db, 'guests', id), buildGuestPayload(guest));
            batch.set(doc(db, 'rsvpInvites', code), await buildRsvpInvitePayload(guest));
            count++;
          }
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'guests/import');
        }
      });
      return count;
    },
    [guests, currentAllowedUids, buildGuestPayload, buildRsvpInvitePayload, runSave],
  );

  const upsertTable = useCallback(
    async (input: Partial<TableElement> & { id?: string; name: string }): Promise<TableElement> => {
      const existingTable = input.id ? tables.find((t) => t.id === input.id) : undefined;
      const id = existingTable?.id || input.id || makeId('t');
      const merged: TableElement = {
        id,
        workspaceId: WORKSPACE_ID,
        allowedUids: currentAllowedUids,
        name: input.name,
        shape: input.shape || existingTable?.shape || 'round',
        capacity: input.capacity ?? existingTable?.capacity ?? 10,
        isCoupleTable: input.isCoupleTable ?? existingTable?.isCoupleTable ?? false,
        x: Math.max(0, Math.round(input.x ?? existingTable?.x ?? 80)),
        y: Math.max(0, Math.round(input.y ?? existingTable?.y ?? 80)),
        rotation: input.rotation ?? existingTable?.rotation ?? 0,
        w: Math.max(20, Math.round(input.w ?? existingTable?.w ?? 110)),
        h: Math.max(20, Math.round(input.h ?? existingTable?.h ?? 110)),
        color: input.color ?? existingTable?.color ?? '#f5efe6',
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
      const trimmed = newName.trim();
      if (!trimmed || trimmed === table.name) return;
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          batch.set(
            doc(db, 'tables', table.id),
            stripUndefined({
              ...table,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: trimmed,
              updatedAt: serverTimestamp(),
            }),
          );
          const affected = guests.filter((g) => g.table === table.name);
          for (const g of affected) {
            batch.set(doc(db, 'guests', g.id), buildGuestPayload({ ...g, table: trimmed }));
            batch.set(doc(db, 'rsvpInvites', g.code), await buildRsvpInvitePayload({ ...g, table: trimmed }));
          }
          await batch.commit();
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
          const batch = writeBatch(db);
          batch.delete(doc(db, 'tables', table.id));
          const affected = guests.filter((g) => g.table === table.name);
          for (const g of affected) {
            batch.set(doc(db, 'guests', g.id), buildGuestPayload({ ...g, table: '' }));
            if (g.code) {
              batch.set(doc(db, 'rsvpInvites', g.code), await buildRsvpInvitePayload({ ...g, table: '' }));
            }
          }
          await batch.commit();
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
        const batch = writeBatch(db);
        tables.forEach((t) => batch.delete(doc(db, 'tables', t.id)));
        guests
          .filter((g) => g.table)
          .forEach((g) => batch.set(doc(db, 'guests', g.id), buildGuestPayload({ ...g, table: '' })));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'tables');
      }
    });
  }, [tables, guests, buildGuestPayload, runSave]);

  const replaceTablesBatch = useCallback(
    async (nextTables: Array<Omit<TableElement, 'workspaceId' | 'allowedUids'>>) => {
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          const nextIds = new Set(nextTables.map((t) => t.id));
          const nextNames = new Set(nextTables.map((t) => t.name));
          tables.forEach((t) => {
            if (!nextIds.has(t.id)) batch.delete(doc(db, 'tables', t.id));
          });
          nextTables.forEach((t) => {
            batch.set(
              doc(db, 'tables', t.id),
              stripUndefined({
                ...t,
                workspaceId: WORKSPACE_ID,
                allowedUids: currentAllowedUids,
                updatedAt: serverTimestamp(),
              }),
            );
          });
          guests
            .filter((g) => g.table && !nextNames.has(g.table))
            .forEach((g) => batch.set(doc(db, 'guests', g.id), buildGuestPayload({ ...g, table: '' })));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, 'tables/batch');
        }
      });
    },
    [tables, guests, currentAllowedUids, buildGuestPayload, runSave],
  );

  const upsertBudgetExpense = useCallback(
    async (item: Partial<BudgetExpense> & { id?: string; name: string; category: string; amount: number }) => {
      const id = item.id || makeId('b');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'budget', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: item.name,
              category: item.category,
              amount: Math.max(0, Number(item.amount) || 0),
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
            amount: Math.max(0, Number(amount) || 0),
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
      const id = inv.id || makeId('i');
      const total = Math.max(0, Number(inv.total) || 0);
      const remaining = Math.min(total, Math.max(0, Number(inv.remaining) || 0));
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'invoices', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              vendor: inv.vendor,
              category: inv.category ?? '',
              due: inv.due ?? '',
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
      const id = prov.id || makeId('pr');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'providers', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: prov.name,
              category: prov.category ?? '',
              status: prov.status,
              phone: prov.phone ?? '',
              notes: prov.notes ?? '',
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
      const id = item.id || makeId('c');
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'consumption', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              name: item.name,
              category: item.category ?? '',
              unit: item.unit,
              planned: Math.max(0, Number(item.planned) || 0),
              consumed: Math.max(0, Number(item.consumed) || 0),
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
      await runSave(async () => {
        try {
          await setDoc(
            doc(db, 'checkins', id),
            stripUndefined({
              id,
              workspaceId: WORKSPACE_ID,
              allowedUids: currentAllowedUids,
              time: entry.time,
              code: entry.code,
              guest: entry.guest,
              table: entry.table ?? '—',
              result: entry.result,
              payload: entry.payload ?? '',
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
        const batch = writeBatch(db);
        checkins.forEach((c) => batch.delete(doc(db, 'checkins', c.id)));
        await batch.commit();
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, 'checkins');
      }
    });
  }, [checkins, runSave]);

  const upsertCategory = useCallback(
    async (cat: Partial<CustomCategory> & { id?: string; scope: CategoryScope; label: string }) => {
      const id = cat.id || makeId('cat');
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
              label: cat.label.trim(),
              color: cat.color ?? existingCat?.color ?? '#c9a227',
              order: cat.order ?? existingCat?.order ?? categories.length + 1,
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

  const addCollaboratorAdmin = useCallback(
    async (uid: string, email: string, displayName: string, role: 'admin' | 'staff' = 'admin') => {
      const cleanUid = uid.trim();
      const nextUids = Array.from(new Set([...currentAllowedUids, cleanUid])).slice(0, 10);
      await runSave(async () => {
        try {
          const batch = writeBatch(db);
          batch.set(doc(db, 'admins', cleanUid), {
            uid: cleanUid,
            email: email.trim(),
            displayName: displayName.trim() || email.split('@')[0],
            role,
            workspaceId: WORKSPACE_ID,
            allowedUids: nextUids,
            createdAt: serverTimestamp(),
          });
          // Sync allowedUids across workspace docs so collaborator can query immediately
          batch.set(doc(db, 'settings', 'main'), stripUndefined({ ...buildSettingsPayload(settings), allowedUids: nextUids }));
          guests.forEach((g) => batch.set(doc(db, 'guests', g.id), { ...buildGuestPayload(g), allowedUids: nextUids }));
          tables.forEach((t) => batch.update(doc(db, 'tables', t.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          programs.forEach((p) => batch.update(doc(db, 'programs', p.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          budget.forEach((b) => batch.update(doc(db, 'budget', b.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          invoices.forEach((i) => batch.update(doc(db, 'invoices', i.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          providers.forEach((pr) => batch.update(doc(db, 'providers', pr.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          consumption.forEach((c) => batch.update(doc(db, 'consumption', c.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          categories.forEach((cat) => batch.update(doc(db, 'categories', cat.id), { allowedUids: nextUids, updatedAt: serverTimestamp() }));
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `admins/${cleanUid}`);
        }
      });
    },
    [
      currentAllowedUids,
      runSave,
      settings,
      buildSettingsPayload,
      guests,
      buildGuestPayload,
      tables,
      programs,
      budget,
      invoices,
      providers,
      consumption,
      categories,
    ],
  );

  const removeCollaboratorAdmin = useCallback(
    async (uid: string) => {
      await runSave(async () => {
        try {
          await deleteDoc(doc(db, 'admins', uid));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `admins/${uid}`);
        }
      });
    },
    [runSave],
  );

  const resetWorkspaceData = useCallback(async () => {
    if (!user?.uid) return;
    await runSave(async () => {
      if (checkins.length > 0) {
        try {
          const delBatch = writeBatch(db);
          checkins.forEach((c) => delBatch.delete(doc(db, 'checkins', c.id)));
          await delBatch.commit();
        } catch {
          // ignore if already removed
        }
      }
      await seedInitialWorkspace(user.uid);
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
    confirmState,
    confirmAction,
    updateSettings,
    syncNow,
    registerPendingSettingsFlush,
    upsertProgram,
    deleteProgram,
    upsertGuest,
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
