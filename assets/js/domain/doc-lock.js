/**
 * فاکتوریار — قفل سند پس از تأیید (حسابرسی اسناد)
 * v1.4.5: سند تأییدشده غیرقابل ویرایش می‌شود مگر با باز کردن قفل
 */
import { query, cmd } from '../data/db.js';
import { log } from '../data/db.js';

/** قفل کردن سند پس از تأیید */
export function lockDocument(docId) {
  const doc = query.find('documents', docId);
  if (!doc) throw new Error('سند یافت نشد');
  if (doc.status !== 'confirmed') throw new Error('فقط اسناد تأییدشده قابل قفل هستند');
  cmd.update('documents', docId, { locked: true, lockedAt: new Date().toISOString() });
  log('قفل سند', 'documents', docId, doc.docNumber);
  return true;
}

/** باز کردن قفل سند (نیازمند نقش مدیر) */
export function unlockDocument(docId, reason = '') {
  const doc = query.find('documents', docId);
  if (!doc) throw new Error('سند یافت نشد');
  cmd.update('documents', docId, { locked: false, unlockedAt: new Date().toISOString(), unlockReason: reason });
  log('باز کردن قفل سند', 'documents', docId, `${doc.docNumber} — ${reason}`);
  return true;
}

/** بررسی قفل سند */
export function isDocumentLocked(docId) {
  const doc = query.find('documents', docId);
  return doc?.locked === true;
}
