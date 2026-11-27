import React, { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Clock, FileDown, HelpCircle, Lock, XCircle } from 'lucide-react';
import { db, sha256Digits } from '../firebase';
import {
  buildQRPayload,
  formatRsvpDeadline,
  getRsvpDeadlineDate,
  isRsvpLinkExpired,
  PublicEventInfo,
  RsvpInvite,
} from '../types';
import { InvitationSheet, generateSinglePageInvitationPdf } from '../components/InvitationSheet';

export function PublicRSVP({ inviteCode }: { inviteCode: string }) {
  const [loading, setLoading] = useState(true);
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [invite, setInvite] = useState<RsvpInvite | null>(null);
  const [phoneInput, setPhoneInput] = useState('');
  const [answer, setAnswer] = useState<'Oui' | 'Non' | ''>('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);

  const normalizedCode = inviteCode.trim().toUpperCase();

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [evSnap, invSnap] = await Promise.all([
          getDoc(doc(db, 'publicEvent', 'main')),
          getDoc(doc(db, 'rsvpInvites', normalizedCode)),
        ]);
        if (!active) return;
        if (evSnap.exists()) setEventInfo(evSnap.data() as PublicEventInfo);
        if (invSnap.exists()) setInvite(invSnap.data() as RsvpInvite);
      } catch {
        // leave null
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [normalizedCode]);

  const isActivated = Boolean(invite && invite.locked && invite.rsvp === 'Oui');

  useEffect(() => {
    if (!invite || !isActivated) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const payload = buildQRPayload({
      id: invite.guestId,
      code: invite.code,
      qrToken: invite.qrToken,
    });
    QRCode.toDataURL(payload, {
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
  }, [invite, isActivated]);

  const eventDate = eventInfo?.eventDate || '24 - 12 - 2026';
  const deadlineLabel = formatRsvpDeadline(eventDate);

  const getInviteExpiresDate = (): Date => {
    const rawExp = invite?.expiresAt as { toDate?: () => Date } | undefined;
    if (rawExp && typeof rawExp.toDate === 'function') {
      return rawExp.toDate();
    }
    return getRsvpDeadlineDate(eventDate);
  };

  const linkExpired = Boolean(
    invite && (isRsvpLinkExpired(eventDate) || Date.now() >= getInviteExpiresDate().getTime()),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite || !answer) return;
    if (linkExpired) {
      setErrorMsg(`Ce lien RSVP a expiré le ${deadlineLabel} (2 jours avant le mariage).`);
      return;
    }
    setErrorMsg('');

    if (invite.phoneHash) {
      const enteredHash = await sha256Digits(phoneInput);
      if (enteredHash !== invite.phoneHash) {
        setErrorMsg('Le numéro de téléphone ne correspond pas à celui enregistré sur votre invitation.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const now = new Date();
      const rsvpDate = now.toISOString().slice(0, 10);
      const rsvpTime = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const invitationActive = answer === 'Oui';

      await updateDoc(doc(db, 'rsvpInvites', invite.code), {
        rsvp: answer,
        message: message.trim(),
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
        updatedAt: serverTimestamp(),
      });

      setInvite({
        ...invite,
        rsvp: answer,
        message: message.trim(),
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
      });
    } catch {
      setErrorMsg(
        "Impossible d'enregistrer votre réponse. Ce lien a peut-être expiré ou déjà été validé.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = async () => {
    if (!invite || !isActivated) return;
    setExportingPdf(true);
    try {
      await generateSinglePageInvitationPdf(
        {
          id: invite.guestId,
          code: invite.code,
          name: invite.name,
          type: invite.type,
          table: invite.table,
          qrToken: invite.qrToken,
        },
        eventInfo || {},
        { sheetElement: sheetRef.current },
      );
    } finally {
      setExportingPdf(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-6">
        <div className="h-9 w-9 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
      </div>
    );
  }

  if (!invite) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-6">
        <div className="max-w-md w-full rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-8 text-center shadow-xl space-y-3">
          <HelpCircle className="h-10 w-10 mx-auto text-[#c9a227]" aria-hidden="true" />
          <h1 className="font-serif-display text-xl font-bold">Lien d&apos;invitation introuvable</h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Le code <span className="font-mono-code font-bold">{normalizedCode}</span> n&apos;existe pas ou a été retiré.
          </p>
        </div>
      </div>
    );
  }

  // State: Confirmed OUI -> Invitation & QR unlocked right inside RSVP
  if (invite.locked && invite.rsvp === 'Oui') {
    return (
      <div className="min-h-dvh bg-[#f4efe6] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 py-6 px-3 sm:px-6 print:bg-white print:p-0">
        <div className="mx-auto max-w-xl space-y-5 print:max-w-none">
          {/* Confirmation & Actions Toolbar */}
          <div className="no-print rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-[#1b1916] p-5 shadow-lg space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="font-serif-display text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100">
                  Présence confirmée — Invitation activée
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 mt-0.5">
                  Merci <strong>{invite.name}</strong> ({invite.code}). Votre invitation officielle et votre pass QR
                  sont maintenant débloqués ci-dessous.
                </p>
                {invite.message && (
                  <p className="mt-2 rounded-xl bg-stone-50 dark:bg-stone-900 px-3 py-2 text-xs italic text-stone-600 dark:text-stone-300 border border-stone-200 dark:border-stone-800">
                    « {invite.message} »
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={exportingPdf}
                onClick={handleDownloadPdf}
                className="min-w-[240px] min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#7d0a0a] text-white font-bold text-xs sm:text-sm px-6 py-2.5 hover:bg-[#991b1b] transition cursor-pointer disabled:opacity-60 shadow-sm"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {exportingPdf ? 'Génération...' : "Télécharger l'Invitation PDF"}
              </button>
            </div>
          </div>

          {/* Activated Full Invitation & QR Pass */}
          <InvitationSheet
            ref={sheetRef}
            guest={{
              id: invite.guestId,
              code: invite.code,
              name: invite.name,
              type: invite.type,
              table: invite.table,
              qrToken: invite.qrToken,
              rsvp: invite.rsvp,
            }}
            eventInfo={eventInfo || {}}
            qrDataUrl={qrDataUrl}
          />
        </div>
      </div>
    );
  }

  // State: Confirmed NON -> Strict lock: NO part of the invitation or QR is accessible
  if (invite.locked && invite.rsvp !== 'Oui') {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6">
        <main className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <XCircle className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-serif-display text-xl font-bold">Réponse enregistrée : NON</h1>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              Merci <strong>{invite.name}</strong> ({invite.code}). Votre réponse a bien été enregistrée auprès de{' '}
              {eventInfo?.coupleNames || 'Jennifer & Arnold'}.
            </p>
          </div>
          {invite.message && (
            <p className="rounded-xl bg-stone-50 dark:bg-stone-900 p-3 text-xs italic text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-800">
              « {invite.message} »
            </p>
          )}
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/70 p-3.5 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0 text-stone-400" aria-hidden="true" />
            <span>
              Suite à votre indisponibilité, le QR code et l&apos;ensemble de l&apos;invitation restent verrouillés.
            </span>
          </div>
        </main>
      </div>
    );
  }

  // State: Expired (2 days before wedding) before confirmation -> Strict lock, no invitation details shown
  if (linkExpired) {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6">
        <main className="w-full max-w-md rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-serif-display text-xl font-bold text-stone-900 dark:text-stone-100">
              Lien RSVP expiré
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              Le délai de confirmation pour <strong>{invite.name}</strong> ({invite.code}) est clôturé depuis le{' '}
              <strong>{deadlineLabel}</strong> (2 jours avant la date du mariage).
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-3.5 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Le QR code et l&apos;invitation ne sont plus accessibles. Contactez les organisateurs pour toute demande.
            </span>
          </div>
        </main>
      </div>
    );
  }

  // State: Unanswered & active -> Minimal confirmation form ONLY (QR & invitation completely locked & hidden)
  return (
    <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6">
      <main className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#7d0a0a] dark:text-[#e8d48b]">
            Confirmation de présence · {invite.code}
          </div>
          <h1 className="font-script text-4xl sm:text-5xl text-stone-900 dark:text-stone-100">
            {eventInfo?.coupleNames || 'Jennifer & Arnold'}
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            Délai de réponse : avant le <strong>{deadlineLabel}</strong> (2 jours avant le mariage)
          </p>
        </div>

        {/* Locked notice: QR & entire invitation locked until OUI */}
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <span>
            Votre <strong>invitation complète</strong> (lieux, programme, calendrier) et votre{' '}
            <strong>QR code d&apos;accès</strong> sont actuellement verrouillés. Ils seront automatiquement activés dès
            que vous confirmerez par <strong>OUI</strong>.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">Invité(e)</label>
            <input
              type="text"
              value={invite.name}
              disabled
              className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 px-3 text-sm font-semibold opacity-85"
            />
          </div>

          {invite.phoneHash && (
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">
                Numéro de téléphone (vérification d&apos;identité) *
              </label>
              <input
                type="tel"
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="+243..."
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
          )}

          <div>
            <span className="block text-xs font-semibold text-stone-500 mb-2">Votre présence *</span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAnswer('Oui')}
                aria-pressed={answer === 'Oui'}
                className={`min-h-[48px] rounded-xl border-2 font-bold text-sm transition cursor-pointer ${
                  answer === 'Oui'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                    : 'border-stone-200 dark:border-stone-700'
                }`}
              >
                OUI, je confirme
              </button>
              <button
                type="button"
                onClick={() => setAnswer('Non')}
                aria-pressed={answer === 'Non'}
                className={`min-h-[48px] rounded-xl border-2 font-bold text-sm transition cursor-pointer ${
                  answer === 'Non'
                    ? 'border-red-600 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300'
                    : 'border-stone-200 dark:border-stone-700'
                }`}
              >
                NON, empêché(e)
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">
              Mot pour les mariés (optionnel)
            </label>
            <textarea
              rows={3}
              maxLength={450}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Vos vœux ou précisions..."
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 text-sm"
            />
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-semibold text-red-600 dark:text-red-400">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={!answer || submitting}
            className="w-full min-h-[46px] rounded-xl bg-[#7d0a0a] dark:bg-[#c9a227] text-white dark:text-stone-950 font-bold text-sm hover:opacity-90 disabled:opacity-40 transition cursor-pointer"
          >
            {submitting ? 'Enregistrement...' : 'Confirmer ma réponse'}
          </button>
          <p className="text-center text-[11px] text-stone-500">
            Seul l&apos;invité peut confirmer sa présence. Un seul envoi est autorisé.
          </p>
        </form>
      </main>
    </div>
  );
}
