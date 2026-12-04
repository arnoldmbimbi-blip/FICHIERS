import { AnimatePresence, motion } from 'motion/react';
import { CheckSquare, Trash2, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface EntranceDeleteDialogProps {
  open: boolean;
  selectedCount: number;
  totalCount: number;
  busy?: boolean;
  onDeleteSelected: () => void | Promise<void>;
  onDeleteAll: () => void | Promise<void>;
  onClose: () => void;
}

export function EntranceDeleteDialog({
  open,
  selectedCount,
  totalCount,
  busy = false,
  onDeleteSelected,
  onDeleteAll,
  onClose,
}: EntranceDeleteDialogProps) {
  const { t } = useLanguage();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="entrance-delete-dialog-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[1500] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="entrance-delete-dialog-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h2 id="entrance-delete-dialog-title" className="text-base font-bold text-stone-900 dark:text-stone-100">
                    {t('ent.deleteDialogTitle')}
                  </h2>
                  <p className="text-xs sm:text-sm text-stone-600 dark:text-stone-400">
                    {t('ent.deleteDialogMsg')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                aria-label={t('common.close')}
                className="btn-icon !min-h-[32px] !min-w-[32px] text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                disabled={busy || selectedCount === 0}
                onClick={onDeleteSelected}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/90 dark:bg-amber-950/35 px-4 py-2.5 text-xs sm:text-sm font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-950/60 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
              >
                <CheckSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t('ent.deleteSelectedBtn', { count: selectedCount })}
              </button>

              {selectedCount === 0 && (
                <p className="text-[11px] text-stone-500 dark:text-stone-400 text-center">
                  {t('ent.deleteNoSelectionHint')}
                </p>
              )}

              <button
                type="button"
                disabled={busy || totalCount === 0}
                onClick={onDeleteAll}
                className="w-full btn-danger-solid !min-h-[44px] !text-xs sm:!text-sm"
              >
                <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t('ent.deleteAllBtn', { count: totalCount })}
              </button>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="btn-secondary !min-h-[38px] !px-4 !text-xs"
              >
                {t('common.cancel')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
