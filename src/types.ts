export type PageId =
  | 'dashboard'
  | 'guests'
  | 'rsvp'
  | 'seating'
  | 'budget'
  | 'invoices'
  | 'providers'
  | 'consumption'
  | 'entrance'
  | 'settings';

export type GuestType = 'Singleton' | 'Couple' | 'Mariés' | 'Maries';
export type RsvpStatus = 'Oui' | 'Non' | 'En attente';
export type TableShape =
  | 'round'
  | 'oval'
  | 'rect'
  | 'imperial'
  | 'couple'
  | 'dance'
  | 'stage'
  | 'bar'
  | 'buffet'
  | 'photobooth'
  | 'lounge'
  | 'plant';
export type InvoiceStatus = 'Acompte' | 'Payée' | 'En retard';
export type ProviderStatus = 'Confirmé' | 'À relancer';
export type CategoryScope = 'guests' | 'budget' | 'providers' | 'invoices' | 'consumption';

export interface WorkspaceMeta {
  workspaceId: string;
  allowedUids: string[];
}

export interface AdminUser extends WorkspaceMeta {
  uid: string;
  email: string;
  displayName: string;
  role: 'admin' | 'staff';
  createdAt?: unknown;
}

export interface WeddingSettings extends WorkspaceMeta {
  id: string;
  coupleNames: string;
  eventDate: string;
  eventDay?: string;
  eventTime?: string;
  heroTitle?: string;
  heroSubtitle?: string;
  venue?: string;
  address?: string;
  venueLat?: number;
  venueLng?: number;
  venuePlaceId?: string;
  timezone?: string;
  photoUrl?: string;
  venuePhotoUrl?: string;
  ceremonyTime?: string;
  ceremonyPlace?: string;
  ceremonyAddress?: string;
  ceremonyLat?: number;
  ceremonyLng?: number;
  partyTime?: string;
  partyPlace?: string;
  partyAddress?: string;
  inviteText1?: string;
  inviteText2?: string;
  footerText?: string;
  emailEnabled?: boolean;
  notifySound?: boolean;
  entranceSound?: boolean;
  emailProvider?: 'mailto' | 'emailjs' | 'webhook';
  emailNotifyTo?: string;
  emailPublicKey?: string;
  emailServiceId?: string;
  emailTemplateId?: string;
  emailWebhookUrl?: string;
  updatedAt?: unknown;
}

export interface PublicEventInfo {
  id: string;
  coupleNames: string;
  eventDate: string;
  eventDay?: string;
  venue?: string;
  address?: string;
  venueLat?: number;
  venueLng?: number;
  ceremonyTime?: string;
  ceremonyPlace?: string;
  ceremonyAddress?: string;
  ceremonyLat?: number;
  ceremonyLng?: number;
  partyTime?: string;
  partyPlace?: string;
  partyAddress?: string;
  photoUrl?: string;
  venuePhotoUrl?: string;
  inviteText1?: string;
  inviteText2?: string;
  footerText?: string;
  updatedAt?: unknown;
}

export interface ProgramItem extends WorkspaceMeta {
  id: string;
  time: string;
  label: string;
  order: number;
  updatedAt?: unknown;
}

export interface Guest extends WorkspaceMeta {
  id: string;
  code: string;
  name: string;
  phone?: string;
  type: GuestType;
  category?: string;
  table?: string;
  rsvp: RsvpStatus;
  rsvpDate?: string;
  rsvpTime?: string;
  message?: string;
  locked: boolean;
  invitationActive?: boolean;
  invitationSent?: boolean;
  invitationSentAt?: string;
  linkSent?: boolean;
  linkSentAt?: string;
  qrToken?: string;
  checkedIn?: boolean;
  checkedInAt?: string;
  updatedAt?: unknown;
}

