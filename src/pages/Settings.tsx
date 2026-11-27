import React, { useEffect, useRef, useState } from 'react';
import { Download, Globe, ImagePlus, RotateCcw, Save, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { PlaceAutocompleteInput } from '../components/VenueMap';
import { formatRsvpDeadline, PUBLIC_HOSTING_URL, WeddingSettings } from '../types';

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

async function compressImageToDataUrl(file: File, maxDim = 900, maxChars = 320000): Promise<string> {
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) throw new Error('Dimensions image invalides');

  const dims = [maxDim, 720, 560, 440, 340, 260];
  const qualities = [0.82, 0.7, 0.58, 0.46, 0.34, 0.24, 0.16];
  for (const dim of dims) {
    const scale = Math.min(1, dim / Math.max(srcW, srcH));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(srcW * scale));
    canvas.height = Math.max(1, Math.round(srcH * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas indisponible');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    for (const q of qualities) {
      const url = canvas.toDataURL('image/jpeg', q);
      if (url.length <= maxChars) {
        return url;
      }
    }
  }
  throw new Error('Image trop volumineuse après compression');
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

  const [form, setForm] = useState<WeddingSettings>(settings);
  const [collabUid, setCollabUid] = useState('');
  const [collabEmail, setCollabEmail] = useState('');
  const [collabName, setCollabName] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState<'photoUrl' | 'venuePhotoUrl' | null>(null);

  const autoSaveTimerRef = useRef<number | null>(null);
  const formElRef = useRef<HTMLFormElement | null>(null);
  const formRef = useRef<WeddingSettings>(settings);
  const pendingRef = useRef<Partial<WeddingSettings> | null>(null);
  const dirtyFieldsRef = useRef<Set<keyof WeddingSettings>>(new Set());
  const fieldEditSeqRef = useRef<Partial<Record<keyof WeddingSettings, number>>>({});
  const editSeqCounterRef = useRef(0);
  const inFlightCountRef = useRef(0);

  useEffect(() => {
    // Preserve any locally dirty fields and never clobber the currently focused input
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
    const isTypingInForm = Boolean(activeEl && formElRef.current?.contains(activeEl));
    if (!hasCleanDifference || isTypingInForm || inFlightCountRef.current > 0) {
      // Still update clean non-dirty keys in ref without forcing a controlled-value re-render while typing
      if (!isTypingInForm && hasCleanDifference) {
        formRef.current = next;
        setForm(next);
      }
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
      pendingRef.current = null;
      dirtyFieldsRef.current.clear();
      return formRef.current;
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
        showToast('Erreur de synchronisation des paramètres', 'error');
      });
    }, 750);
  };

  const applyImmediateFields = async (partial: Partial<WeddingSettings>) => {
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    editSeqCounterRef.current += 1;
    const seq = editSeqCounterRef.current;
    const mergedPending = { ...(pendingRef.current ?? {}), ...partial };
    pendingRef.current = null;
    (Object.keys(mergedPending) as Array<keyof WeddingSettings>).forEach((k) => {
      dirtyFieldsRef.current.add(k);
      fieldEditSeqRef.current[k] = seq;
    });
    const next = { ...formRef.current, ...mergedPending };
    formRef.current = next;
    setForm(next);
    await commitSave(next, Object.keys(next) as Array<keyof WeddingSettings>);
  };

  const handleSaveImmediate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    pendingRef.current = null;
    try {
      await commitSave(formRef.current, Object.keys(formRef.current) as Array<keyof WeddingSettings>);
      showToast('Paramètres sauvegardés et synchronisés', 'success');
    } catch {
      showToast('Erreur de synchronisation des paramètres', 'error');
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
      const dataUrl = await compressImageToDataUrl(file);
      await applyImmediateFields({ [field]: dataUrl });
      showToast(
        field === 'photoUrl' ? 'Photo principale téléversée et enregistrée' : "Photo de pied d'invitation téléversée et enregistrée",
        'success',
      );
    } catch (err) {
      console.error('Photo upload failed:', err);
      showToast(
        err instanceof Error && err.message
          ? `Échec du téléversement : ${err.message}`
          : "Image trop lourde ou impossible à téléverser",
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
      await applyImmediateFields({ [field]: '' });
      showToast('Photo retirée et synchronisée', 'info');
    } catch {
      showToast('Erreur lors de la suppression de la photo', 'error');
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
    showToast('Sauvegarde JSON téléchargée', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            Paramètres du mariage
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Chaque modification est automatiquement sauvegardée et synchronisée en temps réel
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveImmediate}
          className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          Tout enregistrer
        </button>
      </div>

      <form ref={formElRef} onSubmit={handleSaveImmediate} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* General & Couple Details */}
        <section className="lg:col-span-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 space-y-4">
          <h2 className="font-serif-display text-lg font-bold">Identité & Date</h2>
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Noms des mariés</label>
            <input
              type="text"
              maxLength={120}
              value={form.coupleNames}
              onChange={(e) => patchFields({ coupleNames: e.target.value })}
              className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Date (JJ - MM - AAAA)</label>
              <input
                type="text"
                maxLength={60}
                value={form.eventDate}
                onChange={(e) => patchFields({ eventDate: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Jour</label>
              <input
                type="text"
                maxLength={40}
                value={form.eventDay || ''}
                onChange={(e) => patchFields({ eventDay: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
          </div>

          {/* Couple photo upload (top) */}
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-2">
              Photo principale du couple (haut de l&apos;invitation · par défaut modèle inclus)
            </label>
            <div className="rounded-xl border-2 border-dashed border-stone-200 dark:border-stone-700 p-4 flex flex-col sm:flex-row items-center gap-4">
              {form.photoUrl ? (
                <img
                  src={form.photoUrl}
                  alt="Couple"
                  className="h-20 w-20 rounded-xl object-cover border border-[#c9a227]"
                />
              ) : (
                <div className="h-20 w-20 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-400">
                  <ImagePlus className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <label className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-[#c9a227] text-white dark:text-stone-950 px-3.5 py-2 text-xs font-semibold cursor-pointer">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingPhoto === 'photoUrl' ? 'Téléversement...' : 'Choisir une photo'}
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
                    className="min-h-[38px] rounded-xl border border-stone-200 dark:border-stone-700 px-3 text-xs font-semibold text-red-600 cursor-pointer disabled:opacity-50"
                  >
                    Retirer
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Secondary footer portrait upload */}
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-2">
              Photo secondaire du couple (dôme bordeaux bas d&apos;invitation · optionnel)
            </label>
            <div className="rounded-xl border-2 border-dashed border-stone-200 dark:border-stone-700 p-4 flex flex-col sm:flex-row items-center gap-4">
              {form.venuePhotoUrl ? (
                <img
                  src={form.venuePhotoUrl}
                  alt="Couple pied d'invitation"
                  className="h-20 w-20 rounded-xl object-cover border border-[#c9a227]"
                />
              ) : (
                <div className="h-20 w-20 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-400">
                  <ImagePlus className="h-6 w-6" aria-hidden="true" />
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <label className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 px-3.5 py-2 text-xs font-semibold cursor-pointer hover:border-[#c9a227]">
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  {uploadingPhoto === 'venuePhotoUrl' ? 'Téléversement...' : 'Choisir photo pied'}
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
                    className="min-h-[38px] rounded-xl border border-stone-200 dark:border-stone-700 px-3 text-xs font-semibold text-red-600 cursor-pointer disabled:opacity-50"
                  >
                    Retirer
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Venues & Google Maps Autocomplete */}
        <section className="lg:col-span-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 space-y-4">
          <h2 className="font-serif-display text-lg font-bold">Lieux & Horaires (Google Maps)</h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Heure cérémonie</label>
              <input
                type="text"
                maxLength={40}
                value={form.ceremonyTime || ''}
                onChange={(e) => patchFields({ ceremonyTime: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-500 mb-1">Lieu cérémonie</label>
              <input
                type="text"
                maxLength={160}
                value={form.ceremonyPlace || ''}
                onChange={(e) => patchFields({ ceremonyPlace: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">
              Adresse cérémonie (recherche Google Places)
            </label>
            <PlaceAutocompleteInput
              value={form.ceremonyAddress || ''}
              placeholder="Rechercher l'église / lieu de cérémonie..."
              onInputChange={(val) => patchFields({ ceremonyAddress: val })}
              onSelectPlace={(p) => {
                applyImmediateFields({
                  ceremonyPlace: formRef.current.ceremonyPlace || p.name,
                  ceremonyAddress: p.address,
                  ceremonyLat: p.lat,
                  ceremonyLng: p.lng,
                })
                  .then(() => showToast('Lieu de cérémonie localisé sur la carte', 'success'))
                  .catch(() => showToast('Erreur de synchronisation du lieu', 'error'));
              }}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-stone-100 dark:border-stone-800">
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Heure réception</label>
              <input
                type="text"
                maxLength={40}
                value={form.partyTime || ''}
                onChange={(e) => patchFields({ partyTime: e.target.value })}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-stone-500 mb-1">Salle de réception</label>
              <input
                type="text"
                maxLength={160}
                value={form.partyPlace || form.venue || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  patchFields({ venue: v, partyPlace: v });
                }}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">
              Adresse réception (recherche Google Places)
            </label>
            <PlaceAutocompleteInput
              value={form.partyAddress || form.address || ''}
              placeholder="Rechercher la salle de réception..."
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
                  .then(() => showToast('Salle de réception localisée sur la carte', 'success'))
                  .catch(() => showToast('Erreur de synchronisation du lieu', 'error'));
              }}
            />
          </div>
        </section>

        {/* Invitation Copy & Audio */}
        <section className="lg:col-span-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 space-y-4">
          <h2 className="font-serif-display text-lg font-bold">Texte de l&apos;invitation & Audio</h2>
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Paragraphe d&apos;accueil</label>
            <textarea
              rows={3}
              maxLength={1000}
              value={form.inviteText1 || ''}
              onChange={(e) => patchFields({ inviteText1: e.target.value })}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Second paragraphe</label>
            <textarea
              rows={2}
              maxLength={1000}
              value={form.inviteText2 || ''}
              onChange={(e) => patchFields({ inviteText2: e.target.value })}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Pied de page</label>
            <input
              type="text"
              maxLength={400}
              value={form.footerText || ''}
              onChange={(e) => patchFields({ footerText: e.target.value })}
              className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
            />
          </div>
          <label className="flex items-center gap-3 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={form.entranceSound !== false}
              onChange={(e) => {
                const checked = e.target.checked;
                patchFields({ entranceSound: checked, notifySound: checked });
              }}
              className="h-4 w-4 accent-[#c9a227]"
            />
            <span className="text-sm font-medium">Activer le bip sonore au contrôle d&apos;entrée QR</span>
          </label>
        </section>

        {/* Collaborators & Data Backup */}
        <section className="lg:col-span-6 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 space-y-5">
          <div className="space-y-3">
            <h2 className="font-serif-display text-lg font-bold flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#c9a227]" aria-hidden="true" />
              Collaborateurs autorisés (Multi-appareils)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={collabUid}
                onChange={(e) => setCollabUid(e.target.value)}
                placeholder="UID Firebase"
                className="min-h-[40px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-xs font-mono-code"
              />
              <input
                type="email"
                value={collabEmail}
                onChange={(e) => setCollabEmail(e.target.value)}
                placeholder="Email"
                className="min-h-[40px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-xs"
              />
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={collabName}
                  onChange={(e) => setCollabName(e.target.value)}
                  placeholder="Nom"
                  className="flex-1 min-w-0 min-h-[40px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    if (!collabUid.trim() || !collabEmail.trim()) {
                      showToast('UID et Email requis', 'error');
                      return;
                    }
                    await addCollaboratorAdmin(collabUid, collabEmail, collabName);
                    setCollabUid('');
                    setCollabEmail('');
                    setCollabName('');
                    showToast('Collaborateur autorisé', 'success');
                  }}
                  aria-label="Ajouter ce collaborateur"
                  className="min-h-[40px] px-3 rounded-xl bg-stone-900 dark:bg-[#c9a227] text-white dark:text-stone-950 text-xs font-bold cursor-pointer"
                >
                  <UserPlus className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {admins.length > 0 && (
              <div className="divide-y divide-stone-100 dark:divide-stone-800 border border-stone-100 dark:border-stone-800 rounded-xl px-3">
                {admins.map((a) => (
                  <div key={a.uid} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold truncate">{a.displayName}</div>
                      <div className="text-stone-500 truncate">
                        {a.email} · {a.uid}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await removeCollaboratorAdmin(a.uid);
                        showToast('Accès collaborateur retiré', 'info');
                      }}
                      aria-label={`Retirer ${a.displayName}`}
                      className="p-1.5 text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-stone-100 dark:border-stone-800 pt-4 space-y-2.5">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Globe className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
              Hébergement &amp; Expiration RSVP (J-2)
            </h3>
            <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 p-3.5 text-xs space-y-1.5 text-stone-600 dark:text-stone-300">
              <div>
                Lien public configuré :{' '}
                <span className="font-mono-code font-bold text-stone-900 dark:text-stone-100">
                  {PUBLIC_HOSTING_URL}
                </span>
              </div>
              <div>
                Clôture automatique des liens RSVP : <strong>{formatRsvpDeadline(form.eventDate)}</strong> (2 jours
                avant le mariage).
              </div>
              <div className="text-[11px] text-stone-500">
                Déploiement CLI : <code className="font-mono-code">npm run build &amp;&amp; firebase deploy --only hosting</code>
              </div>
            </div>
          </div>

          <div className="border-t border-stone-100 dark:border-stone-800 pt-4 space-y-3">
            <h3 className="text-sm font-bold">Sauvegarde & Réinitialisation</h3>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportBackup}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 px-3.5 text-xs font-semibold hover:border-[#c9a227] cursor-pointer"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Exporter JSON complet
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirmAction({
                    title: 'Réinitialiser toutes les données ?',
                    message:
                      'Voulez-vous vraiment réinitialiser les paramètres et données de l’espace sur le cloud ? Cette action est irréversible.',
                    confirmLabel: 'Oui, réinitialiser',
                    danger: true,
                  });
                  if (ok) {
                    await resetWorkspaceData();
                    showToast('Espace réinitialisé', 'info');
                  }
                }}
                className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 px-3.5 text-xs font-semibold cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Réinitialiser
              </button>
            </div>
          </div>
        </section>
      </form>
    </div>
  );
}
