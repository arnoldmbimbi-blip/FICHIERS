import { useEffect } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useWedding } from '../context/WeddingContext';

export function ConfirmDialog() {
  const { confirmState } = useWedding();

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

  if (!confirmState) return null;

  return (
    <div
      className="no-print fixed inset-0 z-[1500] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) confirmState.resolve(false);
      }}
    >
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1b1916] border border-stone-200 dark:border-stone-800 p-6 shadow-2xl">
        <div className="flex items-start gap-3.5">
          <div
            className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${
              confirmState.danger
                ? 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                : 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            <AlertTriangle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="flex-1">
            <h2 id="confirm-dialog-title" className="text-base font-bold text-stone-900 dark:text-stone-100">
              {confirmState.title}
            </h2>
            <p className="mt-1.5 text-sm text-stone-600 dark:text-stone-400 leading-relaxed">
              {confirmState.message}
            </p>
          </div>
        </div>
        <div className="mt-6 flex justify-end gap-2.5">
          <button
            type="button"
            onClick={() => confirmState.resolve(false)}
            className="min-h-[42px] rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 px-4 py-2 text-sm font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 transition cursor-pointer"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={() => confirmState.resolve(true)}
            className={`min-h-[42px] rounded-xl px-4 py-2 text-sm font-semibold text-white transition cursor-pointer ${
              confirmState.danger ? 'bg-red-700 hover:bg-red-800' : 'bg-stone-900 dark:bg-[#c9a227] dark:text-stone-950 hover:opacity-90'
            }`}
          >
            {confirmState.confirmLabel || 'Confirmer'}
          </button>
        </div>
      </div>
    </div>
  );
}
