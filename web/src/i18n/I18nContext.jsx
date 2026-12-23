import React, { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef } from 'react';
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

const AUTH_MESSAGE_MAP = {
  'akun tidak ditemukan': 'auth.accountNotFound',
  'email atau password salah': 'auth.invalidCredentials',
  'akun anda dinonaktifkan, silakan hubungi manager': 'auth.accountDisabled',
  'email dan password wajib diisi': 'auth.emailPasswordRequired',
  'email wajib diisi': 'auth.emailRequired',
  'email sudah terdaftar': 'auth.emailAlreadyRegistered',
  'kode otp berhasil dikirim ke email': 'auth.otpSentBackend',
  'gagal mengirim kode otp via email': 'auth.otpSendEmailFailed',
  'email dan kode otp wajib diisi': 'auth.emailAndOtpRequired',
  'kode otp salah atau telah kedaluwarsa': 'auth.otpWrongOrExpired',
  'verifikasi otp berhasil': 'auth.otpVerifiedBackend',
  'data registrasi dan token verifikasi wajib lengkap': 'auth.registrationIncomplete',
  'token verifikasi tidak valid atau kedaluwarsa': 'auth.verifyTokenInvalid',
  'token verifikasi tidak sesuai dengan email': 'auth.verifyTokenEmailMismatch',
  'password baru minimal 8 karakter': 'auth.newPasswordMinError',
  'akun tidak ditemukan atau tidak dapat direset melalui halaman ini': 'auth.accountNotResettable',
  'terjadi kesalahan server': 'auth.serverError',
  'terjadi kesalahan saat menghubungi server.': 'auth.serverError',
  'failed to fetch': 'errors.NETWORK_ERROR',
  'network error': 'errors.NETWORK_ERROR',
};

const I18nContext = createContext({
  lang: 'id',
  locale: 'id-ID',
  setLang: () => {},
  t: (key) => key,
  tError: (_code, fallback) => fallback || '',
  translateAuthMessage: (msg) => msg || '',
});

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) return normalizeLang(saved);
    } catch {}
    return 'id';
  });

  const langTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (langTimerRef.current) {
        clearTimeout(langTimerRef.current);
      }
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.susunoLangPhase;
      }
    };
  }, []);

  const setLang = useCallback((next) => {
    const norm = normalizeLang(next);
    const applyLang = () => {
      setLangState(norm);
      try {
        localStorage.setItem(STORAGE_KEY, norm);
      } catch {}
      if (typeof document !== 'undefined') {
        document.documentElement.lang = norm;
      }
      window.dispatchEvent(new CustomEvent('susuno:lang-change', { detail: { lang: norm } }));
    };

    const currentLang = typeof document !== 'undefined' ? normalizeLang(document.documentElement.lang) : norm;
    const reduceMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (norm === currentLang || reduceMotion || typeof document === 'undefined') {
      if (langTimerRef.current) {
        clearTimeout(langTimerRef.current);
        langTimerRef.current = null;
      }
      if (typeof document !== 'undefined') {
        delete document.documentElement.dataset.susunoLangPhase;
      }
      applyLang();
      return;
    }

    if (langTimerRef.current) {
      clearTimeout(langTimerRef.current);
    }

    document.documentElement.dataset.susunoLangPhase = 'out';
    langTimerRef.current = setTimeout(() => {
      applyLang();
      document.documentElement.dataset.susunoLangPhase = 'in';
      langTimerRef.current = setTimeout(() => {
        delete document.documentElement.dataset.susunoLangPhase;
        langTimerRef.current = null;
      }, 190);
    }, 140);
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

  const translateAuthMessage = useCallback(
    (rawMessage, fallbackKey = 'errors.UNKNOWN') => {
      const text = String(rawMessage || '').trim();
      if (!text) return t(fallbackKey);
      const mappedKey = AUTH_MESSAGE_MAP[text.toLowerCase()];
      if (mappedKey) return t(mappedKey);
      return text;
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
      translateAuthMessage,
    }),
    [lang, setLang, t, tError, translateAuthMessage]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

export default I18nContext;
