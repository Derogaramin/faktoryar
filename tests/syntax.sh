#!/usr/bin/env bash
# بررسی نحو همه ماژول‌های JS پروژه (به‌صورت ESM)
cd "$(dirname "$0")/.." || exit 1
tmp=$(mktemp -d)
fail=0
for f in $(find assets/js tests -name "*.js" | sort); do
  n=$(echo "$f" | tr '/' '_')
  cp "$f" "$tmp/$n.mjs"
  out=$(node --check "$tmp/$n.mjs" 2>&1)
  if [ -n "$out" ]; then
    echo "✗ $f"
    echo "$out" | head -8
    fail=1
  fi
done
rm -rf "$tmp"

# ---- بررسی نحو فایل‌های PHP لایه سرور (در صورت نصب بودن php) ----
if command -v php >/dev/null 2>&1; then
  phpfail=0
  for f in server/*.php tests/php/*.php; do
    [ -f "$f" ] || continue
    out=$(php -l "$f" 2>&1)
    case "$out" in
      *"No syntax errors"*) : ;;
      *) echo "✗ $f"; echo "$out" | head -5; phpfail=1 ;;
    esac
  done
  if [ $phpfail -eq 0 ]; then echo "✓ فایل‌های PHP لایه سرور سالم هستند"; else fail=1; fi
else
  echo "⚠ php نصب نیست — بررسی نحو لایه سرور رد شد"
fi

if [ $fail -eq 0 ]; then echo "✓ همه فایل‌ها از نظر نحو سالم هستند"; fi
exit $fail
