import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Loader2,
  Music,
  Pause,
  Play,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  QueryConstraint,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { PRIMARY_ADMIN_EMAIL, RsvpAudioTrack, WORKSPACE_ID } from '../types';
import {
  deleteRsvpAudioFromFirestore,
  MAX_CLOUD_AUDIO_BYTES,
  migrateLegacyLocalAudioToFirestore,
  resolveAudioSrcToPlayableUrl,
  uploadRsvpAudioToFirestore,
} from '../utils/rsvpAudioStorage';

const SUPPORTED_EXT_RE = /\.(mp3|wav|aac|m4a|ogg|oga|flac|webm|opus)$/i;

interface PendingAudioCandidate {
  file: File;
  title: string;
  mimeType: string;
  sizeBytes: number;
  objectUrl: string;
  durationSec: number | null;
  uploadedTrack?: RsvpAudioTrack;
}

function formatMusicError(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  if (!raw) return fallback;
  if (raw.startsWith('{')) {
    try {
      const parsed = JSON.parse(raw) as { error?: string; path?: string };
      if (parsed?.error) {
        return parsed.path ? `${parsed.error} (${parsed.path})` : parsed.error;
      }
    } catch {
      // fall through to plain message
    }
  }
  return raw;
}

interface RsvpMusicSettingsCardProps {
  enabled: boolean;
  activeUrl: string;
  activeTitle: string;
  defaultVolume: number;
  onToggleEnabled: (enabled: boolean) => void;
  onChangeVolume: (volume: number) => void;
  onApplyTrack: (track: { url: string; title: string; mimeType: string }) => Promise<void>;
  onDetachActive: () => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Ko';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} Ko`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} Mo`;
}

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function inferMimeFromFile(file: File): string {
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'mp3':
      return 'audio/mpeg';
    case 'wav':
      return 'audio/wav';
    case 'aac':
      return 'audio/aac';
    case 'm4a':
      return 'audio/mp4';
    case 'ogg':
    case 'oga':
      return 'audio/ogg';
    case 'flac':
      return 'audio/flac';
    case 'webm':
      return 'audio/webm';
    case 'opus':
      return 'audio/opus';
    default:
      return '';
  }
}

async function probeAudioDecode(
  file: File,
): Promise<{ objectUrl: string; durationSec: number | null; mimeType: string }> {
  const mimeType = inferMimeFromFile(file);
  const objectUrl = URL.createObjectURL(file);

  return new Promise((resolve, reject) => {
    const probe = document.createElement('audio');
    let settled = false;

    const cleanup = () => {
      probe.removeEventListener('loadedmetadata', onLoaded);
      probe.removeEventListener('canplay', onLoaded);
      probe.removeEventListener('error', onError);
      window.clearTimeout(timerId);
    };

    const onLoaded = () => {
      if (settled) return;
      settled = true;
      const durationSec = Number.isFinite(probe.duration) ? probe.duration : null;
      cleanup();
      probe.src = '';
      resolve({ objectUrl, durationSec, mimeType: mimeType || 'audio/mpeg' });
    };

    const onError = () => {
      if (settled) return;
      settled = true;
      cleanup();
      probe.src = '';
      URL.revokeObjectURL(objectUrl);
      reject(new Error(mimeType || file.name.split('.').pop() || 'unknown'));
    };

    const timerId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      probe.src = '';
      URL.revokeObjectURL(objectUrl);
      reject(new Error(mimeType || 'timeout'));
    }, 6000);

    probe.preload = 'metadata';
    probe.addEventListener('loadedmetadata', onLoaded);
    probe.addEventListener('canplay', onLoaded);
    probe.addEventListener('error', onError);
    probe.src = objectUrl;
    probe.load();
  });
}

