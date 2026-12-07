import React, { createContext, useContext, useState, useCallback, useEffect, useMemo } from 'react';
import id from './locales/id.js';
import en from './locales/en.js';

const STORAGE_KEY = 'susuno_lang';
const DICTS = { id, en };

function normalizeLang(val) {
  if (!val) return 'id';
  const s = String(val).toLowerCase();
  if (s.startsWith('en')) return 'en';
  return 'id';
}

function getNested(obj, path) {
  if (!obj || !path) return undefined;
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj);
}

const I18nContext = createContext({
  lang: 'id',
  locale: 'id-ID',
  setLang: () => {},
  t: (key) => key,
});

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return normalizeLang(saved);
    } catch {}
    return 'id';
  });

  const setLang = useCallback((next) => {
    const norm = normalizeLang(next);
    setLangState(norm);
    try {
      localStorage.setItem(STORAGE_KEY, norm);
    } catch {}
    if (typeof document !== 'undefined') {
      document.documentElement.lang = norm;
    }
    window.dispatchEvent(new CustomEvent('susuno:lang-change', { detail: { lang: norm } }));
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang;
    }
  }, [lang]);

  useEffect(() => {
    const onSync = (e) => {
      if (e.detail?.lang) setLangState(normalizeLang(e.detail.lang));
    };
    window.addEventListener('susuno:sync-lang', onSync);
    return () => window.removeEventListener('susuno:sync-lang', onSync);
  }, []);

  const t = useCallback(
    (key, params = null) => {
      const dict = DICTS[lang] || DICTS.id;
      let val = getNested(dict, key);
      if (val === undefined) {
        val = getNested(DICTS.en, key);
      }
      if (typeof val !== 'string') return key;
      if (!params) return val;
      return val.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined ? String(params[k]) : `{${k}}`));
    },
    [lang]
  );

  const tError = useCallback(
    (code, fallbackMessage) => {
      if (code) {
        const key = `errors.${code}`;
        const translated = t(key);
        if (translated !== key) return translated;
      }
      return fallbackMessage || t('errors.UNKNOWN');
    },
    [t]
  );

  const value = useMemo(
    () => ({
      lang,
      locale: lang === 'en' ? 'en-US' : 'id-ID',
      setLang,
      t,
      tError,
    }),
    [lang, setLang, t, tError]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

export default I18nContext;
