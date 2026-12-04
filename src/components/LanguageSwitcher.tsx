import { Globe } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

interface LanguageSwitcherProps {
  variant?: 'default' | 'dark';
}

export function LanguageSwitcher({ variant = 'default' }: LanguageSwitcherProps) {
  const { lang, setLang, t } = useLanguage();

  const shellClass =
    variant === 'dark'
      ? 'border-[#6D5145]/80 bg-gradient-to-b from-[#29211F] to-[#171515] text-[#D9B8A7] shadow-xs'
      : 'border-[#D9B8A7]/80 dark:border-[#6D5145]/75 bg-gradient-to-b from-white to-[#F4EDE5] dark:from-[#29211F] dark:to-[#1C1716] text-[#171515] dark:text-[#F4EDE5] shadow-2xs';

  return (
    <div
      role="group"
      aria-label="Language / Langue"
      className={`inline-flex items-center rounded-xl border p-0.5 select-none shrink-0 ${shellClass}`}
    >
      <span className="pl-2 pr-1 text-[#B88952]" aria-hidden="true">
        <Globe className="h-3.5 w-3.5" />
      </span>
      <button
        type="button"
        onClick={() => setLang('fr')}
        aria-pressed={lang === 'fr'}
        aria-label={t('common.switchToFr')}
        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold tracking-wider uppercase transition-all duration-150 cursor-pointer active:scale-[0.97] ${
          lang === 'fr'
            ? 'acm-luxury-gradient text-[#F4EDE5] dark:acm-terracotta-gradient dark:text-[#171515] shadow-xs'
            : 'text-[#6D5145] dark:text-[#D9B8A7]/70 hover:text-[#171515] dark:hover:text-[#F4EDE5]'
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
            ? 'acm-luxury-gradient text-[#F4EDE5] dark:acm-terracotta-gradient dark:text-[#171515] shadow-xs'
            : 'text-[#6D5145] dark:text-[#D9B8A7]/70 hover:text-[#171515] dark:hover:text-[#F4EDE5]'
        }`}
      >
        EN
      </button>
    </div>
  );
}
