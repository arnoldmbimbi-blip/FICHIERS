import { CheckCircle2, Info, Sparkles, X, AlertCircle } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';

export function ToastContainer() {
  const { toasts, dismissToast } = useWedding();

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      className="no-print fixed bottom-4 right-4 z-[2000] flex flex-col gap-2 max-w-[min(92vw,360px)] pointer-events-none"
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      {toasts.map((t) => {
        const tone =
          t.variant === 'success'
            ? 'bg-emerald-700 text-white border-emerald-600'
            : t.variant === 'error'
              ? 'bg-red-700 text-white border-red-600'
              : t.variant === 'gold'
                ? 'bg-[#c9a227] text-stone-950 border-[#b08b1b]'
                : 'bg-stone-900 text-white border-stone-700 dark:bg-stone-800';

        const Icon =
          t.variant === 'success'
            ? CheckCircle2
            : t.variant === 'error'
              ? AlertCircle
              : t.variant === 'gold'
                ? Sparkles
                : Info;

        return (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg transition-all duration-200 ${tone}`}
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 leading-snug">{t.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              aria-label="Fermer la notification"
              className="rounded-md p-1 opacity-75 hover:opacity-100 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
