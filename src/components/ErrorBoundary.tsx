import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = {
    hasError: false,
    errorMessage: '',
  };

  static getDerivedStateFromError(error: Error): State {
    let msg = error.message || 'Une erreur inattendue est survenue.';
    try {
      const parsed = JSON.parse(msg);
      if (parsed && parsed.error) {
        msg = `Erreur de synchronisation (${parsed.operationType || 'accès'}) : ${parsed.error}`;
      }
    } catch {
      // plain string error
    }
    return { hasError: true, errorMessage: msg };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-6">
          <div className="max-w-md w-full rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-8 shadow-xl text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="font-serif-display text-xl font-bold text-stone-900 dark:text-stone-100 mb-2">
              Une interruption est survenue
            </h1>
            <p className="text-sm text-stone-600 dark:text-stone-400 mb-6 break-words">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-stone-900 dark:bg-[#c9a227] text-white dark:text-stone-950 px-5 py-3 text-sm font-semibold hover:opacity-90 transition cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Recharger l'application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
