import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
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
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { translateRsvpStatus } from '../i18n/translations';
import { InvitationSheet, generateSinglePageInvitationPdf } from './InvitationSheet';

interface InvitationModalProps {
  guest: Pick<Guest, 'id' | 'code' | 'name' | 'phone' | 'type' | 'table' | 'qrToken' | 'rsvp'>;
  eventInfo?: Partial<WeddingSettings & PublicEventInfo>;
  onClose: () => void;
  showWhatsApp?: boolean;
}

export function InvitationModal({ guest, eventInfo, onClose, showWhatsApp = true }: InvitationModalProps) {
  const { settings, showToast, upsertGuest, guests } = useWedding();
  const { lang, t } = useLanguage();
  const s = eventInfo || settings;
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [exporting, setExporting] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);

  const isUnlocked = guest.rsvp === 'Oui';
  const qrPayload = buildQRPayload(guest);
  const deadlineLabel = formatRsvpDeadline(s.eventDate || '24 - 12 - 2026', lang);

  const waShareUrl = useMemo(() => {
    const publicInviteUrl = `${PUBLIC_HOSTING_URL}?rsvp=${encodeURIComponent(guest.code)}`;
    const tableText = guest.table
      ? t('inv.tablePrefix', { table: guest.table })
      : t('inv.tableReserved');
    const msg = t('inv.waShareMsg', {
      name: guest.name,
      couple: s.coupleNames || 'Jennifer & Arnold',
      date: s.eventDate || '24 - 12 - 2026',
      code: guest.code,
      tableText,
      url: publicInviteUrl,
    });
    // Share via WhatsApp chooser (never direct-send to a single phone number)
    return `https://wa.me/?text=${encodeURIComponent(msg)}`;
  }, [guest.code, guest.name, guest.table, s.coupleNames, s.eventDate, t]);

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
      await generateSinglePageInvitationPdf(guest, s, { sheetElement: sheetRef.current, lang });
      showToast(t('inv.pdfGenerated', { name: guest.name }), 'success');
    } catch {
      showToast(t('inv.pdfError'), 'error');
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
    showToast(t('inv.qrDownloaded', { code: guest.code }), 'success');
  };

  const handleWhatsAppShareClick = () => {
    if (!isUnlocked) return;
    generateSinglePageInvitationPdf(guest, s, { sheetElement: sheetRef.current, lang }).catch(() => undefined);
    const fullGuest = guests.find((g) => g.id === guest.id);
    if (fullGuest) {
      upsertGuest({
        ...fullGuest,
        invitationSent: true,
        invitationSentAt: new Date().toISOString(),
      }).catch(() => undefined);
    }
    showToast(t('inv.waPrepared', { name: guest.name }), 'success');
  };

  const modalNode = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      className="print-modal-portal fixed inset-0 z-[1400] flex items-center justify-center bg-black/70 backdrop-blur-xs p-2 sm:p-4 overflow-y-auto print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-labelledby="invite-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="w-full max-w-2xl rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 shadow-2xl overflow-hidden my-auto print:border-none print:shadow-none print:max-w-none"
      >
        {/* Toolbar (hidden in print) */}
        <div className="no-print flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-[#161412]">
          <div className="flex items-center gap-2 min-w-0">
            {isUnlocked ? (
              <Sparkles className="h-4 w-4 text-[#c9a227] shrink-0" aria-hidden="true" />
            ) : (
              <Lock className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
            )}
            <h2 id="invite-modal-title" className="text-sm font-bold text-stone-900 dark:text-stone-100 truncate">
              {t('inv.modalTitle', { name: guest.name })}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isUnlocked && (
              <>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportPdf}
                  className="btn-crimson !min-h-[38px] !px-3.5 text-xs"
                >
                  <FileDown className="h-4 w-4" aria-hidden="true" />
                  {exporting ? t('common.exporting') : t('inv.exportPdfNoPage')}
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="btn-secondary !min-h-[38px] !px-3 text-xs"
                >
                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('inv.print')}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="btn-secondary !min-h-[38px] !px-3 text-xs"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  {t('inv.qrPng')}
                </button>
                {showWhatsApp && (
                  <a
                    href={waShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handleWhatsAppShareClick}
                    title={t('inv.whatsappShareTitle')}
                    aria-label={t('inv.whatsappShareTitle')}
                    className="btn-emerald !min-h-[38px] !px-3 text-xs"
                  >
                    <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    {t('inv.whatsappShare')}
                  </a>
                )}
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="btn-icon !min-h-[38px] !min-w-[38px]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-2.5 sm:p-6 max-h-[84dvh] overflow-y-auto bg-[#f4efe6] dark:bg-stone-950 print:max-h-none print:overflow-visible print:p-0 print:bg-white">
          {!isUnlocked ? (
            <div className="mx-auto max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 text-center space-y-4 shadow-md">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                <Lock className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="space-y-2">
                <h3 className="font-serif-display text-lg font-bold text-stone-900 dark:text-stone-100">
                  {t('inv.lockedTitle')}
                </h3>
                {guest.rsvp === 'Non' ? (
                  <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                    {t('inv.lockedNo', { name: guest.name, code: guest.code })}
                  </p>
                ) : (
                  <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
                    {t('inv.lockedPending', { name: guest.name, deadline: deadlineLabel })}
                  </p>
                )}
              </div>
              <div className="rounded-xl bg-stone-50 dark:bg-stone-900 border border-stone-200 dark:border-stone-800 px-4 py-2.5 text-xs text-stone-500 dark:text-stone-400">
                {t('inv.currentStatus')}{' '}
                <strong className="text-stone-800 dark:text-stone-200">{translateRsvpStatus(guest.rsvp, lang)}</strong> ·{' '}
                {t('guests.colCode')} : <span className="font-mono-code font-bold">{guest.code}</span>
              </div>
            </div>
          ) : (
            <InvitationSheet ref={sheetRef} guest={guest} eventInfo={s} qrDataUrl={qrDataUrl} lang={lang} />
          )}
        </div>
      </motion.div>
    </motion.div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
