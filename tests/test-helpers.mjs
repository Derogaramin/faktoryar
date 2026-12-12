let _lastAssertResult = true;
export function assertEquals(name, expected, actual, tolerance = 0) {
  let pass;
  if (typeof expected !== 'number' || typeof actual !== 'number') {
    pass = expected === actual;
  } else {
    pass = Math.abs(expected - actual) <= tolerance;
  }
  _lastAssertResult = pass;
  if (pass) {
    console.log(`  ✓ ${name}`);
  } else {
    console.log(`  ✗ ${name}: expected ${expected}, got ${actual}`);
  }
  return pass;
}

export async function runTests(section, tests) {
  console.log(`\n── ${section} ──`);
  let pass = 0;
  for (const t of tests) {
    _lastAssertResult = true; // پیش‌فرض
    try {
      const result = await t();
      // اگر تابع مقدار بازگرداند، از آن استفاده کن؛ وگرنه از _lastAssertResult
      if (result === true || (_lastAssertResult && result !== false)) pass++;
    } catch (e) {
      console.log(`  ✗ خطا: ${e.message}`);
    }
  }
  console.log(`  نتیجه: ${pass}/${tests.length} موفق`);
}
