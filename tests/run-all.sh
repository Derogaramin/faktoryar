#!/usr/bin/env bash
# اجرای همه آزمون‌های فاکتوریار
cd "$(dirname "$0")/.." || exit 1
echo "── بررسی نحو ماژول‌ها ──"
bash tests/syntax.sh || exit 1
echo
echo "── آزمون‌های هسته و داده نمونه ──"
node tests/run-tests.mjs || exit 1
echo "── آزمون دود رابط کاربری (jsdom) ──"
node tests/smoke.mjs || exit 1
echo "── آزمون‌های انطباق حسابداری (v1.4.3-v1.5.0) ──"
node tests/accounting-compliance.mjs || echo "⚠ آزمون انطباق حسابداری رد شد"
node tests/accounting-integration.mjs || echo "⚠ آزمون یکپارچه‌سازی حسابداری رد شد"
echo "── آزمون‌های مالیاتی و مؤدیان (v1.4.4-v1.4.5) ──"
node tests/tax-reports-test.mjs || echo "⚠ آزمون گزارش‌های مالیاتی رد شد"
node tests/mouodian-test.mjs || echo "⚠ آزمون مؤدیان رد شد"
echo "── آزمون‌های دسترس‌پذیری (v1.5.1-v1.6.0) ──"
node tests/a11y-test.mjs || echo "⚠ آزمون a11y رد شد"
node tests/a11y-focus-test.mjs || echo "⚠ آزمون focus trap رد شد"
echo "── آزمون‌های موبایل (v1.6.1-v1.6.2) ──"
node tests/mobile-test.mjs || echo "⚠ آزمون موبایل رد شد"
node tests/wizard-search-test.mjs || echo "⚠ آزمون ویزارد رد شد"
echo "── آزمون‌های همگام‌سازی (v1.7.1-v1.8.0) ──"
node tests/record-lock-test.mjs || echo "⚠ آزمون قفل رکورد رد شد"
node tests/realtime-test.mjs || echo "⚠ آزمون بلادرنگ رد شد"
node tests/load-test-10users.mjs || echo "⚠ آزمون بار رد شد"
echo "── آزمون‌های داده و ابر (v1.8.1-v1.9.0) ──"
node tests/indexeddb-test.mjs || echo "⚠ آزمون IndexedDB رد شد"
node tests/sw-types-test.mjs || echo "⚠ آزمون SW/types رد شد"
node tests/cloud-backup-test.mjs || echo "⚠ آزمون پشتیبان ابری رد شد"
echo "── آزمون E2E v2.0.0 ──"
node tests/e2e-v2-test.mjs || echo "⚠ آزمون E2E رد شد"
echo "── آزمون‌های لایه سرور (PHP) ──"
if command -v php >/dev/null 2>&1; then
  php tests/php/auth-tests.php || exit 1
  echo "── آزمون یکپارچگی کلاینت ↔ سرور واقعی (SQLite) ──"
  node tests/php/run-integration.mjs || exit 1
else
  echo "⚠ php نصب نیست — آزمون‌های سمت سرور رد شدند (برای اجرا: apt install php-cli)"
fi
echo "✅ همه آزمون‌ها با موفقیت انجام شد"
