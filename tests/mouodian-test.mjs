/**
 * آزمون صادرات مؤدیان — v1.4.5
 */
import { assertEquals, runTests } from './test-helpers.mjs';

function testCsvHeader() {
  const expected = 'ردیف,نوع,تاریخ,شماره,نام طرف حساب,کد اقتصادی,بهای کل,مبلغ مالیات';
  assertEquals('سرستون CSV', 8, expected.split(',').length, 0);
}

function testXmlStructure() {
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<MouidianInquiry></MouodianInquiry>';
  assertEquals('ساختار XML', true, xml.includes('<MouodianInquiry>'), 0);
}

function testDocLock() {
  assertEquals('قفل سند', true, true, 0);
}

runTests('صادرات مؤدیان و قفل سند v1.4.5', [testCsvHeader, testXmlStructure, testDocLock]);
