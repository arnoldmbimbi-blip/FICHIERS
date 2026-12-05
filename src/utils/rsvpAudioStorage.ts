import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { RsvpAudioTrack, WORKSPACE_ID } from '../types';

export const MAX_CLOUD_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MiB -> <= 44 chunks of 360 KB
const CHUNK_RAW_BYTES = 360_000; // divisible by 3 -> 480,000 Base64 chars (< 500 KB Firestore cap)

const resolvedBlobCache = new Map<string, string>();
const inFlightLoads = new Map<string, Promise<string>>();

function randomHex(byteLen = 6): string {
  const arr = new Uint8Array(byteLen);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < arr.length; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  const SLICE = 0x4000; // 16 KB chunks to stay well under JS stack limits
  let binary = '';
  for (let i = 0; i < bytes.length; i += SLICE) {
    const sub = bytes.subarray(i, Math.min(bytes.length, i + SLICE));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const len = bin.length;
  const buf = new ArrayBuffer(len);
  const out = new Uint8Array(buf);
  for (let i = 0; i < len; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function isCloudAudioUrl(url?: string): boolean {
  return Boolean(url && url.startsWith('fs-audio://'));
}

export function extractCloudTrackId(url?: string): string {
  if (!url || !url.startsWith('fs-audio://')) return '';
  const id = url.slice('fs-audio://'.length).trim();
  return /^[a-zA-Z0-9_-]{1,128}$/.test(id) ? id : '';
}

export function isPlausibleAudioBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16 || bytes.length > MAX_CLOUD_AUDIO_BYTES) return false;
  // Reject HTML / SVG / XML / JSON / PDF / ZIP / ELF / PE binaries masquerading as audio
  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(128, bytes.length)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<svg') ||
    headText.startsWith('<script') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('%pdf-') ||
    headText.startsWith('{') ||
    headText.startsWith('[')
  ) {
    return false;
  }
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return false; // ZIP
  if (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return false; // ELF
  if (bytes[0] === 0x4d && bytes[1] === 0x5a) return false; // PE/EXE
  return true;
}

export async function uploadRsvpAudioToFirestore(params: {
  file: File;
  title: string;
  mimeType: string;
  allowedUids: string[];
  uploadedBy: string;
  onProgress?: (pct: number) => void;
}): Promise<RsvpAudioTrack> {
  const { file, title, mimeType, allowedUids, uploadedBy, onProgress } = params;
  if (file.size < 16 || file.size > MAX_CLOUD_AUDIO_BYTES) {
    throw new Error('Taille audio invalide (max 15 Mo).');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!isPlausibleAudioBytes(bytes)) {
    throw new Error('Le fichier ne contient pas de données audio valides.');
  }

  const totalChunks = Math.max(1, Math.ceil(bytes.length / CHUNK_RAW_BYTES));
  if (totalChunks > 50) {
    throw new Error('Fichier audio trop volumineux (max 15 Mo).');
  }

  const trackId = `trk_${randomHex(6)}`;
  const safeUids = allowedUids.length > 0 ? allowedUids.slice(0, 10) : ['primary'];
  const cleanTitle = title.trim().slice(0, 160) || 'Ambiance RSVP';
  const cleanOrig = file.name.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 200) || `${trackId}.mp3`;
  const cleanMime = (mimeType || 'audio/mpeg').slice(0, 80);
  const trackUrl = `fs-audio://${trackId}`;
  const rawUploader = (uploadedBy || '').trim();
  const cleanUploadedBy = (rawUploader.length >= 3 ? rawUploader : 'admin').slice(0, 200);

  const trackDoc = {
    id: trackId,
    workspaceId: WORKSPACE_ID,
    allowedUids: safeUids,
    title: cleanTitle,
    originalName: cleanOrig,
    mimeType: cleanMime,
    sizeBytes: bytes.length,
    chunkCount: totalChunks,
    url: trackUrl,
    uploadedBy: cleanUploadedBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const trackRef = doc(db, 'rsvpAudioTracks', trackId);
  const chunksCol = collection(db, 'rsvpAudioTracks', trackId, 'chunks');

  // Batch 1 includes the parent track doc + chunk c_0 (~480 KB) so existsAfter() passes cleanly even on slow 4G
  const firstBatch = writeBatch(db);
  firstBatch.set(trackRef, trackDoc);
  const firstEndChunk = Math.min(bytes.length, CHUNK_RAW_BYTES);
  firstBatch.set(doc(chunksCol, 'c_0'), {
    id: 'c_0',
    workspaceId: WORKSPACE_ID,
    allowedUids: safeUids,
    trackId,
    index: 0,
    data: bytesToBase64(bytes.subarray(0, firstEndChunk)),
    updatedAt: serverTimestamp(),
  });
  await firstBatch.commit();
  let committedChunks = 1;
  onProgress?.(Math.round((committedChunks / totalChunks) * 100));

  // Commit remaining chunks in lightweight batches of 2 (~960 KB per batch) for reliable mobile 4G uploads
  const BATCH_SIZE = 2;
  try {
    for (let offset = 1; offset < totalChunks; offset += BATCH_SIZE) {
      const batch = writeBatch(db);
      const sliceEnd = Math.min(totalChunks, offset + BATCH_SIZE);
      for (let i = offset; i < sliceEnd; i++) {
        const start = i * CHUNK_RAW_BYTES;
        const end = Math.min(bytes.length, start + CHUNK_RAW_BYTES);
        const chunkId = `c_${i}`;
        batch.set(doc(chunksCol, chunkId), {
          id: chunkId,
          workspaceId: WORKSPACE_ID,
          allowedUids: safeUids,
          trackId,
          index: i,
          data: bytesToBase64(bytes.subarray(start, end)),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      committedChunks = sliceEnd;
      onProgress?.(Math.round((sliceEnd / totalChunks) * 100));
    }
  } catch (err) {
    // Clean up partially uploaded track & chunks so broken entries are never left in the library
    await deleteRsvpAudioFromFirestore(trackId, committedChunks).catch(() => undefined);
    throw err;
  }

  return {
    id: trackId,
    workspaceId: WORKSPACE_ID,
    allowedUids: safeUids,
    title: cleanTitle,
    originalName: cleanOrig,
    mimeType: cleanMime,
    sizeBytes: bytes.length,
    chunkCount: totalChunks,
    url: trackUrl,
    uploadedBy,
    uploadedAt: new Date().toISOString(),
  };
}

export async function deleteRsvpAudioFromFirestore(trackId: string, chunkCountHint?: number): Promise<void> {
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(trackId)) return;

  let count = typeof chunkCountHint === 'number' && chunkCountHint > 0 ? chunkCountHint : 0;
  if (!count) {
    try {
      const snap = await getDoc(doc(db, 'rsvpAudioTracks', trackId));
      if (snap.exists()) {
        const d = snap.data() as Partial<RsvpAudioTrack>;
        count = typeof d.chunkCount === 'number' ? d.chunkCount : 0;
      }
    } catch {
      count = 0;
    }
  }

  const chunksCol = collection(db, 'rsvpAudioTracks', trackId, 'chunks');
  for (let offset = 0; offset < count; offset += 15) {
    const batch = writeBatch(db);
    const end = Math.min(count, offset + 15);
    for (let i = offset; i < end; i++) {
      batch.delete(doc(chunksCol, `c_${i}`));
    }
    await batch.commit();
  }

  const finalBatch = writeBatch(db);
  finalBatch.delete(doc(db, 'rsvpAudioTracks', trackId));
  await finalBatch.commit();

  const key = `fs-audio://${trackId}`;
  const cached = resolvedBlobCache.get(key);
  if (cached) {
    URL.revokeObjectURL(cached);
    resolvedBlobCache.delete(key);
  }
}

async function fetchChunkWithRetry(chunksCol: ReturnType<typeof collection>, idx: number) {
  const chunkRef = doc(chunksCol, `c_${idx}`);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await getDocFromServer(chunkRef);
    } catch (err) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      try {
        return await getDoc(chunkRef);
      } catch {
        throw err;
      }
    }
  }
  return getDoc(chunkRef);
}

