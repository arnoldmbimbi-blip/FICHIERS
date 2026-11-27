import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Copy, LogIn, LogOut, ShieldAlert, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ToastContainer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { WeddingProvider, useWedding } from './context/WeddingContext';
import { PageId } from './types';
import { Dashboard } from './pages/Dashboard';
import { Guests } from './pages/Guests';
import { RSVP } from './pages/RSVP';
import { Seating } from './pages/Seating';
import { Budget } from './pages/Budget';
import { Invoices } from './pages/Invoices';
import { Providers } from './pages/Providers';
import { Consumption } from './pages/Consumption';
import { Entrance } from './pages/Entrance';
import { Settings } from './pages/Settings';
import { PublicRSVP } from './pages/PublicRSVP';

function AppShell() {
  const { user, authLoading, isAuthorizedAdmin, dataLoading, loginWithGoogle, logout, showToast } = useWedding();
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [quotaExceeded, setQuotaExceeded] = useState(false);

  const publicRsvpCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('rsvp') || params.get('id') || params.get('code') || '';
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  if (publicRsvpCode) {
    return <PublicRSVP inviteCode={publicRsvpCode} />;
  }

  if (authLoading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] gap-3">
        <div className="h-9 w-9 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
        <p className="text-xs font-semibold text-stone-500">Chargement de votre espace...</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#161412] text-stone-100 p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-800 bg-[#1f1c19] p-8 shadow-2xl text-center space-y-6">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-gradient-to-br from-[#c9a227] to-[#e8d48b] text-stone-950 font-bold text-sm flex items-center justify-center">
            ACM
          </div>
          <div className="space-y-1.5">
            <h1 className="font-serif-display text-2xl font-bold text-white">ACM Wedding Manager</h1>
            <p className="text-sm text-stone-400">
              Connectez-vous avec Google pour accéder à l&apos;espace synchronisé du mariage.
            </p>
          </div>
          <button
            type="button"
            onClick={loginWithGoogle}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-[#c9a227] text-stone-950 font-bold text-sm hover:bg-[#e8d48b] transition cursor-pointer"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            Continuer avec Google
          </button>
          <p className="text-[11px] text-stone-500 flex items-center justify-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
            Sauvegarde automatique & synchronisation multi-appareils
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-4">
        <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 shadow-xl text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-serif-display text-xl font-bold">Accès administrateur requis</h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            Votre compte (<strong>{user.email}</strong>) n&apos;est pas encore autorisé sur cet espace mariage. Transmettez
            votre UID à l&apos;organisateur principal :
          </p>
          <div className="flex items-center gap-2 rounded-xl bg-stone-100 dark:bg-stone-900 p-3">
            <code className="flex-1 font-mono-code text-xs break-all select-all">{user.uid}</code>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(user.uid);
                showToast('UID copié', 'success');
              }}
              aria-label="Copier mon UID"
              className="p-2 rounded-lg bg-stone-900 dark:bg-[#c9a227] text-white dark:text-stone-950 cursor-pointer"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-2 text-xs font-semibold text-stone-500 hover:underline cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Changer de compte
          </button>
        </div>
      </div>
    );
  }

  const renderPage = () => {
    if (dataLoading) {
      return (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <div className="h-8 w-8 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
          <p className="text-xs text-stone-500">Synchronisation temps réel en cours...</p>
        </div>
      );
    }
    switch (activePage) {
      case 'dashboard':
        return <Dashboard onNavigate={setActivePage} />;
      case 'guests':
        return <Guests />;
      case 'rsvp':
        return <RSVP />;
      case 'seating':
        return <Seating />;
      case 'budget':
        return <Budget />;
      case 'invoices':
        return <Invoices />;
      case 'providers':
        return <Providers />;
      case 'consumption':
        return <Consumption />;
      case 'entrance':
        return <Entrance />;
      case 'settings':
        return <Settings />;
      default:
        return <Dashboard onNavigate={setActivePage} />;
    }
  };

  return (
    <Layout activePage={activePage} onNavigate={setActivePage} quotaExceeded={quotaExceeded}>
      <AnimatePresence mode="wait">
        <motion.div
          key={activePage}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {renderPage()}
        </motion.div>
      </AnimatePresence>
    </Layout>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <WeddingProvider>
          <AppShell />
          <ToastContainer />
          <ConfirmDialog />
        </WeddingProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
