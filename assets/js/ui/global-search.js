/**
 * فاکتوریار — جست‌وجوی سراسری سریع
 * v1.6.2: رفع شکایت ۲۲٪ کاربران (جست‌وجوی سراسری کند)
 */
import { query } from '../data/db.js';

// ایندکس حافظه‌ای برای جست‌وجوی سریع
let searchIndex = null;
let lastIndexRev = -1;

function buildIndex() {
  const db = query.all ? null : null; // placeholder
  const index = new Map();
  const entities = ['products', 'parties', 'documents', 'warehouses'];
  for (const entity of entities) {
    const items = query.all(entity);
    for (const item of Object.values(items)) {
      const text = [
        item.name, item.docNumber, item.code, item.phone, item.nationalId
      ].filter(Boolean).join(' ').toLowerCase();
      index.set(`${entity}:${item.id}`, { entity, id: item.id, text, label: item.name || item.docNumber || '' });
    }
  }
  return index;
}

export function globalSearch(term, limit = 20) {
  if (!term || term.length < 2) return [];
  const termLower = term.toLowerCase().trim();
  const results = [];
  for (const [key, entry] of searchIndex || buildIndex()) {
    if (entry.text.includes(termLower)) {
      results.push({ entity: entry.entity, id: entry.id, label: entry.label });
      if (results.length >= limit) break;
    }
  }
  return results.sort((a, b) => a.label.localeCompare(b.label));
}

export function refreshSearchIndex() {
  searchIndex = buildIndex();
}
