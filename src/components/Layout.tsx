import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CheckCheck,
  CreditCard,
  FileSpreadsheet,
  GlassWater,
  Home,
  LayoutGrid,
  LogOut,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  QrCode,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useWedding } from '../context/WeddingContext';
import { translateRsvpStatus, TranslationKey } from '../i18n/translations';
import { PageId } from '../types';
import { LanguageSwitcher } from './LanguageSwitcher';
import { SyncStatusButton, ThemeToggleButton } from './SyncThemeControls';

interface NavSection {
  titleKey: TranslationKey;
  items: Array<{ id: PageId; labelKey: TranslationKey; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_SECTIONS: NavSection[] = [
  {
    titleKey: 'nav.section.org',
    items: [
      { id: 'dashboard', labelKey: 'nav.dashboard', icon: Home },
      { id: 'guests', labelKey: 'nav.guests', icon: Users },
      { id: 'rsvp', labelKey: 'nav.rsvp', icon: CalendarCheck },
      { id: 'seating', labelKey: 'nav.seating', icon: LayoutGrid },
    ],
  },
  {
    titleKey: 'nav.section.fin',
    items: [
      { id: 'budget', labelKey: 'nav.budget', icon: CreditCard },
      { id: 'invoices', labelKey: 'nav.invoices', icon: FileSpreadsheet },
      { id: 'providers', labelKey: 'nav.providers', icon: Package },
      { id: 'consumption', labelKey: 'nav.consumption', icon: GlassWater },
    ],
  },
  {
    titleKey: 'nav.section.day',
    items: [
      { id: 'entrance', labelKey: 'nav.entrance', icon: QrCode },
      { id: 'settings', labelKey: 'nav.settings', icon: Settings },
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
  const {
    user,
    settings,
    guests,
    syncStatus,
    lastSavedAt,
    isDark,
    toggleDark,
    logout,
    syncNow,
    showToast,
    unseenRsvpIds,
    markAllRsvpsSeen,
  } = useWedding();
  const { lang, t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('acm_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const notifRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('acm_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // Ignore storage failures in restricted contexts
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setNotifOpen(false);
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onPointerDown);
    };
  }, []);

  const handleSelectPage = (page: PageId) => {
    onNavigate(page);
    setSidebarOpen(false);
    setNotifOpen(false);
  };

  const displayName = user?.displayName || user?.email?.split('@')[0] || t('nav.organizer');
  const initials = displayName.charAt(0).toUpperCase();

  const unseenSet = useMemo(() => new Set(unseenRsvpIds), [unseenRsvpIds]);
  const matchingUnseenGuests = useMemo(
    () =>
      guests
        .filter(
          (g) =>
            (unseenSet.has(g.id) || unseenSet.has(g.code)) &&
            (g.rsvp === 'Oui' || g.rsvp === 'Non'),
        )
        .sort((a, b) =>
          `${b.rsvpDate || ''} ${b.rsvpTime || ''}`.localeCompare(`${a.rsvpDate || ''} ${a.rsvpTime || ''}`),
        ),
    [guests, unseenSet],
  );
  const unseenCount = matchingUnseenGuests.length;
  const unseenGuests = useMemo(() => matchingUnseenGuests.slice(0, 6), [matchingUnseenGuests]);

  const locale = lang === 'en' ? 'en-GB' : 'fr-FR';
  const rawDate = now.toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const formattedDate = rawDate.charAt(0).toUpperCase() + rawDate.slice(1);
  const formattedTime = now.toLocaleTimeString(locale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  return (
    <div className="min-h-dvh flex flex-col acm-canvas text-[#171515] dark:text-[#F4EDE5]">
      {/* Sticky Google Maps Demo Key quota/auth warning banner */}
      {quotaExceeded && (
        <div
          role="alert"
          className="no-print sticky top-0 z-[1200] bg-amber-50 dark:bg-amber-950/90 border-b border-amber-300 dark:border-amber-800 px-4 py-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-100 flex items-center justify-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <span>{t('nav.quotaWarning')}</span>
        </div>
      )}

      <div className="flex flex-1 min-h-0">
        {/* Mobile sidebar backdrop */}
        <AnimatePresence>
          {sidebarOpen && (
            <motion.div
              key="sidebar-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="no-print fixed inset-0 z-40 bg-[#171515]/60 backdrop-blur-xs lg:hidden"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
          )}
        </AnimatePresence>

        {/* Sidebar navigation */}
        <aside
          id="app-sidebar"
          aria-label={t('nav.mainAria')}
          className={`no-print fixed inset-y-0 left-0 z-50 acm-sidebar-bg text-[#F4EDE5] flex flex-col border-r border-[#6D5145]/35 transition-[transform,width] duration-300 ease-out lg:translate-x-0 lg:static ${
            sidebarCollapsed ? 'w-64 lg:w-[78px]' : 'w-64'
          } ${sidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}`}
          style={{ paddingTop: 'env(safe-area-inset-top, 0px)', paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        >
          <div
            className={`flex items-center gap-2.5 border-b border-[#D9B8A7]/15 ${
              sidebarCollapsed ? 'lg:justify-center px-3.5 py-4' : 'justify-between px-4 py-4'
            }`}
          >
            <div className={`flex items-center gap-3 min-w-0 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
              <div className="h-9 w-9 rounded-xl acm-gold-gradient text-[#171515] font-luxury-title font-bold text-xs flex items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_6px_14px_-4px_rgba(184,137,82,0.55)]">
                ACM
              </div>
              <div className="min-w-0">
                <div className="font-luxury-title text-[11px] font-bold uppercase tracking-wider text-[#D9B8A7] truncate">
                  Wedding Manager
                </div>
                <div className="text-xs text-[#F4EDE5]/75 truncate">{settings.coupleNames || 'Jennifer & Arnold'}</div>
              </div>
            </div>

            {sidebarCollapsed && (
              <div
                className="hidden lg:flex h-9 w-9 rounded-xl acm-gold-gradient text-[#171515] font-luxury-title font-bold text-xs items-center justify-center shrink-0 shadow-[inset_0_1px_0_rgba(255,255,255,0.45)] cursor-pointer"
                onClick={() => setSidebarCollapsed(false)}
                title={t('nav.expandSidebar')}
              >
                ACM
              </div>
            )}

            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t('nav.closeMenu')}
              className="lg:hidden rounded-lg p-2 text-[#D9B8A7]/80 hover:text-white hover:bg-white/10 active:scale-95 transition cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title={t('nav.collapseSidebar')}
                aria-label={t('nav.collapseSidebar')}
                className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#D9B8A7]/70 hover:text-[#F4EDE5] hover:bg-white/10 transition cursor-pointer shrink-0"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
            {NAV_SECTIONS.map((section) => (
              <div key={section.titleKey}>
                <div
                  className={`px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-widest text-[#D9B8A7]/60 ${
                    sidebarCollapsed ? 'lg:hidden' : ''
                  }`}
                >
                  {t(section.titleKey)}
                </div>
                {sidebarCollapsed && <div className="hidden lg:block mx-3 my-2 h-px bg-[#D9B8A7]/12" />}
                <ul className="space-y-1">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = activePage === item.id;
                    const showBadge = item.id === 'rsvp' && unseenCount > 0;
                    const label = t(item.labelKey);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectPage(item.id)}
                          aria-current={active ? 'page' : undefined}
                          title={sidebarCollapsed ? label : undefined}
                          className={`relative w-full min-h-[44px] flex items-center rounded-xl text-sm font-medium transition-all duration-150 cursor-pointer active:scale-[0.98] ${
                            sidebarCollapsed ? 'lg:justify-center lg:px-0 px-3 py-2.5 gap-3' : 'px-3 py-2.5 gap-3'
                          } ${
                            active
                              ? 'bg-gradient-to-r from-[#B88952]/28 via-[#C98267]/16 to-transparent text-[#F4EDE5] font-semibold border border-[#B88952]/45 shadow-[inset_0_1px_0_rgba(244,237,229,0.12)]'
                              : 'text-[#D9B8A7]/80 border border-transparent hover:bg-white/[0.06] hover:text-[#F4EDE5]'
                          }`}
                        >
                          <Icon
                            className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-[#B88952]' : 'text-[#D9B8A7]/70'}`}
                            aria-hidden="true"
                          />
                          <span className={`truncate flex-1 text-left ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                            {label}
                          </span>
                          {showBadge && (
                            <span
                              className={`inline-flex items-center justify-center rounded-md bg-gradient-to-b from-[#C98267] to-[#A66E4F] px-1.5 py-0.5 text-[10px] font-bold text-white shadow-xs tabular-nums ${
                                sidebarCollapsed ? 'lg:absolute lg:top-1.5 lg:right-1.5 lg:px-1 lg:py-0 lg:min-w-[16px]' : ''
                              }`}
                              aria-label={t('rsvpAlert.banner', { count: unseenCount })}
                            >
                              {unseenCount}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>

          <div className="border-t border-[#D9B8A7]/15 p-3">
            {sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title={t('nav.expandSidebar')}
                aria-label={t('nav.expandSidebar')}
                className="hidden lg:flex w-full min-h-[38px] items-center justify-center rounded-lg text-[#D9B8A7]/75 hover:text-white hover:bg-white/10 mb-2 transition cursor-pointer"
              >
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
            <div className={`flex items-center gap-3 ${sidebarCollapsed ? 'lg:flex-col lg:gap-2' : ''}`}>
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={displayName}
                  className="h-9 w-9 rounded-full object-cover border border-[#B88952]/70 shrink-0"
                />
              ) : (
                <div className="h-9 w-9 rounded-full acm-gold-gradient text-[#171515] font-bold text-sm flex items-center justify-center shrink-0">
                  {initials}
                </div>
              )}
              <div className={`min-w-0 flex-1 ${sidebarCollapsed ? 'lg:hidden' : ''}`}>
                <div className="text-sm font-semibold text-[#F4EDE5] truncate">{displayName}</div>
                <div className="text-[11px] text-[#D9B8A7]/70 truncate">{user?.email}</div>
              </div>
              <button
                type="button"
                onClick={logout}
                title={t('nav.logout')}
                aria-label={t('nav.logout')}
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#D9B8A7]/75 hover:text-white hover:bg-white/10 active:scale-95 transition cursor-pointer"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </aside>

        {/* Main workspace column */}
        <div className="flex-1 flex flex-col min-w-0">
          <header
            className="no-print sticky top-0 z-30 border-b border-[#D9B8A7]/55 dark:border-[#6D5145]/45 acm-header-glass backdrop-blur-md px-3.5 sm:px-6 py-2.5 flex items-center justify-between gap-2.5"
            style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top, 0px))' }}
          >
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                aria-expanded={sidebarOpen}
                aria-controls="app-sidebar"
                aria-label={t('nav.openMenu')}
                className="lg:hidden min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-xl text-[#171515] dark:text-[#F4EDE5] hover:bg-[#D9B8A7]/25 dark:hover:bg-[#6D5145]/30 active:scale-95 transition cursor-pointer"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex flex-col items-start min-w-0 gap-0.5">
                <span className="inline-flex items-center rounded-lg border border-[#B88952]/35 bg-[#B88952]/10 px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-wider text-[#8F6534] dark:text-[#D9B8A7] truncate max-w-full">
                  {settings.coupleNames || 'Jennifer & Arnold'}
                </span>
                <span className="text-[11px] font-medium text-[#6D5145] dark:text-[#D9B8A7]/80 truncate tabular-nums max-w-full">
                  {formattedTime} · {formattedDate}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2.5">
              {/* Notification Bell Dropdown */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={() => setNotifOpen((v) => !v)}
                  aria-expanded={notifOpen}
                  aria-label={t('nav.notifications')}
                  title={t('nav.notifications')}
                  className={`relative min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer active:scale-[0.97] ${
                    unseenCount > 0
                      ? 'border-[#C98267]/60 bg-gradient-to-b from-[#FAF0EA] to-[#F2DFD5] dark:from-[#3B2520] dark:to-[#291A16] text-[#8F4D35] dark:text-[#F4EDE5]'
                      : 'border-[#D9B8A7]/75 dark:border-[#6D5145]/75 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] text-[#6D5145] dark:text-[#D9B8A7]'
                  }`}
                >
                  <Bell className={`h-4 w-4 shrink-0 ${unseenCount > 0 ? 'text-[#C98267]' : ''}`} aria-hidden="true" />
                  {unseenCount > 0 && (
                    <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-md bg-gradient-to-b from-[#C98267] to-[#A66E4F] px-1 text-[10px] font-bold text-white tabular-nums">
                      {unseenCount}
                    </span>
                  )}
                </button>

                <AnimatePresence>
                  {notifOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 8, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 6, scale: 0.97 }}
                      transition={{ duration: 0.16 }}
                      className="absolute right-0 mt-2 w-72 sm:w-80 acm-modal p-3.5 z-50"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#D9B8A7]/40 dark:border-[#6D5145]/40">
                        <span className="font-luxury-title text-xs font-bold uppercase tracking-wider text-[#6D5145] dark:text-[#D9B8A7]">
                          {t('nav.notifications')}
                        </span>
                        {unseenCount > 0 && (
                          <button
                            type="button"
                            onClick={async () => {
                              markAllRsvpsSeen();
                              showToast(t('rsvp.allSeenToast'), 'success');
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A66E4F] dark:text-[#D9B8A7] hover:underline cursor-pointer"
                          >
                            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            {t('rsvp.markAllSeen')}
                          </button>
                        )}
                      </div>

                      {unseenGuests.length === 0 ? (
                        <p className="py-5 text-center text-xs text-[#6D5145] dark:text-[#D9B8A7]/70">
                          {t('nav.noNotifications')}
                        </p>
                      ) : (
                        <ul className="divide-y divide-[#D9B8A7]/30 dark:divide-[#6D5145]/30 max-h-60 overflow-y-auto my-1">
                          {unseenGuests.map((g) => (
                            <li key={g.id}>
                              <button
                                type="button"
                                onClick={() => handleSelectPage('rsvp')}
                                className="w-full text-left py-2.5 px-2 rounded-lg hover:bg-[#F4EDE5]/70 dark:hover:bg-[#3B2C27]/50 transition flex items-center justify-between gap-2 cursor-pointer"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-semibold text-[#171515] dark:text-[#F4EDE5] truncate">
                                    {g.name}
                                  </div>
                                  <div className="text-[11px] text-[#6D5145] dark:text-[#D9B8A7]/75 truncate">
                                    {g.rsvpDate ? `${g.rsvpDate}${g.rsvpTime ? ` · ${g.rsvpTime}` : ''}` : g.code}
                                  </div>
                                </div>
                                <span
                                  className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold shrink-0 ${
                                    g.rsvp === 'Oui'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                      : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                                  }`}
                                >
                                  {translateRsvpStatus(g.rsvp, lang)}
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}

                      <button
                        type="button"
                        onClick={() => handleSelectPage('rsvp')}
                        className="mt-2 w-full btn-secondary !min-h-[36px] !text-xs"
                      >
                        {t('nav.viewAllRsvp')}
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Language switcher FR / EN */}
              <LanguageSwitcher />

              {/* Auto-save & real-time sync button */}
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

              {/* Dark mode toggle */}
              <ThemeToggleButton isDark={isDark} onToggle={toggleDark} />
            </div>
          </header>

          <main id="main-content" className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
