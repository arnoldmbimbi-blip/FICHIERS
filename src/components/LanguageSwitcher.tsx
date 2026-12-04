import { Globe } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface LanguageSwitcherProps {
  variant?: 'default' | 'dark';
}

export function LanguageSwitcher({ variant = 'default' }: LanguageSwitcherProps) {
  const { lang, setLang, t } = useLanguage();

  const shellClass =
    variant === 'dark'
      ? 'border-stone-700/90 bg-stone-900/90 text-stone-300'
      : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-700 dark:text-stone-200 shadow-2xs';

  return (
    <div
      role="group"
      aria-label="Language / Langue"
      className={`inline-flex items-center rounded-xl border p-0.5 select-none shrink-0 ${shellClass}`}
    >
      <span className="pl-2 pr-1 text-[#c9a227]" aria-hidden="true">
        <Globe className="h-3.5 w-3.5" />
      </span>
      <button
        type="button"
        onClick={() => setLang('fr')}
        aria-pressed={lang === 'fr'}
        aria-label={t('common.switchToFr')}
        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold tracking-wider uppercase transition-all duration-150 cursor-pointer active:scale-[0.97] ${
          lang === 'fr'
            ? 'bg-stone-900 text-white dark:bg-[#c9a227] dark:text-stone-950 shadow-xs'
            : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
        }`}
      >
        FR
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        aria-label={t('common.switchToEn')}
        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold tracking-wider uppercase transition-all duration-150 cursor-pointer active:scale-[0.97] ${
          lang === 'en'
            ? 'bg-stone-900 text-white dark:bg-[#c9a227] dark:text-stone-950 shadow-xs'
            : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
        }`}
      >
        EN
      </button>
    </div>
  );
}
