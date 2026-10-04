/**
 * فاکتوریار — قفل دوره مالی (نقد C-20)
 * تا تاریخ `fiscal.lockUntil` هیچ ثبت/ویرایش/ابطالی روی اسناد، تراکنش‌ها،
 * چک‌ها، گردش انبار و تولید مجاز نیست؛ تا دفترهای بسته‌شده دست‌نخورده بمانند.
 */
import { settings } from '../data/db.js';
import { parseJalali } from '../utils/jalaali.js';

export function lockUntil() {
  return (settings().fiscal && settings().fiscal.lockUntil) || '';
}

function cmpJ(a, b) {
  const x = parseJalali(a), y = parseJalali(b);
  if (!x || !y) return 0;
  return (x.jy - y.jy) || (x.jm - y.jm) || (x.jd - y.jd);
}

export function isLocked(dateStr) {
  const l = lockUntil();
  if (!l || !dateStr) return false;
  return cmpJ(dateStr, l) <= 0;
}

/** توضیح فارسی برای پیام خطا */
export function lockMessage(label = 'این عملیات') {
  return `دوره مالی تا تاریخ ${lockUntil()} قفل است؛ ${label} با تاریخ پیش از آن مجاز نیست. (برای تغییر، قفل را در «تنظیمات ← زبان، ارز و اعداد» باز کنید)`;
}

export function assertOpen(dateStr, label = 'این عملیات') {
  if (isLocked(dateStr)) throw new Error(lockMessage(label));
}
