import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BellRing,
  CheckCheck,
  CheckCircle2,
  Clock,
  Copy,
  FileDown,
  Globe,
  Lock,
  LockOpen,
  QrCode,
  XCircle,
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
  const isGuestUnseen = (g: Guest) =>
    (unseenSet.has(g.id) || unseenSet.has(g.code)) && (g.rsvp === 'Oui' || g.rsvp === 'Non');

  const counts = useMemo(
    () => ({
      oui: guests.filter((g) => g.rsvp === 'Oui').length,
      non: guests.filter((g) => g.rsvp === 'Non').length,
      wait: guests.filter((g) => g.rsvp === 'En attente').length,
      unseen: guests.filter(
        (g) => (unseenSet.has(g.id) || unseenSet.has(g.code)) && (g.rsvp === 'Oui' || g.rsvp === 'Non'),
      ).length,
    }),
    [guests, unseenSet],
  );

  const filtered = useMemo(() => {
    const list = guests.filter((g) => {
      if (filter === 'ALL') return true;
      if (filter === 'NEW') {
        return (unseenSet.has(g.id) || unseenSet.has(g.code)) && (g.rsvp === 'Oui' || g.rsvp === 'Non');
      }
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

  const renderStatusBadge = (rsvp: RsvpStatus) => {
    if (rsvp === 'Oui') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold uppercase tracking-wide bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {translateRsvpStatus(rsvp, lang)}
        </span>
      );
    }
    if (rsvp === 'Non') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold uppercase tracking-wide bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300">
          <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {translateRsvpStatus(rsvp, lang)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {translateRsvpStatus(rsvp, lang)}
      </span>
    );
  };

  const renderActions = (g: Guest, unlocked: boolean, isNew: boolean, touchFriendly = false) => {
    const btnCls = touchFriendly ? 'min-h-[44px] min-w-[44px]' : '';
    return (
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
            className={`btn-icon ${btnCls} text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40`}
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button
          type="button"
          onClick={() => copyPublicLink(g)}
          title={t('rsvp.copyLink')}
          aria-label={`${t('rsvp.copyLink')} (${g.name})`}
          className={`btn-icon ${btnCls} text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25`}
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
          className={`btn-icon ${btnCls} ${
            unlocked
              ? 'text-[#B88952] dark:text-[#D9B8A7] hover:bg-[#B88952]/12'
              : 'text-[#6D5145]/60 dark:text-[#D9B8A7]/45 hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25'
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
            className={`btn-icon ${btnCls} text-[#B88952] hover:bg-[#B88952]/12`}
          >
            <LockOpen className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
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
            {t('rsvp.title')}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('rsvp.subtitlePrefix')} <strong>{deadlineLabel}</strong> {t('rsvp.subtitleSuffix')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setUsePublicHostingUrl((v) => !v)}
            className="btn-secondary text-xs"
          >
            <Globe className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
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
            className="rounded-2xl border border-[#C98267]/60 bg-gradient-to-r from-[#FAF0EA] via-[#F4EDE5] to-[#F3E2D8] dark:from-[#3B2520] dark:via-[#29211F] dark:to-[#241D1B] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs"
          >
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#8F4D35] dark:text-[#F4EDE5]">
              <BellRing className="h-4 w-4 text-[#C98267] shrink-0" aria-hidden="true" />
              <span>{t('rsvp.newBannerTitle', { count: counts.unseen })}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                markAllRsvpsSeen();
                if (filter === 'NEW') setFilter('ALL');
                showToast(t('rsvp.allSeenToast'), 'info');
              }}
              className="btn-secondary !min-h-[36px] !px-3 text-xs border-[#C98267]/50"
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
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('rsvp.confirmed')}</span>
            <span className="h-8 w-8 rounded-xl bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {counts.oui}
          </div>
        </div>
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('rsvp.pending')}</span>
            <span className="h-8 w-8 rounded-xl bg-[#B88952]/15 text-[#B88952] flex items-center justify-center">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold tabular-nums text-[#8F6534] dark:text-[#D9B8A7]">
            {counts.wait}
          </div>
        </div>
        <div className="acm-kpi-card p-4 sm:p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('rsvp.declined')}</span>
            <span className="h-8 w-8 rounded-xl bg-red-100/80 dark:bg-red-950/60 text-red-700 dark:text-red-300 flex items-center justify-center">
              <XCircle className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold tabular-nums text-red-700 dark:text-red-400">
            {counts.non}
          </div>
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
                    ? 'acm-terracotta-gradient text-white border-[#A66E4F] shadow-sm'
                    : 'acm-luxury-gradient text-[#F4EDE5] border-[#B88952]/70 shadow-sm'
                  : 'bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] border-[#D9B8A7]/80 dark:border-[#6D5145]/75 text-[#6D5145] dark:text-[#D9B8A7] hover:border-[#B88952]'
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

      {/* Desktop Responses Table */}
      <div className="hidden md:block acm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="acm-table-head">
              <tr>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colGuest')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('guests.colTable')}</th>
                <th className="px-4 py-3.5 font-semibold text-center">{t('rsvp.colCount')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colAnswer')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colDateTime')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('rsvp.colMessage')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[#6D5145] dark:text-[#D9B8A7]/70">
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
                      className={`transition-colors ${
                        isNew
                          ? 'bg-[#C98267]/12 dark:bg-[#C98267]/15 hover:bg-[#C98267]/18'
                          : 'hover:bg-[#F4EDE5]/55 dark:hover:bg-[#3B2C27]/35'
                      }`}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#171515] dark:text-[#F4EDE5]">{g.name}</span>
                          {isNew && (
                            <span className="inline-flex items-center gap-1 rounded-md acm-terracotta-gradient px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-xs">
                              {t('rsvp.newBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 font-mono-code">
                          {g.code}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-[#171515] dark:text-[#F4EDE5]/90">
                        {g.table || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-center font-semibold text-[#171515] dark:text-[#F4EDE5] tabular-nums">
                        {getGuestCount(g.type)}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {renderStatusBadge(g.rsvp)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 whitespace-nowrap">
                        {g.rsvpDate ? `${g.rsvpDate} ${g.rsvpTime || ''}` : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-[#6D5145] dark:text-[#D9B8A7] max-w-xs truncate">
                        {g.message || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        {renderActions(g, unlocked, isNew, false)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Touch Cards */}
      <div className="md:hidden space-y-3">
        {filtered.length === 0 ? (
          <div className="acm-card px-4 py-10 text-center text-sm text-[#6D5145] dark:text-[#D9B8A7]/70">
            {t('rsvp.empty')}
          </div>
        ) : (
          filtered.map((g) => {
            const unlocked = g.rsvp === 'Oui';
            const isNew = isGuestUnseen(g);
            return (
              <article
                key={g.id}
                className={`acm-card p-4 space-y-2.5 ${
                  isNew ? 'border-[#C98267]/60 bg-[#FAF0EA]/60 dark:bg-[#3B2520]/40' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono-code text-xs font-bold text-[#8F6534] dark:text-[#D9B8A7]">
                        {g.code}
                      </span>
                      {isNew && (
                        <span className="rounded-md acm-terracotta-gradient px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                          {t('rsvp.newBadge')}
                        </span>
                      )}
                    </div>
                    <h2 className="text-base font-bold text-[#171515] dark:text-[#F4EDE5] truncate mt-0.5">
                      {g.name}
                    </h2>
                    <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
                      {t('guests.colTable')} : {g.table || '—'} · {t('rsvp.colCount')} : {getGuestCount(g.type)}
                    </p>
                  </div>
                  <div className="shrink-0">{renderStatusBadge(g.rsvp)}</div>
                </div>

                {g.rsvpDate && (
                  <p className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75">
                    {g.rsvpDate} {g.rsvpTime || ''}
                  </p>
                )}

                {g.message && (
                  <p className="rounded-xl bg-[#F4EDE5]/70 dark:bg-[#171515]/60 px-3 py-2 text-xs italic text-[#6D5145] dark:text-[#D9B8A7] border border-[#D9B8A7]/40 dark:border-[#6D5145]/40">
                    « {g.message} »
                  </p>
                )}

                <div className="pt-2 border-t border-[#D9B8A7]/35 dark:border-[#6D5145]/35 flex items-center justify-end">
                  {renderActions(g, unlocked, isNew, true)}
                </div>
              </article>
            );
          })
        )}
      </div>

      {inviteGuest && (
        <InvitationModal
          guest={guests.find((x) => x.id === inviteGuest.id) || inviteGuest}
          onClose={() => setInviteGuest(null)}
        />
      )}
    </motion.div>
  );
}
