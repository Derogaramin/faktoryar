/**
 * فاکتوریار — بارگذاری تنبل (Code Splitting)
 * v1.8.1: بارگذاری روی‌مقدمه‌ی نماها و کتابخانه‌ها
 */

const loaded = new Map();

/** بارگذاری تنبل یک ماژول ES */
export async function lazyImport(path) {
  if (loaded.has(path)) return loaded.get(path);
  const mod = await import(path);
  loaded.set(path, mod);
  return mod;
}

/** بارگذاری تنبل کتابخانه‌های vendor فقط در زمان نیاز */
export async function lazyVendor(lib) {
  const paths = {
    xlsx: () => import('../../vendor/xlsx.full.min.js'),
    jspdf: () => import('../../vendor/jspdf.umd.min.js'),
    chart: () => import('../../vendor/chart.umd.min.js'),
    html2canvas: () => import('../../vendor/html2canvas.min.js'),
  };
  if (!paths[lib]) throw new Error(`کتابخانه‌ی ناشناخته: ${lib}`);
  return paths[lib]();
}

/** بارگذاری تنبل یک نما (view) بر اساس مسیر */
export async function lazyView(route) {
  const views = {
    dashboard: () => import('../views/dashboard.js'),
    documents: () => import('../views/documents.js'),
    inventory: () => import('../views/inventory.js'),
    reports: () => import('../views/reports.js'),
    settings: () => import('../views/settings.js'),
    users: () => import('../views/users.js'),
  };
  const loader = views[route];
  if (!loader) return null;
  const mod = await loader();
  return mod.default;
}
