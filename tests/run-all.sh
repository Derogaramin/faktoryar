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
echo "── آزمون‌های لایه سرور (PHP) ──"
if command -v php >/dev/null 2>&1; then
  php tests/php/auth-tests.php || exit 1
  echo "── آزمون یکپارچگی کلاینت ↔ سرور واقعی (SQLite) ──"
  node tests/php/run-integration.mjs || exit 1
else
  echo "⚠ php نصب نیست — آزمون‌های سمت سرور رد شدند (برای اجرا: apt install php-cli)"
fi
echo "✅ همه آزمون‌ها با موفقیت انجام شد"