export interface RsvpInvite extends WorkspaceMeta {
  code: string;
  guestId: string;
  name: string;
  type: GuestType;
  table?: string;
  phoneHash?: string;
  rsvp: RsvpStatus;
  rsvpDate?: string;
  rsvpTime?: string;
  message?: string;
  locked: boolean;
  invitationActive: boolean;
  qrToken?: string;
  expiresAt?: unknown;
  updatedAt?: unknown;
}

export interface TableElement extends WorkspaceMeta {
  id: string;
  name: string;
  shape: TableShape;
  capacity: number;
  isCoupleTable?: boolean;
  x: number;
  y: number;
  rotation?: number;
  w?: number;
  h?: number;
  color?: string;
  updatedAt?: unknown;
}

export interface BudgetExpense extends WorkspaceMeta {
  id: string;
  name: string;
  category: string;
  amount: number;
  updatedAt?: unknown;
}

export interface BudgetPlanned extends WorkspaceMeta {
  id: string;
  amount: number;
  updatedAt?: unknown;
}

export interface Invoice extends WorkspaceMeta {
  id: string;
  vendor: string;
  category?: string;
  due?: string;
  total: number;
  remaining: number;
  status: InvoiceStatus;
  updatedAt?: unknown;
}

export interface Provider extends WorkspaceMeta {
  id: string;
  name: string;
  category?: string;
  status: ProviderStatus;
  phone?: string;
  notes?: string;
  updatedAt?: unknown;
}

export interface ConsumptionItem extends WorkspaceMeta {
  id: string;
  name: string;
  category?: string;
  unit: string;
  planned: number;
  consumed: number;
  updatedAt?: unknown;
}

export interface CheckinLog extends WorkspaceMeta {
  id: string;
  time: string;
  code: string;
  guest: string;
  table?: string;
  result: string;
  payload?: string;
  createdAt?: unknown;
}

export interface CustomCategory extends WorkspaceMeta {
  id: string;
  scope: CategoryScope;
  label: string;
  color?: string;
  order: number;
  updatedAt?: unknown;
}

export type SyncStatus = 'synced' | 'saving' | 'offline' | 'error';

export const WORKSPACE_ID = 'main';
export const PRIMARY_ADMIN_EMAIL = 'arnoldmbimbi@gmail.com';

// Default Kinshasa coordinates (Kalamu / Ngiri-Ngiri area)
export const DEFAULT_VENUE_COORDS = {
  lat: -4.3425,
  lng: 15.3086,
};

export const DEFAULT_CEREMONY_COORDS = {
  lat: -4.3912,
  lng: 15.3788,
};

export const DEFAULT_SETTINGS: Omit<WeddingSettings, 'workspaceId' | 'allowedUids'> = {
  id: 'main',
  coupleNames: 'Jennifer & Arnold',
  eventDate: '24 - 12 - 2026',
  eventDay: 'JEUDI',
  eventTime: '12H00',
  heroTitle: 'Tableau de bord',
  heroSubtitle: 'Préparatifs & coordination en temps réel',
  venue: 'Salle des fêtes EXODUS',
  address: 'Av. Ikelemba N°A10 C/KALAMU, Kinshasa',
  venueLat: DEFAULT_VENUE_COORDS.lat,
  venueLng: DEFAULT_VENUE_COORDS.lng,
  venuePlaceId: '',
  timezone: 'Africa/Kinshasa',
  photoUrl: '',
  venuePhotoUrl: '',
  ceremonyTime: "12H00'",
  ceremonyPlace: 'Eglise M.I.R.E.I',
  ceremonyAddress: 'Av. Kiese N°43 Ndjili Q9, Kinshasa',
  ceremonyLat: DEFAULT_CEREMONY_COORDS.lat,
  ceremonyLng: DEFAULT_CEREMONY_COORDS.lng,
  partyTime: "19H00'",
  partyPlace: 'Salle des fêtes EXODUS',
  partyAddress: '(1er Niveau) Av. Ikelemba N°A10 C/KALAMU, Kinshasa',
  inviteText1:
    "Nous avons le réel plaisir de vous inviter à prendre part à la célébration de notre mariage. Votre présence à nos côtés en ce jour exceptionnel sera pour nous une marque d'affection et de soutien que nous apprécierons profondément.",
  inviteText2:
    "Nous serons honorés de partager avec vous ce moment unique de joie, d'amour et de bonheur.",
  footerText: 'Merci pour votre présence. Que Dieu vous bénisse abondamment !',
  emailEnabled: true,
  notifySound: true,
  entranceSound: true,
  emailProvider: 'mailto',
  emailNotifyTo: '',
  emailPublicKey: '',
  emailServiceId: '',
  emailTemplateId: '',
  emailWebhookUrl: '',
};

