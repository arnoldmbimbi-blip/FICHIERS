import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calendar, Clock, Edit3, MapPin, Plus, Sparkles, Trash2, Users, CheckCircle2, HelpCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { VenueMap } from '../components/VenueMap';
import { formatMoney, PageId, parseEventDateParts, ProgramItem } from '../types';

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
    const confirmed = guests.filter((g) => g.rsvp === 'Oui').length;
    const declined = guests.filter((g) => g.rsvp === 'Non').length;
    const pending = guests.filter((g) => g.rsvp === 'En attente').length;
    const placed = guests.filter((g) => Boolean(g.table)).length;
    const spent = budget.reduce((sum, b) => sum + (b.amount || 0), 0);
    const totalSeats = tables.reduce((sum, tItem) => sum + (tItem.capacity || 0), 0);

    const { day, month, year } = parseEventDateParts(settings.eventDate || '24 - 12 - 2026');
    const target = new Date(year, month - 1, day);
    const diffDays = Math.ceil((target.getTime() - Date.now()) / 86400000);
    const prefix = lang === 'en' ? 'D-' : 'J-';
    const countdown = diffDays > 0 ? `${prefix}${diffDays}` : diffDays === 0 ? t('dash.today') : t('dash.passed');

    return { confirmed, declined, pending, placed, spent, totalSeats, countdown };
  }, [guests, budget, tables, settings.eventDate, lang, t]);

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

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {titleText}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">{subtitleText}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('guests')}
            className="btn-primary"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            {t('dash.manageGuests')}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="btn-secondary"
          >
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            {t('dash.settings')}
          </button>
        </div>
      </div>

      {/* Hero Showcase Card */}
      <motion.section
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: 'easeOut' }}
        className="relative overflow-hidden rounded-2xl bg-[#161412] text-white shadow-lg border border-stone-800"
      >
        {settings.photoUrl && (
          <img
            src={settings.photoUrl}
            alt={settings.coupleNames}
            className="absolute inset-0 h-full w-full object-cover opacity-40"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-r from-[#161412]/95 via-[#161412]/80 to-[#161412]/40" />

        <div className="relative z-10 p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#e8d48b]">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {t('dash.celebration')}
            </div>
            <h2 className="font-script text-4xl sm:text-5xl text-[#e8d48b] leading-tight">
              {settings.coupleNames || 'Jennifer & Arnold'}
            </h2>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-stone-200 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
                {settings.eventDay ? `${settings.eventDay} ` : ''}
                {settings.eventDate}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
                {settings.venue}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl px-5 py-4 self-start md:self-auto">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-stone-300 font-semibold">
                {t('dash.countdown')}
              </div>
              <div className="text-2xl sm:text-3xl font-bold text-[#e8d48b] font-mono-code">{stats.countdown}</div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* KPI Metrics Row */}
      <section aria-label={t('dash.kpiAria')} className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04 }}
          type="button"
          onClick={() => onNavigate('guests')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] hover:shadow-md active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>{t('dash.totalGuests')}</span>
            <Users className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">{guests.length}</div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {t('dash.placedInRoom', { count: stats.placed })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08 }}
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] hover:shadow-md active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>{t('dash.confirmedYes')}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">
            {stats.confirmed}
          </div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {t('dash.declinedCount', { count: stats.declined })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12 }}
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] hover:shadow-md active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>{t('dash.pendingRsvp')}</span>
            <HelpCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400">{stats.pending}</div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {t('dash.tablesSeats', { tables: tables.length, seats: stats.totalSeats })}
          </div>
        </motion.button>

        <motion.button
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.16 }}
          type="button"
          onClick={() => onNavigate('budget')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] hover:shadow-md active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>{t('dash.budgetCommitted')}</span>
            <span className="text-xs font-mono-code text-[#9c7914] dark:text-[#e8d48b]">USD</span>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {formatMoney(stats.spent, lang)}
          </div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {t('dash.ofPlanned', { amount: formatMoney(plannedBudget, lang) })}
          </div>
        </motion.button>
      </section>

      {/* Program Timeline & Interactive Venue Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Editable Wedding Program */}
        <section className="lg:col-span-5 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-serif-display text-lg font-bold text-stone-900 dark:text-stone-100">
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

          <div className="flex-1 divide-y divide-stone-100 dark:divide-stone-800">
            {programs.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500">{t('dash.noProgram')}</p>
            ) : (
              programs.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="inline-flex items-center gap-1 font-mono-code text-xs font-bold px-2.5 py-1 rounded-lg bg-[#c9a227]/15 text-[#8b6b10] dark:text-[#e8d48b] shrink-0">
                      <Clock className="h-3 w-3" aria-hidden="true" />
                      {item.time}
                    </span>
                    <span className="text-sm font-medium text-stone-800 dark:text-stone-200 truncate">{item.label}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditProgram(item)}
                      aria-label={`${t('common.edit')} ${item.label}`}
                      className="btn-icon !min-h-[34px] !min-w-[34px]"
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
        <section className="lg:col-span-7 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="font-serif-display text-lg font-bold text-stone-900 dark:text-stone-100">
                {t('dash.venuesTitle')}
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">{t('dash.venuesSubtitle')}</p>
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
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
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
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4"
            >
              <h2 id="prog-modal-title" className="text-lg font-bold text-stone-900 dark:text-stone-100">
                {editingProgram ? t('dash.editStep') : t('dash.addStep')}
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('dash.stepTime')}
                  </label>
                  <input
                    type="text"
                    required
                    value={progTime}
                    onChange={(e) => setProgTime(e.target.value)}
                    placeholder="18:30"
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('dash.stepOrder')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={progOrder}
                    onChange={(e) => setProgOrder(Number(e.target.value) || 1)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                  {t('dash.stepLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={progLabel}
                  onChange={(e) => setProgLabel(e.target.value)}
                  placeholder={t('dash.stepPlaceholder')}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setProgramModalOpen(false)}
                  className="btn-secondary"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                >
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
