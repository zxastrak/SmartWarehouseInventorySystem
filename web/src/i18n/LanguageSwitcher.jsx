import React from 'react';
import { useI18n } from './I18nContext.jsx';

export default function LanguageSwitcher({ className = '', compact = false, variant = 'default' }) {
  const { lang, setLang, t } = useI18n();

  const handleToggle = (code, active) => {
    setLang(active ? (code === 'id' ? 'en' : 'id') : code);
  };

  if (variant === 'auth-pill') {
    return (
      <div
        role="group"
        aria-label={t('common.language')}
        className={className || undefined}
        style={{
          position: 'absolute',
          top: '1.5rem',
          right: '1.5rem',
          zIndex: 10,
          display: 'inline-grid',
          gridTemplateColumns: '1fr 1fr',
          padding: '2.5px',
          borderRadius: '10px',
          border: '1px solid var(--susuno-border, #dfe4d9)',
          background: 'transparent',
          width: '81px',
          height: '35px',
        }}
      >
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: '2.5px',
            left: '2.5px',
            width: '38px',
            height: '28px',
            borderRadius: '8px',
            background: 'var(--susuno-primary-fill, #25705e)',
            transform: lang === 'en' ? 'translateX(38px)' : 'translateX(0)',
            transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
          }}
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
              style={{
                position: 'relative',
                zIndex: 1,
                border: 'none',
                background: 'transparent',
                padding: 0,
                fontSize: '11px',
                fontWeight: 800,
                cursor: 'pointer',
                color: active ? '#ffffff' : 'var(--susuno-muted, #596153)',
                transition: 'color 200ms ease',
              }}
            >
              {opt.label}
            </button>
          );
        })}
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
