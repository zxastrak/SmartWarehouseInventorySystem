import React from 'react';
import { useI18n } from './I18nContext.jsx';

export default function LanguageSwitcher({ className = '', compact = false }) {
  const { lang, setLang, t } = useI18n();

  return (
    <div
      className={`susuno-lang-switcher ${className}`.trim()}
      role="group"
      aria-label={t('common.language')}
      style={compact ? { padding: 2 } : undefined}
    >
      {[
        { code: 'id', label: 'ID', title: 'Bahasa Indonesia' },
        { code: 'en', label: 'EN', title: 'English' },
      ].map((opt) => {
        const active = lang === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            title={opt.title}
            aria-pressed={active}
            onClick={() => setLang(opt.code)}
            className={`susuno-lang-btn${active ? ' is-active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
