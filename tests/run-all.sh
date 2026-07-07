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
echo "✅ همه آزمون‌ها با موفقیت انجام شد"