export const DEFAULT_PROGRAMS: Array<Omit<ProgramItem, 'workspaceId' | 'allowedUids'>> = [
  { id: 'p1', time: '12:00', label: 'Bénédiction nuptiale — Eglise M.I.R.E.I', order: 1 },
  { id: 'p2', time: '17:30', label: 'Accueil & cocktail des invités', order: 2 },
  { id: 'p3', time: '19:00', label: 'Soirée dansante — Salle EXODUS', order: 3 },
];

export const DEFAULT_GUESTS: Array<Omit<Guest, 'workspaceId' | 'allowedUids'>> = [
  { id: 'g1', code: 'JA-A2K', name: 'Invité Démo A', phone: '+243900000001', type: 'Singleton', category: 'Famille', table: 'Rose', rsvp: 'Oui', rsvpDate: '2026-11-10', rsvpTime: '14:22', message: 'Félicitations !', locked: true, invitationActive: true, linkSent: true, qrToken: 'DEMOQR0001A2K' },
  { id: 'g2', code: 'JA-B7M', name: 'Invité Démo B', phone: '+243900000002', type: 'Couple', category: 'Amis', table: 'Or', rsvp: 'En attente', rsvpDate: '', rsvpTime: '', message: '', locked: false, invitationActive: false, linkSent: false, qrToken: 'DEMOQR0002B7M' },
  { id: 'g3', code: 'JA-C3P', name: 'Invité Démo D', phone: '+243900000003', type: 'Couple', category: 'VIP', table: 'Ivoire', rsvp: 'Oui', rsvpDate: '2026-11-12', rsvpTime: '09:15', message: 'Avec plaisir', locked: true, invitationActive: true, linkSent: true, qrToken: 'DEMOQR0003C3P' },
  { id: 'g4', code: 'JA-D9R', name: 'Invité Démo C', phone: '+243900000004', type: 'Singleton', category: 'Collègues', table: '', rsvp: 'Non', rsvpDate: '2026-11-11', rsvpTime: '18:40', message: 'Désolé, empêché', locked: true, invitationActive: false, linkSent: true, qrToken: 'DEMOQR0004D9R' },
  { id: 'g5', code: 'JA-E4T', name: 'Marie Dupont', phone: '+243900000005', type: 'Couple', category: 'Famille', table: 'Sauge', rsvp: 'Oui', rsvpDate: '2026-11-09', rsvpTime: '11:05', message: '', locked: true, invitationActive: true, linkSent: true, qrToken: 'DEMOQR0005E4T' },
  { id: 'g6', code: 'JA-F1W', name: 'Jean Martin', phone: '+243900000006', type: 'Singleton', category: 'Amis', table: 'Jasmin', rsvp: 'Oui', rsvpDate: '2026-11-08', rsvpTime: '16:30', message: "Hâte d'y être", locked: true, invitationActive: true, linkSent: true, qrToken: 'DEMOQR0006F1W' },
  { id: 'g7', code: 'JA-G8X', name: 'Sophie Bernard', phone: '+243900000007', type: 'Couple', category: 'VIP', table: '', rsvp: 'En attente', rsvpDate: '', rsvpTime: '', message: '', locked: false, invitationActive: false, linkSent: false, qrToken: 'DEMOQR0007G8X' },
  { id: 'g8', code: 'JA-H5Y', name: 'Paul Leroy', phone: '+243900000008', type: 'Singleton', category: 'Collègues', table: 'Rose', rsvp: 'Oui', rsvpDate: '2026-11-13', rsvpTime: '10:00', message: '', locked: true, invitationActive: true, linkSent: true, qrToken: 'DEMOQR0008H5Y' },
];

