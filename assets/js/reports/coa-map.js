/**
 * فاکتوریار — نگاشت حساب‌های دوبل (COA_MOVEMENT_MAP)
 * رفع نقد ۰۱-۵-۸: استخراج از reports/ledger.js به پیکربندی قابل‌تغیر.
 */

export const COA_MOVEMENT_MAP = {
  purchase:         { in: { debit: '1200', credit: '5100' }, out: { debit: '5100', credit: '1200' } },
  purchase_return:  { in: { debit: '1200', credit: '5100' }, out: { debit: '5100', credit: '1200' } },
  sale:             { in: { debit: '1200', credit: '5200' }, out: { debit: '5200', credit: '1200' } },
  sale_return:      { in: { debit: '1200', credit: '5200' }, out: { debit: '5200', credit: '1200' } },
  production_out:   { in: { debit: '1200', credit: '5400' }, out: { debit: '5400', credit: '1200' } },
  receipt:          { in: { debit: '1200', credit: '2600' }, out: { debit: '2600', credit: '1200' } },
  issue:            { in: { debit: '1200', credit: '5500' }, out: { debit: '5500', credit: '1200' } },
  adjustment:       { in: { debit: '1200', credit: '5500' }, out: { debit: '5500', credit: '1200' } },
};

export function getMovementAccounts(type, isIn) {
  const entry = COA_MOVEMENT_MAP[type];
  if (!entry) return null;
  return isIn ? entry.in : entry.out;
}
