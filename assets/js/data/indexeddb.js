/**
 * فاکتوریار — لایه IndexedDB برای داده‌های > ۵MB
 * v1.8.1: مهاجرت تدریجی از localStorage به IndexedDB
 */

const DB_NAME = 'faktoryar_db';
const DB_VERSION = 1;
const STORES = ['documents', 'movements', 'finance', 'products', 'parties'];

let db = null;

export function openDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('IndexedDB پشتیبانی نمی‌شود')); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const d = e.target.result;
      for (const store of STORES) {
        if (!d.objectStoreNames.contains(store)) {
          d.createObjectStore(store, { keyPath: 'id' });
        }
      }
    };
    req.onsuccess = (e) => { db = e.target.result; resolve(db); };
    req.onerror = (e) => reject(e.target.error);
  });
}

export function idbPut(store, record) {
  return new Promise((resolve, reject) => {
    if (!db) { reject(new Error('DB not open')); return; }
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).put(record);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

export function idbGet(store, id) {
  return new Promise((resolve, reject) => {
    if (!db) { resolve(null); return; }
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).get(id);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export function idbGetAll(store) {
  return new Promise((resolve, reject) => {
    if (!db) { resolve([]); return; }
    const tx = db.transaction(store, 'readonly');
    const req = tx.objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

export function idbDelete(store, id) {
  return new Promise((resolve, reject) => {
    if (!db) { resolve(false); return; }
    const tx = db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    tx.oncomplete = () => resolve(true);
    tx.onerror = () => reject(tx.error);
  });
}

/** مهاجرت داده‌های بزرگ از localStorage به IndexedDB */
export async function migrateLargeCollections() {
  try {
    await openDB();
    // مهاجرت documents و movements اگر > ۱MB
    const raw = localStorage.getItem('faktoryar_db_v1');
    if (!raw) return { migrated: false };
    const data = JSON.parse(raw);
    let migrated = 0;
    for (const store of STORES) {
      if (data[store] && Object.keys(data[store]).length > 1000) {
        for (const [id, record] of Object.entries(data[store])) {
          await idbPut(store, { ...record, id });
          migrated++;
        }
      }
    }
    return { migrated, count: migrated };
  } catch (e) {
    console.warn('[indexeddb] مهاجرت ناموفق:', e.message);
    return { migrated: false, error: e.message };
  }
}
