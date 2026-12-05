import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;
const UPLOAD_DIR = path.resolve(ROOT_DIR, 'uploads', 'rsvp-audio');
const PHOTO_UPLOAD_DIR = path.resolve(ROOT_DIR, 'uploads', 'photos');
const TRACKS_INDEX_PATH = path.resolve(UPLOAD_DIR, 'tracks.json');
const LOCAL_SETTINGS_PATH = path.resolve(ROOT_DIR, 'uploads', 'local-settings.json');
const LOCAL_PUBLIC_EVENT_PATH = path.resolve(ROOT_DIR, 'uploads', 'local-public-event.json');
const PHOTO_SLOTS_INDEX_PATH = path.resolve(PHOTO_UPLOAD_DIR, 'slots.json');
const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
const PRIMARY_ADMIN_EMAIL = 'arnoldmbimbi@gmail.com';

function resolveListenPort(): number {
  const portArgIdx = process.argv.indexOf('--port');
  if (portArgIdx !== -1 && process.argv[portArgIdx + 1]) {
    const cliPort = Number(process.argv[portArgIdx + 1]);
    if (Number.isInteger(cliPort) && cliPort > 0) return cliPort;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  const isProd = process.env.NODE_ENV === 'production';
  if (Number.isInteger(envPort) && envPort > 0 && (isProd || envPort !== nginxPort)) {
    return envPort;
  }
  return Number(process.env.DEFAULT_APP_PORT) || 3000;
}

const PORT = resolveListenPort();

interface FirebaseClientConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

interface AudioTrackMeta {
  id: string;
  filename: string;
  title: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedAt: string;
  uploadedBy: string;
}

interface VerifiedAdmin {
  uid: string;
  email: string;
}

interface AdminRequest extends Request {
  adminUser?: VerifiedAdmin;
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.flac': 'audio/flac',
  '.webm': 'audio/webm',
  '.opus': 'audio/opus',
};

const EXT_BY_MIME: Record<string, string> = {
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/wav': '.wav',
  'audio/wave': '.wav',
  'audio/x-wav': '.wav',
  'audio/aac': '.aac',
  'audio/x-aac': '.aac',
  'audio/mp4': '.m4a',
  'audio/m4a': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/ogg': '.ogg',
  'application/ogg': '.ogg',
  'audio/flac': '.flac',
  'audio/x-flac': '.flac',
  'audio/webm': '.webm',
  'audio/opus': '.opus',
};

function loadFirebaseConfig(): FirebaseClientConfig {
  const cfgPath = path.resolve(ROOT_DIR, 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as Partial<FirebaseClientConfig>;
  if (!raw.projectId || !raw.firestoreDatabaseId) {
    throw new Error('Missing Firebase configuration');
  }
  return {
    projectId: raw.projectId,
    firestoreDatabaseId: raw.firestoreDatabaseId,
  };
}

const firebaseConfig = loadFirebaseConfig();

const PHOTO_MIME_BY_EXT: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

function ensureUploadDir(): void {
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(PHOTO_UPLOAD_DIR, { recursive: true });
}

function safeResolveUploadPath(filename: string): string {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(UPLOAD_DIR, cleanName);
  if (!resolved.startsWith(UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid file path');
  }
  return resolved;
}

function safeResolvePhotoPath(filename: string): string {
  const cleanName = path.basename(filename);
  const resolved = path.resolve(PHOTO_UPLOAD_DIR, cleanName);
  if (!resolved.startsWith(PHOTO_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid photo path');
  }
  return resolved;
}

function detectImageFormatFromBuffer(buf: Buffer): { ext: string; mimeType: string } | null {
  if (buf.length < 12 || buf.length > MAX_PHOTO_BYTES) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mimeType: 'image/jpeg' };
  }
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: '.png', mimeType: 'image/png' };
  }
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: '.webp', mimeType: 'image/webp' };
  }
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return { ext: '.gif', mimeType: 'image/gif' };
  }
  return null;
}