export const DEFAULT_TABLES: Array<Omit<TableElement, 'workspaceId' | 'allowedUids'>> = [
  { id: 't_stage', name: 'Estrade d’honneur', shape: 'stage', capacity: 0, isCoupleTable: false, x: 350, y: 20, rotation: 0, w: 380, h: 165, color: '#b79772' },
  { id: 't_couple', name: "Table d'honneur", shape: 'couple', capacity: 2, isCoupleTable: true, x: 455, y: 92, rotation: 0, w: 170, h: 66, color: '#f5efe6' },
  { id: 't_dance', name: 'Piste de danse', shape: 'dance', capacity: 0, isCoupleTable: false, x: 375, y: 255, rotation: 0, w: 330, h: 270, color: '#f7efd8' },
  { id: 't_1', name: 'Rose', shape: 'round', capacity: 10, isCoupleTable: false, x: 115, y: 120, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_2', name: 'Jasmin', shape: 'round', capacity: 10, isCoupleTable: false, x: 115, y: 315, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_3', name: 'Sauge', shape: 'round', capacity: 10, isCoupleTable: false, x: 115, y: 505, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_4', name: 'Or', shape: 'round', capacity: 10, isCoupleTable: false, x: 330, y: 615, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_5', name: 'Ivoire', shape: 'round', capacity: 10, isCoupleTable: false, x: 585, y: 615, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_6', name: 'Diamant', shape: 'round', capacity: 10, isCoupleTable: false, x: 840, y: 120, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_7', name: 'Émeraude', shape: 'round', capacity: 10, isCoupleTable: false, x: 840, y: 315, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_8', name: 'Perle', shape: 'round', capacity: 10, isCoupleTable: false, x: 840, y: 505, rotation: 0, w: 108, h: 108, color: '#f5efe6' },
  { id: 't_lounge', name: 'Coin Lounge', shape: 'lounge', capacity: 0, isCoupleTable: false, x: 38, y: 690, rotation: 0, w: 190, h: 125, color: '#f5efe6' },
  { id: 't_bar', name: 'Bar & Rafraîchissements', shape: 'bar', capacity: 0, isCoupleTable: false, x: 785, y: 745, rotation: 0, w: 215, h: 72, color: '#f5efe6' },
  { id: 't_plant_tl', name: 'Plante', shape: 'plant', capacity: 0, isCoupleTable: false, x: 40, y: 35, rotation: 0, w: 50, h: 50, color: '#2e7d4f' },
  { id: 't_plant_tr', name: 'Plante', shape: 'plant', capacity: 0, isCoupleTable: false, x: 990, y: 35, rotation: 0, w: 50, h: 50, color: '#2e7d4f' },
  { id: 't_plant_bl', name: 'Plante', shape: 'plant', capacity: 0, isCoupleTable: false, x: 40, y: 590, rotation: 0, w: 46, h: 46, color: '#2e7d4f' },
  { id: 't_plant_br', name: 'Plante', shape: 'plant', capacity: 0, isCoupleTable: false, x: 990, y: 590, rotation: 0, w: 46, h: 46, color: '#2e7d4f' },
];

export const DEFAULT_BUDGET: Array<Omit<BudgetExpense, 'workspaceId' | 'allowedUids'>> = [
  { id: 'b1', name: 'Repas de réception', category: 'Traiteur', amount: 1200 },
  { id: 'b2', name: 'Décor de salle', category: 'Décoration', amount: 650 },
  { id: 'b3', name: 'Location de salle', category: 'Salle', amount: 500 },
  { id: 'b4', name: 'Installation audio & DJ', category: 'Technique', amount: 450 },
];

export const DEFAULT_INVOICES: Array<Omit<Invoice, 'workspaceId' | 'allowedUids'>> = [
  { id: 'i1', vendor: 'Traiteur Prestige', category: 'Traiteur', due: '12 nov. 2026', total: 1200, remaining: 0, status: 'Payée' },
  { id: 'i2', vendor: 'Atelier Décoration', category: 'Décoration', due: '28 nov. 2026', total: 650, remaining: 400, status: 'Acompte' },
  { id: 'i3', vendor: 'Sonorisation Pro', category: 'Technique', due: '15 nov. 2026', total: 450, remaining: 450, status: 'En retard' },
  { id: 'i4', vendor: 'Salle EXODUS', category: 'Salle', due: '10 nov. 2026', total: 500, remaining: 0, status: 'Payée' },
];

export const DEFAULT_PROVIDERS: Array<Omit<Provider, 'workspaceId' | 'allowedUids'>> = [
  { id: 'pr1', name: 'Traiteur Prestige', category: 'Restauration', status: 'Confirmé', phone: '+243810000010', notes: 'Menu buffet complet + service en salle' },
  { id: 'pr2', name: 'Atelier Décoration', category: 'Scénographie', status: 'Confirmé', phone: '+243810000011', notes: 'Thème or, noir & blanc floral' },
  { id: 'pr3', name: 'Sonorisation Pro', category: 'Technique', status: 'À relancer', phone: '+243810000012', notes: 'Vérifier micros sans fil pour la cérémonie' },
  { id: 'pr4', name: 'Salle EXODUS', category: 'Réception', status: 'Confirmé', phone: '+243810000013', notes: '1er Niveau — accès installation dès 14h' },
];

export const DEFAULT_CONSUMPTION: Array<Omit<ConsumptionItem, 'workspaceId' | 'allowedUids'>> = [
  { id: 'c1', name: 'Eau plate', category: 'Sans alcool', unit: 'Bouteilles', planned: 180, consumed: 42 },
  { id: 'c2', name: 'Jus de fruits', category: 'Sans alcool', unit: 'Bouteilles', planned: 96, consumed: 35 },
  { id: 'c3', name: 'Boissons gazeuses', category: 'Sodas', unit: 'Canettes', planned: 120, consumed: 52 },
  { id: 'c4', name: 'Glace alimentaire', category: 'Logistique', unit: 'Sacs', planned: 24, consumed: 6 },
];

export const DEFAULT_CHECKINS: Array<Omit<CheckinLog, 'workspaceId' | 'allowedUids'>> = [
  { id: 'ch1', time: '18:42:15', code: 'JA-A2K', guest: 'Invité Démo A', table: 'Rose', result: 'Entrée validée', payload: 'ACM|JA-A2K|DEMOQR0001A2K' },
  { id: 'ch2', time: '18:39:58', code: 'JA-C3P', guest: 'Invité Démo D', table: 'Ivoire', result: 'Entrée validée', payload: 'ACM|JA-C3P|DEMOQR0003C3P' },
];

export const DEFAULT_CATEGORIES: Array<Omit<CustomCategory, 'workspaceId' | 'allowedUids'>> = [
  { id: 'cat_g_famille', scope: 'guests', label: 'Famille', color: '#c9a227', order: 1 },
  { id: 'cat_g_amis', scope: 'guests', label: 'Amis', color: '#2e7d4f', order: 2 },
  { id: 'cat_g_vip', scope: 'guests', label: 'VIP', color: '#7c2d12', order: 3 },
  { id: 'cat_g_collegues', scope: 'guests', label: 'Collègues', color: '#1d4ed8', order: 4 },
  { id: 'cat_b_traiteur', scope: 'budget', label: 'Traiteur', color: '#c9a227', order: 1 },
  { id: 'cat_b_deco', scope: 'budget', label: 'Décoration', color: '#9d174d', order: 2 },
  { id: 'cat_b_salle', scope: 'budget', label: 'Salle', color: '#2e7d4f', order: 3 },
  { id: 'cat_b_tech', scope: 'budget', label: 'Technique', color: '#1d4ed8', order: 4 },
  { id: 'cat_p_rest', scope: 'providers', label: 'Restauration', color: '#c9a227', order: 1 },
  { id: 'cat_p_sceno', scope: 'providers', label: 'Scénographie', color: '#9d174d', order: 2 },
  { id: 'cat_p_tech', scope: 'providers', label: 'Technique', color: '#1d4ed8', order: 3 },
  { id: 'cat_p_rec', scope: 'providers', label: 'Réception', color: '#2e7d4f', order: 4 },
  { id: 'cat_i_traiteur', scope: 'invoices', label: 'Traiteur', color: '#c9a227', order: 1 },
  { id: 'cat_i_deco', scope: 'invoices', label: 'Décoration', color: '#9d174d', order: 2 },
  { id: 'cat_i_salle', scope: 'invoices', label: 'Salle', color: '#2e7d4f', order: 3 },
  { id: 'cat_i_tech', scope: 'invoices', label: 'Technique', color: '#1d4ed8', order: 4 },
  { id: 'cat_c_soft', scope: 'consumption', label: 'Sans alcool', color: '#2e7d4f', order: 1 },
  { id: 'cat_c_sodas', scope: 'consumption', label: 'Sodas', color: '#c9a227', order: 2 },
  { id: 'cat_c_log', scope: 'consumption', label: 'Logistique', color: '#1d4ed8', order: 3 },
];

export function formatMoney(amount: number): string {
  const num = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(num);
}

export function generateJACode(existingCodes: Set<string>): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 60; attempt++) {
    let suffix = '';
    for (let i = 0; i < 3; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    const candidate = `JA-${suffix}`;
    if (!existingCodes.has(candidate.toUpperCase())) return candidate;
  }
  return `JA-${Date.now().toString(36).toUpperCase().slice(-3)}`;
}

