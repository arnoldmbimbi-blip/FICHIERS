import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CheckCheck,
  Copy,
  FileDown,
  Globe,
  Lock,
  LockOpen,
  QrCode,
  CheckCircle2,
  XCircle,
  Clock,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { translateRsvpStatus } from '../i18n/translations';
import {
  formatRsvpDeadline,
  Guest,
  isRsvpLinkExpired,
  PUBLIC_HOSTING_URL,
  RsvpStatus,
} from '../types';
import { InvitationModal } from '../components/InvitationModal';
import { exportSimpleTablePdf } from '../utils/pdfReports';

export function RSVP() {
  const { guests, settings, upsertGuest, showToast, unseenRsvpIds, markRsvpSeen, markAllRsvpsSeen } = useWedding();
  const { lang, t } = useLanguage();
  const [filter, setFilter] = useState<'ALL' | 'NEW' | RsvpStatus>('ALL');
  const [inviteGuest, setInviteGuest] = useState<Guest | null>(null);
  const [usePublicHostingUrl, setUsePublicHostingUrl] = useState(true);

  const deadlineLabel = formatRsvpDeadline(settings.eventDate, lang);
  const rsvpExpired = isRsvpLinkExpired(settings.eventDate);
  const rsvpBaseUrl = usePublicHostingUrl
    ? PUBLIC_HOSTING_URL
    : `${window.location.origin}${window.location.pathname}`;

  const unseenSet = useMemo(() => new Set(unseenRsvpIds), [unseenRsvpIds]);
  const isGuestUnseen = (g: Guest) => unseenSet.has(g.id) || unseenSet.has(g.code);

  const counts = useMemo(
    () => ({
      oui: guests.filter((g) => g.rsvp === 'Oui').length,
      non: guests.filter((g) => g.rsvp === 'Non').length,
      wait: guests.filter((g) => g.rsvp === 'En attente').length,
      unseen: guests.filter((g) => unseenSet.has(g.id) || unseenSet.has(g.code)).length,
    }),
    [guests, unseenSet],
  );

  const filtered = useMemo(() => {
    const list = guests.filter((g) => {
      if (filter === 'ALL') return true;
      if (filter === 'NEW') return unseenSet.has(g.id) || unseenSet.has(g.code);
      return g.rsvp === filter;
    });
    // Sort unseen newly submitted RSVPs first for immediate visibility
    return [...list].sort((a, b) => {
      const au = unseenSet.has(a.id) || unseenSet.has(a.code) ? 1 : 0;
      const bu = unseenSet.has(b.id) || unseenSet.has(b.code) ? 1 : 0;
      return bu - au;
    });
  }, [guests, filter, unseenSet]);

  const getGuestCount = (type: Guest['type']) =>
    type === 'Couple' || type === 'Mariés' || type === 'Maries' ? 2 : 1;

  const handleExportYesPdf = () => {
    const yesGuests = guests.filter((g) => g.rsvp === 'Oui');
    if (yesGuests.length === 0) return showToast(t('rsvp.noConfirmedPdf'), 'error');
    const totalCount = yesGuests.reduce((sum, g) => sum + getGuestCount(g.type), 0);
    exportSimpleTablePdf(
      `${t('rsvp.confirmed')} — ${settings.coupleNames}`,
      `${yesGuests.length} (${totalCount} pers.) · ${settings.eventDate}`,
      [t('guests.colCode'), t('common.name'), t('guests.colTable'), t('rsvp.colCount')],
      yesGuests.map((g) => [
        g.code,
        g.name,
        g.table || '—',
        String(getGuestCount(g.type)),
      ]),
      lang === 'en' ? 'RSVP-Confirmed-List.pdf' : 'Liste-RSVP-Confirmes.pdf',
    );
    showToast(t('rsvp.pdfExported'), 'success');
  };

  const copyPublicLink = async (g: Guest) => {
    const url = `${rsvpBaseUrl}?rsvp=${encodeURIComponent(g.code)}`;
    await navigator.clipboard?.writeText(url);
    showToast(t('rsvp.linkCopied', { name: g.name }), 'gold');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {t('rsvp.title')}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('rsvp.subtitlePrefix')} <strong>{deadlineLabel}</strong> {t('rsvp.subtitleSuffix')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUsePublicHostingUrl((v) => !v)}
            className="btn-secondary text-xs"
          >
            <Globe className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
            {usePublicHostingUrl ? t('rsvp.domainPublic') : t('rsvp.domainPreview')}
          </button>
          <button
            type="button"
            onClick={handleExportYesPdf}
            className="btn-primary"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {t('rsvp.exportYesPdf')}
          </button>
        </div>
      </div>

      {/* New RSVP Alert Banner */}
      <AnimatePresence>
        {counts.unseen > 0 && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="rounded-2xl border border-rose-200 dark:border-rose-900/80 bg-rose-50/90 dark:bg-rose-950/35 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-rose-900 dark:text-rose-100">
              <BellRing className="h-4 w-4 text-rose-600 dark:text-rose-300 animate-pulse shrink-0" aria-hidden="true" />
              <span>{t('rsvp.newBannerTitle', { count: counts.unseen })}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                markAllRsvpsSeen();
                if (filter === 'NEW') setFilter('ALL');
                showToast(t('rsvp.allSeenToast'), 'info');
              }}
              className="btn-secondary !min-h-[34px] !px-3 text-xs border-rose-200 dark:border-rose-800"
            >
              <CheckCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              {t('rsvp.markAllSeen')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {rsvpExpired && (
        <div className="rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs sm:text-sm text-red-800 dark:text-red-200 flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t('rsvp.expiredNotice', { deadline: deadlineLabel })}</span>
        </div>
      )}

      {/* KPI cards */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('rsvp.confirmed')}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">{counts.oui}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('rsvp.pending')}</span>
            <Clock className="h-4 w-4 text-amber-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400">{counts.wait}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('rsvp.declined')}</span>
            <XCircle className="h-4 w-4 text-red-600" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-red-700 dark:text-red-400">{counts.non}</div>
        </div>
      </div>

      {/* Filter tabs */}
      <div className="flex flex-wrap gap-2">
        {(['ALL', 'NEW', 'Oui', 'En attente', 'Non'] as const).map((st) => {
          if (st === 'NEW' && counts.unseen === 0 && filter !== 'NEW') return null;
          return (
            <button
              key={st}
              type="button"
              onClick={() => setFilter(st)}
              className={`min-h-[40px] rounded-xl px-4 text-xs sm:text-sm font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
                filter === st
                  ? st === 'NEW'
                    ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                    : 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950 shadow-xs'
                  : 'bg-white dark:bg-[#1b1916] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:border-[#c9a227]'
              }`}
            >
              {st === 'ALL'
                ? t('rsvp.allTab', { count: guests.length })
                : st === 'NEW'
                  ? t('rsvp.newTab', { count: counts.unseen })
                  : translateRsvpStatus(st, lang)}
            </button>
          );
        })}
      </div>

      {/* Responses Table */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colGuest')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('guests.colTable')}</th>
                <th className="px-4 py-3.5 font-semibold text-center">{t('rsvp.colCount')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colAnswer')}</th>
                <th className="px-4 py-3.5 font-semibold hidden md:table-cell">{t('rsvp.colDateTime')}</th>
                <th className="px-4 py-3.5 font-semibold hidden sm:table-cell">{t('rsvp.colMessage')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-stone-500">
                    {t('rsvp.empty')}
                  </td>
                </tr>
              ) : (
                filtered.map((g) => {
                  const unlocked = g.rsvp === 'Oui';
                  const isNew = isGuestUnseen(g);
                  return (
                    <tr
                      key={g.id}
                      className={`transition ${
                        isNew
                          ? 'bg-rose-50/60 dark:bg-rose-950/20 hover:bg-rose-50 dark:hover:bg-rose-950/30'
                          : 'hover:bg-stone-50/60 dark:hover:bg-stone-800/30'
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-stone-900 dark:text-stone-100">{g.name}</span>
                          {isNew && (
                            <span className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-xs">
                              <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
                              {t('rsvp.newBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-stone-500 font-mono-code">
                          {g.code}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-stone-700 dark:text-stone-300">
                        {g.table || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold text-stone-800 dark:text-stone-200 tabular-nums">
                        {getGuestCount(g.type)}
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${
                            g.rsvp === 'Oui'
                              ? 'uppercase tracking-wide bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : g.rsvp === 'Non'
                                ? 'uppercase tracking-wide bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                          }`}
                        >
                          {translateRsvpStatus(g.rsvp, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 hidden md:table-cell text-xs text-stone-500">
                        {g.rsvpDate ? `${g.rsvpDate} ${g.rsvpTime || ''}` : '—'}
                      </td>
                      <td className="px-4 py-3.5 hidden sm:table-cell text-xs text-stone-600 dark:text-stone-300 max-w-xs truncate">
                        {g.message || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          {isNew && (
                            <button
                              type="button"
                              onClick={() => {
                                markRsvpSeen(g.id);
                                markRsvpSeen(g.code);
                              }}
                              title={t('rsvp.markSeen')}
                              aria-label={`${t('rsvp.markSeen')} (${g.name})`}
                              className="p-2 rounded-lg text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 active:scale-95 transition cursor-pointer"
                            >
                              <CheckCheck className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => copyPublicLink(g)}
                            title={t('rsvp.copyLink')}
                            aria-label={`${t('rsvp.copyLink')} (${g.name})`}
                            className="p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 active:scale-95 transition cursor-pointer"
                          >
                            <Copy className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (isNew) {
                                markRsvpSeen(g.id);
                                markRsvpSeen(g.code);
                              }
                              setInviteGuest(g);
                            }}
                            title={unlocked ? t('guests.inviteActivatedTitle') : t('rsvp.lockedHint')}
                            aria-label={g.name}
                            className={`p-2 rounded-lg active:scale-95 transition cursor-pointer ${
                              unlocked
                                ? 'text-[#9c7914] dark:text-[#e8d48b] hover:bg-amber-50 dark:hover:bg-amber-950/30'
                                : 'text-stone-400 dark:text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800'
                            }`}
                          >
                            {unlocked ? (
                              <QrCode className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                          {g.locked && (
                            <button
                              type="button"
                              onClick={async () => {
                                await upsertGuest({
                                  ...g,
                                  rsvp: 'En attente',
                                  locked: false,
                                  invitationActive: false,
                                  rsvpDate: '',
                                  rsvpTime: '',
                                });
                                markRsvpSeen(g.id);
                                markRsvpSeen(g.code);
                                showToast(t('rsvp.resetToast', { name: g.name }), 'info');
                              }}
                              title={t('rsvp.resetTitle')}
                              aria-label={t('rsvp.resetTitle')}
                              className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 active:scale-95 transition cursor-pointer"
                            >
                              <LockOpen className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {inviteGuest && (
        <InvitationModal
          guest={guests.find((x) => x.id === inviteGuest.id) || inviteGuest}
          onClose={() => setInviteGuest(null)}
        />
      )}
    </div>
  );
}

