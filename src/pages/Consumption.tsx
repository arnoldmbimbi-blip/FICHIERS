import React, { useMemo, useState } from 'react';
import { Minus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { ConsumptionItem } from '../types';

export function Consumption() {
  const { consumption, categories, upsertConsumption, deleteConsumption, showToast, confirmAction } = useWedding();
  const { t, lang } = useLanguage();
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
    setUnit(lang === 'en' ? 'Bottles' : 'Bouteilles');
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
      unit: unit.trim() || (lang === 'en' ? 'Units' : 'Unités'),
      planned: Math.max(0, Number(planned) || 0),
      consumed: Math.max(0, Number(consumed) || 0),
    });
    showToast(editing ? t('cons.updated') : t('cons.added'), 'success');
    setModalOpen(false);
  };

  const adjustConsumed = async (item: ConsumptionItem, delta: number) => {
    const next = Math.max(0, (item.consumed || 0) + delta);
    await upsertConsumption({ ...item, consumed: next });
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
            {t('cons.title')}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
            {t('cons.subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={openAdd}
          className="btn-primary"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {t('cons.add')}
        </button>
      </div>

      <CategoryFilterBar
        scope="consumption"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('cons.searchPlaceholder')}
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
              className="acm-card p-5 space-y-4 hover:border-[#B88952]/70 transition-colors"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-luxury-title text-base font-bold text-[#171515] dark:text-[#F4EDE5]">{item.name}</h2>
                  <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/80 mt-0.5">
                    {item.category || t('cons.stock')} · {t('cons.remainingUnit', { count: rest, unit: item.unit })}
                  </p>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    aria-label={`${t('common.edit')} ${item.name}`}
                    className="btn-icon min-h-[40px] min-w-[40px] text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25"
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: t('cons.deleteTitle', { name: item.name }),
                        message: t('cons.deleteMsg'),
                        danger: true,
                      });
                      if (ok) {
                        await deleteConsumption(item.id);
                        showToast(t('cons.deleted'), 'info');
                      }
                    }}
                    aria-label={`${t('common.delete')} ${item.name}`}
                    className="btn-icon min-h-[40px] min-w-[40px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs font-semibold mb-1.5 text-[#171515] dark:text-[#F4EDE5]">
                  <span className="tabular-nums">
                    {t('cons.consumedLine', {
                      consumed: item.consumed,
                      planned: item.planned,
                      unit: item.unit,
                    })}
                  </span>
                  <span className="font-mono-code text-[#8F6534] dark:text-[#D9B8A7]">{pct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-[#E8DDD1] dark:bg-[#2E2522] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      pct >= 90
                        ? 'bg-gradient-to-r from-red-500 to-red-700'
                        : 'bg-gradient-to-r from-[#A66E4F] via-[#C98267] to-[#B88952]'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, -1)}
                  aria-label={`-1 ${item.name}`}
                  className="btn-secondary !min-h-[40px] !w-[40px] !px-0"
                >
                  <Minus className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, 1)}
                  aria-label={`+1 ${item.name}`}
                  className="btn-primary !min-h-[40px] !px-3.5 !text-xs !gap-1"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />1
                </button>
                <button
                  type="button"
                  onClick={() => adjustConsumed(item, 6)}
                  className="btn-secondary !min-h-[40px] !px-3.5 !text-xs"
                >
                  +6
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <AnimatePresence>
        {modalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/65 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onSubmit={handleSave}
              className="acm-modal w-full max-w-md p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="font-luxury-title text-lg font-bold text-[#171515] dark:text-[#F4EDE5]">
                  {editing ? t('cons.editTitle') : t('cons.newTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label={t('common.close')}
                  className="btn-icon text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('cons.nameReq')}</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="acm-input"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('common.category')}</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="acm-select"
                  >
                    {consCategories.map((c) => (
                      <option key={c.id} value={c.label}>
                        {c.label}
                      </option>
                    ))}
                    <option value="Autre">{t('common.other')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('cons.unit')}</label>
                  <input
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="acm-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('cons.planned')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={planned}
                    onChange={(e) => setPlanned(e.target.value)}
                    className="acm-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('cons.consumed')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={consumed}
                    onChange={(e) => setConsumed(e.target.value)}
                    className="acm-input"
                  />
                </div>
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
    </motion.div>
  );
}
