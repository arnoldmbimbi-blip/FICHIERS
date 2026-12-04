import { useMemo } from 'react';
import { Check, Cloud, CloudOff, Loader2, Moon, Sun } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { SyncStatus } from '../types';

interface SyncStatusButtonProps {
  syncStatus: SyncStatus;
  lastSavedAt: Date | null;
  onSync: () => void | Promise<void>;
  compact?: boolean;
}

export function SyncStatusButton({
  syncStatus,
  lastSavedAt,
  onSync,
  compact = false,
}: SyncStatusButtonProps) {
  const { lang, t } = useLanguage();

  const savedTimeText = useMemo(
    () =>
      lastSavedAt
        ? lastSavedAt.toLocaleTimeString(lang === 'en' ? 'en-US' : 'fr-FR', {
            hour: '2-digit',
            minute: '2-digit',
          })
        : null,
    [lastSavedAt, lang],
  );

  return (
    <button
      type="button"
      onClick={onSync}
      disabled={syncStatus === 'saving'}
      title={t('sync.nowTitle')}
      aria-label={t('sync.nowTitle')}
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 min-h-[38px] text-xs font-semibold border transition-all duration-150 cursor-pointer active:scale-[0.97] disabled:opacity-70 ${
        syncStatus === 'saving'
          ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200'
          : syncStatus === 'offline' || syncStatus === 'error'
            ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/80'
            : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 hover:border-emerald-400'
      }`}
    >
      {syncStatus === 'saving' ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
          {!compact && <span className="hidden xs:inline">{t('sync.saving')}</span>}
        </>
      ) : syncStatus === 'offline' ? (
        <>
          <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {!compact && <span>{t('sync.offline')}</span>}
        </>
      ) : syncStatus === 'error' ? (
        <>
          <CloudOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {!compact && <span>{t('sync.error')}</span>}
        </>
      ) : (
        <>
          <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <Check className="h-3 w-3 -ml-1 shrink-0" aria-hidden="true" />
          {!compact && (
            <span className="hidden sm:inline">
              {t('sync.synced')}
              {savedTimeText ? ` · ${savedTimeText}` : ''}
            </span>
          )}
        </>
      )}
    </button>
  );
}

interface ThemeToggleButtonProps {
  isDark: boolean;
  onToggle: () => void;
}

export function ThemeToggleButton({ isDark, onToggle }: ThemeToggleButtonProps) {
  const { t } = useLanguage();

  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? t('theme.toLight') : t('theme.toDark')}
      title={isDark ? t('theme.light') : t('theme.dark')}
      className="btn-icon !min-h-[38px] !min-w-[38px]"
    >
      {isDark ? (
        <Sun className="h-4 w-4 text-[#e8d48b]" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
