import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, FileDown, FileSpreadsheet, Pencil, Plus, Trash2, X } from 'lucide-react';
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

  const renderStatusBadge = (invStatus: InvoiceStatus) => {
    if (invStatus === 'Payée') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {translateInvoiceStatus(invStatus, lang)}
        </span>
      );
    }
    if (invStatus === 'En retard') {
      return (
        <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {translateInvoiceStatus(invStatus, lang)}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        {translateInvoiceStatus(invStatus, lang)}
      </span>
    );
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
            {t('invPage.title')}
          </h1>
          <p className="text-sm text-[#6D5145] dark:text-[#D9B8A7]/80">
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
        <div className="acm-kpi-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('invPage.totalBilled')}</span>
            <FileSpreadsheet className="h-4 w-4 text-[#B88952]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl font-bold tabular-nums text-[#171515] dark:text-[#F4EDE5]">
            {formatMoney(totals.sumTotal, lang)}
          </div>
        </div>
        <div className="acm-kpi-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('invPage.alreadyPaid')}</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
            {formatMoney(totals.sumPaid, lang)}
          </div>
        </div>
        <div className="acm-kpi-card p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7]">
            <span>{t('invPage.remaining')}</span>
            <Clock className="h-4 w-4 text-[#C98267]" aria-hidden="true" />
          </div>
          <div className="mt-2 font-luxury-title text-2xl font-bold tabular-nums text-[#8F6534] dark:text-[#D9B8A7]">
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

      {/* Desktop Table */}
      <div className="hidden md:block acm-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="acm-table-head">
              <tr>
                <th className="px-4 py-3.5 font-semibold">{t('invPage.colVendor')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('invPage.colDue')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('invPage.colTotal')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('invPage.colRemaining')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('common.status')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#D9B8A7]/35 dark:divide-[#6D5145]/35">
              {filtered.map((inv) => (
                <tr key={inv.id} className="hover:bg-[#F4EDE5]/55 dark:hover:bg-[#3B2C27]/35 transition-colors">
                  <td className="px-4 py-3.5">
                    <div className="font-semibold text-[#171515] dark:text-[#F4EDE5]">{inv.vendor}</div>
                    {inv.category && <div className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">{inv.category}</div>}
                  </td>
                  <td className="px-4 py-3.5 text-[#6D5145] dark:text-[#D9B8A7]/80">
                    {inv.due || '—'}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-code text-[#171515] dark:text-[#F4EDE5]">
                    {formatMoney(inv.total, lang)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono-code font-semibold text-[#8F6534] dark:text-[#D9B8A7]">
                    {formatMoney(inv.remaining, lang)}
                  </td>
                  <td className="px-4 py-3.5 whitespace-nowrap">
                    {renderStatusBadge(inv.status)}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => openEdit(inv)}
                        aria-label={`${t('common.edit')} ${inv.vendor}`}
                        className="btn-icon text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20 dark:hover:bg-[#6D5145]/25"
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
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mobile Cards */}
      <div className="md:hidden space-y-3">
        {filtered.map((inv) => (
          <article key={inv.id} className="acm-card p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-bold text-[#171515] dark:text-[#F4EDE5] truncate">{inv.vendor}</h2>
                <p className="text-xs text-[#6D5145] dark:text-[#D9B8A7]/75">
                  {inv.category || '—'} · {inv.due || '—'}
                </p>
              </div>
              <div className="shrink-0">{renderStatusBadge(inv.status)}</div>
            </div>
            <div className="flex items-center justify-between text-xs pt-1 border-t border-[#D9B8A7]/35 dark:border-[#6D5145]/35">
              <div className="space-y-0.5">
                <div className="text-[#6D5145] dark:text-[#D9B8A7]/80">
                  {t('invPage.colTotal')} : <span className="font-mono-code font-semibold text-[#171515] dark:text-[#F4EDE5]">{formatMoney(inv.total, lang)}</span>
                </div>
                <div className="text-[#6D5145] dark:text-[#D9B8A7]/80">
                  {t('invPage.colRemaining')} : <span className="font-mono-code font-bold text-[#8F6534] dark:text-[#D9B8A7]">{formatMoney(inv.remaining, lang)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => openEdit(inv)}
                  aria-label={`${t('common.edit')} ${inv.vendor}`}
                  className="btn-icon min-h-[44px] min-w-[44px] text-[#6D5145] dark:text-[#D9B8A7] hover:bg-[#D9B8A7]/20"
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
                  className="btn-icon min-h-[44px] min-w-[44px] text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </article>
        ))}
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
                  {editing ? t('invPage.editTitle') : t('invPage.new')}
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
                <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('invPage.vendorReq')}</label>
                <input
                  type="text"
                  required
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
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
                    <option value="">—</option>
                    {invCategories.map((c) => (
                      <option key={c.id} value={c.label}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('invPage.colDue')}</label>
                  <input
                    type="text"
                    value={due}
                    onChange={(e) => setDue(e.target.value)}
                    placeholder="28 nov. 2026"
                    className="acm-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('invPage.totalReq')}</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={total}
                    onChange={(e) => setTotal(e.target.value)}
                    className="acm-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('invPage.remainingLabel')}</label>
                  <input
                    type="number"
                    min={0}
                    value={remaining}
                    onChange={(e) => setRemaining(e.target.value)}
                    className="acm-input"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#6D5145] dark:text-[#D9B8A7] mb-1">{t('common.status')}</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as InvoiceStatus)}
                  className="acm-select"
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
    </motion.div>
  );
}
