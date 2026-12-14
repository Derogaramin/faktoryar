/**
 * فاکتوریار — بارگیر تنبل کتابخانه‌های vendor
 *
 * کتابخانه‌های سنگین (jsPDF, html2canvas, XLSX) فقط هنگام نیاز بارگذاری
 * می‌شوند تا زمان بارگذاری اولیه (LCP) کاهش یابد. هر کتابخانه با هش
 * SRI بارگذاری می‌شود تا یکپارچگی فایل حفظ شود.
 *
 * اگر فایل vendor را به‌روز کردید، هش را با دستور زیر بازمحاسبه کنید:
 *   openssl dgst -sha384 -binary vendor/FILE.js | openssl base64 -A
 */

const SRI = {
  jspdf: 'sha384-en/ztfPSRkGfME4KIm05joYXynqzUgbsG5nMrj/xEFAHXkeZfO3yMK8QQ+mP7p1/',
  html2canvas: 'sha384-ZZ1pncU3bQe8y31yfZdMFdSpttDoPmOZg2wguVK9almUodir1PghgT0eY7Mrty8H',
  xlsx: 'sha384-vtjasyidUo0kW94K5MXDXntzOJpQgBKXmE7e2Ga4LG0skTTLeBi97eFAXsqewJjw',
};

const cache = new Map();

/**
 * بارگذاری تنبل یک اسکریپت vendor با هش SRI.
 * @param {string} name نام کتابخانه (jspdf, html2canvas, xlsx)
 * @param {string} path مسیر فایل نسبت به ریشه
 * @returns {Promise<void>}
 */
export function loadVendor(name, path) {
  if (cache.has(name)) return cache.get(name);
  const promise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = path;
    s.integrity = SRI[name];
    s.crossOrigin = 'anonymous';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`بارگذاری ${name} ناموفق بود: ${path}`));
    document.head.appendChild(s);
  });
  cache.set(name, promise);
  return promise;
}

/** بارگذاری jsPDF (برای تولید PDF) — ~360KB */
export function loadJsPDF() {
  return loadVendor('jspdf', 'vendor/jspdf.umd.min.js');
}

/** بارگذاری html2canvas (برای تبدیل DOM به canvas) — ~196KB */
export function loadHtml2Canvas() {
  return loadVendor('html2canvas', 'vendor/html2canvas.min.js');
}

/** بارگذاری jsPDF + html2canvas با هم (برای چاپ PDF) */
export async function loadPdfStack() {
  await Promise.all([loadJsPDF(), loadHtml2Canvas()]);
}

/** بارگذاری XLSX (برای خروجی اکسل) — ~864KB */
export function loadXLSX() {
  return loadVendor('xlsx', 'vendor/xlsx.full.min.js');
}
