import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Download, FileDown, Lock, MessageCircle, Printer, Sparkles, X } from 'lucide-react';
import {
  buildQRPayload,
  formatRsvpDeadline,
  Guest,
  PUBLIC_HOSTING_URL,
  PublicEventInfo,
  WeddingSettings,
} from '../types';
import { useWedding } from '../context/WeddingContext';
import { InvitationSheet, generateSinglePageInvitationPdf } from './InvitationSheet';

interface InvitationModalProps {
  guest: Pick<Guest, 'id' | 'code' | 'name' | 'phone' | 'type' | 'table' | 'qrToken' | 'rsvp'>;
  eventInfo?: Partial<WeddingSettings & PublicEventInfo>;
  onClose: () => void;
  showWhatsApp?: boolean;
}

export function InvitationModal({ guest, eventInfo, onClose, showWhatsApp = true }: InvitationModalProps) {
  const { settings, showToast, upsertGuest, guests } = useWedding();
  const s = eventInfo || settings;
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);

  const isUnlocked = guest.rsvp === 'Oui';
  const qrPayload = buildQRPayload(guest);
  const deadlineLabel = formatRsvpDeadline(s.eventDate || '24 - 12 - 2026');

  const waShareUrl = useMemo(() => {
    const cleanPhone = (guest.phone || '').replace(/\D/g, '');
    const publicInviteUrl = `${PUBLIC_HOSTING_URL}?rsvp=${encodeURIComponent(guest.code)}`;
    const msg = `Bonjour ${guest.name} ! Voici votre invitation officielle pour le mariage de ${
      s.coupleNames || 'Jennifer & Arnold'
    } le ${s.eventDate || '24 - 12 - 2026'}.\nCode d'accès : ${guest.code} (${
      guest.table ? `Table ${guest.table}` : 'Place réservée'
    })\nVotre invitation & Pass QR : ${publicInviteUrl}`;
    return cleanPhone
      ? `https://wa.me/${cleanPhone}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [guest.code, guest.name, guest.phone, guest.table, s.coupleNames, s.eventDate]);

  useEffect(() => {
    if (!isUnlocked) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(qrPayload, {
      width: 340,
      margin: 1,
      color: { dark: '#1a1816', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [isUnlocked, qrPayload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleExportPdf = async (): Promise<void> => {
    if (!isUnlocked) return;
    setExporting(true);
    try {
      await generateSinglePageInvitationPdf(guest, s, { sheetElement: sheetRef.current });
      showToast(`Invitation PDF générée à l'identique pour ${guest.name}`, 'success');
    } catch {
      showToast('Erreur lors de la génération PDF', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadPng = async () => {
    if (!isUnlocked) return;
    const url =
      qrDataUrl ||
      (await QRCode.toDataURL(qrPayload, {
        width: 480,
        margin: 2,
        color: { dark: '#1a1816', light: '#ffffff' },
      }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `QR-${guest.code}.png`;
    a.click();
    showToast(`QR ${guest.code} téléchargé`, 'success');
  };

  const handleWhatsAppShareClick = () => {
    if (!isUnlocked) return;
    // Generate/download PDF & mark as sent in background without blocking the synchronous <a> navigation
    generateSinglePageInvitationPdf(guest, s, { sheetElement: sheetRef.current }).catch(() => undefined);
    const fullGuest = guests.find((g) => g.id === guest.id);
    if (fullGuest) {
      upsertGuest({
        ...fullGuest,
        invitationSent: true,
        invitationSentAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
    showToast(`Partage WhatsApp ouvert & PDF préparé pour ${guest.name}`, 'success');
  };

  return (
    <div
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-black/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden my-auto print:border-none print:shadow-none print:max-w-none">
        {/* Toolbar (hidden in print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#161412]">
          <div className="flex items-center gap-2 min-w-0">
            {isUnlocked ? (
              <Sparkles className="h-4 w-4 text-[#c9a227] shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
            )}
            <h2 id="invite-modal-title" className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
              Invitation — {guest.name}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isUnlocked && (
              <>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportPdf}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#7d0a0a] text-white px-3.5 py-1.5 text-xs font-bold hover:bg-[#991b1b] transition cursor-pointer disabled:opacity-60"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  {exporting ? 'Export...' : 'Exporter PDF (Sans pagination)'}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#c9a227] transition cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  Imprimer
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 py-1.5 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:border-[#c9a227] transition cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  QR PNG
                </button>
                {showWhatsApp && (
                  <a
                    href={waShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleWhatsAppShareClick}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold hover:bg-emerald-700 transition cursor-pointer"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    WhatsApp
                  </a>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l'invitation"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-stone-500 hover:bg-stone-200/70 dark:hover:bg-stone-800 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 max-h-[84dvh] overflow-y-auto bg-[#f4efe6] dark:bg-stone-950 print:max-h-none print:overflow-visible print:p-0 print:bg-white">
          {!isUnlocked ? (
            <div className="mx-auto max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 text-center space-y-4 shadow-md">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <Lock className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h3 className="font-serif-display text-lg font-bold text-stone-900 dark:text-stone-100">
                  Invitation et QR code verrouillés
                </h3>
                {guest.rsvp === 'Non' ? (
                  <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                    <strong>{guest.name}</strong> ({guest.code}) a décliné l&apos;invitation (<strong>NON</strong>).
                    Aucune partie de l&apos;invitation ni du pass QR n&apos;est accessible.
                  </p>
                ) : (
                  <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                    Seul l&apos;invité confirme sa présence via son lien RSVP personnel (valable jusqu&apos;au{' '}
                    <strong>{deadlineLabel}</strong>). Tant que <strong>{guest.name}</strong> n&apos;a pas répondu{' '}
                    <strong>OUI</strong>, son QR code et son invitation restent entièrement verrouillés.
                  </p>
                )}
              </div>
              <div className="rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 px-4 py-2.5 text-xs text-stone-500 dark:text-stone-400">
                Statut actuel : <strong className="text-stone-800 dark:text-stone-200">{guest.rsvp}</strong> · Code :{' '}
                <span className="font-mono-code font-bold">{guest.code}</span>
              </div>
            </div>
          ) : (
            <InvitationSheet ref={sheetRef} guest={guest} eventInfo={s} qrDataUrl={qrDataUrl} />
          )}
        </div>
      </div>
    </div>
  );
}
