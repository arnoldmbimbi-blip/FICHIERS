import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
import { AnimatePresence, motion } from 'motion/react';
import { useWedding } from '../context/WeddingContext';
import { useLanguage } from '../context/LanguageContext';
import { CategoryFilterBar } from '../components/CategoryFilterBar';
import { InvitationModal } from '../components/InvitationModal';
import {
  findDuplicateGuest,
  formatRsvpDeadline,
  Guest,
  GuestType,
  isRsvpLinkExpired,
  PUBLIC_HOSTING_URL,
  RsvpStatus,
} from '../types';
import { exportBulkQRCodesPdf } from '../utils/pdfReports';
import { translateGuestType, translateRsvpStatus } from '../i18n/translations';

export function Guests() {
  const {
    guests,
    tables,
    categories,
    settings,
    upsertGuest,
    markRsvpLinkSent,
    deleteGuest,
    deleteAllGuests,
    importGuestsBatch,
    showToast,
    confirmAction,
  } = useWedding();
  const { t, lang } = useLanguage();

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
  const [formError, setFormError] = useState('');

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
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (g: Guest) => {
    setEditingGuest(g);
    setName(g.name);
    setPhone(g.phone || '');
    setType(g.type);
    setCategory(g.category || '');
    setTable(g.table || '');
    setFormError('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const trimmedName = name.trim();
    const trimmedPhone = phone.trim();
    if (!trimmedName) return;
    if (trimmedPhone.replace(/\D/g, '').length < 6) {
      const msg = t('guests.phoneRequiredToast', { name: trimmedName });
      setFormError(msg);
      showToast(msg, 'error');
      return;
    }

    const dup = findDuplicateGuest(
      { id: editingGuest?.id, name: trimmedName, phone: trimmedPhone },
      guests,
    );
    if (dup) {
      const dupMsg =
        dup.reason === 'identical'
          ? t('guests.dupIdentical', { name: dup.guest.name, code: dup.guest.code })
          : dup.reason === 'phone'
            ? t('guests.dupPhone', { phone: trimmedPhone, name: dup.guest.name, code: dup.guest.code })
            : dup.reason === 'code'
              ? t('guests.dupCode', { code: dup.guest.code, name: dup.guest.name })
              : t('guests.dupName', { name: dup.guest.name, code: dup.guest.code });
      setFormError(dupMsg);
      showToast(dupMsg, 'error');
      return;
    }

    // Seul l'invité confirme sa présence via son lien RSVP personnel
    const latestEditingGuest = editingGuest
      ? guests.find((x) => x.id === editingGuest.id) || editingGuest
      : null;
    const preservedRsvp: RsvpStatus = latestEditingGuest ? latestEditingGuest.rsvp : 'En attente';
    const preservedLocked = latestEditingGuest ? latestEditingGuest.locked : false;
    const preservedActive = latestEditingGuest ? preservedRsvp === 'Oui' : false;
    try {
      await upsertGuest({
        ...(latestEditingGuest || {}),
        id: latestEditingGuest?.id,
        name: trimmedName,
        phone: trimmedPhone,
        type,
        category: category.trim(),
        table: table.trim(),
        rsvp: preservedRsvp,
        locked: preservedLocked,
        invitationActive: preservedActive,
      });
      showToast(
        editingGuest ? t('guests.updatedToast') : t('guests.addedToast'),
        'success',
      );
      setModalOpen(false);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : t('guests.dupIdentical', { name: trimmedName, code: '' });
      setFormError(errMsg);
      showToast(errMsg, 'error');
    }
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
      const { added, skipped } = await importGuestsBatch(rows);
      if (added === 0 && skipped > 0) {
        showToast(t('guests.importedAllDupesToast', { skipped }), 'error');
      } else if (skipped > 0) {
        showToast(t('guests.importedWithDupesToast', { added, skipped }), 'gold');
      } else {
        showToast(t('guests.importedToast', { count: added }), 'success');
      }
    } catch {
      showToast(t('guests.importError'), 'error');
    } finally {
      e.target.value = '';
    }
  };

  const deadlineLabel = formatRsvpDeadline(settings.eventDate, lang);
  const rsvpExpired = isRsvpLinkExpired(settings.eventDate);
  const rsvpBaseUrl = usePublicHostingUrl
    ? PUBLIC_HOSTING_URL
    : `${window.location.origin}${window.location.pathname}`;

  const buildWhatsAppRsvpUrl = (g: Guest) => {
    const rsvpUrl = `${rsvpBaseUrl}?rsvp=${encodeURIComponent(g.code)}`;
    const msg = t('guests.waMsg', {
      name: g.name,
      couple: settings.coupleNames,
      date: settings.eventDate,
      deadline: deadlineLabel,
      url: rsvpUrl,
    });
    const digits = (g.phone || '').replace(/\D/g, '');
    return digits ? `https://wa.me/${digits}?text=${encodeURIComponent(msg)}` : '';
  };

  const handleMarkWhatsAppRsvpSent = (g: Guest) => {
    markRsvpLinkSent(g.id).catch(() => undefined);
    showToast(t('guests.whatsappOpened', { name: g.name }), 'gold');
  };

  const handleBulkPdf = async () => {
    const confirmed = filtered.filter((g) => g.rsvp === 'Oui');
    if (confirmed.length === 0) {
      return showToast(t('guests.noConfirmedBulk'), 'error');
    }
    setExportingBulk(true);
    try {
      await exportBulkQRCodesPdf(settings.coupleNames, confirmed, lang);
      showToast(t('guests.bulkSuccess', { count: confirmed.length }), 'success');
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
            {t('guests.title')}
          </h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('guests.subtitle', { count: guests.length })}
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
            className="btn-secondary"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t('guests.importCsv')}
          </button>
          <button
            type="button"
            disabled={exportingBulk}
            onClick={handleBulkPdf}
            className="btn-secondary"
          >
            <FileDown className="h-4 w-4" aria-hidden="true" />
            {exportingBulk ? t('common.exporting') : t('guests.qrPdf')}
          </button>
          {guests.length > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ok = await confirmAction({
                  title: t('guests.clearTitle'),
                  message: t('guests.clearMsg', { count: guests.length }),
                  confirmLabel: t('guests.clearConfirm'),
                  danger: true,
                });
                if (ok) {
                  await deleteAllGuests();
                  showToast(t('guests.cleared'), 'info');
                }
              }}
              className="btn-danger-outline"
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
              {t('guests.clearAll')}
            </button>
          )}
          <button
            type="button"
            onClick={openAdd}
            className="btn-primary"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t('guests.addGuest')}
          </button>
        </div>
      </div>

      {/* Deadline & Guest-Only RSVP Rule Banner */}
      <div className="rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-stone-700 dark:text-stone-300">
          <Clock className={`h-4 w-4 shrink-0 ${rsvpExpired ? 'text-red-600' : 'text-[#c9a227]'}`} aria-hidden="true" />
          <span>
            <strong>{t('guests.rulePrefix')}</strong>
            {t('guests.ruleMiddle')}
            <strong>{deadlineLabel}</strong>
            {t('guests.ruleSuffix')}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setUsePublicHostingUrl((v) => !v)}
          className="btn-secondary !min-h-[34px] !px-3 !py-1.5 !text-xs"
        >
          <Globe className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
          {usePublicHostingUrl ? t('guests.domainPublic') : t('guests.domainPreview')}
        </button>
      </div>

      <CategoryFilterBar
        scope="guests"
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder={t('guests.searchPlaceholder')}
        selectedCategory={selectedCategory}
        onCategoryChange={setSelectedCategory}
        extraRight={
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'Oui', 'En attente', 'Non'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[40px] rounded-xl px-3 text-xs font-semibold border transition-all duration-150 active:scale-[0.98] cursor-pointer ${
                  statusFilter === st
                    ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#c9a227] dark:text-stone-950 shadow-xs'
                    : 'bg-white dark:bg-[#1b1916] border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:border-[#c9a227]'
                }`}
              >
                {st === 'ALL' ? t('guests.allStatuses') : translateRsvpStatus(st, lang)}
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
                <th className="px-4 py-3.5 font-semibold">{t('guests.colCode')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('guests.colGuest')}</th>
                <th className="px-4 py-3.5 font-semibold hidden md:table-cell">{t('guests.colCategory')}</th>
                <th className="px-4 py-3.5 font-semibold hidden sm:table-cell">{t('guests.colTable')}</th>
                <th className="px-4 py-3.5 font-semibold">{t('guests.colRsvp')}</th>
                <th className="px-4 py-3.5 font-semibold text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-stone-500">
                    {t('guests.empty')}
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
                        <div className="text-xs text-stone-500 dark:text-stone-400 flex flex-wrap gap-x-2 items-center">
                          <span>{translateGuestType(g.type, lang)}</span>
                          {g.phone ? (
                            <span>· {g.phone}</span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              · {t('guests.missingPhoneBadge')}
                            </span>
                          )}
                          <span className="sm:hidden">· {t('guests.colTable')} : {g.table || '—'}</span>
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
                        <span
                          className={`inline-flex rounded-lg px-2.5 py-1 text-xs font-semibold ${
                            g.rsvp === 'Oui' || g.rsvp === 'Non' ? 'uppercase tracking-wide' : ''
                          } ${rsvpBadge}`}
                        >
                          {translateRsvpStatus(g.rsvp, lang)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setInvitePreviewGuest(g)}
                            title={
                              g.rsvp === 'Oui'
                                ? t('guests.inviteActivatedTitle')
                                : t('guests.inviteLockedTitle')
                            }
                            aria-label={`${g.name} — ${g.rsvp === 'Oui' ? t('guests.inviteActivatedTitle') : t('guests.inviteLockedTitle')}`}
                            className={`btn-icon ${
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
                          {(g.phone || '').replace(/\D/g, '').length >= 6 ? (
                            <a
                              href={buildWhatsAppRsvpUrl(g)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => handleMarkWhatsAppRsvpSent(g)}
                              title={t('guests.whatsappTitle')}
                              aria-label={`${t('guests.whatsappTitle')} — ${g.name}`}
                              className="btn-icon text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </a>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                showToast(t('guests.phoneRequiredToast', { name: g.name }), 'error');
                                openEdit(g);
                              }}
                              title={t('guests.missingPhoneBadge')}
                              aria-label={`${t('guests.missingPhoneBadge')} — ${g.name}`}
                              className="btn-icon text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                            >
                              <MessageCircle className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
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
                                showToast(t('guests.unlockedToast', { name: g.name }), 'info');
                              }}
                              title={t('guests.unlockTooltip')}
                              aria-label={`${t('guests.unlockTooltip')} — ${g.name}`}
                              className="btn-icon text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30"
                            >
                              <LockOpen className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEdit(g)}
                            aria-label={`${t('common.edit')} ${g.name}`}
                            className="btn-icon text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800"
                          >
                            <Pencil className="h-4 w-4" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await confirmAction({
                                title: t('guests.deleteTitle', { name: g.name }),
                                message: t('guests.deleteMsg'),
                                danger: true,
                              });
                              if (ok) {
                                await deleteGuest(g);
                                showToast(t('guests.deletedToast', { name: g.name }), 'info');
                              }
                            }}
                            aria-label={`${t('common.delete')} ${g.name}`}
                            className="btn-icon text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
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
            aria-labelledby="guest-modal-title"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onSubmit={handleSubmit}
              className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl space-y-4 max-h-[90dvh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h2 id="guest-modal-title" className="text-lg font-bold text-stone-900 dark:text-stone-100 flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#c9a227]" aria-hidden="true" />
                  {editingGuest ? t('guests.editTitle', { name: editingGuest.name }) : t('guests.newTitle')}
                </h2>
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  aria-label={t('common.close')}
                  className="btn-icon text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('guests.fullName')}
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder={t('guests.fullNamePlaceholder')}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('guests.whatsappPhone')}
                  </label>
                  <input
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => {
                      setPhone(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="+243..."
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('guests.typeLabel')}
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as GuestType)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  >
                    <option value="Singleton">{t('guests.typeSingleton')}</option>
                    <option value="Couple">{t('guests.typeCouple')}</option>
                    <option value="Mariés">{t('guests.typeMaries')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('common.category')}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-3 text-sm"
                  >
                    <option value="">{t('guests.noCategory')}</option>
                    {guestCategories.map((c) => (
                      <option key={c.id} value={c.label}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-stone-600 dark:text-stone-400 mb-1">
                    {t('guests.colTable')}
                  </label>
                  <input
                    type="text"
                    list="table-suggestions"
                    value={table}
                    onChange={(e) => setTable(e.target.value)}
                    placeholder={t('guests.tablePlaceholder')}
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
                    <span className="font-semibold text-stone-600 dark:text-stone-400">{t('guests.rsvpStatus')}</span>
                    <span className="font-bold text-stone-900 dark:text-stone-100">
                      {translateRsvpStatus(editingGuest ? editingGuest.rsvp : 'En attente', lang)}
                    </span>
                  </div>
                  <p className="text-stone-500 dark:text-stone-400 leading-relaxed">
                    {t('guests.modalRule', { deadline: deadlineLabel })}
                  </p>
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
                  className="btn-primary px-5"
                >
                  {t('common.save')}
                </button>
              </div>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {invitePreviewGuest && (
        <InvitationModal
          guest={guests.find((x) => x.id === invitePreviewGuest.id) || invitePreviewGuest}
          onClose={() => setInvitePreviewGuest(null)}
        />
      )}
    </div>
  );
}
