import React, { useMemo, useState } from 'react';
import { Calendar, Clock, Edit3, MapPin, Plus, Sparkles, Trash2, Users, CheckCircle2, HelpCircle } from 'lucide-react';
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
    const totalSeats = tables.reduce((sum, t) => sum + (t.capacity || 0), 0);

    const { day, month, year } = parseEventDateParts(settings.eventDate || '24 - 12 - 2026');
    const target = new Date(year, month - 1, day);
    const diffDays = Math.ceil((target.getTime() - Date.now()) / 86400000);
    const countdown = diffDays > 0 ? `J-${diffDays}` : diffDays === 0 ? "Aujourd'hui !" : 'Passé';

    return { confirmed, declined, pending, placed, spent, totalSeats, countdown };
  }, [guests, budget, tables, settings.eventDate]);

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
    showToast(editingProgram ? 'Étape mise à jour' : 'Étape ajoutée au programme', 'success');
    setProgramModalOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Page Title */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {settings.heroTitle || 'Tableau de bord'}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400 mt-1">
            {settings.heroSubtitle || 'Préparatifs & coordination en temps réel'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('guests')}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 hover:opacity-90 transition cursor-pointer"
          >
            <Users className="h-4 w-4" aria-hidden="true" />
            Gérer les invités
          </button>
          <button
            type="button"
            onClick={() => onNavigate('settings')}
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1b1916] px-4 py-2 text-sm font-semibold text-stone-800 dark:text-stone-200 hover:border-[#c9a227] transition cursor-pointer"
          >
            <Edit3 className="h-4 w-4" aria-hidden="true" />
            Paramètres
          </button>
        </div>
      </div>

      {/* Hero Showcase Card */}
      <section className="relative overflow-hidden rounded-2xl bg-[#161412] text-white shadow-lg border border-stone-800">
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
              Célébration de mariage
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
              <div className="text-[11px] uppercase tracking-wider text-stone-300 font-semibold">Compte à rebours</div>
              <div className="text-2xl sm:text-3xl font-bold text-[#e8d48b] font-mono-code">{stats.countdown}</div>
            </div>
          </div>
        </div>
      </section>

      {/* KPI Metrics Row */}
      <section aria-label="Indicateurs clés" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigate('guests')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>Total invités</span>
            <Users className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">{guests.length}</div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{stats.placed} placés en salle</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>Confirmés (Oui)</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-emerald-700 dark:text-emerald-400">
            {stats.confirmed}
          </div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">{stats.declined} décliné(s)</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('rsvp')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>En attente RSVP</span>
            <HelpCircle className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 dark:text-amber-400">{stats.pending}</div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">
            {tables.length} tables ({stats.totalSeats} sièges)
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('budget')}
          className="text-left rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-4 sm:p-5 hover:border-[#c9a227] transition cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500 dark:text-stone-400">
            <span>Budget engagé</span>
            <span className="text-xs font-mono-code text-[#9c7914] dark:text-[#e8d48b]">USD</span>
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {formatMoney(stats.spent)}
          </div>
          <div className="mt-1 text-xs text-stone-500 dark:text-stone-400">Sur {formatMoney(plannedBudget)} prévus</div>
        </button>
      </section>

      {/* Program Timeline & Interactive Venue Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Editable Wedding Program */}
        <section className="lg:col-span-5 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-serif-display text-lg font-bold text-stone-900 dark:text-stone-100">
              Programme du Jour J
            </h2>
            <button
              type="button"
              onClick={openAddProgram}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-3 py-1.5 text-xs font-semibold text-white dark:text-stone-950 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Ajouter
            </button>
          </div>

          <div className="flex-1 divide-y divide-stone-100 dark:divide-stone-800">
            {programs.length === 0 ? (
              <p className="py-8 text-center text-sm text-stone-500">Aucune étape programmée.</p>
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
                      aria-label={`Modifier ${item.label}`}
                      className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Supprimer cette étape ?',
                          message: `Retirer « ${item.time} — ${item.label} » du programme ?`,
                          danger: true,
                        });
                        if (ok) {
                          await deleteProgram(item.id);
                          showToast('Étape supprimée', 'info');
                        }
                      }}
                      aria-label={`Supprimer ${item.label}`}
                      className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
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
                Lieux de cérémonie & réception
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Carte interactive Google Maps — cliquez sur un repère pour voir les détails
              </p>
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
      {programModalOpen && (
        <div
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="prog-modal-title"
        >
          <form
            onSubmit={handleSaveProgram}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4"
          >
            <h2 id="prog-modal-title" className="text-lg font-bold text-stone-900 dark:text-stone-100">
              {editingProgram ? "Modifier l'étape" : 'Ajouter une étape'}
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Heure</label>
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
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Ordre</label>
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
              <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Intitulé</label>
              <input
                type="text"
                required
                value={progLabel}
                onChange={(e) => setProgLabel(e.target.value)}
                placeholder="Ex: Ouverture du bal..."
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProgramModalOpen(false)}
                className="min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 px-4 text-sm font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
