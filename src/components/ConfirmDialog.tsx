import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';

export function ConfirmDialog() {
  const { confirmState } = useWedding();
  const { t } = useLanguage();

  useEffect(() => {
    if (!confirmState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        confirmState.resolve(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmState]);

  return (
    <AnimatePresence>
      {confirmState && (
        <motion.div
          key="confirm-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="no-print fixed inset-0 z-[1500] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-dialog-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) confirmState.resolve(false);
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="w-full max-w-md acm-modal p-6"
          >
            <div className="flex items-start gap-3.5">
              <div
                className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  confirmState.danger
                    ? 'bg-gradient-to-br from-red-100 to-red-200/70 text-red-700 dark:from-red-950/75 dark:to-red-900/40 dark:text-red-300'
                    : 'bg-gradient-to-br from-[#F4EDE5] to-[#D9B8A7]/70 text-[#A66E4F] dark:from-[#3B2C27] dark:to-[#29211F] dark:text-[#D9B8A7]'
                }`}
              >
                <AlertTriangle className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h2 id="confirm-dialog-title" className="font-luxury-title text-base font-bold text-[#171515] dark:text-[#F4EDE5]">
                  {confirmState.title}
                </h2>
                <p className="mt-1.5 text-sm text-[#6D5145] dark:text-[#D9B8A7]/80 leading-relaxed">
                  {confirmState.message}
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => confirmState.resolve(false)}
                className="btn-secondary"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => confirmState.resolve(true)}
                className={confirmState.danger ? 'btn-danger-solid' : 'btn-primary'}
              >
                {confirmState.confirmLabel || t('common.confirm')}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
