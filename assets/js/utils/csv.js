/**
 * فاکتوریار — CSV (سازگار با اکسل فارسی: UTF-8 + BOM)
 */
import { toEn } from './numbers.js';

const DEFAULT_DELIM = ',';

/** تبدیل آرایه‌ای از آبجکت به متن CSV */
export function toCSV(rows, columns, options = {}) {
  const delim = options.delimiter || DEFAULT_DELIM;
  const eol = options.eol || '\r\n';
  const bom = options.bom !== false;
  if (!rows || !rows.length) return (bom ? '\ufeff' : '') + (columns || []).map(c => esc(c.label || c.key, delim)).join(delim);

  const cols = columns || Object.keys(rows[0]).map(k => ({ key: k, label: k }));
  const lines = [];
  if (options.header !== false) {
    lines.push(cols.map(c => esc(c.label || c.key, delim)).join(delim));
  }
  for (const r of rows) {
    lines.push(cols.map(c => {
      let v = typeof c.value === 'function' ? c.value(r) : r[c.key];
      if (v === null || v === undefined) v = '';
      if (typeof v === 'object') v = JSON.stringify(v);
      return esc(String(v), delim);
    }).join(delim));
  }
  return (bom ? '\ufeff' : '') + lines.join(eol);
}

function esc(s, delim) {
  const need = s.includes(delim) || s.includes('"') || s.includes('\n') || s.includes('\r');
  return need ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** تجزیه متن CSV (پشتیبانی از نقل‌قول، BOM، جداکننده خودکار) */
export function parseCSV(text, options = {}) {
  let s = String(text || '');
  if (s.charCodeAt(0) === 0xFEFF) s = s.slice(1);
  const delim = options.delimiter || detectDelimiter(s);
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') { field += '"'; i++; }
        else inQ = false;
      } else field += c;
    } else if (c === '"') inQ = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\r') { /* skip */ }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim() !== ''));
}

export function detectDelimiter(s) {
  const firstLine = String(s).split(/\r?\n/).find(l => l.trim()) || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let inQ = false;
  for (const c of firstLine) {
    if (c === '"') inQ = !inQ;
    else if (!inQ && counts[c] !== undefined) counts[c]++;
  }
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] || ',';
}

/** تبدیل CSV به آرایه آبجکت با کلیدهای هدر */
export function csvToObjects(text, options = {}) {
  const rows = parseCSV(text, options);
  if (!rows.length) return [];
  const header = rows[0].map(h => String(h).trim());
  return rows.slice(1).map(r => {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] !== undefined ? String(r[i]).trim() : ''; });
    return o;
  });
}

/** نرمال‌سازی مقادیر عددی/بولی ورودی CSV */
export function normalizeValue(v) {
  const s = toEn(String(v ?? '')).trim();
  if (s === '') return '';
  if (/^(true|false|بله|خیر|yes|no)$/i.test(s)) return /^(true|بله|yes)$/i.test(s);
  if (/^-?\d+(\.\d+)?$/.test(s.replace(/,/g, ''))) return parseFloat(s.replace(/,/g, ''));
  return s;
}

/** ساخت ستون‌های CSV از کلیدهای داده */
export function autoColumns(rows, labels = {}) {
  if (!rows.length) return [];
  return Object.keys(rows[0]).map(k => ({ key: k, label: labels[k] || k }));
}

/** ادغام ردیف‌های تخت (nested) برای خروجی CSV */
export function flattenRows(rows) {
  return rows.map(r => {
    const o = {};
    const walk = (obj, prefix) => {
      for (const [k, v] of Object.entries(obj)) {
        const key = prefix ? prefix + '.' + k : k;
        if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, key);
        else o[key] = Array.isArray(v) ? JSON.stringify(v) : v;
      }
    };
    walk(r, '');
    return o;
  });
}
