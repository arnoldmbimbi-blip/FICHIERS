import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import QRCode from 'qrcode';
import { doc, getDoc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Clock, FileDown, HelpCircle, Lock, Phone, Send, ShieldAlert, XCircle } from 'lucide-react';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { PageScreenSkeleton } from '../components/SkeletonLoader';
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
    return <PageScreenSkeleton />;
  }

  if (!invite) {
    return (
      <div className="min-h-dvh flex items-center justify-center acm-canvas text-[#171515] dark:text-[#F4EDE5] p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full acm-modal p-8 text-center space-y-3"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#B88952]/15 text-[#B88952]">
            <HelpCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-luxury-title text-xl font-bold">{t('pub.notFoundTitle')}</h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('pub.notFoundMsg', { code: normalizedCode })}
          </p>
        </motion.div>
      </div>
    );
  }

  // State: 12h after the event date -> Invitation disappears completely and displays "ÉVÉNEMENT EXPIRÉ"
  if (eventExpired) {
    return (
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md acm-modal !border-red-200 dark:!border-red-900 p-7 text-center space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-100 to-red-200/70 dark:from-red-950/75 dark:to-red-900/40 text-red-700 dark:text-red-300">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#6D5145] dark:text-[#D9B8A7]">
              {eventInfo?.coupleNames || 'Jennifer & Arnold'}
            </div>
            <h1 className="font-luxury-title text-2xl font-bold tracking-wide text-red-700 dark:text-red-400">
              {t('pub.eventExpiredTitle')}
            </h1>
            <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
              {t('pub.eventExpiredDesc', { expDate: eventExpLabel })}
            </p>
          </div>
          <div className="rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/50 bg-[#F4EDE5]/60 dark:bg-[#171515]/70 p-3.5 text-xs text-[#6D5145] dark:text-[#D9B8A7] flex items-center justify-center gap-2">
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
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md acm-modal !border-[#B88952]/50 p-7 text-center space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#B88952]/15 text-[#B88952]">
            <Lock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-luxury-title text-xl font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('pub.noPhoneTitle')}
            </h1>
            <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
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
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22 }}
          className="w-full max-w-md acm-modal p-6 sm:p-8 space-y-5"
        >
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl acm-gold-gradient text-[#171515] shadow-md">
              <Lock className="h-7 w-7" aria-hidden="true" />
            </div>
            <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#B88952] dark:text-[#D9B8A7]">
              {eventInfo?.coupleNames || 'Jennifer & Arnold'} · {invite.code}
            </div>
            <h1 className="font-luxury-title text-xl font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('pub.waGateTitle')}
            </h1>
            <p className="text-xs sm:text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
              {t('pub.waGateDesc')}
            </p>
          </div>

          <form onSubmit={handleVerifyPhone} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1.5">
                {t('pub.waGateLabel')}
              </label>
              <div className="relative">
                <Phone className="h-4 w-4 text-[#B88952] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="tel"
                  required
                  value={gatePhone}
                  onChange={(e) => {
                    setGatePhone(e.target.value);
                    if (gateError) setGateError('');
                  }}
                  placeholder="+243..."
                  className="acm-input !pl-9"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">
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

  // State: Confirmed OUI -> Invitation & QR unlocked until 12h after the event date (InvitationSheet kept strictly intact)
  if (invite.locked && invite.rsvp === 'Oui') {
    return (
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] py-6 px-3 sm:px-6 print:bg-white print:p-0">
        <div className="mx-auto max-w-xl space-y-5 print:max-w-none">
          <div className="no-print flex justify-end">
            <LanguageSwitcher />
          </div>

          {/* Confirmation & Actions Toolbar */}
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="no-print acm-modal !border-emerald-300/70 dark:!border-emerald-900 p-5 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-100 to-emerald-200/70 dark:from-emerald-950/75 dark:to-emerald-900/40 text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h1 className="font-luxury-title text-lg sm:text-xl font-bold text-[#171515] dark:text-[#F4EDE5]">
                  {t('pub.confirmedTitle')}
                </h1>
                <p className="text-xs sm:text-sm text-[#6D5145] dark:text-[#D9B8A7] mt-0.5">
                  {t('pub.confirmedDesc', { name: invite.name, code: invite.code })}
                </p>
                <p className="text-[11px] text-emerald-700 dark:text-emerald-300 font-medium mt-1">
                  {t('pub.validUntilNote', { expDate: eventExpLabel })}
                </p>
                {invite.message && (
                  <p className="mt-2 rounded-xl bg-[#F4EDE5]/70 dark:bg-[#171515]/70 px-3 py-2 text-xs italic text-[#6D5145] dark:text-[#D9B8A7] border border-[#D9B8A7]/50 dark:border-[#6D5145]/45">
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
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md acm-modal p-7 text-center space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-100 to-red-200/70 dark:from-red-950/75 dark:to-red-900/40 text-red-700 dark:text-red-300">
            <XCircle className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-luxury-title text-xl font-bold">{t('pub.declinedTitle')}</h1>
            <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
              {t('pub.declinedDesc', {
                name: invite.name,
                code: invite.code,
                couple: eventInfo?.coupleNames || 'Jennifer & Arnold',
              })}
            </p>
          </div>
          {invite.message && (
            <p className="rounded-xl bg-[#F4EDE5]/70 dark:bg-[#171515]/70 p-3 text-xs italic text-[#6D5145] dark:text-[#D9B8A7] border border-[#D9B8A7]/50 dark:border-[#6D5145]/45">
              « {invite.message} »
            </p>
          )}
          <div className="rounded-xl border border-[#D9B8A7]/50 dark:border-[#6D5145]/50 bg-[#F4EDE5]/60 dark:bg-[#171515]/70 p-3.5 text-xs text-[#6D5145] dark:text-[#D9B8A7] flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('pub.declinedLocked')}</span>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: Expired (2 days before wedding) before confirmation -> Strict lock, no invitation details shown
  if (linkExpired) {
    return (
      <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.main
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="w-full max-w-md acm-modal !border-red-200 dark:!border-red-900 p-7 text-center space-y-4"
        >
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-red-50 to-red-100 dark:from-red-950/75 dark:to-red-900/40 text-red-700 dark:text-red-300">
            <Clock className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-luxury-title text-xl font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('pub.expiredTitle')}
            </h1>
            <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
              {t('pub.expiredDesc', { name: invite.name, code: invite.code, deadline: deadlineLabel })}
            </p>
          </div>
          <div className="rounded-xl border border-[#D9B8A7]/50 dark:border-[#6D5145]/50 bg-[#F4EDE5]/60 dark:bg-[#171515]/70 p-3.5 text-xs text-[#6D5145] dark:text-[#D9B8A7] flex items-center justify-center gap-2">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{t('pub.expiredLocked')}</span>
          </div>
        </motion.main>
      </div>
    );
  }

  // State: Unanswered & active -> Confirmation de présence form with WhatsApp verification, OUI/NON buttons, message field & Envoyer button
  return (
    <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex items-center justify-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4">
        <LanguageSwitcher />
      </div>
      <motion.main
        initial={{ opacity: 0, y: 12, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.22 }}
        className="w-full max-w-lg acm-modal p-6 sm:p-8 space-y-6"
      >
        <div className="text-center space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#B88952] dark:text-[#D9B8A7]">
            {t('pub.formHeader', { code: invite.code })}
          </div>
          <h1 className="font-script text-4xl sm:text-5xl text-[#171515] dark:text-[#F4EDE5]">
            {eventInfo?.coupleNames || 'Jennifer & Arnold'}
          </h1>
          <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('pub.deadlineInfo', { deadline: deadlineLabel })}
          </p>
        </div>

        {/* Locked notice: QR & entire invitation locked until OUI */}
        <div className="rounded-xl border border-[#B88952]/40 bg-[#B88952]/10 p-3.5 flex items-start gap-2.5 text-xs text-[#6D5145] dark:text-[#F4EDE5]">
          <Lock className="h-4 w-4 shrink-0 mt-0.5 text-[#B88952]" aria-hidden="true" />
          <span>{t('pub.lockedNotice')}</span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
              {t('pub.guestLabel')}
            </label>
            <input
              type="text"
              value={invite.name}
              disabled
              className="acm-input font-semibold opacity-85 bg-[#F4EDE5]/70 dark:bg-[#29211F]"
            />
          </div>

          {!isPhoneVerified && (
            <div>
              <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                {t('pub.phoneVerify')}
              </label>
              <div className="relative">
                <Phone className="h-4 w-4 text-[#B88952] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  type="tel"
                  required
                  value={phoneInput}
                  onChange={(e) => {
                    setPhoneInput(e.target.value);
                    if (errorMsg) setErrorMsg('');
                  }}
                  placeholder="+243..."
                  className="acm-input !pl-9"
                />
              </div>
              <p className="mt-1 text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">{t('pub.waGateNote')}</p>
            </div>
          )}

          <div>
            <span className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-2">
              {t('pub.presenceLabel')}
            </span>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAnswer('Oui')}
                aria-pressed={answer === 'Oui'}
                className={`min-h-[48px] rounded-xl border-2 font-bold text-sm transition-all active:scale-[0.98] cursor-pointer ${
                  answer === 'Oui'
                    ? 'border-emerald-600 bg-gradient-to-b from-emerald-50 to-emerald-100/80 dark:from-emerald-950/70 dark:to-emerald-950/35 text-emerald-800 dark:text-emerald-300 shadow-xs'
                    : 'border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] hover:border-emerald-500'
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
                    ? 'border-red-600 bg-gradient-to-b from-red-50 to-red-100/80 dark:from-red-950/70 dark:to-red-950/35 text-red-800 dark:text-red-300 shadow-xs'
                    : 'border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] hover:border-red-500'
                }`}
              >
                {t('pub.noBtn')}
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
              {t('pub.messageLabel')}
            </label>
            <textarea
              rows={3}
              maxLength={450}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('pub.messagePlaceholder')}
              className="acm-input !min-h-[88px] py-2.5"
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
          <p className="text-center text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">{t('pub.footerNote')}</p>
        </form>
      </motion.main>
    </div>
  );
}
