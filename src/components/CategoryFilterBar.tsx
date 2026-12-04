import React, { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { FolderPlus, Pencil, Plus, Search, Tag, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { CategoryScope, CustomCategory } from '../types';

const SWATCH_COLORS = ['#c9a227', '#2e7d4f', '#9d174d', '#1d4ed8', '#7c2d12', '#6d28d9'];

interface CategoryFilterBarProps {
  scope: CategoryScope;
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  selectedCategory: string;
  onCategoryChange: (catLabel: string) => void;
  extraRight?: React.ReactNode;
}

export function CategoryFilterBar({
  scope,
  searchValue,
  onSearchChange,
  searchPlaceholder,
  selectedCategory,
  onCategoryChange,
  extraRight,
}: CategoryFilterBarProps) {
  const { categories, upsertCategory, deleteCategory, showToast } = useWedding();
  const { t } = useLanguage();
  const [managerOpen, setManagerOpen] = useState(false);
  const [editing, setEditing] = useState<CustomCategory | null>(null);
  const [labelInput, setLabelInput] = useState('');
  const [colorInput, setColorInput] = useState('#c9a227');

  const resolvedPlaceholder = searchPlaceholder || t('common.search');

  const scopedCategories = categories
    .filter((c) => c.scope === scope)
    .sort((a, b) => a.order - b.order);

  const openCreate = () => {
    setEditing(null);
    setLabelInput('');
    setColorInput('#c9a227');
    setManagerOpen(true);
  };

  const openEdit = (cat: CustomCategory) => {
    setEditing(cat);
    setLabelInput(cat.label);
    setColorInput(cat.color || '#c9a227');
    setManagerOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = labelInput.trim();
    if (!clean) return;
    await upsertCategory({
      id: editing?.id,
      scope,
      label: clean,
      color: colorInput,
      order: editing?.order ?? scopedCategories.length + 1,
    });
    showToast(editing ? t('cat.updated') : t('cat.added'), 'success');
    setEditing(null);
    setLabelInput('');
  };

  return (
    <div className="space-y-3 mb-5">
      <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchValue}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={resolvedPlaceholder}
            aria-label={resolvedPlaceholder}
            className="w-full min-h-[44px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-[#1b1916] pl-10 pr-4 py-2 text-sm text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:border-[#c9a227] focus:outline-none transition"
          />
        </div>
        {extraRight && <div className="flex flex-wrap gap-2">{extraRight}</div>}
      </div>

      {/* Customizable category filter bar */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('cat.filtersAria')}>
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 mr-1">
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          {t('cat.title')}
        </span>

        <button
          type="button"
          onClick={() => onCategoryChange('ALL')}
          aria-pressed={selectedCategory === 'ALL'}
          className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
            selectedCategory === 'ALL'
              ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950 dark:border-[#c9a227] shadow-xs'
              : 'bg-white dark:bg-[#1b1916] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-[#c9a227]'
          }`}
        >
          {t('cat.all')}
        </button>

        {scopedCategories.map((cat) => {
          const active = selectedCategory === cat.label;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onCategoryChange(active ? 'ALL' : cat.label)}
              aria-pressed={active}
              className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] ${
                active
                  ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950 dark:border-[#c9a227] shadow-xs'
                  : 'bg-white dark:bg-[#1b1916] text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-[#c9a227]'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full shrink-0"
                style={{ backgroundColor: cat.color || '#c9a227' }}
                aria-hidden="true"
              />
              {cat.label}
            </button>
          );
        })}

        <button
          type="button"
          onClick={openCreate}
          className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#c9a227]/70 bg-[#c9a227]/10 px-3 py-1.5 text-xs font-semibold text-stone-800 dark:text-[#e8d48b] hover:bg-[#c9a227]/20 active:scale-[0.97] transition-all cursor-pointer"
        >
          <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
          {t('cat.customize')}
        </button>
      </div>

      <AnimatePresence>
        {managerOpen && (
          <motion.div
            key="cat-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-[1300] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cat-manager-title"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-6 shadow-2xl"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 id="cat-manager-title" className="text-base font-bold text-stone-900 dark:text-stone-100">
                  {t('cat.modalTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => setManagerOpen(false)}
                  aria-label={t('common.close')}
                  className="btn-icon !min-h-[34px] !min-w-[34px]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              <form onSubmit={handleSaveCategory} className="space-y-3 mb-5">
                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {editing ? t('cat.editName') : t('cat.newName')}
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      required
                      maxLength={50}
                      value={labelInput}
                      onChange={(e) => setLabelInput(e.target.value)}
                      placeholder={t('cat.placeholder')}
                      className="flex-1 min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm text-stone-900 dark:text-stone-100"
                    />
                    <button
                      type="submit"
                      className="btn-primary !min-h-[42px]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      {editing ? t('common.ok') : t('common.add')}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-stone-500 dark:text-stone-400">{t('cat.color')}</span>
                  {SWATCH_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setColorInput(c)}
                      aria-label={t('cat.pickColorAria', { color: c })}
                      className={`h-6 w-6 rounded-full border-2 transition cursor-pointer ${
                        colorInput === c ? 'border-stone-900 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: c }}
                    />
                  ))}
                </div>
              </form>

              <div className="max-h-56 overflow-y-auto divide-y divide-stone-100 dark:divide-stone-800 border-t border-stone-100 dark:border-stone-800 pt-2">
                {scopedCategories.length === 0 ? (
                  <p className="py-4 text-center text-sm text-stone-500">{t('cat.empty')}</p>
                ) : (
                  scopedCategories.map((cat) => (
                    <div key={cat.id} className="flex items-center justify-between py-2.5 gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="h-3 w-3 rounded-full shrink-0"
                          style={{ backgroundColor: cat.color || '#c9a227' }}
                        />
                        <span className="text-sm font-medium text-stone-800 dark:text-stone-200 truncate">
                          {cat.label}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(cat)}
                          aria-label={t('cat.renameAria', { label: cat.label })}
                          className="btn-icon !min-h-[34px] !min-w-[34px]"
                        >
                          <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteCategory(cat.id);
                            if (selectedCategory === cat.label) onCategoryChange('ALL');
                            showToast(t('cat.deleted'), 'info');
                          }}
                          aria-label={t('cat.deleteAria', { label: cat.label })}
                          className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 active:scale-95 transition cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
