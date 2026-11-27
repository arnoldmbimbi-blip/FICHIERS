import React, { useMemo, useState } from 'react';
import { Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { ConsumptionItem } from '../types';

export function Consumption() {
  const { consumption, categories, upsertConsumption, deleteConsumption, showToast, confirmAction } = useWedding();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConsumptionItem | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [unit, setUnit] = useState('Bouteilles');
  const [planned, setPlanned] = useState('100');
  const [consumed, setConsumed] = useState('0');

  const consCategories = useMemo(
    () => categories.filter((c) => c.scope === 'consumption').sort((a, b) => a.order - b.order),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return consumption.filter((item) => {
      if (selectedCategory !== 'ALL' && (item.category || '') !== selectedCategory) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || (item.category || '').toLowerCase().includes(q);
    });
  }, [consumption, search, selectedCategory]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategory(consCategories[0]?.label || 'Sans alcool');
    setUnit('Bouteilles');
    setPlanned('100');
    setConsumed('0');
    setModalOpen(true);
  };

  const openEdit = (item: ConsumptionItem) => {
    setEditing(item);
    setName(item.name);
    setCategory(item.category || '');
    setUnit(item.unit);
    setPlanned(String(item.planned));
    setConsumed(String(item.consumed));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await upsertConsumption({
      id: editing?.id,
      name: name.trim(),
      category: category.trim(),
      unit: unit.trim() || 'Unités',
      planned: Math.max(0, Number(planned) || 0),
      consumed: Math.max(0, Number(consumed) || 0),
    });
    showToast(editing ? 'Article mis à jour' : 'Article ajouté', 'success');
    setModalOpen(false);
  };

  const adjustConsumed = async (item: ConsumptionItem, delta: number) => {
    const next = Math.max(0, (item.consumed || 0) + delta);
    await upsertConsumption({ ...item, consumed: next });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            Consommation & Stocks
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Suivi en direct des boissons et fournitures le jour J
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-stone-900 dark:bg-[#c9a227] px-4 py-2 text-sm font-semibold text-white dark:text-stone-950 cursor-pointer"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Ajouter un article
        </button>
      </div>

      <CategoryFilterBar
        scope="consumption"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Rechercher une boisson ou fourniture..."
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((item) => {
          const pct = item.planned > 0 ? Math.min(100, Math.round((item.consumed / item.planned) * 100)) : 0;
          const rest = Math.max(0, item.planned - item.consumed);
          return (
            <article
              key={item.id}
              className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold">{item.name}</h2>
                  <p className="text-xs text-stone-500">
                    {item.category || 'Stock'} · {rest} {item.unit} restant(e)s
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label={`Modifier ${item.name}`}
                    className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: `Supprimer ${item.name} ?`,
                        message: 'Cet article sera retiré du suivi des stocks.',
                        danger: true,
                      });
                      if (ok) {
                        await deleteConsumption(item.id);
                        showToast('Article supprimé', 'info');
                      }
                    }}
                    aria-label={`Supprimer ${item.name}`}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold mb-1.5">
                  <span>
                    Consommé : {item.consumed} / {item.planned} {item.unit}
                  </span>
                  <span className="font-mono-code">{pct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${pct >= 90 ? 'bg-red-600' : 'bg-[#c9a227]'}`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, -1)}
                  aria-label={`Retirer 1 ${item.name}`}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-stone-200 dark:border-stone-700 hover:border-[#c9a227] cursor-pointer"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, 1)}
                  aria-label={`Ajouter 1 ${item.name}`}
                  className="min-h-[38px] px-3 inline-flex items-center gap-1 rounded-xl bg-stone-900 dark:bg-[#c9a227] text-white dark:text-stone-950 text-xs font-bold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />1
                </button>
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, 6)}
                  className="min-h-[38px] px-3 inline-flex items-center gap-1 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold hover:border-[#c9a227] cursor-pointer"
                >
                  +6
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4" role="dialog" aria-modal="true">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold">{editing ? "Modifier l'article" : 'Nouvel article'}</h2>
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
                  {consCategories.map((c) => (
                    <option key={c.id} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                  <option value="Autre">Autre</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">Unité</label>
                <input
                  type="text"
                  required
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">Stock prévu</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={planned}
                  onChange={(e) => setPlanned(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">Consommé</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={consumed}
                  onChange={(e) => setConsumed(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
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
