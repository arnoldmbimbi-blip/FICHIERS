import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  Check,
  Cloud,
  CloudOff,
  CreditCard,
  FileSpreadsheet,
  GlassWater,
  Home,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Package,
  QrCode,
  Settings,
  Sun,
  Users,
  X,
  AlertTriangle,
} from 'lucide-react';
import { useWedding } from '../context/WeddingContext';
import { PageId } from '../types';

interface NavSection {
  title: string;
  items: Array<{ id: PageId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Organisation',
    items: [
      { id: 'dashboard', label: 'Tableau de bord', icon: Home },
      { id: 'guests', label: 'Invités', icon: Users },
      { id: 'rsvp', label: 'RSVP', icon: CalendarCheck },
      { id: 'seating', label: 'Plan de salle', icon: LayoutGrid },
    ],
  },
  {
    title: 'Finances & Logistique',
    items: [
      { id: 'budget', label: 'Budget', icon: CreditCard },
      { id: 'invoices', label: 'Facturation', icon: FileSpreadsheet },
      { id: 'providers', label: 'Prestataires', icon: Package },
      { id: 'consumption', label: 'Consommation', icon: GlassWater },
    ],
  },
  {
    title: 'Jour J & Système',
    items: [
      { id: 'entrance', label: "Contrôle d'entrée", icon: QrCode },
      { id: 'settings', label: 'Paramètres', icon: Settings },
    ],
  },
];

interface LayoutProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  quotaExceeded: boolean;
  children: React.ReactNode;
}

export function Layout({ activePage, onNavigate, quotaExceeded, children }: LayoutProps) {
  const { user, settings, syncStatus, lastSavedAt, isDark, toggleDark, logout, syncNow, showToast } = useWedding();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const handleSelectPage = (page: PageId) => {
    onNavigate(page);
    setSidebarOpen(false);
  };

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Organisateur';
  const initials = displayName.charAt(0).toUpperCase();

  const savedTimeText = lastSavedAt
    ? lastSavedAt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    : null;

  return (
    <div className="min-h-dvh flex flex-col bg-[#f7f4ee] dark:bg-[#11100e] text-stone-900 dark:text-stone-100">
      {/* Sticky Google Maps Demo Key quota/auth warning banner (Case A) */}
      {quotaExceeded && (
        <div
          role="alert"
          className="no-print sticky top-0 z-[1200] bg-amber-50 dark:bg-amber-950/90 border-b border-amber-300 dark:border-amber-800 px-4 py-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-100 flex items-center justify-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>
            Quota Google Maps temporairement atteint ou clé invalide. Les liens d'itinéraire externes restent disponibles.
          </span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Mobile sidebar backdrop */}
        {sidebarOpen && (
          <div
            className="no-print fixed inset-0 z-40 bg-black/50 backdrop-blur-xs lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
        )}

        {/* Sidebar navigation */}
        <aside
          id="app-sidebar"
          aria-label="Navigation principale"
          className={`no-print fixed inset-y-0 left-0 z-50 w-64 bg-[#161412] text-stone-100 flex flex-col border-r border-stone-800/80 transition-transform duration-300 ease-out lg:translate-x-0 lg:static ${
            sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
          }`}
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div className="flex items-center justify-between gap-3 px-4 py-4 border-b border-white/10">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-[#c9a227] to-[#e8d48b] text-stone-950 font-bold text-xs flex items-center justify-center shrink-0 shadow-sm">
                ACM
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#e8d48b] truncate">
                  Wedding Manager
                </div>
                <div className="text-xs text-stone-400 truncate">{settings.coupleNames || 'Jennifer & Arnold'}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label="Fermer le menu"
              className="lg:hidden rounded-lg p-2 text-stone-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
            {NAV_SECTIONS.map((section) => (
              <div key={section.title}>
                <div className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-stone-500">
                  {section.title}
                </div>
                <ul className="space-y-1">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = activePage === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectPage(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full min-h-[44px] flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#c9a227]/15 text-[#e8d48b] font-semibold'
                              : 'text-stone-300 hover:bg-white/5 hover:text-white'
                          }`}
                        >
                          <Icon
                            className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#e8d48b]' : 'text-stone-400'}`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{item.label}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="border-t border-white/10 p-3.5">
            <div className="flex items-center gap-3">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  className="h-9 w-9 rounded-full object-cover border border-[#c9a227]/50 shrink-0"
                />
              ) : (
                <div className="h-9 w-9 rounded-full bg-[#c9a227] text-stone-950 font-bold text-sm flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white truncate">{displayName}</div>
                <div className="text-[11px] text-stone-400 truncate">{user?.email}</div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Se déconnecter"
                aria-label="Se déconnecter"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-stone-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main workspace column */}
        <div className="flex-1 flex flex-col min-w-0">
          <header
            className="no-print sticky top-0 z-30 border-b border-stone-200 dark:border-stone-800 bg-white/90 dark:bg-[#161412]/90 backdrop-blur-md px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3"
            style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))' }}
          >
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-expanded={sidebarOpen}
                aria-controls="app-sidebar"
                aria-label="Ouvrir le menu de navigation"
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <span className="text-xs font-bold uppercase tracking-wider text-[#9c7914] dark:text-[#e8d48b] block truncate">
                  {settings.coupleNames || 'Jennifer & Arnold'}
                </span>
                <span className="text-[11px] text-stone-500 dark:text-stone-400 hidden sm:block">
                  {settings.eventDate} · {settings.venue}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-3">
              {/* Auto-save & real-time sync button */}
              <button
                type="button"
                onClick={async () => {
                  const ok = await syncNow();
                  if (ok) {
                    showToast('Paramètres et données synchronisés avec le cloud', 'success');
                  } else {
                    showToast('Synchronisation impossible — vérifiez votre connexion', 'error');
                  }
                }}
                disabled={syncStatus === 'saving'}
                title="Synchroniser maintenant avec le cloud"
                aria-label="Synchroniser maintenant avec le cloud"
                aria-live="polite"
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium border transition cursor-pointer disabled:opacity-70 ${
                  syncStatus === 'saving'
                    ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
                    : syncStatus === 'offline' || syncStatus === 'error'
                      ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/80'
                      : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:border-emerald-400'
                }`}
              >
                {syncStatus === 'saving' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    <span className="hidden xs:inline">Sauvegarde…</span>
                  </>
                ) : syncStatus === 'offline' ? (
                  <>
                    <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Hors ligne</span>
                  </>
                ) : syncStatus === 'error' ? (
                  <>
                    <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Erreur sync</span>
                  </>
                ) : (
                  <>
                    <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    <Check className="h-3 w-3 -ml-1" aria-hidden="true" />
                    <span className="hidden sm:inline">
                      Synchronisé{savedTimeText ? ` · ${savedTimeText}` : ''}
                    </span>
                  </>
                )}
              </button>

              {/* Dark mode toggle */}
              <button
                type="button"
                onClick={toggleDark}
                aria-label={isDark ? 'Activer le mode clair' : 'Activer le mode sombre'}
                title={isDark ? 'Mode clair' : 'Mode sombre'}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 hover:border-[#c9a227] transition cursor-pointer"
              >
                {isDark ? <Sun className="h-4 w-4 text-[#e8d48b]" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
              </button>
            </div>
          </header>

          <main id="main-content" className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
