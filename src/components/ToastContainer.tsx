import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Info, Sparkles, X, AlertCircle } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useWedding();
  const { t } = useLanguage();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="no-print fixed bottom-4 right-4 z-[2000] flex flex-col gap-2 max-w-[min(92vw,370px)] pointer-events-none"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <AnimatePresence initial={false}>
        {toasts.map((toast) => {
          const tone =
            toast.variant === 'success'
              ? 'bg-gradient-to-b from-emerald-600 to-emerald-800 text-white border-emerald-500/70'
              : toast.variant === 'error'
                ? 'bg-gradient-to-b from-red-600 to-red-800 text-white border-red-500/70'
                : toast.variant === 'gold'
                  ? 'acm-gold-gradient text-[#171515] border-[#D9B8A7]'
                  : 'acm-dark-surface text-[#F4EDE5] border-[#6D5145]';

          const Icon =
            toast.variant === 'success'
              ? CheckCircle2
              : toast.variant === 'error'
                ? AlertCircle
                : toast.variant === 'gold'
                  ? Sparkles
                  : Info;

          return (
            <motion.div
              key={toast.id}
              layout
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              role="status"
              className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-xl ${tone}`}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="flex-1 leading-snug">{toast.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                aria-label={t('toast.close')}
                className="rounded-md p-1 opacity-75 hover:opacity-100 active:scale-95 transition cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
