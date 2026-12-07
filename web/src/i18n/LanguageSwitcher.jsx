import React from 'react';
import { useI18n } from './I18nContext.jsx';

export default function LanguageSwitcher() {
  const { lang, setLang } = useI18n();

  return (
    <div
      role="group"
      aria-label="Language switcher"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        background: '#f1f4eb',
        border: '1px solid #dfe4d9',
        borderRadius: '8px',
        padding: '2px',
        gap: '2px',
        flexShrink: 0,
      }}
    >
      {['id', 'en'].map((code) => {
        const active = lang === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => setLang(code)}
            aria-pressed={active}
            title={code === 'id' ? 'Bahasa Indonesia' : 'English'}
            style={{
              border: 0,
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '11px',
              fontWeight: 700,
              letterSpacing: '0.4px',
              cursor: 'pointer',
              background: active ? '#2e5b32' : 'transparent',
              color: active ? '#ffffff' : '#525c48',
              transition: 'all 0.15s ease',
            }}
          >
            {code.toUpperCase()}
          </button>
        );
      })}
    </div>
  );
}
