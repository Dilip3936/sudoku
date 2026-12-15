import { useEffect, useState } from 'react';

// Three-state colour scheme: 'system' (follow the OS), 'light' or 'dark'.
// The choice lives in localStorage and in <meta name="color-scheme">, which CSS maps onto the
// color-scheme property; index.html applies it before the first paint.
const KEY = 'color-scheme';
const meta = () => document.querySelector('meta[name="color-scheme"]');
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const THEME_COLORS = { light: '#eef0ec', dark: '#16181d' }; // = --paper in app.css

function read() {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch {
    return 'system';
  }
}

export function useColorScheme() {
  const [scheme, setScheme] = useState(read);
  const [systemDark, setSystemDark] = useState(darkQuery.matches);

  useEffect(() => {
    const onSystem = e => setSystemDark(e.matches);
    const onStorage = e => { if (e.key === KEY) setScheme(read()); }; // changed in another tab
    darkQuery.addEventListener('change', onSystem);
    window.addEventListener('storage', onStorage);
    return () => {
      darkQuery.removeEventListener('change', onSystem);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    meta().content = scheme === 'system' ? 'light dark' : scheme;
    // The browser's own toolbar colour follows the override too.
    document.querySelectorAll('meta[name="theme-color"]').forEach(tag => {
      tag.dataset.color ??= tag.content;
      tag.content = scheme === 'system' ? tag.dataset.color : THEME_COLORS[scheme];
    });
  }, [scheme]);

  function choose(next) {
    setScheme(next);
    try {
      if (next === 'system') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, next);
    } catch { /* still applied for this visit */ }
  }

  return { scheme, systemScheme: systemDark ? 'dark' : 'light', choose };
}
