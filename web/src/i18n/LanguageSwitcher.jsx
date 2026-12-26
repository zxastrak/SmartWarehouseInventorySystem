import React from 'react';
import { useI18n } from './I18nContext.jsx';
import { usePublicTheme } from '../utils/publicTheme.js';

export default function LanguageSwitcher({ className = '', compact = false, variant = 'default' }) {
  const { lang, setLang, t } = useI18n();
  const [theme, toggleTheme] = usePublicTheme();

  const handleToggle = (code, active) => {
    setLang(active ? (code === 'id' ? 'en' : 'id') : code);
  };

  if (variant === 'auth-pill') {
    const themeLabel =
      theme === 'dark'
        ? lang === 'en'
          ? 'Switch to light mode'
          : 'Aktifkan mode terang'
        : lang === 'en'
          ? 'Switch to dark mode'
          : 'Aktifkan mode gelap';

    return (
      <div className={`auth-top-controls ${className}`.trim()}>
        <button
          type="button"
          className="auth-theme-toggle"
          onClick={toggleTheme}
          aria-label={themeLabel}
          aria-pressed={theme === 'dark'}
          title={themeLabel}
        >
          {theme === 'dark' ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
            </svg>
          )}
        </button>

        <div
          role="group"
          aria-label={t('common.language')}
          className="auth-lang-pill"
        >
          <span
            aria-hidden="true"
            className={`auth-lang-indicator${lang === 'en' ? ' is-en' : ''}`}
          />
          {[
            { code: 'id', label: 'ID', title: 'Bahasa Indonesia' },
            { code: 'en', label: 'EN', title: 'English' },
          ].map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                aria-pressed={active}
                aria-label={opt.title}
                onClick={() => handleToggle(opt.code, active)}
                className={`auth-lang-btn${active ? ' is-active' : ''}`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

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
            onClick={() => handleToggle(opt.code, active)}
            className={`susuno-lang-btn${active ? ' is-active' : ''}`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
