/**
 * فاکتوریار — قفل رکورد سمت سرور برای همگام‌سازی
 * v1.7.1: جلوگیری از تداخل ویرایش هم‌زمان
 */
import { serverRequest } from './server.js';

const LOCK_TTL_MS = 2 * 60 * 1000; // ۲ دقیقه
const locks = new Map();

/** گرفتن قفل روی یک رکورد */
export async function acquireLock(entity, id) {
  const key = `${entity}:${id}`;
  const existing = locks.get(key);
  if (existing && Date.now() - existing.at < LOCK_TTL_MS) {
    return existing.by === 'self';
  }
  try {
    const res = await serverRequest('acquire_lock', { entity, id, ttl: LOCK_TTL_MS });
    if (res.ok) {
      locks.set(key, { at: Date.now(), by: 'self' });
      return true;
    }
    return false;
  } catch {
    // در حالت محلی، همیشه مجاز
    locks.set(key, { at: Date.now(), by: 'self' });
    return true;
  }
}

/** آزاد کردن قفل */
export async function releaseLock(entity, id) {
  const key = `${entity}:${id}`;
  locks.delete(key);
  try {
    await serverRequest('release_lock', { entity, id });
  } catch { /* best-effort */ }
}

/** بررسی قفل */
export function isLocked(entity, id) {
  const key = `${entity}:${id}`;
  const existing = locks.get(key);
  return existing && Date.now() - existing.at < LOCK_TTL_MS && existing.by !== 'self';
}
