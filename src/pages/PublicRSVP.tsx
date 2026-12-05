import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import QRCode from 'qrcode';
import { doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { CheckCircle2, Clock, Eye, FileDown, HelpCircle, Lock, MapPin, Navigation, Phone, QrCode, Send, ShieldAlert, Sparkles, XCircle } from 'lucide-react';
import { FestiveCelebration } from '../components/FestiveCelebration';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { RsvpAudioPlayer, RsvpAudioPlayerHandle } from '../components/RsvpAudioPlayer';
import { PageScreenSkeleton } from '../components/SkeletonLoader';
import { VenueMap } from '../components/VenueMap';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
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
import {
  fetchServerPublicEvent,
  readLocalPublicEvent,
  subscribeLocalPublicEvent,
  writeLocalPublicEvent,
} from '../utils/localSettingsSync';

const WA_VERIFIED_PREFIX = 'acm_wa_verified_';

export function PublicRSVP({ inviteCode }: { inviteCode: string }) {
  const { lang, t } = useLanguage();
  const { isDark } = useWedding();
  const [loading, setLoading] = useState(true);
  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(() => readLocalPublicEvent());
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
  const [justConfirmedReveal, setJustConfirmedReveal] = useState(false);
  const [revealStage, setRevealStage] = useState<1 | 2 | 3 | 4>(4);
  const [showCelebration, setShowCelebration] = useState(false);
  const [typedPhoneHash, setTypedPhoneHash] = useState('');
  const [couplePhotoError, setCouplePhotoError] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const sheetRef = useRef<HTMLElement | null>(null);
  const playerRef = useRef<RsvpAudioPlayerHandle | null>(null);

  useEffect(() => {
    let active = true;
    if (!phoneInput.trim()) {
      setTypedPhoneHash('');
      return;
    }
    sha256Digits(phoneInput)
      .then((h) => {
        if (active) setTypedPhoneHash(h);
      })
      .catch(() => {
        if (active) setTypedPhoneHash('');
      });
    return () => {
      active = false;
    };
  }, [phoneInput]);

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
    setJustConfirmedReveal(false);
    setRevealStage(4);
    setShowCelebration(false);

    if (!normalizedCode || !/^[a-zA-Z0-9_-]{1,128}$/.test(normalizedCode)) {
      setInvite(null);
      setLoading(false);
      return;
    }

    let evSettled = false;
    let invSettled = false;
    let firestoreEventArrived = false;
    const maybeDone = () => {
      if (active && evSettled && invSettled) {
        setLoading(false);
      }
    };

    const unsubLocalEvent = subscribeLocalPublicEvent((localEv) => {
      if (!active) return;
      setEventInfo(localEv);
      evSettled = true;
      maybeDone();
    });

    fetchServerPublicEvent()
      .then((serverEv) => {
        if (!active) return;
        if (serverEv && !firestoreEventArrived) {
          setEventInfo(serverEv);
          writeLocalPublicEvent(serverEv);
        }
        evSettled = true;
        maybeDone();
      })
      .catch(() => {
        evSettled = true;
        maybeDone();
      });

    const unsubEvent = onSnapshot(
      doc(db, 'publicEvent', 'main'),
      (snap) => {
        if (!active) return;
        if (snap.exists()) {
          if (!snap.metadata.fromCache) {
            firestoreEventArrived = true;
          }
          const ev = snap.data() as PublicEventInfo;
          setEventInfo(ev);
          writeLocalPublicEvent(ev);
        }
        evSettled = true;
        maybeDone();
      },
      () => {
        evSettled = true;
        maybeDone();
      },
    );

    const unsubInvite = onSnapshot(
      doc(db, 'rsvpInvites', normalizedCode),
      (snap) => {
        if (!active) return;
        if (snap.exists()) {
          setInvite(snap.data() as RsvpInvite);
        } else {
          setInvite(null);
        }
        invSettled = true;
        maybeDone();
      },
      () => {
        invSettled = true;
        maybeDone();
      },
    );

    return () => {
      active = false;
      unsubLocalEvent();
      unsubEvent();
      unsubInvite();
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
    !eventExpired &&
      isPhoneVerified &&
      invite &&
      invite.locked &&
      invite.rsvp === 'Oui' &&
      invite.invitationActive,
  );

  // Orchestrate the 4-stage reveal sequence after a fresh OUI confirmation
  useEffect(() => {
    if (!justConfirmedReveal || !isActivated) return;
    if (prefersReducedMotion) {
      setRevealStage(4);
      setShowCelebration(true);
      return;
    }
    setRevealStage(1);
    const t2 = window.setTimeout(() => {
      setRevealStage(2);
      setShowCelebration(true);
    }, 220);
    const t3 = window.setTimeout(() => {
      setRevealStage(3);
    }, 900);
    const t4 = window.setTimeout(() => {
      setRevealStage(4);
    }, 1450);

    return () => {
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [justConfirmedReveal, isActivated, prefersReducedMotion]);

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

    // Synchronously unlock audio playback inside user gesture before any await on iOS/Chrome
    const syncCandidateHash = isPhoneVerified ? verifiedHash : typedPhoneHash;
    const hasConfiguredMusic = Boolean(eventInfo?.rsvpMusicEnabled && eventInfo?.rsvpMusicUrl);
    if (
      answer === 'Oui' &&
      hasConfiguredMusic &&
      syncCandidateHash &&
      syncCandidateHash === invite.phoneHash
    ) {
      playerRef.current?.primeForConfirmation();
    }

    // Verify WhatsApp phone number against the registered list hash
    const activeHash = isPhoneVerified ? verifiedHash : typedPhoneHash || (await sha256Digits(phoneInput));
    if (!activeHash || activeHash !== invite.phoneHash) {
      playerRef.current?.abortPrime();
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

      const safeMessage = message.trim().slice(0, 500);

      await updateDoc(doc(db, 'rsvpInvites', invite.code), {
        rsvp: answer,
        message: safeMessage,
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
        submittedPhoneHash: activeHash,
        updatedAt: serverTimestamp(),
      });

      if (answer === 'Oui' && invitationActive && !eventExpired) {
        if (hasConfiguredMusic) {
          playerRef.current?.startAfterConfirmation();
        } else {
          playRsvpNotificationSound('yes');
        }
        setJustConfirmedReveal(true);
        setRevealStage(1);
      } else {
        playerRef.current?.abortPrime();
        playRsvpNotificationSound('no');
        setJustConfirmedReveal(false);
        setShowCelebration(false);
      }

      setInvite({
        ...invite,
        rsvp: answer,
        message: safeMessage,
        locked: true,
        invitationActive,
        rsvpDate,
        rsvpTime,
        submittedPhoneHash: activeHash,
      });
    } catch {
      playerRef.current?.abortPrime();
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

  const couplePhoto = eventInfo?.photoUrl || eventInfo?.venuePhotoUrl || '';

  useEffect(() => {
    setCouplePhotoError(false);
  }, [couplePhoto]);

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

  const isConfirmedYes = Boolean(invite.locked && invite.rsvp === 'Oui');

  // State: Expired (2 days before wedding) before confirmation -> Strict lock, no invitation details shown
  if (!isConfirmedYes && linkExpired) {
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

  const coupleDisplayName = eventInfo?.coupleNames || 'Jennifer & Arnold';
  const monogram =
    coupleDisplayName
      .split('&')
      .map((part) => part.trim()[0] || '')
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'JA';
  const showActionsBar = isActivated && (!justConfirmedReveal || revealStage >= 4);
  const showRevealedInvitation = isActivated && (!justConfirmedReveal || revealStage >= 3);

  return (
    <div className="min-h-dvh acm-canvas text-[#171515] dark:text-[#F4EDE5] flex flex-col relative print:bg-white">
      <FestiveCelebration
        active={isConfirmedYes && isActivated && showCelebration}
        onComplete={() => setShowCelebration(false)}
      />

      {/* Persistent RSVP Title Bar with Mini Audio Player (keeps music unbroken across confirmation) */}
      <header className="no-print sticky top-0 z-30 acm-header-glass border-b border-[#B88952]/25 px-3 sm:px-6 py-2.5">
        <div className="mx-auto max-w-3xl flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            {couplePhoto && !couplePhotoError ? (
              <img
                src={couplePhoto}
                alt={coupleDisplayName}
                referrerPolicy="no-referrer"
                onError={() => setCouplePhotoError(true)}
                className="h-9 w-9 shrink-0 rounded-full object-cover border border-[#B88952]/80 shadow-xs"
              />
            ) : (
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#171515] via-[#6D5145] to-[#B88952] text-[#F4EDE5] font-script text-sm shadow-xs border border-[#B88952]/40">
                {monogram}
              </div>
            )}
            <div className="min-w-0">
              <div className="font-luxury-title text-xs sm:text-sm font-bold truncate text-[#171515] dark:text-[#F4EDE5]">
                {coupleDisplayName}
              </div>
              <div className="text-[10px] font-mono-code font-semibold tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                {invite.code}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            <RsvpAudioPlayer
              ref={playerRef}
              src={eventInfo?.rsvpMusicUrl}
              enabled={Boolean(eventInfo?.rsvpMusicEnabled)}
              title={eventInfo?.rsvpMusicTitle}
              defaultVolume={eventInfo?.rsvpMusicVolume}
            />
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      {isConfirmedYes ? (
        /* State: Confirmed OUI -> Invitation & QR unlocked (strictly respects invitationActive & expiration) */
        <div className="flex-1 py-6 px-3 sm:px-6 print:p-0">
          <div className="mx-auto max-w-xl space-y-5 print:max-w-none">
            {/* Stage 1 & 4: Confirmation & Actions Toolbar */}
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.3, ease: 'easeOut' }}
              className={`no-print acm-modal p-5 space-y-4 ${
                justConfirmedReveal
                  ? '!border-[#B88952]/70 shadow-[0_12px_36px_rgba(184,137,82,0.18)]'
                  : '!border-emerald-300/70 dark:!border-emerald-900'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-xs ${
                    justConfirmedReveal
                      ? 'acm-gold-gradient text-[#171515]'
                      : 'bg-gradient-to-br from-emerald-100 to-emerald-200/70 dark:from-emerald-950/75 dark:to-emerald-900/40 text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {justConfirmedReveal ? (
                    <Sparkles className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <h1 className="font-luxury-title text-lg sm:text-xl font-bold text-[#171515] dark:text-[#F4EDE5]">
                    {t('pub.confirmedTitle')}
                  </h1>
                  {justConfirmedReveal ? (
                    <p className="text-sm font-medium text-[#A66E4F] dark:text-[#E5BDA7] mt-1 leading-relaxed">
                      {t('pub.revealStep1Msg')}
                    </p>
                  ) : null}
                  <p className="text-xs sm:text-sm text-[#6D5145] dark:text-[#D9B8A7] mt-1">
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

              {!isActivated && (
                <div className="rounded-xl border border-[#B88952]/40 bg-[#B88952]/10 p-3 flex items-start gap-2.5 text-xs text-[#6D5145] dark:text-[#F4EDE5]">
                  <Lock className="h-4 w-4 shrink-0 mt-0.5 text-[#B88952]" aria-hidden="true" />
                  <span>{t('pub.lockedNotice')}</span>
                </div>
              )}

              <AnimatePresence>
                {showActionsBar && (
                  <motion.div
                    initial={justConfirmedReveal ? { opacity: 0, y: 8 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.35 }}
                    className="flex flex-wrap justify-center gap-2.5 pt-1"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById('rsvp-invitation-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }
                      className="btn-secondary !min-h-[44px] !px-4 text-xs sm:text-sm"
                    >
                      <Eye className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                      {t('pub.viewInviteBtn')}
                    </button>

                    <button
                      type="button"
                      disabled={exportingPdf}
                      onClick={handleDownloadPdf}
                      className="btn-crimson !min-h-[44px] !px-5 text-xs sm:text-sm"
                    >
                      <FileDown className="h-4 w-4" aria-hidden="true" />
                      {exportingPdf ? t('pub.generating') : t('pub.downloadInviteBtn')}
                    </button>

                    {Boolean(invite.qrToken) && (
                      <button
                        type="button"
                        onClick={() =>
                          document.getElementById('rsvp-qr-section')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        }
                        className="btn-secondary !min-h-[44px] !px-4 text-xs sm:text-sm"
                      >
                        <QrCode className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                        {t('pub.viewQrBtn')}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById('rsvp-itinerary')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                      }
                      className="btn-secondary !min-h-[44px] !px-4 text-xs sm:text-sm"
                    >
                      <Navigation className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                      {t('pub.itineraryBtn')}
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>

            {/* Stage 3: Luminous Progressive Invitation Reveal (only when isActivated is true) */}
            {isActivated && !showRevealedInvitation && (
              <motion.div
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                className="no-print acm-card p-8 text-center space-y-3 border border-[#B88952]/40"
              >
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl acm-gold-gradient text-[#171515] animate-pulse">
                  <Sparkles className="h-6 w-6" aria-hidden="true" />
                </div>
                <p className="font-luxury-title text-base font-bold text-[#171515] dark:text-[#F4EDE5]">
                  {t('pub.revealPreparing')}
                </p>
              </motion.div>
            )}

            {showRevealedInvitation && (
              <motion.div
                id="rsvp-invitation-card"
                initial={
                  justConfirmedReveal
                    ? { opacity: 0, y: 26, scale: 0.96 }
                    : { opacity: 1, y: 0, scale: 1 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: justConfirmedReveal ? 0.75 : 0.25, ease: [0.22, 1, 0.36, 1] }}
                className="relative scroll-mt-20"
              >
                {justConfirmedReveal && !prefersReducedMotion && (
                  <motion.div
                    aria-hidden="true"
                    initial={{ opacity: 0.85, x: '-100%' }}
                    animate={{ opacity: 0, x: '120%' }}
                    transition={{ duration: 1.3, ease: 'easeOut' }}
                    className="no-print pointer-events-none absolute inset-0 z-20 rounded-xl"
                    style={{
                      background:
                        'linear-gradient(110deg, transparent 25%, rgba(255, 226, 165, 0.42) 50%, transparent 75%)',
                    }}
                  />
                )}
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
            )}

            {/* Interactive Itinerary & Venues Map */}
            {showRevealedInvitation && (
              <motion.section
                id="rsvp-itinerary"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.14 }}
                className="no-print acm-card p-5 sm:p-6 space-y-4 scroll-mt-20"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#B88952]/15 text-[#B88952] border border-[#B88952]/30">
                    <MapPin className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
                      {t('pub.itineraryTitle')}
                    </h2>
                    <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80">
                      {t('pub.itinerarySubtitle')}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="rounded-xl border border-[#D9B8A7]/55 dark:border-[#6D5145]/50 bg-[#FAF5EF]/80 dark:bg-[#1E1918]/80 p-3.5 space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                      {t('pub.ceremonyTimeLabel', { time: eventInfo?.ceremonyTime || "12H00'" })}
                    </div>
                    <div className="text-sm font-bold text-[#171515] dark:text-[#F4EDE5]">
                      {eventInfo?.ceremonyPlace || 'Eglise M.I.R.E.I'}
                    </div>
                    <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
                      {eventInfo?.ceremonyAddress || 'Av. Kiese N°43 Ndjili Q9, Kinshasa'}
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#D9B8A7]/55 dark:border-[#6D5145]/50 bg-[#FAF5EF]/80 dark:bg-[#1E1918]/80 p-3.5 space-y-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                      {t('pub.partyTimeLabel', { time: eventInfo?.partyTime || "19H00'" })}
                    </div>
                    <div className="text-sm font-bold text-[#171515] dark:text-[#F4EDE5]">
                      {eventInfo?.partyPlace || eventInfo?.venue || 'Salle des fêtes EXODUS'}
                    </div>
                    <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
                      {eventInfo?.partyAddress || eventInfo?.address || 'Av. Ikelemba N°A10 C/KALAMU, Kinshasa'}
                    </div>
                  </div>
                </div>

                <VenueMap
                  ceremonyPlace={eventInfo?.ceremonyPlace}
                  ceremonyAddress={eventInfo?.ceremonyAddress}
                  ceremonyLat={eventInfo?.ceremonyLat}
                  ceremonyLng={eventInfo?.ceremonyLng}
                  partyPlace={eventInfo?.partyPlace || eventInfo?.venue}
                  partyAddress={eventInfo?.partyAddress || eventInfo?.address}
                  partyLat={eventInfo?.venueLat}
                  partyLng={eventInfo?.venueLng}
                  isDark={isDark}
                  showItineraryControls
                />
              </motion.section>
            )}
          </div>
        </div>
      ) : (
        /* State: Unanswered & active -> Confirmation de présence form */
        <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
          <motion.main
            initial={{ opacity: 0, y: 12, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={{ duration: 0.22 }}
            className="w-full max-w-lg acm-modal p-6 sm:p-8 space-y-6"
          >
            <div className="text-center space-y-2.5">
              {couplePhoto && !couplePhotoError && (
                <div className="mx-auto h-24 w-24 rounded-full p-0.5 bg-gradient-to-br from-[#F4EDE5] via-[#B88952] to-[#C98267] shadow-lg ring-4 ring-[#B88952]/15">
                  <img
                    src={couplePhoto}
                    alt={coupleDisplayName}
                    referrerPolicy="no-referrer"
                    onError={() => setCouplePhotoError(true)}
                    className="h-full w-full rounded-full object-cover"
                  />
                </div>
              )}
              <div className="text-[11px] font-bold uppercase tracking-[0.2em] text-[#B88952] dark:text-[#D9B8A7]">
                {t('pub.formHeader', { code: invite.code })}
              </div>
              <h1 className="font-script text-4xl sm:text-5xl text-[#171515] dark:text-[#F4EDE5]">
                {coupleDisplayName}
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
      )}
    </div>
  );
}
