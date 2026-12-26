import { useState, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';

export const PUBLIC_THEME_STORAGE_KEY = 'susuno_landing_theme';
const PUBLIC_THEME_EVENT = 'susuno-public-theme-change';

export function getPublicTheme() {
  try {
    const saved = localStorage.getItem(PUBLIC_THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  return 'light';
}

export function applyPublicTheme(nextTheme) {
  const normalized = nextTheme === 'dark' ? 'dark' : 'light';
  try {
    localStorage.setItem(PUBLIC_THEME_STORAGE_KEY, normalized);
  } catch {}
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.susunoTheme = normalized;
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(PUBLIC_THEME_EVENT, { detail: normalized }));
  }
  return normalized;
}

export function usePublicTheme() {
  const [theme, setTheme] = useState(getPublicTheme);

  useEffect(() => {
    const onThemeEvent = (event) => {
      const next = event?.detail === 'dark' ? 'dark' : 'light';
      setTheme(next);
    };
    const onStorage = (event) => {
      if (event.key === PUBLIC_THEME_STORAGE_KEY) {
        setTheme(event.newValue === 'dark' ? 'dark' : 'light');
      }
    };
    window.addEventListener(PUBLIC_THEME_EVENT, onThemeEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(PUBLIC_THEME_EVENT, onThemeEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const canTransition =
      !reduceMotion &&
      typeof document !== 'undefined' &&
      typeof document.startViewTransition === 'function';

    if (canTransition) {
      const wrap = document.createElement('div');
      wrap.className = 'susuno-theme-sweep-wrap';
      ['l1', 'l2', 'l3'].forEach((cls) => {
        const band = document.createElement('div');
        band.className = `susuno-theme-sweep-band ${cls}`;
        wrap.appendChild(band);
      });
      document.body.appendChild(wrap);
      try {
        const transition = document.startViewTransition(() => {
          flushSync(() => {
            applyPublicTheme(nextTheme);
            setTheme(nextTheme);
          });
        });
        transition.finished.finally(() => {
          wrap.remove();
        });
        return;
      } catch {
        wrap.remove();
      }
    }

    applyPublicTheme(nextTheme);
    setTheme(nextTheme);
  }, [theme]);

  return [theme, toggleTheme];
}