export function generateQRToken(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 12).toUpperCase();
  }
  return Math.random().toString(36).slice(2, 14).toUpperCase();
}

export function buildQRPayload(guest: Pick<Guest, 'id' | 'code' | 'qrToken'>): string {
  const code = guest.code || guest.id || '';
  const token = guest.qrToken || guest.id || '';
  return `ACM|${code}|${token}`;
}

export function parseQRPayload(raw: string): { code: string; token: string; raw: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('ACM|')) {
    const parts = s.split('|');
    return { code: (parts[1] || '').trim(), token: (parts[2] || '').trim(), raw: s };
  }
  return { code: s, token: '', raw: s };
}

export function parseEventDateParts(eventDate: string): { day: number; month: number; year: number } {
  const nums = (eventDate || '').match(/\d+/g)?.map(Number) || [];
  if (nums.length >= 3) {
    // Support DD-MM-YYYY or YYYY-MM-DD
    if (nums[0] > 1900) {
      return { year: nums[0], month: Math.min(12, Math.max(1, nums[1])), day: Math.min(31, Math.max(1, nums[2])) };
    }
    return { day: Math.min(31, Math.max(1, nums[0])), month: Math.min(12, Math.max(1, nums[1])), year: nums[2] };
  }
  return { day: 24, month: 12, year: 2026 };
}

export function getRsvpDeadlineDate(eventDate: string): Date {
  const { day, month, year } = parseEventDateParts(eventDate);
  // Expire 2 jours avant la date du mariage (début du jour J-2)
  return new Date(year, month - 1, day - 2, 0, 0, 0, 0);
}

export function isRsvpLinkExpired(eventDate: string, now: Date = new Date()): boolean {
  return now.getTime() >= getRsvpDeadlineDate(eventDate).getTime();
}

export function formatRsvpDeadline(eventDate: string): string {
  const deadline = getRsvpDeadlineDate(eventDate);
  return deadline.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

export const PUBLIC_HOSTING_URL = 'https://ja-mariage2026.ai.studio';

