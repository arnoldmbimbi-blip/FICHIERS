import React, { useMemo, useRef, useState } from 'react';
import {
  Clock,
  FileDown,
  Globe,
  Lock,
  LockOpen,
  MessageCircle,
  Pencil,
  Plus,
  QrCode,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { InvitationModal } from '../components/InvitationModal';
import {
  formatRsvpDeadline,
  Guest,
  GuestType,
  isRsvpLinkExpired,
  PUBLIC_HOSTING_URL,
  RsvpStatus,
} from '../types';
import { exportBulkQRCodesPdf } from '../utils/pdfReports';

export function Guests() {
  const {
    guests,
    tables,
    categories,
    settings,
    upsertGuest,
    deleteGuest,
    deleteAllGuests,
    importGuestsBatch,
    showToast,
    confirmAction,
  } = useWedding();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RsvpStatus>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGuest, setEditingGuest] = useState<Guest | null>(null);
  const [invitePreviewGuest, setInvitePreviewGuest] = useState<Guest | null>(null);
  const [exportingBulk, setExportingBulk] = useState(false);
  const [usePublicHostingUrl, setUsePublicHostingUrl] = useState(true);

  // Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [type, setType] = useState<GuestType>('Singleton');
  const [category, setCategory] = useState('');
  const [table, setTable] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const guestCategories = useMemo(
    () => categories.filter((c) => c.scope === 'guests').sort((a, b) => a.order - b.order),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return guests.filter((g) => {
      if (selectedCategory !== 'ALL' && (g.category || '') !== selectedCategory) return false;
      if (statusFilter !== 'ALL' && g.rsvp !== statusFilter) return false;
      if (!q) return true;
      return (
        g.name.toLowerCase().includes(q) ||
        g.code.toLowerCase().includes(q) ||
        (g.phone || '').toLowerCase().includes(q) ||
        (g.table || '').toLowerCase().includes(q) ||
        (g.category || '').toLowerCase().includes(q)
      );
    });
  }, [guests, search, selectedCategory, statusFilter]);

  const openAdd = () => {
    setEditingGuest(null);
    setName('');
    setPhone('');
    setType('Singleton');
    setCategory(guestCategories[0]?.label || '');
    setTable('');
    setModalOpen(true);
  };

  const openEdit = (g: Guest) => {
    setEditingGuest(g);
    setName(g.name);
    setPhone(g.phone || '');
    setType(g.type);
    setCategory(g.category || '');
    setTable(g.table || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    // Seul l'invité confirme sa présence via son lien RSVP personnel
    const preservedRsvp: RsvpStatus = editingGuest ? editingGuest.rsvp : 'En attente';
    const preservedLocked = editingGuest ? editingGuest.locked : false;
    const preservedActive = editingGuest ? preservedRsvp === 'Oui' : false;
    await upsertGuest({
      ...(editingGuest || {}),
      id: editingGuest?.id,
      name: name.trim(),
      phone: phone.trim(),
      type,
      category: category.trim(),
      table: table.trim(),
      rsvp: preservedRsvp,
      locked: preservedLocked,
      invitationActive: preservedActive,
    });
    showToast(editingGuest ? 'Invité mis à jour et synchronisé' : 'Invité ajouté (en attente de confirmation)', 'success');
    setModalOpen(false);
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length === 0) return;
      const sep = lines[0].includes(';') ? ';' : ',';
      const rows = lines
        .slice(lines[0].toLowerCase().includes('nom') || lines[0].toLowerCase().includes('name') ? 1 : 0)
        .map((line) => {
          const cols = line.split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
          return {
            name: cols[0] || '',
            phone: cols[1] || '',
            type: (cols[2] === 'Couple' ? 'Couple' : 'Singleton') as GuestType,
            category: cols[3] || '',
            table: cols[4] || '',
          };
        })
        .filter((r) => r.name);
      const count = await importGuestsBatch(rows);
      showToast(`${count} invité(s) importé(s)`, 'success');
    } catch {
      showToast("Erreur lors de l'import CSV", 'error');
    } finally {
      e.target.value = '';
    }
  };

  const deadlineLabel = formatRsvpDeadline(settings.eventDate);
  const rsvpExpired = isRsvpLinkExpired(settings.eventDate);
  const rsvpBaseUrl = usePublicHostingUrl
    ? PUBLIC_HOSTING_URL
    : `${window.location.origin}${window.location.pathname}`;

  const buildWhatsAppRsvpUrl = (g: Guest) => {
    const rsvpUrl = `${rsvpBaseUrl}?rsvp=${encodeURIComponent(g.code)}`;
    const msg = `Bonjour ${g.name} ! Vous êtes invité(e) au mariage de ${settings.coupleNames} le ${settings.eventDate}. Confirmez votre présence avant le ${deadlineLabel} pour débloquer votre invitation et QR code : ${rsvpUrl}`;
    const digits = (g.phone || '').replace(/\D/g, '');
    return digits
      ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}`
      : `https://wa.me/?text=${encodeURIComponent(msg)}`;
  };

  const handleMarkWhatsAppRsvpSent = (g: Guest) => {
    upsertGuest({ ...g, linkSent: true, linkSentAt: new Date().toISOString() }).catch(() => undefined);
    showToast(`Partage WhatsApp ouvert pour ${g.name}`, 'gold');
  };

  const handleBulkPdf = async () => {
    const confirmed = filtered.filter((g) => g.rsvp === 'Oui');
    if (confirmed.length === 0) {
      return showToast(
        'Aucun invité confirmé (OUI) à exporter — les QR codes sont verrouillés avant confirmation.',
        'error',
      );
    }
    setExportingBulk(true);
    try {
      await exportBulkQRCodesPdf(settings.coupleNames, confirmed);
      showToast(`PDF QR généré (${confirmed.length} invité(s) confirmé(s))`, 'success');
    } finally {
      setExportingBulk(false);
    }
  };

  const tableNames = useMemo(
    () =>
      tables
        .filter((t) => !['dance', 'stage', 'bar', 'buffet', 'photobooth', 'lounge', 'plant'].includes(t.shape))
        .map((t) => t.name),
    [tables],
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            Répertoire des invités
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {guests.length} invité(s) · Sauvegarde automatique et QR codes individuels
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleImportCsv}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1b1916] px-3.5 py-2 text-xs sm:text-sm font-semibold hover:border-[#c9a227] transition cursor-pointer"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Import CSV
          </button>
          <button
            type="button"
            disabled={exportingBulk}
            onClick={handleBulkPdf}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1b1916] px-3.5 py-2 text-xs sm:text-sm font-semibold hover:border-[#c9a227] transition cursor-pointer disabled:opacity-50"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {exportingBulk ? 'Export...' : 'QR PDF'}
          </button>
          {guests.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  title: 'Vider la liste des invités ?',
                  message: `Supprimer définitivement les ${guests.length} invités ?`,
                  confirmLabel: 'Tout supprimer',
                  danger: true,
                });
                if (ok) {
                  await deleteAllGuests();
                  showToast('Liste vidée', 'info');
                }
              }}
              className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 px-3.5 py-2 text-xs sm:text-sm font-semibold cursor-pointer"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              Tout vider
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 hover:opacity-90 transition cursor-pointer"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Ajouter un invité
          </button>
        </div>
      </div>

      {/* Deadline & Guest-Only RSVP Rule Banner */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-stone-700 dark:text-stone-300">
          <Clock className={`h-4 w-4 shrink-0 ${rsvpExpired ? 'text-red-600' : 'text-[#c9a227]'}`} aria-hidden="true" />
          <span>
            <strong>Seul l&apos;invité qui confirme sa présence</strong>, verra son QR &amp; invitation être
            déverrouillés · Expiration des liens : le <strong>{deadlineLabel}</strong> (J-2)
          </span>
        </div>
        <button
          type="button"
          onClick={() => setUsePublicHostingUrl((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 dark:border-stone-700 px-3 py-1.5 font-semibold text-stone-700 dark:text-stone-200 hover:border-[#c9a227] transition cursor-pointer shrink-0"
        >
          <Globe className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
          {usePublicHostingUrl ? 'Lien : ja-mariage2026.ai.studio' : 'Lien : aperçu actuel'}
        </button>
      </div>

      <CategoryFilterBar
        scope="guests"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher par nom, code JA-XXX, téléphone ou table..."
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        extraRight={
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Oui', 'En attente', 'Non'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[40px] rounded-xl px-3 text-xs font-semibold border transition cursor-pointer ${
                  statusFilter === st
                    ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950'
                    : 'bg-white dark:bg-[#1b1916] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                }`}
              >
                {st === 'ALL' ? 'Tous statuts' : st}
              </button>
            ))}
          </div>
        }
      />

      {/* Responsive Table / Mobile Cards */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500 dark:text-stone-400">
              <tr>
                <th className="px-4 py-3.5 font-semibold">Code</th>
                <th className="px-4 py-3.5 font-semibold">Invité</th>
                <th className="px-4 py-3.5 font-semibold hidden md:table-cell">Catégorie</th>
                <th className="px-4 py-3.5 font-semibold hidden sm:table-cell">Table</th>
                <th className="px-4 py-3.5 font-semibold">RSVP</th>
                <th className="px-4 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-stone-500">
                    Aucun invité ne correspond à ces critères.
                  </td>
                </tr>
              ) : (
                filtered.map((g) => {
                  const rsvpBadge =
                    g.rsvp === 'Oui'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : g.rsvp === 'Non'
                        ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';

                  return (
                    <tr key={g.id} className="hover:bg-stone-50/70 dark:hover:bg-stone-800/30 transition">
                      <td className="px-4 py-3.5 font-mono-code text-xs font-bold text-[#9c7914] dark:text-[#e8d48b] whitespace-nowrap">
                        {g.code}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-stone-900 dark:text-stone-100">{g.name}</div>
                        <div className="text-xs text-stone-500 dark:text-stone-400 flex flex-wrap gap-x-2">
                          <span>{g.type}</span>
                          {g.phone && <span>· {g.phone}</span>}
                          <span className="sm:hidden">· Table : {g.table || '—'}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 hidden md:table-cell">
                        {g.category ? (
                          <span className="inline-flex items-center rounded-lg bg-stone-100 dark:bg-stone-800 px-2.5 py-1 text-xs font-medium text-stone-700 dark:text-stone-300">
                            {g.category}
                          </span>
                        ) : (
                          <span className="text-stone-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 hidden sm:table-cell text-stone-700 dark:text-stone-300">
                        {g.table || '—'}
                      </td>
                      <td className="px-4 py-3.5">
                        <span className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-semibold ${rsvpBadge}`}>
                          {g.rsvp}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInvitePreviewGuest(g)}
                            title={
                              g.rsvp === 'Oui'
                                ? 'Invitation activée & Export PDF'
                                : 'Verrouillé : en attente de confirmation OUI par l’invité'
                            }
                            aria-label={`Ouvrir le statut invitation de ${g.name}`}
                            className={`p-2 rounded-lg cursor-pointer ${
                              g.rsvp === 'Oui'
                                ? 'text-[#9c7914] dark:text-[#e8d48b] hover:bg-amber-50 dark:hover:bg-amber-950/30'
                                : 'text-stone-400 dark:text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800'
                            }`}
                          >
                            {g.rsvp === 'Oui' ? (
                              <QrCode className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Lock className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                          <a
                            href={buildWhatsAppRsvpUrl(g)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => handleMarkWhatsAppRsvpSent(g)}
                            title="Partager lien RSVP sur WhatsApp"
                            aria-label={`Envoyer le lien RSVP à ${g.name} sur WhatsApp`}
                            className="p-2 rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer inline-flex items-center justify-center"
                          >
                            <MessageCircle className="h-4 w-4" aria-hidden="true" />
                          </a>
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
                                showToast(`Lien RSVP réinitialisé pour ${g.name} (En attente)`, 'info');
                              }}
                              title="Réinitialiser et déverrouiller le lien RSVP"
                              aria-label={`Déverrouiller le RSVP de ${g.name}`}
                              className="p-2 rounded-lg text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                            >
                              <LockOpen className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(g)}
                            aria-label={`Modifier ${g.name}`}
                            className="p-2 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: `Supprimer ${g.name} ?`,
                                message: 'Cet invité et son pass QR seront retirés.',
                                danger: true,
                              });
                              if (ok) {
                                await deleteGuest(g);
                                showToast(`${g.name} supprimé`, 'info');
                              }
                            }}
                            aria-label={`Supprimer ${g.name}`}
                            className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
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

      {/* Add/Edit Guest Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="guest-modal-title"
        >
          <form
            onSubmit={handleSubmit}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 id="guest-modal-title" className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
                {editingGuest ? `Modifier ${editingGuest.name}` : 'Nouvel invité'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Fermer"
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                  Nom complet *
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex: Marie & Paul Kabila"
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                  Téléphone WhatsApp
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+243..."
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Type</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as GuestType)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  <option value="Singleton">Singleton (1 place)</option>
                  <option value="Couple">Couple (2 places)</option>
                  <option value="Mariés">Mariés</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Catégorie</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  <option value="">— Sans catégorie —</option>
                  {guestCategories.map((c) => (
                    <option key={c.id} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">Table</label>
                <input
                  type="text"
                  list="table-suggestions"
                  value={table}
                  onChange={(e) => setTable(e.target.value)}
                  placeholder="Rose, Or, Ivoire..."
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
                <datalist id="table-suggestions">
                  {tableNames.map((tn) => (
                    <option key={tn} value={tn} />
                  ))}
                </datalist>
              </div>

              <div className="sm:col-span-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/60 p-3 text-xs space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-stone-600 dark:text-stone-400">Statut RSVP</span>
                  <span className="font-bold text-stone-900 dark:text-stone-100">
                    {editingGuest ? editingGuest.rsvp : 'En attente'}
                  </span>
                </div>
                <p className="text-stone-500 dark:text-stone-400 leading-relaxed">
                  Seul l&apos;invité confirme sa présence via son lien RSVP (jusqu&apos;au {deadlineLabel}). Le QR code
                  et l&apos;invitation s&apos;activent uniquement après sa réponse <strong>OUI</strong>.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 px-4 text-sm font-semibold cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                className="min-h-[42px] rounded-xl bg-stone-900 dark:bg-[#c9a227] px-5 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {invitePreviewGuest && (
        <InvitationModal guest={invitePreviewGuest} onClose={() => setInvitePreviewGuest(null)} />
      )}
    </div>
  );
}
