import React, { useMemo, useState } from 'react';
import { Pencil, Phone, Plus, Trash2, X } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { Provider, ProviderStatus } from '../types';

export function Providers() {
  const { providers, categories, upsertProvider, deleteProvider, showToast, confirmAction } = useWedding();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Provider | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState<ProviderStatus>('Confirmé');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');

  const provCategories = useMemo(
    () => categories.filter((c) => c.scope === 'providers').sort((a, b) => a.order - b.order),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return providers.filter((p) => {
      if (selectedCategory !== 'ALL' && (p.category || '') !== selectedCategory) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.notes || '').toLowerCase().includes(q)
      );
    });
  }, [providers, search, selectedCategory]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategory(provCategories[0]?.label || 'Restauration');
    setStatus('Confirmé');
    setPhone('');
    setNotes('');
    setModalOpen(true);
  };

  const openEdit = (p: Provider) => {
    setEditing(p);
    setName(p.name);
    setCategory(p.category || '');
    setStatus(p.status);
    setPhone(p.phone || '');
    setNotes(p.notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await upsertProvider({
      id: editing?.id,
      name: name.trim(),
      category: category.trim(),
      status,
      phone: phone.trim(),
      notes: notes.trim(),
    });
    showToast(editing ? 'Prestataire mis à jour' : 'Prestataire ajouté', 'success');
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            Prestataires
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Contacts, contrats confirmés et rappels de coordination
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ajouter un prestataire
        </button>
      </div>

      <CategoryFilterBar
        scope="providers"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher un prestataire, métier ou note..."
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((p) => (
          <article
            key={p.id}
            className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold text-stone-900 dark:text-stone-100">{p.name}</h2>
                  <span
                    className={`rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                      p.status === 'Confirmé'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>
                <div className="text-xs text-stone-500 mt-1">{p.category || 'Général'}</div>
              </div>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(p)}
                  aria-label={`Modifier ${p.name}`}
                  className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                >
                  <Pencil className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await confirmAction({
                      title: `Supprimer ${p.name} ?`,
                      message: 'Ce prestataire sera retiré du répertoire.',
                      danger: true,
                    });
                    if (ok) {
                      await deleteProvider(p.id);
                      showToast('Prestataire supprimé', 'info');
                    }
                  }}
                  aria-label={`Supprimer ${p.name}`}
                  className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {p.notes && <p className="text-sm text-stone-600 dark:text-stone-300">{p.notes}</p>}

            {p.phone && (
              <div className="flex items-center gap-2 text-xs text-stone-600 dark:text-stone-400">
                <Phone className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
                <span>{p.phone}</span>
              </div>
            )}
          </article>
        ))}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{editing ? 'Modifier le prestataire' : 'Nouveau prestataire'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Fermer" className="p-1.5 cursor-pointer">
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Nom *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">Catégorie</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  {provCategories.map((c) => (
                    <option key={c.id} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                  <option value="Autre">Autre</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">Statut</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ProviderStatus)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  <option value="Confirmé">Confirmé</option>
                  <option value="À relancer">À relancer</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Téléphone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-stone-500 mb-1">Notes</label>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-3 text-sm"
              />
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
