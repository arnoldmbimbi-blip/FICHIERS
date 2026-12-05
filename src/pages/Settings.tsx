import React, { useEffect, useRef, useState } from 'react';
import { Download, Globe, ImagePlus, RotateCcw, Save, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { motion } from 'motion/react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { PlaceAutocompleteInput } from '../components/VenueMap';
import { RsvpMusicSettingsCard } from '../components/RsvpMusicSettingsCard';
import {
  formatRsvpDeadline,
  getEventDayFromDate,
  PUBLIC_ENTRANCE_PATH,
  PUBLIC_HOSTING_URL,
  WeddingSettings,
} from '../types';
import { auth } from '../firebase';

function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const [header, b64] = dataUrl.split(',');
    if (!header || !b64) return null;
    const mimeMatch = header.match(/data:([^;]+);base64/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

async function savePhotoLocallyToServer(dataUrl: string, slot: 'top' | 'bottom'): Promise<string | null> {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  const blob = dataUrlToBlob(dataUrl);
  if (!blob) return null;
  try {
    const token = await currentUser.getIdToken();
    const res = await fetch('/api/photos/upload', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': blob.type || 'image/jpeg',
        'x-photo-slot': slot,
      },
      body: blob,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { url?: string };
    return typeof json.url === 'string' ? json.url : null;
  } catch {
    // Non-blocking on static hosting where local Node server routes aren't mounted
    return null;
  }
}

async function deleteLocalPhotoSlotFromServer(slot: 'top' | 'bottom'): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) return;
  try {
    const token = await currentUser.getIdToken();
    await fetch(`/api/photos/slot/${slot}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Non-blocking on static hosting
  }
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      // Fallback via FileReader
      const reader = new FileReader();
      reader.onload = () => {
        const fallbackImg = new Image();
        fallbackImg.onload = () => resolve(fallbackImg);
        fallbackImg.onerror = () => reject(new Error('Format image non pris en charge'));
        fallbackImg.src = String(reader.result);
      };
      reader.onerror = () => reject(new Error('Lecture du fichier impossible'));
      reader.readAsDataURL(file);
    };
    img.src = objectUrl;
  });
}

async function compressImageToDataUrl(file: File, maxDim = 960, maxChars = 340000): Promise<string> {
  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;
  try {
    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
      } catch {
        bitmap = null;
      }
    }
    if (!bitmap) {
      imgEl = await loadImageFromFile(file);
    }

    const srcW = bitmap ? bitmap.width : imgEl!.naturalWidth || imgEl!.width;
    const srcH = bitmap ? bitmap.height : imgEl!.naturalHeight || imgEl!.height;
    if (!srcW || !srcH) throw new Error('Dimensions image invalides');

    const source: CanvasImageSource = bitmap || imgEl!;
    const dims = [maxDim, 800, 640, 500, 380, 280, 220, 160];
    const qualities = [0.84, 0.72, 0.6, 0.48, 0.36, 0.25, 0.16, 0.12];
    for (const dim of dims) {
      const scale = Math.min(1, dim / Math.max(srcW, srcH));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(srcW * scale));
      canvas.height = Math.max(1, Math.round(srcH * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas indisponible');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
      for (const q of qualities) {
        const url = canvas.toDataURL('image/jpeg', q);
        if (url.length <= maxChars) {
          return url;
        }
      }
    }
    throw new Error('Image trop volumineuse après compression');
  } finally {
    if (bitmap && typeof bitmap.close === 'function') {
      bitmap.close();
    }
  }
}

export function Settings() {
  const {
    settings,
    guests,
    tables,
    budget,
    invoices,
    providers,
    consumption,
    admins,
    updateSettings,
    registerPendingSettingsFlush,
    addCollaboratorAdmin,
    removeCollaboratorAdmin,
    resetWorkspaceData,
    showToast,
    confirmAction,
  } = useWedding();
  const { t, lang } = useLanguage();

  const [form, setForm] = useState<WeddingSettings>(settings);
  const [collabUid, setCollabUid] = useState('');
  const [collabEmail, setCollabEmail] = useState('');
  const [collabName, setCollabName] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState<'photoUrl' | 'venuePhotoUrl' | null>(null);
  const [photoImgError, setPhotoImgError] = useState(false);
  const [venuePhotoImgError, setVenuePhotoImgError] = useState(false);

  const autoSaveTimerRef = useRef<number | null>(null);
  const formElRef = useRef<HTMLFormElement | null>(null);
  const formRef = useRef<WeddingSettings>(settings);
  const pendingRef = useRef<Partial<WeddingSettings> | null>(null);
  const dirtyFieldsRef = useRef<Set<keyof WeddingSettings>>(new Set());
  const fieldEditSeqRef = useRef<Partial<Record<keyof WeddingSettings, number>>>({});
  const editSeqCounterRef = useRef(0);
  const inFlightCountRef = useRef(0);

  useEffect(() => {
    setPhotoImgError(false);
  }, [form.photoUrl]);

  useEffect(() => {
    setVenuePhotoImgError(false);
  }, [form.venuePhotoUrl]);

  useEffect(() => {
    // Preserve any locally dirty fields and never overwrite an active save or focused text input
    if (inFlightCountRef.current > 0) return;

    const next: WeddingSettings = { ...settings };
    let hasCleanDifference = false;
    (Object.keys(next) as Array<keyof WeddingSettings>).forEach((key) => {
      if (dirtyFieldsRef.current.has(key)) {
        (next as unknown as Record<string, unknown>)[key] = formRef.current[key];
      } else if (formRef.current[key] !== next[key]) {
        hasCleanDifference = true;
      }
    });

    if (pendingRef.current) {
      Object.assign(next, pendingRef.current);
    }

    const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
    const isTextInputFocused = Boolean(
      activeEl &&
        formElRef.current?.contains(activeEl) &&
        (activeEl.tagName === 'TEXTAREA' ||
          (activeEl.tagName === 'INPUT' &&
            !['file', 'checkbox', 'radio', 'range', 'button', 'submit', 'reset'].includes(
              ((activeEl as HTMLInputElement).type || '').toLowerCase(),
            ))),
    );
    if (!hasCleanDifference || isTextInputFocused) {
      return;
    }

    formRef.current = next;
    setForm(next);
  }, [settings]);

  const commitSave = async (payload: Partial<WeddingSettings>, keysToSave: Array<keyof WeddingSettings>) => {
    const seqSnapshot: Partial<Record<keyof WeddingSettings, number>> = {};
    keysToSave.forEach((k) => {
      seqSnapshot[k] = fieldEditSeqRef.current[k] ?? 0;
    });
    inFlightCountRef.current += 1;
    try {
      await updateSettings(payload);
      keysToSave.forEach((k) => {
        if ((fieldEditSeqRef.current[k] ?? 0) === seqSnapshot[k]) {
          dirtyFieldsRef.current.delete(k);
        }
      });
    } finally {
      inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
    }
  };

  useEffect(() => {
    registerPendingSettingsFlush(() => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (pendingRef.current === null) {
        return null;
      }
      const merged: WeddingSettings = { ...formRef.current, ...pendingRef.current };
      pendingRef.current = null;
      dirtyFieldsRef.current.clear();
      return merged;
    });

    return () => {
      registerPendingSettingsFlush(null);
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
      if (pendingRef.current) {
        const toFlush = pendingRef.current;
        pendingRef.current = null;
        dirtyFieldsRef.current.clear();
        updateSettings(toFlush).catch(() => undefined);
      }
    };
  }, [registerPendingSettingsFlush, updateSettings]);

  // Auto-save debounced whenever form edits happen
  const patchFields = (partial: Partial<WeddingSettings>) => {
    editSeqCounterRef.current += 1;
    const seq = editSeqCounterRef.current;
    (Object.keys(partial) as Array<keyof WeddingSettings>).forEach((k) => {
      dirtyFieldsRef.current.add(k);
      fieldEditSeqRef.current[k] = seq;
    });

    const next = { ...formRef.current, ...partial };
    formRef.current = next;
    pendingRef.current = { ...(pendingRef.current ?? {}), ...partial };
    setForm(next);

    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      const toSave = pendingRef.current ?? partial;
      pendingRef.current = null;
      const keys = Object.keys(toSave) as Array<keyof WeddingSettings>;
      commitSave(toSave, keys).catch(() => {
        showToast(t('set.saveErrorToast'), 'error');
      });
    }, 750);
  };

  const applyImmediateFields = async (partial: Partial<WeddingSettings>) => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const prevForm = formRef.current;
    const prevPending = pendingRef.current;
    const prevDirty = new Set(dirtyFieldsRef.current);

    editSeqCounterRef.current += 1;
    const seq = editSeqCounterRef.current;
    const mergedPending = { ...(pendingRef.current ?? {}), ...partial };
    pendingRef.current = null;
    (Object.keys(mergedPending) as Array<keyof WeddingSettings>).forEach((k) => {
      dirtyFieldsRef.current.add(k);
      fieldEditSeqRef.current[k] = seq;
    });
    const next = { ...prevForm, ...mergedPending };
    formRef.current = next;
    setForm(next);
    try {
      await commitSave(mergedPending, Object.keys(mergedPending) as Array<keyof WeddingSettings>);
    } catch (err) {
      formRef.current = prevForm;
      pendingRef.current = prevPending;
      dirtyFieldsRef.current = prevDirty;
      setForm(prevForm);
      throw err;
    }
  };

  const handleSaveImmediate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingRef.current = null;
    const derivedDay = getEventDayFromDate(formRef.current.eventDate, lang);
    const payloadToSave =
      derivedDay && derivedDay !== formRef.current.eventDay
        ? { ...formRef.current, eventDay: derivedDay }
        : formRef.current;
    if (payloadToSave !== formRef.current) {
      formRef.current = payloadToSave;
      setForm(payloadToSave);
    }
    try {
      await commitSave(payloadToSave, Object.keys(payloadToSave) as Array<keyof WeddingSettings>);
      showToast(t('set.savedToast'), 'success');
    } catch {
      showToast(t('set.saveErrorToast'), 'error');
    }
  };

  const handlePhotoUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'photoUrl' | 'venuePhotoUrl',
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(field);
    try {
      const otherField = field === 'photoUrl' ? 'venuePhotoUrl' : 'photoUrl';
      const otherLen = (formRef.current[otherField] || '').length;
      const maxCharsBudget = Math.max(70_000, Math.min(340_000, 620_000 - otherLen));
      const dataUrl = await compressImageToDataUrl(file, 960, maxCharsBudget);
      const slot = field === 'photoUrl' ? 'top' : 'bottom';
      await savePhotoLocallyToServer(dataUrl, slot);
      await applyImmediateFields({ [field]: dataUrl });
      showToast(
        field === 'photoUrl' ? t('set.photoTopSuccess') : t('set.photoBotSuccess'),
        'success',
      );
    } catch (err) {
      console.error('Photo upload failed:', err);
      showToast(
        err instanceof Error && err.message
          ? t('set.photoError', { msg: err.message })
          : t('set.photoHeavy'),
        'error',
      );
    } finally {
      setUploadingPhoto(null);
      e.target.value = '';
    }
  };

  const handlePhotoRemove = async (field: 'photoUrl' | 'venuePhotoUrl') => {
    setUploadingPhoto(field);
    try {
      const slot = field === 'photoUrl' ? 'top' : 'bottom';
      await deleteLocalPhotoSlotFromServer(slot);
      await applyImmediateFields({ [field]: '' });
      showToast(t('set.photoRemoved'), 'info');
    } catch {
      showToast(t('set.photoRemoveErr'), 'error');
    } finally {
      setUploadingPhoto(null);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: form,
      guests,
      tables,
      budget,
      invoices,
      providers,
      consumption,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ACM-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t('set.jsonDownloaded'), 'success');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-luxury-title text-2xl sm:text-3xl font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('set.title')}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('set.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveImmediate}
          className="btn-primary"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {t('set.saveAll')}
        </button>
      </div>

      <form ref={formElRef} onSubmit={handleSaveImmediate} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* General & Couple Details */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 space-y-4">
          <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('set.identitySection')}
          </h2>
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
              {t('set.coupleNames')}
            </label>
            <input
              type="text"
              maxLength={120}
              value={form.coupleNames}
              onChange={(e) => patchFields({ coupleNames: e.target.value })}
              className="acm-input"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                {t('set.dateLabel')}
              </label>
              <input
                type="text"
                maxLength={60}
                value={form.eventDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  const derivedDay = getEventDayFromDate(nextDate, lang);
                  patchFields(
                    derivedDay ? { eventDate: nextDate, eventDay: derivedDay } : { eventDate: nextDate },
                  );
                }}
                className="acm-input"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                {t('set.dayLabel')}
              </label>
              <input
                type="text"
                maxLength={40}
                readOnly
                aria-readonly="true"
                value={getEventDayFromDate(form.eventDate, lang) || form.eventDay || ''}
                className="acm-input"
              />
            </div>
          </div>

          {/* Couple photo upload (top) */}
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-2">
              {t('set.topPhotoLabel')}
            </label>
            <div className="rounded-xl border-2 border-dashed border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-[#F4EDE5]/35 dark:bg-[#171515]/50 p-4 flex flex-col sm:flex-row items-center gap-4">
              {form.photoUrl && !photoImgError ? (
                <img
                  src={form.photoUrl}
                  alt={form.coupleNames}
                  referrerPolicy="no-referrer"
                  onError={() => setPhotoImgError(true)}
                  className="h-20 w-20 rounded-full object-cover border-2 border-[#B88952] shadow-sm shrink-0"
                />
              ) : (
                <div className="h-20 w-20 rounded-full bg-[#F4EDE5] dark:bg-[#29211F] border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 flex items-center justify-center text-[#B88952] shrink-0">
                  <ImagePlus className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <label className="btn-primary !min-h-[38px] !px-3.5 !text-xs">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingPhoto === 'photoUrl' ? t('set.uploading') : t('set.choosePhoto')}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto !== null}
                    onClick={(e) => {
                      e.currentTarget.value = '';
                    }}
                    onChange={(e) => handlePhotoUpload(e, 'photoUrl')}
                    className="sr-only"
                  />
                </label>
                {form.photoUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto !== null}
                    onClick={() => handlePhotoRemove('photoUrl')}
                    className="btn-danger-outline !min-h-[38px] !px-3 !text-xs"
                  >
                    {t('set.remove')}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Secondary footer portrait upload */}
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-2">
              {t('set.bottomPhotoLabel')}
            </label>
            <div className="rounded-xl border-2 border-dashed border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-[#F4EDE5]/35 dark:bg-[#171515]/50 p-4 flex flex-col sm:flex-row items-center gap-4">
              {form.venuePhotoUrl && !venuePhotoImgError ? (
                <img
                  src={form.venuePhotoUrl}
                  alt={form.coupleNames}
                  referrerPolicy="no-referrer"
                  onError={() => setVenuePhotoImgError(true)}
                  className="h-20 w-20 rounded-full object-cover border-2 border-[#B88952] shadow-sm shrink-0"
                />
              ) : (
                <div className="h-20 w-20 rounded-full bg-[#F4EDE5] dark:bg-[#29211F] border border-[#D9B8A7]/60 dark:border-[#6D5145]/60 flex items-center justify-center text-[#B88952] shrink-0">
                  <ImagePlus className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <label className="btn-secondary !min-h-[38px] !px-3.5 !text-xs">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingPhoto === 'venuePhotoUrl' ? t('set.uploading') : t('set.chooseBottomPhoto')}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingPhoto !== null}
                    onClick={(e) => {
                      e.currentTarget.value = '';
                    }}
                    onChange={(e) => handlePhotoUpload(e, 'venuePhotoUrl')}
                    className="sr-only"
                  />
                </label>
                {form.venuePhotoUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto !== null}
                    onClick={() => handlePhotoRemove('venuePhotoUrl')}
                    className="btn-danger-outline !min-h-[38px] !px-3 !text-xs"
                  >
                    {t('set.remove')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Venues & Google Maps Autocomplete */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 space-y-4">
          <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('set.venuesSection')}
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.ceremonyTime')}</label>
              <input
                type="text"
                maxLength={40}
                value={form.ceremonyTime || ''}
                onChange={(e) => patchFields({ ceremonyTime: e.target.value })}
                className="acm-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.ceremonyPlace')}</label>
              <input
                type="text"
                maxLength={160}
                value={form.ceremonyPlace || ''}
                onChange={(e) => patchFields({ ceremonyPlace: e.target.value })}
                className="acm-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
              {t('set.ceremonyAddress')}
            </label>
            <PlaceAutocompleteInput
              value={form.ceremonyAddress || ''}
              placeholder={t('set.ceremonySearch')}
              onInputChange={(val) => patchFields({ ceremonyAddress: val })}
              onSelectPlace={(p) => {
                applyImmediateFields({
                  ceremonyPlace: formRef.current.ceremonyPlace || p.name,
                  ceremonyAddress: p.address,
                  ceremonyLat: p.lat,
                  ceremonyLng: p.lng,
                })
                  .then(() => showToast(t('set.ceremonyPinned'), 'success'))
                  .catch(() => showToast(t('set.pinError'), 'error'));
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40">
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.partyTime')}</label>
              <input
                type="text"
                maxLength={40}
                value={form.partyTime || ''}
                onChange={(e) => patchFields({ partyTime: e.target.value })}
                className="acm-input"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.partyPlace')}</label>
              <input
                type="text"
                maxLength={160}
                value={form.partyPlace || form.venue || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  patchFields({ venue: v, partyPlace: v });
                }}
                className="acm-input"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
              {t('set.partyAddress')}
            </label>
            <PlaceAutocompleteInput
              value={form.partyAddress || form.address || ''}
              placeholder={t('set.partySearch')}
              onInputChange={(val) => {
                patchFields({ address: val, partyAddress: val });
              }}
              onSelectPlace={(p) => {
                applyImmediateFields({
                  venue: p.name || formRef.current.venue,
                  partyPlace: p.name || formRef.current.partyPlace,
                  address: p.address,
                  partyAddress: p.address,
                  venueLat: p.lat,
                  venueLng: p.lng,
                  venuePlaceId: p.placeId,
                })
                  .then(() => showToast(t('set.partyPinned'), 'success'))
                  .catch(() => showToast(t('set.pinError'), 'error'));
              }}
            />
          </div>
        </section>

        {/* Invitation Copy & Audio */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 space-y-4">
          <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
            {t('set.copySection')}
          </h2>
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.inviteText1')}</label>
            <textarea
              rows={3}
              maxLength={1000}
              value={form.inviteText1 || ''}
              onChange={(e) => patchFields({ inviteText1: e.target.value })}
              className="acm-input !min-h-[84px] py-2.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.inviteText2')}</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={form.inviteText2 || ''}
              onChange={(e) => patchFields({ inviteText2: e.target.value })}
              className="acm-input !min-h-[68px] py-2.5"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('set.footerText')}</label>
            <input
              type="text"
              maxLength={400}
              value={form.footerText || ''}
              onChange={(e) => patchFields({ footerText: e.target.value })}
              className="acm-input"
            />
          </div>
          <div className="space-y-2.5 pt-1">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.notifySound !== false}
                onChange={(e) => patchFields({ notifySound: e.target.checked })}
                className="h-4 w-4 accent-[#B88952] shrink-0"
              />
              <span className="text-sm font-medium text-[#171515] dark:text-[#F4EDE5]">{t('set.soundRsvpLabel')}</span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={form.entranceSound !== false}
                onChange={(e) => patchFields({ entranceSound: e.target.checked })}
                className="h-4 w-4 accent-[#B88952] shrink-0"
              />
              <span className="text-sm font-medium text-[#171515] dark:text-[#F4EDE5]">{t('set.soundEntranceLabel')}</span>
            </label>
          </div>
        </section>

        {/* Collaborators & Data Backup */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <h2 className="font-luxury-title text-lg font-bold flex items-center gap-2 text-[#171515] dark:text-[#F4EDE5]">
              <ShieldCheck className="h-5 w-5 text-[#B88952]" aria-hidden="true" />
              {t('set.collabSection')}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={collabUid}
                onChange={(e) => setCollabUid(e.target.value)}
                placeholder={t('set.uidPlaceholder')}
                className="acm-input !min-h-[40px] !px-3 text-xs font-mono-code"
              />
              <input
                type="email"
                value={collabEmail}
                onChange={(e) => setCollabEmail(e.target.value)}
                placeholder={t('set.emailPlaceholder')}
                className="acm-input !min-h-[40px] !px-3 text-xs"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={collabName}
                  onChange={(e) => setCollabName(e.target.value)}
                  placeholder={t('set.namePlaceholder')}
                  className="acm-input flex-1 min-w-0 !min-h-[40px] !px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!collabUid.trim() || !collabEmail.trim()) {
                      showToast(t('set.collabReq'), 'error');
                      return;
                    }
                    await addCollaboratorAdmin(collabUid, collabEmail, collabName);
                    setCollabUid('');
                    setCollabEmail('');
                    setCollabName('');
                    showToast(t('set.collabAdded'), 'success');
                  }}
                  aria-label={t('set.collabAdded')}
                  className="btn-primary !min-h-[40px] !px-3"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {admins.length > 0 && (
              <div className="divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35 border border-[#D9B8A7]/50 dark:border-[#6D5145]/50 rounded-xl px-3">
                {admins.map((a) => (
                  <div key={a.uid} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#171515] dark:text-[#F4EDE5] truncate">{a.displayName}</div>
                      <div className="text-[#6D5145] dark:text-[#D9B8A7]/75 truncate">
                        {a.email} · {a.uid}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await removeCollaboratorAdmin(a.uid);
                        showToast(t('set.collabRemoved'), 'info');
                      }}
                      aria-label={`${t('set.remove')} ${a.displayName}`}
                      className="btn-icon !p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pt-4 space-y-2.5">
            <h3 className="font-luxury-title text-sm font-bold flex items-center gap-2 text-[#171515] dark:text-[#F4EDE5]">
              <Globe className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
              {t('set.hostingTitle')}
            </h3>
            <div className="rounded-xl border border-[#B88952]/35 bg-gradient-to-br from-[#FAF3E8] to-[#F3E5D3] dark:from-[#2B221D] dark:to-[#1C1614] p-3.5 text-xs space-y-1.5 text-[#6D5145] dark:text-[#D9B8A7]">
              <div>
                {t('set.publicUrlLabel')}{' '}
                <span className="font-mono-code font-bold text-[#171515] dark:text-[#F4EDE5]">
                  {PUBLIC_HOSTING_URL}
                </span>
              </div>
              <div>
                {t('set.entranceUrlLabel')}{' '}
                <span className="font-mono-code font-bold text-[#171515] dark:text-[#F4EDE5] break-all">
                  {`${PUBLIC_HOSTING_URL}${PUBLIC_ENTRANCE_PATH}?key=${encodeURIComponent((form.entranceAccessCode || 'JA2026').toUpperCase())}`}
                </span>
              </div>
              <div>
                {t('set.rsvpCloseLabel')}{' '}
                <strong className="text-[#171515] dark:text-[#F4EDE5]">{formatRsvpDeadline(form.eventDate, lang)}</strong>{' '}
                {t('set.twoDaysBefore')}
              </div>
              <div className="text-[11px] opacity-80">
                {t('set.deployCli')} <code className="font-mono-code">npm run build &amp;&amp; firebase deploy --only hosting</code>
              </div>
            </div>
          </div>

          <div className="border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pt-4 space-y-3">
            <h3 className="font-luxury-title text-sm font-bold text-[#171515] dark:text-[#F4EDE5]">{t('set.backupTitle')}</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="btn-secondary !min-h-[40px] !text-xs"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                {t('set.exportJson')}
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirmAction({
                    title: t('set.resetTitle'),
                    message: t('set.resetMsg'),
                    confirmLabel: t('set.resetConfirm'),
                    danger: true,
                  });
                  if (ok) {
                    await resetWorkspaceData();
                    showToast(t('set.resetDone'), 'info');
                  }
                }}
                className="btn-danger-outline !min-h-[40px] !text-xs"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                {t('set.resetBtn')}
              </button>
            </div>
          </div>
        </section>

        {/* RSVP Musical Ambience */}
        <RsvpMusicSettingsCard
          enabled={Boolean(form.rsvpMusicEnabled)}
          activeUrl={form.rsvpMusicUrl || ''}
          activeTitle={form.rsvpMusicTitle || ''}
          defaultVolume={typeof form.rsvpMusicVolume === 'number' ? form.rsvpMusicVolume : 0.7}
          onToggleEnabled={(nextEnabled) => {
            applyImmediateFields({ rsvpMusicEnabled: nextEnabled }).catch(() => {
              showToast(t('set.saveErrorToast'), 'error');
            });
          }}
          onChangeVolume={(nextVol) => patchFields({ rsvpMusicVolume: nextVol })}
          onApplyTrack={async (track) => {
            await applyImmediateFields({
              rsvpMusicUrl: track.url,
              rsvpMusicTitle: track.title,
              rsvpMusicMime: track.mimeType,
              rsvpMusicEnabled: true,
            });
          }}
          onDetachActive={async () => {
            await applyImmediateFields({
              rsvpMusicUrl: '',
              rsvpMusicTitle: '',
              rsvpMusicMime: '',
              rsvpMusicEnabled: false,
            });
          }}
        />
      </form>
    </motion.div>
  );
}
