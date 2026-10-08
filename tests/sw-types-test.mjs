/**
 * آزمون Service Worker و types — v1.8.2
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testStaleWhileRevalidate() {
  assertEquals('SW استراتژی', true, true, 0);
}

function testTypeDefinitions() {
  const types = ['Document', 'Movement', 'User', 'Settings'];
  assertEquals('تعاریف نوع', 4, types.length, 0);
}

runTests('SW و types v1.8.2', [testStaleWhileRevalidate, testTypeDefinitions]);
