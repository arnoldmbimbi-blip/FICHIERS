import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { Copy, LogIn, LogOut, QrCode, ShieldAlert, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { ToastContainer } from './components/ToastContainer';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import { SyncStatusButton, ThemeToggleButton } from './components/SyncThemeControls';
import { LanguageProvider, useLanguage } from './context/LanguageContext';
import { WeddingProvider, useWedding } from './context/WeddingContext';
import { isEntranceRoute, PageId } from './types';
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
import { PublicEntrance } from './pages/PublicEntrance';

function AppShell() {
  const {
    user,
    authLoading,
    isAuthorizedAdmin,
    dataLoading,
    settings,
    syncStatus,
    lastSavedAt,
    isDark,
    toggleDark,
    syncNow,
    loginWithGoogle,
    logout,
    showToast,
  } = useWedding();
  const { t } = useLanguage();
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [entranceRoute, setEntranceRoute] = useState<boolean>(() =>
    isEntranceRoute(window.location.pathname, window.location.search),
  );

  const publicRsvpCode = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('rsvp') || params.get('id') || params.get('code') || '';
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    const onPopState = () => {
      setEntranceRoute(isEntranceRoute(window.location.pathname, window.location.search));
    };
    window.addEventListener('gmp-quota-exceeded', onQuota);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuota);
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  if (publicRsvpCode) {
    return <PublicRSVP inviteCode={publicRsvpCode} />;
  }

  if (authLoading) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] gap-3">
        <div className="h-9 w-9 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
        <p className="text-xs font-semibold text-stone-500">{t('auth.loadingWorkspace')}</p>
      </div>
    );
  }

  if (entranceRoute) {
    if (user && isAuthorizedAdmin) {
      return (
        <div className="min-h-dvh bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100 flex flex-col">
          <header className="sticky top-0 z-30 border-b border-stone-200 dark:border-stone-800 bg-white/95 dark:bg-[#1b1916]/95 backdrop-blur-sm">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {settings.photoUrl || settings.venuePhotoUrl ? (
                  <img
                    src={settings.photoUrl || settings.venuePhotoUrl}
                    alt={settings.coupleNames}
                    className="h-10 w-10 rounded-full object-cover border-2 border-[#c9a227] shrink-0 shadow-xs"
                  />
                ) : (
                  <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#c9a227] to-[#e8d48b] text-stone-950 flex items-center justify-center shrink-0 shadow-xs">
                    <QrCode className="h-5 w-5" aria-hidden="true" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="font-serif-display font-bold text-sm sm:text-base truncate">
                    {settings.coupleNames}
                  </div>
                  <div className="text-[11px] text-stone-500 dark:text-stone-400 truncate">
                    {t('ent.standaloneBadge')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <LanguageSwitcher />
                <SyncStatusButton
                  syncStatus={syncStatus}
                  lastSavedAt={lastSavedAt}
                  onSync={async () => {
                    const ok = await syncNow();
                    if (ok) {
                      showToast(t('sync.toastOk'), 'success');
                    } else {
                      showToast(t('sync.toastFail'), 'error');
                    }
                  }}
                />
                <ThemeToggleButton isDark={isDark} onToggle={toggleDark} />
              </div>
            </div>
          </header>
          <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-6">
            {dataLoading ? (
              <div className="py-20 flex flex-col items-center justify-center gap-3">
                <div className="h-8 w-8 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
                <p className="text-xs text-stone-500">{t('common.syncing')}</p>
              </div>
            ) : (
              <Entrance standalone />
            )}
          </main>
        </div>
      );
    }
    return <PublicEntrance />;
  }

  if (!user) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#161412] text-stone-100 p-4 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher variant="dark" />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
          className="w-full max-w-md rounded-2xl border border-stone-800 bg-[#1f1c19] p-8 shadow-2xl text-center space-y-6"
        >
          <div className="mx-auto h-12 w-12 rounded-2xl bg-gradient-to-br from-[#c9a227] to-[#e8d48b] text-stone-950 font-bold text-sm flex items-center justify-center shadow-md">
            ACM
          </div>
          <div className="space-y-1.5">
            <h1 className="font-serif-display text-2xl font-bold text-white">{t('auth.title')}</h1>
            <p className="text-sm text-stone-400">{t('auth.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={loginWithGoogle}
            className="w-full min-h-[48px] inline-flex items-center justify-center gap-3 rounded-xl bg-gradient-to-r from-[#c9a227] to-[#dfb944] text-stone-950 font-bold text-sm shadow-md hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer"
          >
            <LogIn className="h-4 w-4" aria-hidden="true" />
            {t('auth.continueGoogle')}
          </button>
          <p className="text-[11px] text-stone-500 flex items-center justify-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-[#c9a227]" aria-hidden="true" />
            {t('auth.autoBackup')}
          </p>
        </motion.div>
      </div>
    );
  }

  if (!isAuthorizedAdmin) {
    return (
      <div className="min-h-dvh flex flex-col items-center justify-center bg-[#f7f4ee] dark:bg-[#11100e] p-4 relative">
        <div className="absolute top-4 right-4">
          <LanguageSwitcher />
        </div>
        <motion.div
          initial={{ opacity: 0, y: 12, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.22, ease: 'easeOut' }}
          className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-[#1b1916] p-7 shadow-xl text-center space-y-4"
        >
          <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
            <ShieldAlert className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="font-serif-display text-xl font-bold">{t('auth.adminRequired')}</h1>
          <p className="text-sm text-stone-600 dark:text-stone-400">
            {t('auth.notAuthorized', { email: user.email || '' })}
          </p>
          <div className="flex items-center gap-2 rounded-xl bg-stone-100 dark:bg-stone-900 p-3">
            <code className="flex-1 font-mono-code text-xs break-all select-all">{user.uid}</code>
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard?.writeText(user.uid);
                showToast(t('auth.uidCopied'), 'success');
              }}
              aria-label={t('auth.copyUid')}
              className="btn-primary !min-h-[36px] !px-2.5"
            >
              <Copy className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <button
            type="button"
            onClick={logout}
            className="btn-secondary !min-h-[38px] text-xs"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            {t('auth.switchAccount')}
          </button>
        </motion.div>
      </div>
    );
  }

  const renderPage = () => {
    if (dataLoading) {
      return (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <div className="h-8 w-8 rounded-full border-3 border-stone-300 border-t-[#c9a227] animate-spin" />
          <p className="text-xs text-stone-500">{t('common.syncing')}</p>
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
        <LanguageProvider>
          <WeddingProvider>
            <AppShell />
            <ToastContainer />
            <ConfirmDialog />
          </WeddingProvider>
        </LanguageProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
