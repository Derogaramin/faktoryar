/**
 * فاکتوریار — مدیریت تم (روز/شب)، رنگ اصلی و چگالی رابط
 */
import { settings, setSettings, on } from '../data/db.js';
import { getPrefs, setPrefs } from '../data/store.js';

const ACCENTS = [
  { id: '#2f6df6', name: 'لاجوردی' },
  { id: '#0ca678', name: 'زمردی' },
  { id: '#7048e8', name: 'بنفش' },
  { id: '#e8590c', name: 'نارنجی' },
  { id: '#d6336c', name: 'سرخابی' },
  { id: '#1098ad', name: 'فیروزه‌ای' },
  { id: '#5c940d', name: 'زیتونی' },
  { id: '#495057', name: 'خاکستری' },
];

function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const s = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

function mix(hex, target, amount) {
  const [r1, g1, b1] = hexToRgb(hex);
  const [r2, g2, b2] = hexToRgb(target);
  const m = (a, b) => Math.round(a + (b - a) * amount);
  return `#${[m(r1, r2), m(g1, g2), m(b1, b2)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

export function applyTheme(patch = {}) {
  const th = { ...settings().theme, ...patch };
  const root = document.documentElement;
  const mode = th.mode || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  root.setAttribute('data-theme', mode);
  root.setAttribute('data-density', th.density || 'comfortable');

  const accent = th.accent || '#2f6df6';
  const [r, g, b] = hexToRgb(accent);
  root.style.setProperty('--primary', accent);
  root.style.setProperty('--primary-rgb', `${r},${g},${b}`);
  root.style.setProperty('--primary-hover', mix(accent, mode === 'dark' ? '#ffffff' : '#000000', 0.14));
  root.style.setProperty('--primary-soft', mode === 'dark' ? `rgba(${r},${g},${b},0.18)` : `rgba(${r},${g},${b},0.10)`);
  root.style.setProperty('--base-font-size', (th.fontSize || 14) + 'px');

  setPrefs({ themeMode: mode });
  document.body.setAttribute('data-theme', mode);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', mode === 'dark' ? '#0e1116' : '#f5f7fb');
  return th;
}

export function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  setSettings({ theme: { mode: next } });
  applyTheme({ mode: next });
  document.dispatchEvent(new CustomEvent('theme-changed', { detail: { mode: next } }));
  return next;
}

export function setAccent(color) {
  setSettings({ theme: { accent: color } });
  applyTheme({ accent: color });
}

export function setDensity(d) { setSettings({ theme: { density: d } }); applyTheme({ density: d }); }
export function setFontSize(px) { setSettings({ theme: { fontSize: px } }); applyTheme({ fontSize: px }); }

export function currentMode() { return document.documentElement.getAttribute('data-theme') || 'light'; }

export function initTheme() {
  const prefs = getPrefs();
  const th = settings().theme || {};
  const mode = th.mode || prefs.themeMode || 'light';
  applyTheme({ ...th, mode });
  on('settings', () => applyTheme());
  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', e => {
      if (!settings().theme.mode || settings().theme.mode === 'auto') applyTheme({ mode: e.matches ? 'dark' : 'light' });
    });
  }
}

export { ACCENTS };
