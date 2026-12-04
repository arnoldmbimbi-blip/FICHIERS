import React, { useMemo, useState } from 'react';
import { FileDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { BudgetExpense, formatMoney } from '../types';
import { exportBudgetPdf } from '../utils/pdfReports';

export function Budget() {
  const {
    budget,
    plannedBudget,
    categories,
    settings,
    upsertBudgetExpense,
    deleteBudgetExpense,
    updatePlannedBudget,
    showToast,
    confirmAction,
  } = useWedding();
  const { t, lang } = useLanguage();

  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<BudgetExpense | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [plannedInput, setPlannedInput] = useState<string | null>(null);

  const budgetCategories = useMemo(
    () => categories.filter((c) => c.scope === 'budget').sort((a, b) => a.order - b.order),
    [categories],
  );

  const totalSpent = useMemo(() => budget.reduce((s, b) => s + (b.amount || 0), 0), [budget]);
  const remaining = plannedBudget - totalSpent;
  const pct = plannedBudget > 0 ? Math.min(100, Math.round((totalSpent / plannedBudget) * 100)) : 0;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return budget.filter((b) => {
      if (selectedCategory !== 'ALL' && b.category !== selectedCategory) return false;
      if (!q) return true;
      return b.name.toLowerCase().includes(q) || b.category.toLowerCase().includes(q);
    });
  }, [budget, search, selectedCategory]);

  const byCategory = useMemo(() => {
    const map: Record<string, number> = {};
    budget.forEach((b) => {
      map[b.category] = (map[b.category] || 0) + (b.amount || 0);
    });
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [budget]);

  const openAdd = () => {
    setEditing(null);
    setName('');
    setCategory(budgetCategories[0]?.label || 'Traiteur');
    setAmount('');
    setModalOpen(true);
  };

  const openEdit = (item: BudgetExpense) => {
    setEditing(item);
    setName(item.name);
    setCategory(item.category);
    setAmount(String(item.amount));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await upsertBudgetExpense({
      id: editing?.id,
      name: name.trim(),
      category: category.trim() || 'Autre',
      amount: Math.max(0, Number(amount) || 0),
    });
    showToast(editing ? t('budget.updated') : t('budget.added'), 'success');
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {t('budget.title')}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('budget.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              exportBudgetPdf(settings.coupleNames, plannedBudget, totalSpent, budget, lang);
              showToast(t('budget.pdfToast'), 'success');
            }}
            className="btn-secondary"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {t('common.exportPdf')}
          </button>
          <button
            type="button"
            onClick={openAdd}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('budget.add')}
          </button>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>{t('budget.planned')}</span>
            {plannedInput === null ? (
              <button
                type="button"
                onClick={() => setPlannedInput(String(plannedBudget))}
                className="text-[#9c7914] dark:text-[#e8d48b] hover:underline cursor-pointer font-semibold"
              >
                {t('common.edit')}
              </button>
            ) : null}
          </div>
          {plannedInput !== null ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await updatePlannedBudget(Number(plannedInput) || 0);
                setPlannedInput(null);
                showToast(t('budget.plannedUpdated'), 'success');
              }}
              className="mt-2 flex gap-2"
            >
              <input
                type="number"
                min={0}
                value={plannedInput}
                onChange={(e) => setPlannedInput(e.target.value)}
                className="w-full min-h-[38px] rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-2.5 text-sm font-bold"
              />
              <button
                type="submit"
                className="btn-primary !min-h-[38px] !px-3 !text-xs"
              >
                {t('common.ok')}
              </button>
            </form>
          ) : (
            <div className="mt-2 text-2xl font-bold">{formatMoney(plannedBudget, lang)}</div>
          )}
        </div>

        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="text-xs font-semibold text-stone-500">{t('budget.committed')}</div>
          <div className="mt-2 text-2xl font-bold text-[#9c7914] dark:text-[#e8d48b]">
            {formatMoney(totalSpent, lang)}
          </div>
          <div className="mt-2 h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${pct > 100 ? 'bg-red-600' : 'bg-[#c9a227]'}`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="text-xs font-semibold text-stone-500">{t('budget.available')}</div>
          <div
            className={`mt-2 text-2xl font-bold ${
              remaining < 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatMoney(remaining, lang)}
          </div>
          <div className="text-xs text-stone-500 mt-1">{t('budget.usedPct', { pct })}</div>
        </div>
      </div>

      <CategoryFilterBar
        scope="budget"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('budget.searchPlaceholder')}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="px-4 py-3.5 font-semibold">{t('budget.colItem')}</th>
                  <th className="px-4 py-3.5 font-semibold">{t('common.category')}</th>
                  <th className="px-4 py-3.5 font-semibold text-right">{t('budget.colAmount')}</th>
                  <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-stone-500">
                      {t('budget.empty')}
                    </td>
                  </tr>
                ) : (
                  filtered.map((item) => (
                    <tr key={item.id} className="hover:bg-stone-50/60 dark:hover:bg-stone-800/30 transition">
                      <td className="px-4 py-3.5 font-semibold text-stone-900 dark:text-stone-100">{item.name}</td>
                      <td className="px-4 py-3.5">
                        <span className="rounded-lg bg-stone-100 dark:bg-stone-800 px-2.5 py-1 text-xs font-medium">
                          {item.category}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono-code font-semibold">
                        {formatMoney(item.amount, lang)}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            aria-label={`${t('common.edit')} ${item.name}`}
                            className="btn-icon text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: t('budget.deleteTitle', { name: item.name }),
                                message: t('budget.deleteMsg'),
                                danger: true,
                              });
                              if (ok) {
                                await deleteBudgetExpense(item.id);
                                showToast(t('budget.deleted'), 'info');
                              }
                            }}
                            aria-label={`${t('common.delete')} ${item.name}`}
                            className="btn-icon text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Category breakdown */}
        <aside className="lg:col-span-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5 space-y-4">
          <h2 className="font-serif-display text-lg font-bold">{t('budget.breakdown')}</h2>
          <div className="space-y-3.5">
            {byCategory.map(([cat, total]) => {
              const share = totalSpent > 0 ? Math.round((total / totalSpent) * 100) : 0;
              return (
                <div key={cat}>
                  <div className="flex justify-between text-xs font-semibold mb-1">
                    <span>{cat}</span>
                    <span className="font-mono-code">
                      {formatMoney(total, lang)} ({share}%)
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-stone-100 dark:bg-stone-800 overflow-hidden">
                    <div className="h-full rounded-full bg-[#c9a227]" style={{ width: `${share}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </aside>
      </div>

      {/* Add/Edit Modal */}
      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onSubmit={handleSave}
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">{editing ? t('budget.editTitle') : t('budget.newTitle')}</h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label={t('common.close')}
                  className="btn-icon text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">{t('budget.labelField')}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">{t('common.category')}</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  {budgetCategories.map((c) => (
                    <option key={c.id} value={c.label}>
                      {c.label}
                    </option>
                  ))}
                  <option value="Autre">{t('common.other')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">{t('budget.amountField')}</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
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
