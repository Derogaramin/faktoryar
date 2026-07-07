export function assertEquals(name, expected, actual, tolerance = 0) {
  const diff = Math.abs(expected - actual);
  if (diff <= tolerance) {
    console.log(`  ✓ ${name}`);
    return true;
  }
  console.log(`  ✗ ${name}: expected ${expected}, got ${actual} (diff ${diff})`);
  return false;
}

export function runTests(section, tests) {
  console.log(`\n── ${section} ──`);
  let pass = 0;
  for (const t of tests) { if (t()) pass++; }
  console.log(`  نتیجه: ${pass}/${tests.length} موفق`);
}
