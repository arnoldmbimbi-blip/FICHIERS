import React, { useMemo, useState } from 'react';
import { FileDown, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { formatMoney, Invoice, InvoiceStatus } from '../types';
import { exportSimpleTablePdf } from '../utils/pdfReports';
import { translateInvoiceStatus } from '../i18n/translations';

export function Invoices() {
  const { invoices, categories, settings, upsertInvoice, deleteInvoice, showToast, confirmAction } = useWedding();
  const { t, lang } = useLanguage();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Invoice | null>(null);
  const [vendor, setVendor] = useState('');
  const [category, setCategory] = useState('');
  const [due, setDue] = useState('');
  const [total, setTotal] = useState('');
  const [remaining, setRemaining] = useState('');
  const [status, setStatus] = useState<InvoiceStatus>('Acompte');

  const invCategories = useMemo(
    () => categories.filter((c) => c.scope === 'invoices').sort((a, b) => a.order - b.order),
    [categories],
  );

  const totals = useMemo(() => {
    const sumTotal = invoices.reduce((s, i) => s + (i.total || 0), 0);
    const sumRemaining = invoices.reduce((s, i) => s + (i.remaining || 0), 0);
    return { sumTotal, sumPaid: sumTotal - sumRemaining, sumRemaining };
  }, [invoices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return invoices.filter((i) => {
      if (selectedCategory !== 'ALL' && (i.category || '') !== selectedCategory) return false;
      if (!q) return true;
      return i.vendor.toLowerCase().includes(q) || (i.category || '').toLowerCase().includes(q);
    });
  }, [invoices, search, selectedCategory]);

  const openAdd = () => {
    setEditing(null);
    setVendor('');
    setCategory(invCategories[0]?.label || '');
    setDue('');
    setTotal('');
    setRemaining('');
    setStatus('Acompte');
    setModalOpen(true);
  };

  const openEdit = (inv: Invoice) => {
    setEditing(inv);
    setVendor(inv.vendor);
    setCategory(inv.category || '');
    setDue(inv.due || '');
    setTotal(String(inv.total));
    setRemaining(String(inv.remaining));
    setStatus(inv.status);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor.trim()) return;
    await upsertInvoice({
      id: editing?.id,
      vendor: vendor.trim(),
      category: category.trim(),
      due: due.trim(),
      total: Math.max(0, Number(total) || 0),
      remaining: Math.max(0, Number(remaining) || 0),
      status,
    });
    showToast(editing ? t('invPage.updated') : t('invPage.added'), 'success');
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-stone-100">
            {t('invPage.title')}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('invPage.subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              exportSimpleTablePdf(
                `${t('invPage.title')} — ${settings.coupleNames}`,
                `${t('invPage.colTotal')} : ${formatMoney(totals.sumTotal, lang)} · ${t('invPage.alreadyPaid')} : ${formatMoney(totals.sumPaid, lang)} · ${t('invPage.colRemaining')} : ${formatMoney(totals.sumRemaining, lang)}`,
                [
                  t('invPage.colVendor'),
                  t('invPage.colDue'),
                  t('invPage.colTotal'),
                  t('invPage.colRemaining'),
                  t('common.status'),
                ],
                invoices.map((i) => [
                  i.vendor,
                  i.due || '—',
                  formatMoney(i.total, lang),
                  formatMoney(i.remaining, lang),
                  translateInvoiceStatus(i.status, lang),
                ]),
                lang === 'en' ? 'Wedding-Invoices.pdf' : 'Facturation-Mariage.pdf',
              );
              showToast(t('invPage.pdfToast'), 'success');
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
            {t('invPage.new')}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="text-xs font-semibold text-stone-500">{t('invPage.totalBilled')}</div>
          <div className="mt-2 text-2xl font-bold">{formatMoney(totals.sumTotal, lang)}</div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="text-xs font-semibold text-stone-500">{t('invPage.alreadyPaid')}</div>
          <div className="mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {formatMoney(totals.sumPaid, lang)}
          </div>
        </div>
        <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-5">
          <div className="text-xs font-semibold text-stone-500">{t('invPage.remaining')}</div>
          <div className="mt-2 text-2xl font-bold text-amber-700 dark:text-amber-400">
            {formatMoney(totals.sumRemaining, lang)}
          </div>
        </div>
      </div>

      <CategoryFilterBar
        scope="invoices"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('invPage.searchPlaceholder')}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
      />

      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-stone-200 dark:border-stone-800 bg-stone-50 dark:bg-stone-900/60 text-[11px] uppercase tracking-wider text-stone-500">
              <tr>
                <th className="px-4 py-3.5 font-semibold">{t('invPage.colVendor')}</th>
                <th className="px-4 py-3.5 font-semibold hidden sm:table-cell">{t('invPage.colDue')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('invPage.colTotal')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('invPage.colRemaining')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('common.status')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.map((inv) => {
                const badge =
                  inv.status === 'Payée'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : inv.status === 'En retard'
                      ? 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
                return (
                  <tr key={inv.id} className="hover:bg-stone-50/60 dark:hover:bg-stone-800/30 transition">
                    <td className="px-4 py-3.5">
                      <div className="font-semibold">{inv.vendor}</div>
                      {inv.category && <div className="text-xs text-stone-500">{inv.category}</div>}
                    </td>
                    <td className="px-4 py-3.5 hidden sm:table-cell text-stone-600 dark:text-stone-400">
                      {inv.due || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono-code">{formatMoney(inv.total, lang)}</td>
                    <td className="px-4 py-3.5 text-right font-mono-code font-semibold">
                      {formatMoney(inv.remaining, lang)}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${badge}`}>
                        {translateInvoiceStatus(inv.status, lang)}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(inv)}
                          aria-label={`${t('common.edit')} ${inv.vendor}`}
                          className="btn-icon text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await confirmAction({
                              title: t('invPage.deleteTitle', { vendor: inv.vendor }),
                              message: t('invPage.deleteMsg'),
                              danger: true,
                            });
                            if (ok) {
                              await deleteInvoice(inv.id);
                              showToast(t('invPage.deleted'), 'info');
                            }
                          }}
                          aria-label={`${t('common.delete')} ${inv.vendor}`}
                          className="btn-icon text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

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
                <h2 className="text-lg font-bold">{editing ? t('invPage.editTitle') : t('invPage.new')}</h2>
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
                <label className="block text-xs font-semibold text-stone-500 mb-1">{t('invPage.vendorReq')}</label>
                <input
                  type="text"
                  required
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">{t('common.category')}</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  >
                    <option value="">—</option>
                    {invCategories.map((c) => (
                      <option key={c.id} value={c.label}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">{t('invPage.colDue')}</label>
                  <input
                    type="text"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    placeholder="28 nov. 2026"
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">{t('invPage.totalReq')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-stone-500 mb-1">{t('invPage.remainingLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    value={remaining}
                    onChange={(e) => setRemaining(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-stone-500 mb-1">{t('common.status')}</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
                  className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                >
                  <option value="Acompte">{translateInvoiceStatus('Acompte', lang)}</option>
                  <option value="Payée">{translateInvoiceStatus('Payée', lang)}</option>
                  <option value="En retard">{translateInvoiceStatus('En retard', lang)}</option>
                </select>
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
