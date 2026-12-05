import { DEFAULT_SETTINGS, PublicEventInfo, WeddingSettings, WORKSPACE_ID } from '../types';

const LOCAL_SETTINGS_KEY = 'acm_local_settings_v1';
const LOCAL_PUBLIC_EVENT_KEY = 'acm_local_public_event_v1';
const CHANNEL_SETTINGS = 'acm_local_settings_channel';
const CHANNEL_PUBLIC = 'acm_local_public_event_channel';

export interface LocalSettingsEnvelope {
  settings: WeddingSettings;
  localUpdatedAt: number;
}

export interface LocalPublicEventEnvelope {
  event: PublicEventInfo;
  localUpdatedAt: number;
}

function clampText(val: unknown, maxLen: number): string {
  const s = typeof val === 'string' ? val : String(val ?? '');
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function finiteOrUndef(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

export function buildPublicEventSnapshot(
  s: WeddingSettings,
  entranceKeyHash?: string,
): PublicEventInfo {
  return {
    id: 'main',
    coupleNames: clampText(s.coupleNames, 120).trim() || 'Jennifer & Arnold',
    eventDate: clampText(s.eventDate, 60).trim() || '24 - 12 - 2026',
    eventDay: clampText(s.eventDay ?? '', 40),
    venue: clampText(s.venue ?? '', 160),
    address: clampText(s.address ?? '', 240),
    venueLat: finiteOrUndef(s.venueLat),
    venueLng: finiteOrUndef(s.venueLng),
    ceremonyTime: clampText(s.ceremonyTime ?? '', 40),
    ceremonyPlace: clampText(s.ceremonyPlace ?? '', 160),
    ceremonyAddress: clampText(s.ceremonyAddress ?? '', 240),
    ceremonyLat: finiteOrUndef(s.ceremonyLat),
    ceremonyLng: finiteOrUndef(s.ceremonyLng),
    partyTime: clampText(s.partyTime ?? '', 40),
    partyPlace: clampText(s.partyPlace ?? '', 160),
    partyAddress: clampText(s.partyAddress ?? '', 240),
    photoUrl: clampText(s.photoUrl ?? '', 950000),
    venuePhotoUrl: clampText(s.venuePhotoUrl ?? '', 950000),
    inviteText1: clampText(s.inviteText1 ?? '', 1000),
    inviteText2: clampText(s.inviteText2 ?? '', 1000),
    footerText: clampText(s.footerText ?? '', 400),
    entranceKeyHash: clampText(entranceKeyHash ?? '', 128),
    entranceSound: s.entranceSound !== false,
    rsvpMusicEnabled: Boolean(s.rsvpMusicEnabled),
    rsvpMusicUrl: clampText(s.rsvpMusicUrl ?? '', 500),
    rsvpMusicTitle: clampText(s.rsvpMusicTitle ?? '', 160),
    rsvpMusicMime: clampText(s.rsvpMusicMime ?? '', 80),
    rsvpMusicVolume: Math.min(
      1,
      Math.max(
        0,
        typeof s.rsvpMusicVolume === 'number' && Number.isFinite(s.rsvpMusicVolume)
          ? s.rsvpMusicVolume
          : 0.7,
      ),
    ),
  };
}

export function sanitizeLocalSettings(raw: Partial<WeddingSettings> | null | undefined): WeddingSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    id: 'main',
    workspaceId: WORKSPACE_ID,
    allowedUids:
      Array.isArray(raw.allowedUids) && raw.allowedUids.length > 0
        ? raw.allowedUids.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).slice(0, 10)
        : ['primary'],
  };
}