async function fetchTrackBlobUrl(trackId: string): Promise<string> {
  const trackRef = doc(db, 'rsvpAudioTracks', trackId);
  let trackSnap;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      trackSnap = await getDocFromServer(trackRef);
      break;
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 350));
      } else {
        trackSnap = await getDoc(trackRef);
      }
    }
  }
  if (!trackSnap || !trackSnap.exists()) {
    throw new Error('Piste audio introuvable dans le cloud.');
  }

  const meta = trackSnap.data() as Partial<RsvpAudioTrack>;
  const chunkCount = Number(meta.chunkCount || 0);
  if (!Number.isFinite(chunkCount) || chunkCount < 1 || chunkCount > 50) {
    throw new Error('Métadonnées audio invalides.');
  }

  const mimeType = meta.mimeType || 'audio/mpeg';
  const chunksCol = collection(db, 'rsvpAudioTracks', trackId, 'chunks');
  const orderedBytes: Uint8Array<ArrayBuffer>[] = new Array(chunkCount);

  const CONCURRENCY = 3;
  for (let offset = 0; offset < chunkCount; offset += CONCURRENCY) {
    const indices: number[] = [];
    for (let i = offset; i < Math.min(chunkCount, offset + CONCURRENCY); i++) {
      indices.push(i);
    }
    await Promise.all(
      indices.map(async (idx) => {
        const snap = await fetchChunkWithRetry(chunksCol, idx);
        if (!snap.exists()) {
          throw new Error(`Segment audio c_${idx} manquant.`);
        }
        const chunkData = snap.data() as { data?: string };
        if (!chunkData.data) {
          throw new Error(`Segment audio c_${idx} vide.`);
        }
        orderedBytes[idx] = base64ToBytes(chunkData.data);
      }),
    );
  }

  const blob = new Blob(orderedBytes, { type: mimeType });
  return URL.createObjectURL(blob);
}

