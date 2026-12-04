import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import QRCode from 'qrcode';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Clock, FileDown, HelpCircle, Lock, Phone, Send, ShieldAlert, XCircle } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { useLanguage } from '../context/LanguageContext';
import { db, sha256Digits } from '../firebase';
import {
  buildQRPayload,
  formatEventExpiration,
  formatRsvpDeadline,
  getRsvpDeadlineDate,
  isEventExpired,
  isRsvpLinkExpired,
  PublicEventInfo,
  RsvpInvite,
} from '../types';
import { InvitationSheet, generateSinglePageInvitationPdf } from '../components/InvitationSheet';
import { playRsvpNotificationSound } from '../utils/sounds';

const WA_VERIFIED_PREFIX = 'acm_wa_verified_';

export function PublicRSVP({ inviteCode }: { inviteCode: string }) {
  const { lang, t } = useLanguage();
  const [loading, setLoading] = useState(true);
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [invite, setInvite] = useState<RsvpInvite | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());

  const normalizedCode = inviteCode.trim().toUpperCase();

  const [verifiedHash, setVerifiedHash] = useState<string>(() => {
    try {
      return localStorage.getItem(`${WA_VERIFIED_PREFIX}${normalizedCode}`) || '';
    } catch {
      return '';
    }
  });
  const [gatePhone, setGatePhone] = useState('');
  const [gateError, setGateError] = useState('');
  const [verifyingGate, setVerifyingGate] = useState(false);

  const [phoneInput, setPhoneInput] = useState('');
  const [answer, setAnswer] = useState<'Oui' | 'Non' | ''>('');
  const [message, setMessage] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const sheetRef = useRef<HTMLElement | null>(null);

  // Refresh current clock every 30s so 12h post-event expiration triggers automatically
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let active = true;
    try {
      setVerifiedHash(localStorage.getItem(`${WA_VERIFIED_PREFIX}${normalizedCode}`) || '');
    } catch {
      setVerifiedHash('');
    }
    setGatePhone('');
    setGateError('');
    setPhoneInput('');
    setErrorMsg('');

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

  const eventDate = eventInfo?.eventDate || '24 - 12 - 2026';
  const deadlineLabel = formatRsvpDeadline(eventDate, lang);
  const eventExpLabel = formatEventExpiration(eventDate, lang);
  const eventExpired = isEventExpired(eventDate, now);

  const isPhoneVerified = Boolean(
    invite?.phoneHash && verifiedHash && verifiedHash === invite.phoneHash,
  );
  const isActivated = Boolean(
    !eventExpired && isPhoneVerified && invite && invite.locked && invite.rsvp === 'Oui',
  );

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

  const getInviteExpiresDate = (): Date => {
    const rawExp = invite?.expiresAt as { toDate?: () => Date } | undefined;
    if (rawExp && typeof rawExp.toDate === 'function') {
      return rawExp.toDate();
    }
    return getRsvpDeadlineDate(eventDate);
  };

  const linkExpired = Boolean(
    invite && (isRsvpLinkExpired(eventDate, now) || now.getTime() >= getInviteExpiresDate().getTime()),
  );

  const handleVerifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite || !invite.phoneHash) return;
    setGateError('');
    setVerifyingGate(true);
    try {
      const enteredHash = await sha256Digits(gatePhone);
      if (!enteredHash || enteredHash !== invite.phoneHash) {
        setGateError(t('pub.waGateErr'));
        return;
      }
      try {
        localStorage.setItem(`${WA_VERIFIED_PREFIX}${invite.code}`, enteredHash);
      } catch {
        // ignore storage restrictions
      }
      setVerifiedHash(enteredHash);
    } finally {
      setVerifyingGate(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invite || !answer) return;
    if (eventExpired || linkExpired) {
      setErrorMsg(t('pub.errExpired', { deadline: deadlineLabel }));
      return;
    }
    if (!invite.phoneHash) {
      setErrorMsg(t('pub.noPhoneDesc', { code: invite.code }));
      return;
    }
    setErrorMsg('');

    // Verify WhatsApp phone number against the registered list hash
    const activeHash = isPhoneVerified ? verifiedHash : await sha256Digits(phoneInput);
    if (!activeHash || activeHash !== invite.phoneHash) {
      setErrorMsg(t('pub.waGateErr'));
      return;
    }

    try {
      localStorage.setItem(`${WA_VERIFIED_PREFIX}${invite.code}`, activeHash);
    } catch {
      // ignore storage restrictions
    }
    setVerifiedHash(activeHash);

    setSubmitting(true);
    try {
      const submitNow = new Date();
      const rsvpDate = submitNow.toISOString().slice(0, 10);
      const rsvpTime = submitNow.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const invitationActive = answer === 'Oui';

      await updateDoc(doc(db, 'rsvpInvites', invite.code), {
        rsvp: answer,
        message: message.trim(),
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
        submittedPhoneHash: activeHash,
        updatedAt: serverTimestamp(),
      });

      playRsvpNotificationSound(answer === 'Oui' ? 'yes' : 'no');

      setInvite({
        ...invite,
        rsvp: answer,
        message: message.trim(),
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
        submittedPhoneHash: activeHash,
      });
    } catch {
      setErrorMsg(t('pub.errSubmit'));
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
        { sheetElement: sheetRef.current, lang },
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
      <div className="min-h-dvh flex items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-8 text-center shadow-xl space-y-3"
        >
          <HelpCircle className="h-10 w-10 mx-auto text-[#c9a227]" aria-hidden="true" />
          <h1 className="font-serif-display text-xl font-bold">{t('pub.notFoundTitle')}</h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('pub.notFoundMsg', { code: normalizedCode })}
          </p>
        </motion.div>
      </div>
    );
  }

  // State: 12h after the event date -> Invitation disappears completely and displays "ÉVÉNEMENT EXPIRÉ"
  if (eventExpired) {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-stone-500 dark:text-stone-400">
              {eventInfo?.coupleNames || 'Jennifer & Arnold'}
            </div>
            <h1 className="font-serif-display text-2xl font-bold tracking-wide text-red-700 dark:text-red-400">
              {t('pub.eventExpiredTitle')}
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {t('pub.eventExpiredDesc', { expDate: eventExpLabel })}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-3.5 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('pub.eventExpiredLocked')}</span>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: No authorized WhatsApp phone registered on the sending list -> Always locked
  if (!invite.phoneHash) {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl border border-amber-200 dark:border-amber-900 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300">
            <Lock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-serif-display text-xl font-bold text-stone-900 dark:text-stone-100">
              {t('pub.noPhoneTitle')}
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {t('pub.noPhoneDesc', { code: invite.code })}
            </p>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: Already answered/locked, and opened on a device not yet verified -> Anti-transfer WhatsApp Verification Gate
  if (invite.locked && !isPhoneVerified) {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22 }}
          className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-6 sm:p-8 shadow-2xl space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-[#9c7914] dark:text-[#e8d48b]">
              <Lock className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#7d0a0a] dark:text-[#e8d48b]">
              {eventInfo?.coupleNames || 'Jennifer & Arnold'} · {invite.code}
            </div>
            <h1 className="font-serif-display text-xl font-bold text-stone-900 dark:text-stone-100">
              {t('pub.waGateTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {t('pub.waGateDesc')}
            </p>
          </div>

          <form onSubmit={handleVerifyPhone} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1.5">
                {t('pub.waGateLabel')}
              </label>
              <div className="relative">
                <Phone className="h-4 w-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="tel"
                  required
                  value={gatePhone}
                  onChange={(e) => {
                    setGatePhone(e.target.value);
                    if (gateError) setGateError('');
                  }}
                  placeholder="+243..."
                  className="w-full min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 pl-9 pr-3 text-sm"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                {t('pub.waGateNote')}
              </p>
            </div>

            {gateError && (
              <div
                role="alert"
                className="rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/40 p-3 flex items-start gap-2 text-xs font-semibold text-red-700 dark:text-red-300"
              >
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{gateError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={verifyingGate || !gatePhone.trim()}
              className="btn-crimson w-full !min-h-[46px] text-sm"
            >
              <Lock className="h-4 w-4" aria-hidden="true" />
              {t('pub.waGateBtn')}
            </button>
          </form>
        </motion.main>
      </div>
    );
  }

  // State: Confirmed OUI -> Invitation & QR unlocked until 12h after the event date
  if (invite.locked && invite.rsvp === 'Oui') {
    return (
      <div className="min-h-dvh bg-[#f4efe6] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 py-6 px-3 sm:px-6 print:bg-white print:p-0">
        <div className="mx-auto max-w-xl space-y-5 print:max-w-none">
          <div className="no-print flex justify-end">
            <LanguageSwitcher />
          </div>

          {/* Confirmation & Actions Toolbar */}
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="no-print rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-[#1b1916] p-5 shadow-lg space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="font-serif-display text-lg sm:text-xl font-bold text-stone-900 dark:text-stone-100">
                  {t('pub.confirmedTitle')}
                </h1>
                <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400 mt-0.5">
                  {t('pub.confirmedDesc', { name: invite.name, code: invite.code })}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mt-1">
                  {t('pub.validUntilNote', { expDate: eventExpLabel })}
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
                className="btn-crimson min-w-[240px] !min-h-[44px] !px-6 text-xs sm:text-sm"
              >
                <FileDown className="h-4 w-4" aria-hidden="true" />
                {exportingPdf ? t('pub.generating') : t('pub.downloadPdf')}
              </button>
            </div>
          </motion.div>

          {/* Activated Full Invitation & QR Pass */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, delay: 0.08 }}
          >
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
              lang={lang}
            />
          </motion.div>
        </div>
      </div>
    );
  }

  // State: Confirmed NON -> Strict lock: NO part of the invitation or QR is accessible
  if (invite.locked && invite.rsvp !== 'Oui') {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <XCircle className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-serif-display text-xl font-bold">{t('pub.declinedTitle')}</h1>
            <p className="text-sm text-stone-600 dark:text-stone-400">
              {t('pub.declinedDesc', {
                name: invite.name,
                code: invite.code,
                couple: eventInfo?.coupleNames || 'Jennifer & Arnold',
              })}
            </p>
          </div>
          {invite.message && (
            <p className="rounded-xl bg-stone-50 dark:bg-stone-900 p-3 text-xs italic text-stone-700 dark:text-stone-300 border border-stone-200 dark:border-stone-800">
              « {invite.message} »
            </p>
          )}
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/70 p-3.5 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0 text-stone-400" aria-hidden="true" />
            <span>{t('pub.declinedLocked')}</span>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: Expired (2 days before wedding) before confirmation -> Strict lock, no invitation details shown
  if (linkExpired) {
    return (
      <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-[#1b1916] p-7 text-center shadow-2xl space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-serif-display text-xl font-bold text-stone-900 dark:text-stone-100">
              {t('pub.expiredTitle')}
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {t('pub.expiredDesc', { name: invite.name, code: invite.code, deadline: deadlineLabel })}
            </p>
          </div>
          <div className="rounded-xl border border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900 p-3.5 text-xs text-stone-500 dark:text-stone-400 flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('pub.expiredLocked')}</span>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: Unanswered & active -> Confirmation de présence form with WhatsApp verification, OUI/NON buttons, message field & Envoyer button
  return (
    <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex items-center justify-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4">
        <LanguageSwitcher />
      </div>
      <motion.main
        initial={{ opacity: 0, y: 12, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
        className="w-full max-w-lg rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-6 sm:p-8 shadow-2xl space-y-6"
      >
        <div className="text-center space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#7d0a0a] dark:text-[#e8d48b]">
            {t('pub.formHeader', { code: invite.code })}
          </div>
          <h1 className="font-script text-4xl sm:text-5xl text-stone-900 dark:text-stone-100">
            {eventInfo?.coupleNames || 'Jennifer & Arnold'}
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {t('pub.deadlineInfo', { deadline: deadlineLabel })}
          </p>
        </div>

        {/* Locked notice: QR & entire invitation locked until OUI */}
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" aria-hidden="true" />
          <span>{t('pub.lockedNotice')}</span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">{t('pub.guestLabel')}</label>
            <input
              type="text"
              value={invite.name}
              disabled
              className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-100 dark:bg-stone-800 px-3 text-sm font-semibold opacity-85"
            />
          </div>

          {!isPhoneVerified && (
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">{t('pub.phoneVerify')}</label>
              <div className="relative">
                <Phone className="h-4 w-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="+243..."
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 pl-9 pr-3 text-sm"
                />
              </div>
              <p className="mt-1 text-[11px] text-stone-500 dark:text-stone-400">{t('pub.waGateNote')}</p>
            </div>
          )}

          <div>
            <span className="block text-xs font-semibold text-stone-500 mb-2">{t('pub.presenceLabel')}</span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAnswer('Oui')}
                aria-pressed={answer === 'Oui'}
                className={`min-h-[48px] rounded-xl border-2 font-bold text-sm transition-all active:scale-[0.98] cursor-pointer ${
                  answer === 'Oui'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'border-stone-200 dark:border-stone-700 hover:border-emerald-300'
                }`}
              >
                {t('pub.yesBtn')}
              </button>
              <button
                type="button"
                onClick={() => setAnswer('Non')}
                aria-pressed={answer === 'Non'}
                className={`min-h-[48px] rounded-xl border-2 font-bold text-sm transition-all active:scale-[0.98] cursor-pointer ${
                  answer === 'Non'
                    ? 'border-red-600 bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 shadow-xs'
                    : 'border-stone-200 dark:border-stone-700 hover:border-red-300'
                }`}
              >
                {t('pub.noBtn')}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-stone-500 mb-1">{t('pub.messageLabel')}</label>
            <textarea
              rows={3}
              maxLength={450}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('pub.messagePlaceholder')}
              className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 text-sm"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/40 p-3 flex items-start gap-2 text-xs font-semibold text-red-700 dark:text-red-300"
            >
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={!answer || submitting}
            className="btn-crimson w-full !min-h-[46px] text-sm"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            {submitting ? t('pub.submitting') : t('pub.submitBtn')}
          </button>
          <p className="text-center text-[11px] text-stone-500">{t('pub.footerNote')}</p>
        </form>
      </motion.main>
    </div>
  );
}