export function readLocalSettings(): WeddingSettings | null {
  try {
    const raw = localStorage.getItem(LOCAL_SETTINGS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalSettingsEnvelope & WeddingSettings>;
    const candidate = parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : parsed;
    return sanitizeLocalSettings(candidate);
  } catch {
    return null;
  }
}

export function writeLocalSettings(settings: WeddingSettings): void {
  const normalized = sanitizeLocalSettings(settings);
  if (!normalized) return;
  const envelope: LocalSettingsEnvelope = {
    settings: normalized,
    localUpdatedAt: Date.now(),
  };
  try {
    localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore quota errors in restricted/private browsing contexts
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_SETTINGS);
      ch.postMessage(envelope);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function clearLocalSettings(): void {
  try {
    localStorage.removeItem(LOCAL_SETTINGS_KEY);
  } catch {
    // ignore storage errors
  }
}

export function subscribeLocalSettings(onUpdate: (settings: WeddingSettings) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOCAL_SETTINGS_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue) as Partial<LocalSettingsEnvelope>;
      const clean = sanitizeLocalSettings(parsed.settings);
      if (clean) onUpdate(clean);
    } catch {
      // ignore malformed storage payload
    }
  };
  window.addEventListener('storage', onStorage);

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_SETTINGS);
      bc.onmessage = (ev: MessageEvent) => {
        const payload = ev.data as Partial<LocalSettingsEnvelope> | undefined;
        const clean = sanitizeLocalSettings(payload?.settings);
        if (clean) onUpdate(clean);
      };
    }
  } catch {
    bc = null;
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      bc?.close();
    } catch {
      // ignore close errors
    }
  };
}

export function readLocalPublicEvent(): PublicEventInfo | null {
  try {
    const raw = localStorage.getItem(LOCAL_PUBLIC_EVENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalPublicEventEnvelope & PublicEventInfo>;
    const ev = parsed.event && typeof parsed.event === 'object' ? parsed.event : parsed;
    if (!ev || typeof ev !== 'object' || typeof ev.coupleNames !== 'string') return null;
    return { ...ev, id: 'main' } as PublicEventInfo;
  } catch {
    return null;
  }
}

export function writeLocalPublicEvent(event: PublicEventInfo): void {
  const cleanEvent: PublicEventInfo = { ...event, id: 'main' };
  const envelope: LocalPublicEventEnvelope = {
    event: cleanEvent,
    localUpdatedAt: Date.now(),
  };
  try {
    localStorage.setItem(LOCAL_PUBLIC_EVENT_KEY, JSON.stringify(envelope));
  } catch {
    // Ignore quota errors
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_PUBLIC);
      ch.postMessage(envelope);
      ch.close();
    }
  } catch {
    // Ignore BroadcastChannel errors
  }
}

export function subscribeLocalPublicEvent(onUpdate: (event: PublicEventInfo) => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key !== LOCAL_PUBLIC_EVENT_KEY || !e.newValue) return;
    try {
      const parsed = JSON.parse(e.newValue) as Partial<LocalPublicEventEnvelope>;
      if (parsed.event && typeof parsed.event.coupleNames === 'string') {
        onUpdate({ ...parsed.event, id: 'main' });
      }
    } catch {
      // ignore malformed storage payload
    }
  };
  window.addEventListener('storage', onStorage);

  let bc: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_PUBLIC);
      bc.onmessage = (ev: MessageEvent) => {
        const payload = ev.data as Partial<LocalPublicEventEnvelope> | undefined;
        if (payload?.event && typeof payload.event.coupleNames === 'string') {
          onUpdate({ ...payload.event, id: 'main' });
        }
      };
    }
  } catch {
    bc = null;
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    try {
      bc?.close();
    } catch {
      // ignore close errors
    }
  };
}

export async function fetchServerLocalSettings(idToken: string): Promise<WeddingSettings | null> {
  try {
    const res = await fetch('/api/local-settings', {
      headers: { Authorization: `Bearer ${idToken}` },
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { settings?: Partial<WeddingSettings> | null };
    return sanitizeLocalSettings(data.settings);
  } catch {
    return null;
  }
}

export async function pushServerLocalSettings(idToken: string, settings: WeddingSettings): Promise<boolean> {
  try {
    const res = await fetch('/api/local-settings', {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(settings),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchServerPublicEvent(): Promise<PublicEventInfo | null> {
  try {
    const res = await fetch('/api/public-settings', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { event?: PublicEventInfo | null };
    if (!data.event || typeof data.event.coupleNames !== 'string') return null;
    return { ...data.event, id: 'main' };
  } catch {
    return null;
  }
}
