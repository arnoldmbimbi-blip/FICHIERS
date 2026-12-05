import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  HelpCircle,
  LayoutGrid,
  MapPin,
  Plus,
  QrCode,
  Send,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { VenueMap } from '../components/VenueMap';
import {
  formatMoney,
  formatRsvpDeadline,
  PageId,
  getEventDayFromDate,
  parseEventDateParts,
  ProgramItem,
} from '../types';

interface DashboardProps {
  onNavigate: (page: PageId) => void;
}

export function Dashboard({ onNavigate }: DashboardProps) {
  const {
    settings,
    programs,
    guests,
    tables,
    budget,
    plannedBudget,
    checkins,
    unseenRsvpIds,
    isDark,
    upsertProgram,
    deleteProgram,
    showToast,
    confirmAction,
  } = useWedding();
  const { lang, t } = useLanguage();

  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [editingProgram, setEditingProgram] = useState<ProgramItem | null>(null);
  const [progTime, setProgTime] = useState('');
  const [progLabel, setProgLabel] = useState('');
  const [progOrder, setProgOrder] = useState(1);

  const stats = useMemo(() => {
    const total = guests.length;
    const confirmed = guests.filter((g) => g.rsvp === 'Oui').length;
    const declined = guests.filter((g) => g.rsvp === 'Non').length;
    const pending = guests.filter((g) => g.rsvp === 'En attente').length;
    const placed = guests.filter((g) => Boolean(g.table)).length;
    const sent = guests.filter((g) => Boolean(g.linkSent || g.invitationSent)).length;
    const notSent = Math.max(0, total - sent);
    const spent = budget.reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalSeats = tables.reduce((sum, tItem) => sum + (tItem.capacity || 0), 0);

    const rsvpPct = total > 0 ? Math.round(((confirmed + declined) / total) * 100) : 0;
    const confirmPct = total > 0 ? Math.round((confirmed / total) * 100) : 0;
    const seatingPct = total > 0 ? Math.round((placed / total) * 100) : 0;
    const sentPct = total > 0 ? Math.round((sent / total) * 100) : 0;
    const budgetPct = plannedBudget > 0 ? Math.min(100, Math.round((spent / plannedBudget) * 100)) : 0;
    const overallPct = Math.round((rsvpPct + seatingPct + sentPct + budgetPct) / 4);

    const { day, month, year } = parseEventDateParts(settings.eventDate || '24 - 12 - 2026');
    const target = new Date(year, month - 1, day);
    const diffDays = Math.ceil((target.getTime() - Date.now()) / 86400000);
    const prefix = lang === 'en' ? 'D-' : 'J-';
    const countdown = diffDays > 0 ? `${prefix}${diffDays}` : diffDays === 0 ? t('dash.today') : t('dash.passed');
    const rsvpDeadline = formatRsvpDeadline(settings.eventDate || '24 - 12 - 2026', lang);

    return {
      total,
      confirmed,
      declined,
      pending,
      placed,
      sent,
      notSent,
      spent,
      totalSeats,
      rsvpPct,
      confirmPct,
      seatingPct,
      sentPct,
      budgetPct,
      overallPct,
      countdown,
      rsvpDeadline,
    };
  }, [guests, budget, plannedBudget, tables, settings.eventDate, lang, t]);

  const recentFeed = useMemo(() => {
    const items: Array<{
      id: string;
      name: string;
      code: string;
      badge: string;
      meta: string;
      tone: 'granted' | 'yes' | 'no';
      isUnseen: boolean;
      targetPage: PageId;
    }> = [];

    const validatedCheckins = checkins.filter((c) => c.result === 'Entrée validée').slice(0, 3);
    for (const c of validatedCheckins) {
      items.push({
        id: `chk_${c.id}`,
        name: c.guest,
        code: c.code,
        badge: t('dash.checkedInStatus'),
        meta: `${c.time}${c.table && c.table !== '—' ? ` · Table ${c.table}` : ''}`,
        tone: 'granted',
        isUnseen: false,
        targetPage: 'entrance',
      });
    }

    const unseenSet = new Set(unseenRsvpIds);
    const rsvpResponded = guests
      .filter((g) => g.rsvp === 'Oui' || g.rsvp === 'Non')
      .sort((a, b) => {
        const aUnseen = unseenSet.has(a.id) || unseenSet.has(a.code) ? 1 : 0;
        const bUnseen = unseenSet.has(b.id) || unseenSet.has(b.code) ? 1 : 0;
        if (aUnseen !== bUnseen) return bUnseen - aUnseen;
        return `${b.rsvpDate || ''} ${b.rsvpTime || ''}`.localeCompare(`${a.rsvpDate || ''} ${a.rsvpTime || ''}`);
      })
      .slice(0, 5);

    for (const g of rsvpResponded) {
      items.push({
        id: `rsvp_${g.id}`,
        name: g.name,
        code: g.code,
        badge: g.rsvp === 'Oui' ? t('dash.rsvpConfirmedActivity') : t('dash.rsvpDeclinedActivity'),
        meta: g.rsvpDate ? `${g.rsvpDate}${g.rsvpTime ? ` · ${g.rsvpTime}` : ''}` : g.table ? `Table ${g.table}` : g.code,
        tone: g.rsvp === 'Oui' ? 'yes' : 'no',
        isUnseen: unseenSet.has(g.id) || unseenSet.has(g.code),
        targetPage: 'rsvp',
      });
    }

    return items.slice(0, 6);
  }, [checkins, guests, unseenRsvpIds, t]);

  const unseenConfirmedCount = useMemo(() => {
    const unseenSet = new Set(unseenRsvpIds);
    return guests.filter(
      (g) => (unseenSet.has(g.id) || unseenSet.has(g.code)) && (g.rsvp === 'Oui' || g.rsvp === 'Non'),
    ).length;
  }, [guests, unseenRsvpIds]);

  const openAddProgram = () => {
    setEditingProgram(null);
    setProgTime('18:00');
    setProgLabel('');
    setProgOrder(programs.length + 1);
    setProgramModalOpen(true);
  };

  const openEditProgram = (item: ProgramItem) => {
    setEditingProgram(item);
    setProgTime(item.time);
    setProgLabel(item.label);
    setProgOrder(item.order);
    setProgramModalOpen(true);
  };

  const handleSaveProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progTime.trim() || !progLabel.trim()) return;
    await upsertProgram({
      id: editingProgram?.id,
      time: progTime.trim(),
      label: progLabel.trim(),
      order: progOrder,
    });
    showToast(editingProgram ? t('dash.stepUpdated') : t('dash.stepAdded'), 'success');
    setProgramModalOpen(false);
  };

  const titleText =
    lang === 'en' && (!settings.heroTitle || settings.heroTitle === 'Tableau de bord')
      ? t('dash.defaultTitle')
      : settings.heroTitle || t('dash.defaultTitle');

  const subtitleText =
    lang === 'en' && (!settings.heroSubtitle || settings.heroSubtitle === 'Préparatifs & coordination en temps réel')
      ? t('dash.defaultSubtitle')
      : settings.heroSubtitle || t('dash.defaultSubtitle');

  const heroPortrait = settings.photoUrl || settings.venuePhotoUrl || '';

  const ringRadius = 38;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - stats.overallPct / 100);

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-luxury-title text-2xl sm:text-3xl font-bold text-[#171515] dark:text-[#F4EDE5]">
            {titleText}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 mt-1">{subtitleText}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onNavigate('guests')} className="btn-primary">
            <Users className="h-4 w-4" aria-hidden="true" />
            {t('dash.manageGuests')}
          </button>
          <button type="button" onClick={() => onNavigate('settings')} className="btn-secondary">
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            {t('dash.settings')}
          </button>
        </div>
      </div>

      {/* Hero Showcase Banner */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="relative overflow-hidden rounded-2xl acm-dark-surface text-[#F4EDE5] shadow-[0_24px_56px_-16px_rgba(23,21,21,0.6),inset_0_1px_0_rgba(244,237,229,0.1)] border border-[#B88952]/35"
      >
        {heroPortrait && (
          <img
            src={heroPortrait}
            alt={settings.coupleNames}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-25"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#171515]/95 via-[#29211F]/85 to-[#6D5145]/45" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_65%_75%_at_88%_15%,rgba(184,137,82,0.24),transparent_65%)]" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_55%_60%_at_10%_95%,rgba(201,130,103,0.16),transparent_65%)]" />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-5 min-w-0">
            {heroPortrait && (
              <div className="h-20 w-20 sm:h-24 sm:w-24 rounded-full p-0.5 bg-gradient-to-br from-[#F4EDE5] via-[#B88952] to-[#C98267] shadow-xl shrink-0">
                <img
                  src={heroPortrait}
                  alt={settings.coupleNames}
                  referrerPolicy="no-referrer"
                  className="h-full w-full rounded-full object-cover"
                />
              </div>
            )}
            <div className="space-y-2 max-w-xl min-w-0">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#D9B8A7]">
                <Sparkles className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                {t('dash.celebration')}
              </div>
              <h2 className="font-script text-4xl sm:text-5xl bg-gradient-to-r from-[#F4EDE5] via-[#D9B8A7] to-[#B88952] bg-clip-text text-transparent leading-tight drop-shadow-xs truncate">
                {settings.coupleNames || 'Jennifer & Arnold'}
              </h2>
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[#F4EDE5]/90 pt-1">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
                  {(getEventDayFromDate(settings.eventDate, lang) || settings.eventDay)
                    ? `${getEventDayFromDate(settings.eventDate, lang) || settings.eventDay} `
                    : ''}
                  {settings.eventDate}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-[#C98267]" aria-hidden="true" />
                  {settings.partyPlace || settings.venue}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-4 bg-gradient-to-br from-[#F4EDE5]/12 via-[#B88952]/12 to-[#C98267]/15 backdrop-blur-md border border-[#B88952]/35 rounded-2xl px-5 py-4 self-start md:self-auto shadow-[inset_0_1px_0_rgba(244,237,229,0.2)] shrink-0">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#D9B8A7] font-semibold">
                {t('dash.countdown')}
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-[#F4EDE5] font-mono-code tabular-nums">
                {stats.countdown}
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* Primary KPI Metrics Row */}
      <section aria-label={t('dash.kpiAria')} className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04 }}
          type="button"
          onClick={() => onNavigate('guests')}
          className="text-left acm-kpi-card p-4 sm:p-5 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('dash.totalGuests')}</span>
            <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-[#B88952]/25 to-[#B88952]/5 flex items-center justify-center">
              <Users className="h-4 w-4 text-[#A66E4F] dark:text-[#D9B8A7]" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-[#171515] dark:text-[#F4EDE5] tabular-nums">
            {stats.total}
          </div>
          <div className="mt-1 text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 tabular-nums">
            {t('dash.placedInRoom', { count: stats.placed })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left acm-kpi-card p-4 sm:p-5 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('dash.confirmedYes')}</span>
            <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-emerald-500/20 to-emerald-500/5 flex items-center justify-center">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {stats.confirmed}
          </div>
          <div className="mt-1 text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 tabular-nums">
            {stats.confirmPct}% · {t('dash.declinedCount', { count: stats.declined })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          type="button"
          onClick={() => onNavigate('guests')}
          className="text-left acm-kpi-card p-4 sm:p-5 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('dash.invitesSent')}</span>
            <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-[#C98267]/25 to-[#C98267]/5 flex items-center justify-center">
              <Send className="h-4 w-4 text-[#C98267]" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-[#A66E4F] dark:text-[#D9B8A7] tabular-nums">
            {stats.sent}
          </div>
          <div className="mt-1 text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 tabular-nums">
            {t('dash.notSentCount', { count: stats.notSent })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.16 }}
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left acm-kpi-card p-4 sm:p-5 active:scale-[0.99] cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]/80">
            <span>{t('dash.pendingRsvp')}</span>
            <span className="h-7 w-7 rounded-lg bg-gradient-to-br from-amber-500/20 to-amber-500/5 flex items-center justify-center">
              <HelpCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            </span>
          </div>
          <div className="mt-2 font-luxury-title text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {stats.pending}
          </div>
          <div className="mt-1 text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 tabular-nums">
            {t('dash.tablesSeats', { tables: tables.length, seats: stats.totalSeats })}
          </div>
        </motion.button>
      </section>

      {/* Preparation Progress + Important Info & Recent Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Preparation Progress Card */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
                {t('dash.prepTitle')}
              </h2>
              <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75 mt-0.5">{t('dash.prepSubtitle')}</p>
            </div>
            <div className="relative h-22 w-22 shrink-0 flex items-center justify-center">
              <svg className="h-22 w-22 -rotate-90" viewBox="0 0 92 92" aria-hidden="true">
                <defs>
                  <linearGradient id="acm-prep-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#A66E4F" />
                    <stop offset="55%" stopColor="#B88952" />
                    <stop offset="100%" stopColor="#C98267" />
                  </linearGradient>
                </defs>
                <circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="7"
                  className="text-[#D9B8A7]/35 dark:text-[#6D5145]/35"
                />
                <circle
                  cx="46"
                  cy="46"
                  r={ringRadius}
                  fill="none"
                  stroke="url(#acm-prep-grad)"
                  strokeWidth="7"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-700"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5] tabular-nums leading-none">
                  {stats.overallPct}%
                </span>
                <span className="text-[9px] uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7]/75 mt-0.5">
                  {t('dash.prepOverall')}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3.5">
            {[
              {
                label: t('dash.prepRsvp'),
                value: `${stats.confirmed + stats.declined} / ${stats.total}`,
                pct: stats.rsvpPct,
                barClass: 'acm-terracotta-gradient',
              },
              {
                label: t('dash.prepSeating'),
                value: `${stats.placed} / ${stats.total}`,
                pct: stats.seatingPct,
                barClass: 'acm-gold-gradient',
              },
              {
                label: t('dash.prepSent'),
                value: `${stats.sent} / ${stats.total}`,
                pct: stats.sentPct,
                barClass: 'bg-gradient-to-r from-[#6D5145] via-[#A66E4F] to-[#B88952]',
              },
              {
                label: t('dash.prepBudget'),
                value: `${formatMoney(stats.spent, lang)} / ${formatMoney(plannedBudget, lang)}`,
                pct: stats.budgetPct,
                barClass: 'bg-gradient-to-r from-emerald-600 to-emerald-400',
              },
            ].map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#171515] dark:text-[#F4EDE5]">{row.label}</span>
                  <span className="font-mono-code font-bold text-[#6D5145] dark:text-[#D9B8A7] tabular-nums">
                    {row.value} ({row.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-[#D9B8A7]/30 dark:bg-[#3B2C27]/70 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.barClass} transition-all duration-500`}
                    style={{ width: `${row.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Important Info & Recent Notifications */}
        <section className="lg:col-span-6 acm-card p-5 sm:p-6 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('dash.importantTitle')}
            </h2>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onNavigate('seating')}
                className="btn-secondary !min-h-[34px] !px-2.5 !text-xs"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-[#B88952]" aria-hidden="true" />
                {t('dash.openSeating')}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('entrance')}
                className="btn-secondary !min-h-[34px] !px-2.5 !text-xs"
              >
                <QrCode className="h-3.5 w-3.5 text-[#C98267]" aria-hidden="true" />
                {t('dash.openEntrance')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('rsvp')}
              className="text-left rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/50 bg-[#FAF5EF] dark:bg-[#1E1918] p-3 hover:border-[#B88952] transition cursor-pointer"
            >
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t('dash.rsvpDeadlineLabel')}
              </div>
              <div className="mt-1 text-sm font-bold text-[#171515] dark:text-[#F4EDE5]">{stats.rsvpDeadline}</div>
              <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75 mt-0.5">
                {unseenConfirmedCount > 0
                  ? t('dash.unseenRsvpInfo', { count: unseenConfirmedCount })
                  : t('dash.allRsvpReviewed')}
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('budget')}
              className="text-left rounded-xl border border-[#D9B8A7]/60 dark:border-[#6D5145]/50 bg-[#FAF5EF] dark:bg-[#1E1918] p-3 hover:border-[#B88952] transition cursor-pointer"
            >
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#A66E4F] dark:text-[#D9B8A7]">
                <CreditCard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t('dash.budgetCommitted')}
              </div>
              <div className="mt-1 text-sm font-bold text-[#171515] dark:text-[#F4EDE5] tabular-nums">
                {formatMoney(stats.spent, lang)}
              </div>
              <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75 mt-0.5 tabular-nums">
                {t('dash.ofPlanned', { amount: formatMoney(plannedBudget, lang) })}
              </div>
            </button>
          </div>

          <div className="border-t border-[#D9B8A7]/40 dark:border-[#6D5145]/40 pt-3 flex-1 flex flex-col">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7]/80 mb-2">
              <Bell className="h-3.5 w-3.5 text-[#C98267]" aria-hidden="true" />
              {t('dash.recentActivityTitle')}
            </div>

            {recentFeed.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-[#6D5145]/80 dark:text-[#D9B8A7]/70 gap-1.5">
                <Activity className="h-5 w-5 text-[#B88952]/70" aria-hidden="true" />
                <span>{t('dash.noActivityYet')}</span>
              </div>
            ) : (
              <ul className="divide-y divide-[#D9B8A7]/30 dark:divide-[#6D5145]/30">
                {recentFeed.map((ev) => (
                  <li key={ev.id}>
                    <button
                      type="button"
                      onClick={() => onNavigate(ev.targetPage)}
                      className="w-full py-2 px-1.5 rounded-lg hover:bg-[#F4EDE5]/70 dark:hover:bg-[#3B2C27]/45 transition flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#171515] dark:text-[#F4EDE5] truncate">
                            {ev.name}
                          </span>
                          {ev.isUnseen && (
                            <span className="rounded px-1.5 py-0.5 text-[9px] font-bold uppercase bg-[#C98267] text-white shrink-0">
                              {t('rsvp.newBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/70 truncate">{ev.meta}</div>
                      </div>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold shrink-0 ${
                          ev.tone === 'no'
                            ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                            : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        }`}
                      >
                        {ev.badge}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      {/* Program Timeline & Interactive Venue Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Editable Wedding Program */}
        <section className="lg:col-span-5 acm-card p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
              {t('dash.programTitle')}
            </h2>
            <button
              type="button"
              onClick={openAddProgram}
              className="btn-primary !min-h-[38px] !px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {t('common.add')}
            </button>
          </div>

          <div className="flex-1 divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35">
            {programs.length === 0 ? (
              <p className="py-8 text-center text-sm text-[#6D5145] dark:text-[#D9B8A7]/75">{t('dash.noProgram')}</p>
            ) : (
              programs.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex items-center gap-1 font-mono-code text-xs font-bold px-2.5 py-1 rounded-lg bg-gradient-to-b from-[#B88952]/20 to-[#B88952]/5 border border-[#B88952]/25 text-[#8F6534] dark:text-[#D9B8A7] shrink-0">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {item.time}
                    </span>
                    <span className="text-sm font-medium text-[#171515] dark:text-[#F4EDE5] truncate">
                      {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditProgram(item)}
                      aria-label={`${t('common.edit')} ${item.label}`}
                      className="btn-icon !min-h-[34px] !min-w-[34px] text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#F4EDE5] dark:hover:bg-[#3B2C27]/60"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: t('dash.deleteStepTitle'),
                          message: t('dash.deleteStepMsg', { time: item.time, label: item.label }),
                          danger: true,
                        });
                        if (ok) {
                          await deleteProgram(item.id);
                          showToast(t('dash.stepDeleted'), 'info');
                        }
                      }}
                      aria-label={`${t('common.delete')} ${item.label}`}
                      className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 active:scale-95 transition cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        {/* Interactive Google Maps Platform Venues Card */}
        <section className="lg:col-span-7 acm-card p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
                {t('dash.venuesTitle')}
              </h2>
              <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">{t('dash.venuesSubtitle')}</p>
            </div>
          </div>

          <VenueMap
            ceremonyPlace={settings.ceremonyPlace}
            ceremonyAddress={settings.ceremonyAddress}
            ceremonyLat={settings.ceremonyLat}
            ceremonyLng={settings.ceremonyLng}
            partyPlace={settings.partyPlace || settings.venue}
            partyAddress={settings.partyAddress || settings.address}
            partyLat={settings.venueLat}
            partyLng={settings.venueLng}
            isDark={isDark}
          />
        </section>
      </div>

      {/* Add/Edit Program Modal */}
      <AnimatePresence>
        {programModalOpen && (
          <motion.div
            key="prog-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-[#171515]/65 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="prog-modal-title"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onSubmit={handleSaveProgram}
              className="w-full max-w-md acm-modal p-6 space-y-4"
            >
              <h2 id="prog-modal-title" className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
                {editingProgram ? t('dash.editStep') : t('dash.addStep')}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                    {t('dash.stepTime')}
                  </label>
                  <input
                    type="text"
                    required
                    value={progTime}
                    onChange={(e) => setProgTime(e.target.value)}
                    placeholder="18:30"
                    className="acm-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                    {t('dash.stepOrder')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={progOrder}
                    onChange={(e) => setProgOrder(Number(e.target.value) || 1)}
                    className="acm-input"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">
                  {t('dash.stepLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={progLabel}
                  onChange={(e) => setProgLabel(e.target.value)}
                  placeholder={t('dash.stepPlaceholder')}
                  className="acm-input"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setProgramModalOpen(false)} className="btn-secondary">
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn-primary">
                  {t('common.save')}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