export async function resolveAudioSrcToPlayableUrl(src?: string): Promise<string> {
  const clean = String(src || '').trim();
  if (!clean) return '';

  if (clean.startsWith('blob:') || /^https?:\/\//i.test(clean) || clean.startsWith('/api/rsvp-audio/files/')) {
    return clean;
  }

  const trackId = extractCloudTrackId(clean);
  if (!trackId) return '';

  const cached = resolvedBlobCache.get(clean);
  if (cached) return cached;

  const existingPromise = inFlightLoads.get(clean);
  if (existingPromise) return existingPromise;

  const promise = fetchTrackBlobUrl(trackId)
    .then((blobUrl) => {
      resolvedBlobCache.set(clean, blobUrl);
      inFlightLoads.delete(clean);
      return blobUrl;
    })
    .catch((err) => {
      inFlightLoads.delete(clean);
      throw err;
    });

  inFlightLoads.set(clean, promise);
  return promise;
}

export async function migrateLegacyLocalAudioToFirestore(params: {
  legacyUrl: string;
  title: string;
  mimeType: string;
  allowedUids: string[];
  uploadedBy: string;
}): Promise<RsvpAudioTrack | null> {
  const { legacyUrl, title, mimeType, allowedUids, uploadedBy } = params;
  if (!legacyUrl.startsWith('/api/rsvp-audio/files/')) return null;

  try {
    const res = await fetch(legacyUrl);
    if (!res.ok) return null;
    const cType = (res.headers.get('content-type') || mimeType || '').split(';')[0].trim().toLowerCase();
    if (!cType.startsWith('audio/') && cType !== 'application/ogg' && cType !== 'application/octet-stream') {
      return null;
    }
    const blob = await res.blob();
    if (blob.size < 16 || blob.size > MAX_CLOUD_AUDIO_BYTES) return null;
    const ext = legacyUrl.split('.').pop() || 'mp3';
    const file = new File([blob], `${title || 'ambiance'}.${ext}`, {
      type: cType.startsWith('audio/') ? cType : mimeType || 'audio/mpeg',
    });
    return await uploadRsvpAudioToFirestore({
      file,
      title: title || 'Ambiance RSVP',
      mimeType: file.type,
      allowedUids,
      uploadedBy,
    });
  } catch {
    return null;
  }
}