export function RsvpMusicSettingsCard({
  enabled,
  activeUrl,
  activeTitle,
  defaultVolume,
  onToggleEnabled,
  onChangeVolume,
  onApplyTrack,
  onDetachActive,
}: RsvpMusicSettingsCardProps) {
  const { user, settings, admins, showToast, confirmAction } = useWedding();
  const { t } = useLanguage();

  const [tracks, setTracks] = useState<RsvpAudioTrack[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(true);
  const [checkingFile, setCheckingFile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [applyingAction, setApplyingAction] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [loadingPreviewSrc, setLoadingPreviewSrc] = useState('');
  const [formatError, setFormatError] = useState('');
  const [pendingCandidate, setPendingCandidate] = useState<PendingAudioCandidate | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string>('');
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const [legacyLocalWarning, setLegacyLocalWarning] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const pendingObjectUrlRef = useRef<string | null>(null);
  const migratedLegacyRef = useRef<Set<string>>(new Set());

  const getTrackTimestampMs = (trk: RsvpAudioTrack): number => {
    const raw = trk.createdAt as { toMillis?: () => number; seconds?: number } | undefined;
    if (raw && typeof raw.toMillis === 'function') return raw.toMillis();
    if (raw && typeof raw.seconds === 'number') return raw.seconds * 1000;
    const upd = trk.updatedAt as { toMillis?: () => number; seconds?: number } | undefined;
    if (upd && typeof upd.toMillis === 'function') return upd.toMillis();
    if (upd && typeof upd.seconds === 'number') return upd.seconds * 1000;
    if (trk.uploadedAt) {
      const parsed = Date.parse(trk.uploadedAt);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now();
  };

  // Real-time Firestore listener on uploaded RSVP audio tracks across admin devices
  useEffect(() => {
    if (!user) {
      setTracks([]);
      setLoadingTracks(false);
      return;
    }
    setLoadingTracks(true);
    const constraints: QueryConstraint[] = [where('workspaceId', '==', WORKSPACE_ID)];
    if (user.email !== PRIMARY_ADMIN_EMAIL) {
      constraints.push(where('allowedUids', 'array-contains', user.uid));
    }
    const q = query(collection(db, 'rsvpAudioTracks'), ...constraints);
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as RsvpAudioTrack)
          .sort((a, b) => getTrackTimestampMs(b) - getTrackTimestampMs(a));
        setTracks(list);
        setLoadingTracks(false);
      },
      (err) => {
        setLoadingTracks(false);
        handleFirestoreError(err, OperationType.LIST, 'rsvpAudioTracks');
      },
    );
    return () => unsub();
  }, [user]);

  // Automatically migrate legacy local-disk `/api/rsvp-audio/files/*` tracks into Cloud Firestore if reachable
  useEffect(() => {
    if (!activeUrl || !activeUrl.startsWith('/api/rsvp-audio/files/')) {
      setLegacyLocalWarning(false);
      return;
    }
    if (!user || migratedLegacyRef.current.has(activeUrl)) {
      setLegacyLocalWarning(true);
      return;
    }
    migratedLegacyRef.current.add(activeUrl);
    let cancelled = false;
    const migrateUids = new Set<string>([user.uid]);
    admins.forEach((a) => {
      if (typeof a.uid === 'string' && a.uid.trim()) migrateUids.add(a.uid.trim());
    });
    (settings.allowedUids || []).forEach((u) => {
      if (typeof u === 'string' && u.trim() && u !== 'primary') migrateUids.add(u.trim());
    });
    migrateLegacyLocalAudioToFirestore({
      legacyUrl: activeUrl,
      title: activeTitle || 'Ambiance RSVP',
      mimeType: settings.rsvpMusicMime || 'audio/mpeg',
      allowedUids: Array.from(migrateUids),
      uploadedBy: user.email || user.uid,
    })
      .then(async (migrated) => {
        if (cancelled) return;
        if (migrated) {
          await onApplyTrack({
            url: migrated.url,
            title: migrated.title,
            mimeType: migrated.mimeType,
          });
          setLegacyLocalWarning(false);
          showToast(t('set.rsvpMusicSavedToast'), 'success');
        } else {
          setLegacyLocalWarning(true);
        }
      })
      .catch(() => {
        if (!cancelled) setLegacyLocalWarning(true);
      });
    return () => {
      cancelled = true;
    };
  }, [activeUrl, activeTitle, settings.rsvpMusicMime, settings.allowedUids, admins, user, onApplyTrack, showToast, t]);

  useEffect(() => {
    if (previewAudioRef.current) {
      previewAudioRef.current.volume = Math.min(1, Math.max(0, defaultVolume));
    }
  }, [defaultVolume]);

  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current.src = '';
      }
      if (pendingObjectUrlRef.current) {
        URL.revokeObjectURL(pendingObjectUrlRef.current);
        pendingObjectUrlRef.current = null;
      }
    };
  }, []);

  const stopPreview = () => {
    const audio = previewAudioRef.current;
    if (audio) {
      audio.pause();
      audio.currentTime = 0;
    }
    setIsPreviewPlaying(false);
  };

  const togglePreviewSource = async (rawSrc: string) => {
    const audio = previewAudioRef.current;
    if (!audio || !rawSrc) return;
    if (previewSrc === rawSrc && isPreviewPlaying) {
      audio.pause();
      setIsPreviewPlaying(false);
      return;
    }
    try {
      setLoadingPreviewSrc(rawSrc);
      const playableUrl = await resolveAudioSrcToPlayableUrl(rawSrc);
      if (!playableUrl) {
        throw new Error('Source audio indisponible');
      }
      if (audio.src !== playableUrl) {
        audio.src = playableUrl;
      }
      setPreviewSrc(rawSrc);
      audio.volume = Math.min(1, Math.max(0, defaultVolume));
      await audio.play();
      setIsPreviewPlaying(true);
    } catch {
      setIsPreviewPlaying(false);
      showToast(t('pub.audioUnavailable'), 'error');
    } finally {
      setLoadingPreviewSrc('');
    }
  };

  const discardPending = () => {
    if (pendingCandidate && previewSrc === pendingCandidate.objectUrl) {
      stopPreview();
      setPreviewSrc('');
    }
    if (pendingObjectUrlRef.current) {
      URL.revokeObjectURL(pendingObjectUrlRef.current);
      pendingObjectUrlRef.current = null;
    }
    setPendingCandidate(null);
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFormatError('');
    if (file.size > MAX_CLOUD_AUDIO_BYTES) {
      const msg = t('set.rsvpMusicTooLarge');
      setFormatError(msg);
      showToast(msg, 'error');
      return;
    }

    const mime = inferMimeFromFile(file);
    const hasAudioExt = SUPPORTED_EXT_RE.test(file.name);
    const isAudioMime = mime.startsWith('audio/') || mime === 'application/ogg';
    if (!hasAudioExt && !isAudioMime) {
      const msg = t('set.rsvpMusicUnsupportedFormat', { mime: mime || file.name });
      setFormatError(msg);
      showToast(msg, 'error');
      return;
    }

    discardPending();
    setCheckingFile(true);
    try {
      const probed = await probeAudioDecode(file);
      pendingObjectUrlRef.current = probed.objectUrl;
      const cleanTitle = file.name.replace(/\.[^.]+$/, '').trim() || 'Ambiance RSVP';
      setPendingCandidate({
        file,
        title: cleanTitle,
        mimeType: probed.mimeType,
        sizeBytes: file.size,
        objectUrl: probed.objectUrl,
        durationSec: probed.durationSec,
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : mime || file.name;
      const msg = t('set.rsvpMusicUnsupportedFormat', { mime: reason });
      setFormatError(msg);
      showToast(msg, 'error');
    } finally {
      setCheckingFile(false);
    }
  };

  const handleUploadAndApplyPending = async () => {
    if (!pendingCandidate || uploading || applyingAction) return;
    const currentUser = auth.currentUser;
    if (!currentUser) {
      showToast(t('set.saveErrorToast'), 'error');
      return;
    }

    setUploading(true);
    setUploadPct(0);
    setFormatError('');
    let uploaded = pendingCandidate.uploadedTrack;
    try {
      const cleanTitle = pendingCandidate.title.trim().slice(0, 160) || 'Ambiance RSVP';
      if (!uploaded) {
        const uids = new Set<string>([currentUser.uid]);
        admins.forEach((a) => {
          if (typeof a.uid === 'string' && a.uid.trim()) uids.add(a.uid.trim());
        });
        (settings.allowedUids || []).forEach((u) => {
          if (typeof u === 'string' && u.trim() && u !== 'primary') uids.add(u.trim());
        });

        uploaded = await uploadRsvpAudioToFirestore({
          file: pendingCandidate.file,
          title: cleanTitle,
          mimeType: pendingCandidate.mimeType,
          allowedUids: Array.from(uids),
          uploadedBy: currentUser.email || currentUser.uid,
          onProgress: (pct) => setUploadPct(pct),
        });

        setTracks((prev) => [uploaded!, ...prev.filter((item) => item.id !== uploaded!.id)]);
        setPendingCandidate((prev) => (prev ? { ...prev, uploadedTrack: uploaded } : null));
      } else if (cleanTitle !== uploaded.title) {
        await updateDoc(doc(db, 'rsvpAudioTracks', uploaded.id), {
          title: cleanTitle,
          updatedAt: serverTimestamp(),
        }).catch(() => undefined);
      }

      await onApplyTrack({
        url: uploaded.url,
        title: cleanTitle,
        mimeType: uploaded.mimeType,
      });
      setLegacyLocalWarning(false);
      discardPending();
      showToast(t('set.rsvpMusicSavedToast'), 'success');
    } catch (err) {
      const msg = formatMusicError(err, 'Upload error');
      const fullMsg = t('set.rsvpMusicUploadErr', { msg });
      setFormatError(fullMsg);
      showToast(fullMsg, 'error');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  const handleSelectExistingTrack = async (track: RsvpAudioTrack) => {
    if (applyingAction || uploading) return;
    setApplyingAction(true);
    setFormatError('');
    try {
      await onApplyTrack({
        url: track.url,
        title: track.title,
        mimeType: track.mimeType,
      });
      setLegacyLocalWarning(false);
      showToast(t('set.rsvpMusicSavedToast'), 'success');
    } catch (err) {
      const msg = formatMusicError(err, t('set.saveErrorToast'));
      setFormatError(t('set.rsvpMusicUploadErr', { msg }));
      showToast(t('set.saveErrorToast'), 'error');
    } finally {
      setApplyingAction(false);
    }
  };

  const handleDeleteTrack = async (track: RsvpAudioTrack) => {
    if (applyingAction || uploading) return;
    const ok = await confirmAction({
      title: t('set.rsvpMusicDeleteConfirmTitle'),
      message: t('set.rsvpMusicDeleteConfirmMsg', { title: track.title }),
      confirmLabel: t('common.delete'),
      danger: true,
    });
    if (!ok) return;

    setApplyingAction(true);
    setFormatError('');
    try {
      if (previewSrc === track.url) {
        stopPreview();
        setPreviewSrc('');
      }
      await deleteRsvpAudioFromFirestore(track.id, track.chunkCount);
      setTracks((prev) => prev.filter((item) => item.id !== track.id));
      if (activeUrl === track.url) {
        await onDetachActive();
      }
      showToast(t('set.rsvpMusicDeletedToast'), 'info');
    } catch (err) {
      const msg = formatMusicError(err, t('set.saveErrorToast'));
      setFormatError(msg);
      showToast(msg, 'error');
    } finally {
      setApplyingAction(false);
    }
  };

  const volumePercent = Math.round(Math.min(1, Math.max(0, defaultVolume)) * 100);

  return (
    <section className="lg:col-span-12 acm-card p-5 sm:p-6 space-y-5">
      <audio
        ref={previewAudioRef}
        onEnded={() => setIsPreviewPlaying(false)}
        onPause={() => setIsPreviewPlaying(false)}
        onError={() => setIsPreviewPlaying(false)}
        className="hidden"
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.aac,.m4a,.ogg,.oga,.flac,.webm,.opus"
        onChange={handleFilePick}
        className="sr-only"
      />

      {/* Section Header + Enable Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pb-4">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl acm-gold-gradient text-[#171515] shadow-sm">
            <Music className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('set.rsvpMusicTitle')}
            </h2>
            <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80 mt-0.5">
              {t('set.rsvpMusicSubtitle')}
            </p>
          </div>
        </div>

        <label className="flex items-center gap-2.5 cursor-pointer rounded-xl border border-[#D9B8A7]/70 dark:border-[#6D5145]/60 bg-[#FAF5EF]/80 dark:bg-[#1E1816]/80 px-3.5 py-2 self-start sm:self-auto">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => onToggleEnabled(e.target.checked)}
            className="h-4 w-4 accent-[#B88952] shrink-0"
          />
          <span className="text-xs sm:text-sm font-semibold text-[#171515] dark:text-[#F4EDE5]">
            {t('set.rsvpMusicEnabled')}
          </span>
        </label>
      </div>

      {/* Active Track + Default Volume + Upload Controls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Active Track Summary */}
        <div className="lg:col-span-7 rounded-2xl border border-[#B88952]/35 bg-gradient-to-br from-[#FAF3E8] to-[#F3E5D3]/65 dark:from-[#29211F] dark:to-[#1B1615] p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                {t('set.rsvpMusicActiveLabel')}
              </div>
              <div className="mt-1 flex items-center gap-2 min-w-0">
                <span className="text-sm sm:text-base font-bold text-[#171515] dark:text-[#F4EDE5] truncate">
                  {activeUrl ? activeTitle || t('pub.audioTitleDefault') : t('set.rsvpMusicNoneActive')}
                </span>
                {activeUrl && enabled && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold uppercase text-emerald-800 dark:text-emerald-300 shrink-0">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    {t('set.rsvpMusicActiveBadge')}
                  </span>
                )}
              </div>
            </div>

            {activeUrl && (
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={loadingPreviewSrc === activeUrl}
                  onClick={() => togglePreviewSource(activeUrl)}
                  className="btn-secondary !min-h-[36px] !px-3 !text-xs"
                >
                  {loadingPreviewSrc === activeUrl ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#B88952]" aria-hidden="true" />
                      {t('set.rsvpMusicPreviewPlay')}
                    </>
                  ) : previewSrc === activeUrl && isPreviewPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                      {t('set.rsvpMusicPreviewPause')}
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                      {t('set.rsvpMusicPreviewPlay')}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  disabled={applyingAction || uploading}
                  onClick={async () => {
                    setApplyingAction(true);
                    setFormatError('');
                    try {
                      if (previewSrc === activeUrl) {
                        stopPreview();
                        setPreviewSrc('');
                      }
                      await onDetachActive();
                      showToast(t('set.rsvpMusicRemovedToast'), 'info');
                    } catch (err) {
                      const msg = formatMusicError(err, t('set.saveErrorToast'));
                      setFormatError(msg);
                      showToast(t('set.saveErrorToast'), 'error');
                    } finally {
                      setApplyingAction(false);
                    }
                  }}
                  title={t('set.rsvpMusicDetachBtn')}
                  className="btn-danger-outline !min-h-[36px] !px-2.5 !text-xs disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={checkingFile || uploading}
              onClick={() => fileInputRef.current?.click()}
              className="btn-primary !min-h-[40px] !px-4 !text-xs"
            >
              {checkingFile ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : activeUrl ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Upload className="h-4 w-4" aria-hidden="true" />
              )}
              {checkingFile
                ? t('set.rsvpMusicChecking')
                : activeUrl
                  ? t('set.rsvpMusicReplaceBtn')
                  : t('set.rsvpMusicUploadBtn')}
            </button>
          </div>

          <p className="text-[11px] leading-relaxed text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('set.rsvpMusicFormatsHint')}
          </p>
        </div>

        {/* Default Volume Control */}
        <div className="lg:col-span-5 rounded-2xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/50 bg-[#FAF5EF]/60 dark:bg-[#1E1816]/70 p-4 flex flex-col justify-center gap-3">
          <div className="flex items-center justify-between">
            <label
              htmlFor="rsvp-default-volume"
              className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7]"
            >
              <Volume2 className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
              {t('set.rsvpMusicVolume')}
            </label>
            <span className="font-mono-code text-sm font-bold text-[#171515] dark:text-[#F4EDE5]">
              {volumePercent}%
            </span>
          </div>
          <input
            id="rsvp-default-volume"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={Math.min(1, Math.max(0, defaultVolume))}
            onChange={(e) => onChangeVolume(Number(e.target.value))}
            className="w-full accent-[#B88952] cursor-pointer"
          />
          <div className="flex justify-between text-[11px] text-[#6D5145]/75 dark:text-[#D9B8A7]/60 font-mono-code">
            <span>0%</span>
            <span>50%</span>
            <span>100%</span>
          </div>
        </div>
      </div>

      {/* Legacy local-disk warning if an older session saved `/api/rsvp-audio/files/*` */}
      {legacyLocalWarning && activeUrl && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 flex items-start gap-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{t('set.rsvpMusicNeedsReupload')}</span>
        </div>
      )}

      {/* Explicit Format / Decode Error Alert */}
      {formatError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/40 p-3.5 flex items-start gap-2.5 text-xs font-semibold text-red-700 dark:text-red-300 break-words"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0 break-words">{formatError}</span>
        </div>
      )}

      {/* Pending File Preview Before Validation */}
      {pendingCandidate && (
        <div className="rounded-2xl border-2 border-[#B88952]/70 bg-gradient-to-r from-[#FFF9F1] to-[#F7ECDC] dark:from-[#2C231D] dark:to-[#221A17] p-4 space-y-3 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#B88952]">
                {t('set.rsvpMusicPreviewHeader')}
              </div>
              <div className="text-xs text-emerald-700 dark:text-emerald-300 font-semibold mt-0.5">
                {t('set.rsvpMusicReadyPreview')}
              </div>
            </div>
            <div className="text-[11px] font-mono-code text-[#6D5145] dark:text-[#D9B8A7]">
              {pendingCandidate.mimeType} · {formatBytes(pendingCandidate.sizeBytes)}
              {pendingCandidate.durationSec ? ` · ${formatDuration(pendingCandidate.durationSec)}` : ''}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
            <input
              type="text"
              maxLength={140}
              value={pendingCandidate.title}
              onChange={(e) =>
                setPendingCandidate((prev) => (prev ? { ...prev, title: e.target.value } : null))
              }
              className="acm-input flex-1 !min-h-[40px] text-sm font-semibold"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => togglePreviewSource(pendingCandidate.objectUrl)}
                className="btn-secondary !min-h-[40px] !px-3.5 !text-xs"
              >
                {previewSrc === pendingCandidate.objectUrl && isPreviewPlaying ? (
                  <>
                    <Pause className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                    {t('set.rsvpMusicPreviewPause')}
                  </>
                ) : (
                  <>
                    <Play className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                    {t('set.rsvpMusicPreviewPlay')}
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={handleUploadAndApplyPending}
                className="btn-emerald !min-h-[40px] !px-4 !text-xs"
              >
                {uploading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {uploading
                  ? `${t('set.rsvpMusicUploading')} ${uploadPct > 0 ? `${uploadPct}%` : ''}`
                  : t('set.rsvpMusicApplyPendingBtn')}
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={discardPending}
                className="btn-danger-outline !min-h-[40px] !px-3 !text-xs"
              >
                {t('set.rsvpMusicDiscardPending')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Uploaded Audio Library */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7]">
            {t('set.rsvpMusicLibraryTitle', { count: tracks.length })}
          </h3>
        </div>

        {loadingTracks ? (
          <div className="h-14 rounded-xl acm-skeleton" />
        ) : tracks.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#D9B8A7]/70 dark:border-[#6D5145]/60 p-4 text-center text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
            {t('set.rsvpMusicLibraryEmpty')}
          </div>
        ) : (
          <div className="divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35 border border-[#D9B8A7]/55 dark:border-[#6D5145]/50 rounded-xl overflow-hidden">
            {tracks.map((track) => {
              const isActive = activeUrl === track.url;
              const isPlayingThis = previewSrc === track.url && isPreviewPlaying;
              return (
                <div
                  key={track.id}
                  className={`px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                    isActive
                      ? 'bg-[#B88952]/10 dark:bg-[#B88952]/15'
                      : 'bg-white/60 dark:bg-[#1B1615]/60 hover:bg-[#FAF5EF] dark:hover:bg-[#241D1B]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2.5">
                    <button
                      type="button"
                      disabled={loadingPreviewSrc === track.url}
                      onClick={() => togglePreviewSource(track.url)}
                      aria-label={isPlayingThis ? t('set.rsvpMusicPreviewPause') : t('set.rsvpMusicPreviewPlay')}
                      className="btn-icon !p-2 rounded-lg border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 bg-white dark:bg-[#29211F] text-[#B88952] shrink-0"
                    >
                      {loadingPreviewSrc === track.url ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : isPlayingThis ? (
                        <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#171515] dark:text-[#F4EDE5] truncate">
                          {track.title}
                        </span>
                        {isActive && (
                          <span className="rounded-md bg-[#B88952]/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#8F6534] dark:text-[#D9B8A7] shrink-0">
                            {t('set.rsvpMusicActiveBadge')}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-code text-[#6D5145] dark:text-[#D9B8A7]/70 truncate">
                        {track.mimeType} · {formatBytes(track.sizeBytes)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-1.5 shrink-0">
                    {!isActive && (
                      <button
                        type="button"
                        disabled={applyingAction || uploading}
                        onClick={() => handleSelectExistingTrack(track)}
                        className="btn-secondary !min-h-[34px] !px-3 !text-xs disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                        {t('set.rsvpMusicUseBtn')}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={applyingAction || uploading}
                      onClick={() => handleDeleteTrack(track)}
                      aria-label={`${t('set.rsvpMusicDeleteTrackBtn')} ${track.title}`}
                      className="btn-icon !p-2 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/35 disabled:opacity-50"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
