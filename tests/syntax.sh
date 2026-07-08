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
if [ $fail -eq 0 ]; then echo "✓ همه فایل‌ها از نظر نحو سالم هستند"; fi
exit $fail