function readTracksIndex(): AudioTrackMeta[] {
  ensureUploadDir();
  if (!fs.existsSync(TRACKS_INDEX_PATH)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(TRACKS_INDEX_PATH, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is AudioTrackMeta => {
      if (!item || typeof item !== 'object') return false;
      const t = item as Partial<AudioTrackMeta>;
      if (typeof t.id !== 'string' || typeof t.filename !== 'string') return false;
      try {
        return fs.existsSync(safeResolveUploadPath(t.filename));
      } catch {
        return false;
      }
    });
  } catch {
    return [];
  }
}

function writeTracksIndex(tracks: AudioTrackMeta[]): void {
  ensureUploadDir();
  const tmpPath = path.resolve(UPLOAD_DIR, `.tracks.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(tracks, null, 2), 'utf8');
  fs.renameSync(tmpPath, TRACKS_INDEX_PATH);
}

function readJsonFileSafe<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
  } catch {
    return null;
  }
}

function writeJsonFileAtomic(filePath: string, data: unknown): void {
  ensureUploadDir();
  const dir = path.dirname(filePath);
  const tmpPath = path.resolve(dir, `.${path.basename(filePath)}.${crypto.randomUUID()}.tmp`);
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function clampString(val: unknown, maxLen: number): string {
  const s = typeof val === 'string' ? val : String(val ?? '');
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function finiteNumberOrUndefined(val: unknown): number | undefined {
  return typeof val === 'number' && Number.isFinite(val) ? val : undefined;
}

function sha256UpperTrimmed(val: string): string {
  const normalized = (val || '').trim().toUpperCase();
  if (!normalized) return '';
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function sanitizeWeddingSettingsPayload(raw: Record<string, unknown>): Record<string, unknown> {
  const allowedUids = Array.isArray(raw.allowedUids)
    ? raw.allowedUids
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0 && u.length <= 128)
        .slice(0, 10)
    : ['primary'];
  const emailProvider =
    raw.emailProvider === 'emailjs' || raw.emailProvider === 'webhook' ? raw.emailProvider : 'mailto';
  const volRaw = raw.rsvpMusicVolume;
  const rsvpMusicVolume =
    typeof volRaw === 'number' && Number.isFinite(volRaw) ? Math.min(1, Math.max(0, volRaw)) : 0.7;

  const out: Record<string, unknown> = {
    id: 'main',
    workspaceId: 'main',
    allowedUids: allowedUids.length > 0 ? allowedUids : ['primary'],
    coupleNames: clampString(raw.coupleNames ?? 'Jennifer & Arnold', 120).trim() || 'Jennifer & Arnold',
    eventDate: clampString(raw.eventDate ?? '24 - 12 - 2026', 60).trim() || '24 - 12 - 2026',
    eventDay: clampString(raw.eventDay ?? '', 40),
    eventTime: clampString(raw.eventTime ?? '', 40),
    heroTitle: clampString(raw.heroTitle ?? '', 120),
    heroSubtitle: clampString(raw.heroSubtitle ?? '', 200),
    venue: clampString(raw.venue ?? '', 160),
    address: clampString(raw.address ?? '', 240),
    venuePlaceId: clampString(raw.venuePlaceId ?? '', 200),
    timezone: clampString(raw.timezone ?? 'Africa/Kinshasa', 80),
    photoUrl: clampString(raw.photoUrl ?? '', 950000),
    venuePhotoUrl: clampString(raw.venuePhotoUrl ?? '', 950000),
    ceremonyTime: clampString(raw.ceremonyTime ?? '', 40),
    ceremonyPlace: clampString(raw.ceremonyPlace ?? '', 160),
    ceremonyAddress: clampString(raw.ceremonyAddress ?? '', 240),
    partyTime: clampString(raw.partyTime ?? '', 40),
    partyPlace: clampString(raw.partyPlace ?? '', 160),
    partyAddress: clampString(raw.partyAddress ?? '', 240),
    inviteText1: clampString(raw.inviteText1 ?? '', 1000),
    inviteText2: clampString(raw.inviteText2 ?? '', 1000),
    footerText: clampString(raw.footerText ?? '', 400),
    emailEnabled: Boolean(raw.emailEnabled),
    notifySound: raw.notifySound !== false,
    entranceSound: raw.entranceSound !== false,
    emailProvider,
    emailNotifyTo: clampString(raw.emailNotifyTo ?? '', 200),
    emailPublicKey: clampString(raw.emailPublicKey ?? '', 120),
    emailServiceId: clampString(raw.emailServiceId ?? '', 120),
    emailTemplateId: clampString(raw.emailTemplateId ?? '', 120),
    emailWebhookUrl: clampString(raw.emailWebhookUrl ?? '', 400),
    entranceAccessCode: clampString(raw.entranceAccessCode ?? 'JA2026', 64),
    rsvpMusicEnabled: Boolean(raw.rsvpMusicEnabled),
    rsvpMusicUrl: clampString(raw.rsvpMusicUrl ?? '', 500),
    rsvpMusicTitle: clampString(raw.rsvpMusicTitle ?? '', 160),
    rsvpMusicMime: clampString(raw.rsvpMusicMime ?? '', 80),
    rsvpMusicVolume,
    localUpdatedAt: Date.now(),
  };

  const venueLat = finiteNumberOrUndefined(raw.venueLat);
  const venueLng = finiteNumberOrUndefined(raw.venueLng);
  const ceremonyLat = finiteNumberOrUndefined(raw.ceremonyLat);
  const ceremonyLng = finiteNumberOrUndefined(raw.ceremonyLng);
  if (venueLat !== undefined) out.venueLat = venueLat;
  if (venueLng !== undefined) out.venueLng = venueLng;
  if (ceremonyLat !== undefined) out.ceremonyLat = ceremonyLat;
  if (ceremonyLng !== undefined) out.ceremonyLng = ceremonyLng;
  return out;
}

function derivePublicEventFromSettings(s: Record<string, unknown>): Record<string, unknown> {
  const entranceKeyHash = sha256UpperTrimmed(String(s.entranceAccessCode ?? 'JA2026'));
  const out: Record<string, unknown> = {
    id: 'main',
    coupleNames: s.coupleNames,
    eventDate: s.eventDate,
    eventDay: s.eventDay,
    venue: s.venue,
    address: s.address,
    ceremonyTime: s.ceremonyTime,
    ceremonyPlace: s.ceremonyPlace,
    ceremonyAddress: s.ceremonyAddress,
    partyTime: s.partyTime,
    partyPlace: s.partyPlace,
    partyAddress: s.partyAddress,
    photoUrl: s.photoUrl,
    venuePhotoUrl: s.venuePhotoUrl,
    inviteText1: s.inviteText1,
    inviteText2: s.inviteText2,
    footerText: s.footerText,
    entranceKeyHash,
    entranceSound: s.entranceSound !== false,
    rsvpMusicEnabled: Boolean(s.rsvpMusicEnabled),
    rsvpMusicUrl: s.rsvpMusicUrl,
    rsvpMusicTitle: s.rsvpMusicTitle,
    rsvpMusicMime: s.rsvpMusicMime,
    rsvpMusicVolume: s.rsvpMusicVolume,
    localUpdatedAt: s.localUpdatedAt ?? Date.now(),
  };
  if (typeof s.venueLat === 'number') out.venueLat = s.venueLat;
  if (typeof s.venueLng === 'number') out.venueLng = s.venueLng;
  if (typeof s.ceremonyLat === 'number') out.ceremonyLat = s.ceremonyLat;
  if (typeof s.ceremonyLng === 'number') out.ceremonyLng = s.ceremonyLng;
  return out;
}

let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase public keys');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.min(86400, Math.max(60, Number(maxAgeMatch[1]))) : 3600;
  const certs = (await resp.json()) as Record<string, string>;
  cachedCerts = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

function base64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedAdmin | null> {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;

  let header: { alg?: string; kid?: string };
  let payload: {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  };

  try {
    header = JSON.parse(base64UrlToBuffer(parts[0]).toString('utf8'));
    payload = JSON.parse(base64UrlToBuffer(parts[1]).toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'RS256' || !header.kid) return null;

  const certs = await getGooglePublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) return null;

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${parts[0]}.${parts[1]}`);
  verifier.end();
  const sigBuf = base64UrlToBuffer(parts[2]);
  if (!verifier.verify(certPem, sigBuf)) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    typeof payload.sub !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(payload.sub) ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec ||
    typeof payload.iat !== 'number' ||
    payload.iat > nowSec + 300 ||
    typeof payload.auth_time !== 'number' ||
    payload.auth_time > nowSec + 300 ||
    payload.email_verified !== true ||
    typeof payload.email !== 'string'
  ) {
    return null;
  }

  if (payload.email === PRIMARY_ADMIN_EMAIL) {
    return { uid: payload.sub, email: payload.email };
  }

  // Verify collaborator admin record in Firestore using caller's own ID token
  const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId,
  )}/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/documents/admins/${encodeURIComponent(
    payload.sub,
  )}`;
  const adminRes = await fetch(docUrl, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!adminRes.ok) return null;
  return { uid: payload.sub, email: payload.email };
}

async function requireAdmin(req: AdminRequest, res: Response, next: NextFunction): Promise<void> {
  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Authentification administrateur requise.' });
    return;
  }
  try {
    const admin = await verifyFirebaseIdToken(match[1].trim());
    if (!admin) {
      res.status(403).json({ error: 'Accès administrateur non autorisé.' });
      return;
    }
    req.adminUser = admin;
    next();
  } catch {
    res.status(401).json({ error: 'Jeton d’authentification invalide ou expiré.' });
  }
}

function sanitizeTrackTitle(rawTitle: string, fallbackName: string): string {
  const base = (rawTitle || fallbackName || 'Ambiance RSVP')
    .replace(/\.[a-zA-Z0-9]{1,6}$/, '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return (base || 'Ambiance RSVP').slice(0, 140);
}

function resolveAudioFormat(rawFilename: string, contentType: string): { ext: string; mimeType: string } | null {
  const cleanMime = contentType.split(';')[0].trim().toLowerCase();
  const extMatch = path.basename(rawFilename || '').toLowerCase().match(/\.(mp3|wav|aac|m4a|ogg|oga|flac|webm|opus)$/);
  const extFromName = extMatch ? `.${extMatch[1]}` : '';
  const extFromMime = EXT_BY_MIME[cleanMime] || '';

  const ext = extFromName || extFromMime;
  if (!ext || !MIME_BY_EXT[ext]) return null;
  if (cleanMime && cleanMime !== 'application/octet-stream' && !cleanMime.startsWith('audio/') && cleanMime !== 'application/ogg') {
    return null;
  }
  return { ext, mimeType: MIME_BY_EXT[ext] };
}

function isPlausibleAudioBuffer(buf: Buffer, ext: string): boolean {
  if (buf.length < 16 || buf.length > MAX_AUDIO_BYTES) return false;

  // Reject obvious text / markup / executable / archive payloads masquerading as audio
  const headAscii = buf.subarray(0, Math.min(128, buf.length)).toString('utf8').trimStart().toLowerCase();
  if (
    headAscii.startsWith('<!doctype') ||
    headAscii.startsWith('<html') ||
    headAscii.startsWith('<svg') ||
    headAscii.startsWith('<script') ||
    headAscii.startsWith('<?xml') ||
    headAscii.startsWith('%pdf-') ||
    headAscii.startsWith('{') ||
    headAscii.startsWith('[')
  ) {
    return false;
  }
  if (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) return false; // ZIP
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return false; // ELF
  if (buf[0] === 0x4d && buf[1] === 0x5a) return false; // PE/EXE

  const hasId3 = buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33; // "ID3"
  const hasRiffWave =
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE';
  const hasOgg = buf.subarray(0, 4).toString('ascii') === 'OggS';
  const hasFlac = buf.subarray(0, 4).toString('ascii') === 'fLaC';
  const hasEbml = buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3;
  const hasFtyp = buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
  const hasAdif = buf.subarray(0, 4).toString('ascii') === 'ADIF';

  if (ext === '.wav') return hasRiffWave;
  if (ext === '.flac') return hasFlac;
  if (ext === '.webm') return hasEbml;
  if (ext === '.ogg' || ext === '.oga') return hasOgg;
  if (ext === '.opus') return hasOgg || hasEbml;
  if (ext === '.m4a') return hasFtyp;
  if (ext === '.aac') {
    if (hasFtyp || hasAdif || hasId3) return true;
    return buf[0] === 0xff && (buf[1] & 0xf6) === 0xf0;
  }
  if (ext === '.mp3') {
    if (hasId3) return true;
    const scanLimit = Math.min(buf.length - 1, 4096);
    for (let i = 0; i < scanLimit; i++) {
      if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
        return true;
      }
    }
    return false;
  }

  return false;
}

async function startServer(): Promise<void> {
  ensureUploadDir();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Public audio streaming route for guest RSVP pages (supports HTTP Range requests for iOS/Android)
  app.get('/api/rsvp-audio/files/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(mp3|wav|aac|m4a|ogg|oga|flac|webm|opus)$/.test(filename)) {
      res.status(400).json({ error: 'Nom de fichier audio invalide.' });
      return;
    }
    let resolved: string;
    try {
      resolved = safeResolveUploadPath(filename);
    } catch {
      res.status(400).json({ error: 'Chemin de fichier invalide.' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Fichier audio introuvable.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    const mimeType = MIME_BY_EXT[ext] || 'application/octet-stream';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', mimeType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Admin: list uploaded RSVP audio tracks
  app.get('/api/rsvp-audio/tracks', requireAdmin, (_req: AdminRequest, res: Response) => {
    const tracks = readTracksIndex().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
    res.json({ tracks });
  });

  // Admin: upload a validated audio file (max 25 MB)
  app.post(
    '/api/rsvp-audio/upload',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_AUDIO_BYTES }),
    (req: AdminRequest, res: Response) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.length === 0) {
        res.status(400).json({ error: 'Aucun fichier audio reçu.' });
        return;
      }

      let rawFilename = '';
      let rawTitle = '';
      try {
        rawFilename = decodeURIComponent(String(req.header('x-audio-filename') || 'track.mp3'));
        rawTitle = decodeURIComponent(String(req.header('x-audio-title') || ''));
      } catch {
        rawFilename = String(req.header('x-audio-filename') || 'track.mp3');
      }

      const contentType = String(req.header('content-type') || '');
      const fmt = resolveAudioFormat(rawFilename, contentType);
      if (!fmt) {
        res.status(415).json({ error: 'Format audio non pris en charge (MP3, WAV, AAC, M4A, OGG, FLAC, WebM).' });
        return;
      }

      if (!isPlausibleAudioBuffer(bodyBuf, fmt.ext)) {
        res.status(415).json({ error: 'Le fichier envoyé ne correspond pas à un fichier audio valide.' });
        return;
      }

      const id = `trk_${crypto.randomBytes(6).toString('hex')}`;
      const filename = `${id}${fmt.ext}`;
      const targetPath = safeResolveUploadPath(filename);

      fs.writeFileSync(targetPath, bodyBuf);

      const cleanOriginal = path.basename(rawFilename).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 160) || filename;
      const track: AudioTrackMeta = {
        id,
        filename,
        title: sanitizeTrackTitle(rawTitle, cleanOriginal),
        originalName: cleanOriginal,
        mimeType: fmt.mimeType,
        sizeBytes: bodyBuf.length,
        url: `/api/rsvp-audio/files/${filename}`,
        uploadedAt: new Date().toISOString(),
        uploadedBy: req.adminUser?.email || PRIMARY_ADMIN_EMAIL,
      };

      const tracks = readTracksIndex();
      tracks.unshift(track);
      writeTracksIndex(tracks);

      res.status(201).json({ track });
    },
  );

  // Admin: delete an uploaded RSVP audio track
  app.delete('/api/rsvp-audio/tracks/:id', requireAdmin, (req: AdminRequest, res: Response) => {
    const id = String(req.params.id || '');
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
      res.status(400).json({ error: 'Identifiant de piste invalide.' });
      return;
    }

    const tracks = readTracksIndex();
    const target = tracks.find((t) => t.id === id);
    if (!target) {
      res.status(404).json({ error: 'Piste audio introuvable.' });
      return;
    }

    try {
      const targetPath = safeResolveUploadPath(target.filename);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // ignore missing file cleanup
    }

    const remaining = tracks.filter((t) => t.id !== id);
    writeTracksIndex(remaining);
    res.json({ deletedId: id, deletedUrl: target.url });
  });

  // Local photo serving route (stored in uploads/photos)
  app.get('/api/photos/files/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/.test(filename)) {
      res.status(400).json({ error: 'Nom de fichier photo invalide.' });
      return;
    }
    let resolved: string;
    try {
      resolved = safeResolvePhotoPath(filename);
    } catch {
      res.status(400).json({ error: 'Chemin de photo invalide.' });
      return;
    }
    if (!fs.existsSync(resolved)) {
      res.status(404).json({ error: 'Photo introuvable.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', PHOTO_MIME_BY_EXT[ext] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(resolved);
  });

  // Admin: upload a validated photo locally to uploads/photos/
  app.post(
    '/api/photos/upload',
    requireAdmin,
    express.raw({ type: '*/*', limit: MAX_PHOTO_BYTES }),
    (req: AdminRequest, res: Response) => {
      const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (bodyBuf.length === 0) {
        res.status(400).json({ error: 'Aucune image reçue.' });
        return;
      }
      const fmt = detectImageFormatFromBuffer(bodyBuf);
      if (!fmt) {
        res.status(415).json({ error: 'Format image non pris en charge (JPEG, PNG, WebP, GIF).' });
        return;
      }
      ensureUploadDir();
      const rawSlot = String(req.header('x-photo-slot') || '').trim().toLowerCase();
      const slot = rawSlot === 'top' || rawSlot === 'bottom' ? rawSlot : null;
      const id = `photo_${crypto.randomBytes(6).toString('hex')}`;
      const filename = `${id}${fmt.ext}`;
      const targetPath = safeResolvePhotoPath(filename);
      fs.writeFileSync(targetPath, bodyBuf);

      if (slot) {
        const slots = readJsonFileSafe<Record<string, string>>(PHOTO_SLOTS_INDEX_PATH) || {};
        const previousFilename = slots[slot];
        if (previousFilename && previousFilename !== filename) {
          try {
            const oldPath = safeResolvePhotoPath(previousFilename);
            if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
          } catch {
            // ignore old file cleanup errors
          }
        }
        slots[slot] = filename;
        writeJsonFileAtomic(PHOTO_SLOTS_INDEX_PATH, slots);
      }

      res.status(201).json({
        id,
        filename,
        slot,
        mimeType: fmt.mimeType,
        sizeBytes: bodyBuf.length,
        url: `/api/photos/files/${filename}`,
      });
    },
  );

  // Admin: remove a slotted local photo from uploads/photos/
  app.delete('/api/photos/slot/:slot', requireAdmin, (req: AdminRequest, res: Response) => {
    const slot = String(req.params.slot || '').trim().toLowerCase();
    if (slot !== 'top' && slot !== 'bottom') {
      res.status(400).json({ error: 'Emplacement photo invalide.' });
      return;
    }
    const slots = readJsonFileSafe<Record<string, string>>(PHOTO_SLOTS_INDEX_PATH) || {};
    const existingFilename = slots[slot];
    if (existingFilename) {
      try {
        const targetPath = safeResolvePhotoPath(existingFilename);
        if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
      } catch {
        // ignore missing file
      }
      delete slots[slot];
      writeJsonFileAtomic(PHOTO_SLOTS_INDEX_PATH, slots);
    }
    res.json({ deletedSlot: slot });
  });

  // Admin: delete a locally stored photo
  app.delete('/api/photos/files/:filename', requireAdmin, (req: AdminRequest, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif)$/.test(filename)) {
      res.status(400).json({ error: 'Nom de fichier photo invalide.' });
      return;
    }
    try {
      const targetPath = safeResolvePhotoPath(filename);
      if (fs.existsSync(targetPath)) {
        fs.unlinkSync(targetPath);
      }
    } catch {
      // ignore missing file
    }
    res.json({ deleted: filename });
  });

  // Public: read sanitized non-PII event settings & photos shared locally by the application
  app.get('/api/public-settings', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const event = readJsonFileSafe<Record<string, unknown>>(LOCAL_PUBLIC_EVENT_PATH);
    res.json({ event });
  });

  // Admin: read locally stored full application settings
  app.get('/api/local-settings', requireAdmin, (_req: AdminRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const settings = readJsonFileSafe<Record<string, unknown>>(LOCAL_SETTINGS_PATH);
    res.json({ settings });
  });

  // Admin: save & share application settings locally (updates both admin store and sanitized public snapshot)
  app.put(
    '/api/local-settings',
    requireAdmin,
    express.json({ limit: '2mb' }),
    (req: AdminRequest, res: Response) => {
      if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
        res.status(400).json({ error: 'Corps de paramètres invalide.' });
        return;
      }
      const sanitized = sanitizeWeddingSettingsPayload(req.body as Record<string, unknown>);
      const publicEvent = derivePublicEventFromSettings(sanitized);
      writeJsonFileAtomic(LOCAL_SETTINGS_PATH, sanitized);
      writeJsonFileAtomic(LOCAL_PUBLIC_EVENT_PATH, publicEvent);
      res.json({ ok: true, settings: sanitized, event: publicEvent });
    },
  );

  // Error handler for oversized bodies or malformed requests
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    const status = (err as { status?: number; type?: string })?.status;
    const type = (err as { type?: string })?.type;
    if (status === 413 || type === 'entity.too.large') {
      res.status(413).json({ error: 'Fichier audio trop volumineux (maximum 25 Mo).' });
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    let viteInstance: Awaited<ReturnType<typeof import('vite')['createServer']>> | null = null;
    const viteReady = (async () => {
      const { createServer: createViteServer } = await import('vite');
      const disableHmr = process.env.DISABLE_HMR === 'true';
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ...(disableHmr ? { hmr: false, ws: false } : {}),
        },
        appType: 'spa',
      });
      viteInstance = vite;
      return vite;
    })();

    viteReady.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
      process.exit(1);
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
      if (viteInstance) {
        viteInstance.middlewares(req, res, next);
        return;
      }
      viteReady
        .then((vite) => vite.middlewares(req, res, next))
        .catch(next);
    });
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`ACM Wedding Manager server running on http://0.0.0.0:${PORT}`);
  });
  httpServer.on('error', (err) => {
    console.error('Server failed to listen:', err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
