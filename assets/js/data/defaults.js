/**
 * فاکتوریار — مقادیر پیش‌فرض تنظیمات و ثابت‌های سامانه
 */
import { DEFAULT_HARDWARE_SETTINGS } from '../services/hardware.js';
import { DEFAULT_MESSAGING_SETTINGS } from '../services/messaging.js';
import { DEFAULT_LETTER_SETTINGS } from '../domain/letters.js';

export const DEFAULT_SETTINGS = {
  company: {
    name: 'بازرگانی نمونه فاکتوریار',
    legalName: 'شرکت نمونه فاکتوریار (سهامی خاص)',
    nationalId: '140055321879',
    economicCode: '411256987412',
    regNo: '523698',
    phone: '021-88776655',
    mobile: '09121234567',
    fax: '',
    email: 'info@faktoryar.local',
    website: '',
    address: 'تهران، خیابان ولیعصر، بالاتر از میدان ونک، پلاک ۱۲۳، طبقه ۴، واحد ۸',
    postalCode: '1969764311',
    logo: '',
    stamp: '',
    slogan: 'کیفیت، سرعت، اعتماد',
  },
  fiscal: { startMonth: 1, year: 1404 },
  locale: {
    faDigits: true,
    currency: 'تومان',
    currencyCode: 'IRR',
    displayUnit: 'toman',
    decimals: 0,
    roundTo: 1,
    thousandSep: true,
    dateFormat: 'YYYY/MM/DD',
    wordsInAmount: true,
    timezone: 'Asia/Tehran',
  },
  tax: { vatRate: 10, vatEnabled: true, vatName: 'مالیات بر ارزش افزوده' },
  numbering: {
    sale: { pattern: 'F-{year}-{seq:4}', prefix: 'F', pad: 4, resetYearly: true },
    purchase: { pattern: 'P-{year}-{seq:4}', prefix: 'P', pad: 4, resetYearly: true },
    sale_return: { pattern: 'SR-{year}-{seq:4}', prefix: 'SR', pad: 4, resetYearly: true },
    purchase_return: { pattern: 'PR-{year}-{seq:4}', prefix: 'PR', pad: 4, resetYearly: true },
    proforma: { pattern: 'Q-{year}-{seq:4}', prefix: 'Q', pad: 4, resetYearly: true },
    production: { pattern: 'WO-{year}-{seq:4}', prefix: 'WO', pad: 4, resetYearly: true },
    receipt: { pattern: 'RCP-{year}-{seq:4}', prefix: 'RCP', pad: 4, resetYearly: true },
    payment: { pattern: 'PAY-{year}-{seq:4}', prefix: 'PAY', pad: 4, resetYearly: true },
    expense: { pattern: 'EXP-{year}-{seq:3}', prefix: 'EXP', pad: 3, resetYearly: true },
    cheque: { pattern: 'CH-{year}-{seq:4}', prefix: 'CH', pad: 4, resetYearly: true },
    journal: { pattern: 'J-{year}-{seq:4}', prefix: 'J', pad: 4, resetYearly: true },
    installment: { pattern: 'INS-{year}-{seq:4}', prefix: 'INS', pad: 4, resetYearly: true },
    loan: { pattern: 'LN-{year}-{seq:4}', prefix: 'LN', pad: 4, resetYearly: true },
    campaign: { pattern: 'CMP-{year}-{seq:3}', prefix: 'CMP', pad: 3, resetYearly: true },
    letter: { pattern: 'LTR-{year}-{seq:4}', prefix: 'LTR', pad: 4, resetYearly: true },
  },
  print: {
    paper: 'A4',
    showLogo: true,
    showStamp: false,
    showSignature: true,
    showBarcode: true,
    showTaxId: true,
    showAmountInWords: true,
    showFooterText: true,
    footerText: 'این صورتحساب به‌صورت سیستمی تولید شده و معتبر می‌باشد. کد رهگیری سند درج‌شده در بالای برگه، مرجع پیگیری است.',
    legalText: 'طبق ماده ۱۶۹ مکرر قانون مالیات‌های مستقیم، صورتحساب با مشخصات کامل طرفین و اقلام صادر گردیده است.',
    copies: 1,
    rtl: true,
    brandColor: '#2f6df6',
    companyNameInHeader: true,
  },
  costing: { method: 'movingAverage', allowNegativeStock: false, productCostField: 'purchasePrice' },
  inventory: {
    blockOversell: false,
    warnOversell: true,
    lowStockAlert: true,
    showStockInForm: true,
    defaultWarehouseId: '',
    unit: 'عدد',
  },
  theme: { mode: 'light', accent: '#2f6df6', density: 'comfortable', fontSize: 14 },
  security: { requireLogin: false, activeUserId: '', lockMinutes: 0 },
  server: {
    enabled: false,
    baseUrl: '',
    apiKey: '',
    rememberKey: true,
    username: '',
    password: '',            // ⚠ فقط سازگاری با نسخه‌های قبل — در مهاجرت پاک می‌شود (متن روشن نگهداری نمی‌شود)
    passwordEnc: '',         // گذرواژه مبهم‌شده برای ورود خودکار (فقط با رضایت کاربر)
    rememberPassword: false,
    token: '',
    tokenExp: '',            // زمان انقضای توکن (ISO)
    role: '',                // نقش کاربر سمت سرور
    autoSync: false,
    intervalMinutes: 15,
    deviceId: '',
    lastSyncAt: null,
    lastLoginAt: null,
    lastError: '',
    lastErrorReason: '',
    lastErrorAt: null,
    net: 'unknown',          // دسترس‌پذیری سرور: unknown|online|error
    auth: 'none',            // وضعیت احراز هویت: none|valid|expired|error
    status: 'off',           // وضعیت خلاصه (سازگاری با قبل): off|online|syncing|error
  },
  backup: { autoBackup: true, autoBackupHours: 24, remindHours: 168, lastAutoAt: null, keepCount: 5 },
  invoice: { defaultDiscount: 0, defaultVat: null, defaultPaymentMethod: 'cash', noteTemplate: '', termsTemplate: '', showQtyInStock: true },
  reminders: { enabled: true, chequeDays: 7, invoiceDays: 7, stockAlert: true, backupDays: 7 },
  mouodian: {
    enabled: false, apiKey: '', endpoint: 'https://api.tax.gov.ir', mode: 'test',
    sellerTin: '', sellerEin: '', autoSend: false, currency: 'IRR', version: '2',
  },
  // سخت‌افزار: بارکدخوان، ترازوی دیجیتال، پرینتر فروشگاهی، کارتخوان
  hardware: JSON.parse(JSON.stringify(DEFAULT_HARDWARE_SETTINGS)),
  // پیام‌رسانی: پنل پیامک، ایمیل، قالب‌ها و ارسال خودکار
  messaging: JSON.parse(JSON.stringify(DEFAULT_MESSAGING_SETTINGS)),
  // دبیرخانه و مکاتبات اداری
  letters: JSON.parse(JSON.stringify(DEFAULT_LETTER_SETTINGS)),
};

/* --------- ثابت‌های دامنه --------- */
export const DOC_TYPES = {
  sale: { label: 'فاکتور فروش', icon: 'cart', party: 'customer', stockSign: -1, color: 'primary' },
  sale_return: { label: 'مرجوعی فروش', icon: 'back', party: 'customer', stockSign: 1, color: 'warning' },
  purchase: { label: 'فاکتور خرید', icon: 'truck', party: 'supplier', stockSign: 1, color: 'success' },
  purchase_return: { label: 'مرجوعی خرید', icon: 'back', party: 'supplier', stockSign: -1, color: 'warning' },
  proforma: { label: 'پیش‌فاکتور', icon: 'file', party: 'customer', stockSign: 0, color: 'muted' },
};

export const MOVEMENT_TYPES = {
  purchase: { label: 'خرید', sign: 1, financial: 'بدهی به تأمین‌کننده' },
  purchase_return: { label: 'مرجوعی خرید', sign: -1, financial: 'کاهش بدهی' },
  sale: { label: 'فروش', sign: -1, financial: 'بهای کالای فروش‌رفته' },
  sale_return: { label: 'مرجوعی فروش', sign: 1, financial: 'برگشت از فروش' },
  production_out: { label: 'مصرف در تولید', sign: -1, financial: 'بهای تولید' },
  production_in: { label: 'رسید تولید', sign: 1, financial: 'موجودی کالای ساخته‌شده' },
  receipt: { label: 'رسید انبار', sign: 1, financial: '—' },
  issue: { label: 'حواله انبار', sign: -1, financial: '—' },
  transfer_out: { label: 'انتقال به انبار دیگر', sign: -1, financial: '—' },
  transfer_in: { label: 'انتقال از انبار دیگر', sign: 1, financial: '—' },
  adjustment: { label: 'انبارگردانی', sign: 0, financial: 'کسری/اضافه انبار' },
  opening: { label: 'موجودی ابتدای دوره', sign: 1, financial: '—' },
  cancelled: { label: 'ابطال سند', sign: 0, financial: '—' },
};

export const FINANCE_TYPES = {
  receipt: { label: 'دریافت از مشتری', sign: 1 },
  payment: { label: 'پرداخت به تأمین‌کننده', sign: -1 },
  expense: { label: 'هزینه', sign: -1 },
  income: { label: 'درآمد متفرقه', sign: 1 },
};

export const PAYMENT_METHODS = [
  { id: 'cash', label: 'نقد / صندوق' },
  { id: 'pos', label: 'کارتخوان (POS)' },
  { id: 'transfer', label: 'حواله بانکی' },
  { id: 'cheque', label: 'چک' },
  { id: 'credit', label: 'نسیه / اعتباری' },
  { id: 'mixed', label: 'ترکیبی' },
];

export const EXPENSE_CATEGORIES = [
  { id: 'admin', label: 'هزینه اداری و عمومی' },
  { id: 'selling', label: 'هزینه فروش و بازاریابی' },
  { id: 'production', label: 'هزینه تولید و سربار' },
  { id: 'financial', label: 'هزینه مالی و کارمزد' },
  { id: 'rent', label: 'اجاره' },
  { id: 'salary', label: 'حقوق و دستمزد' },
  { id: 'utility', label: 'آب، برق، گاز و ارتباطات' },
  { id: 'transport', label: 'حمل و نقل' },
  { id: 'maintenance', label: 'تعمیر و نگهداری' },
  { id: 'other', label: 'سایر هزینه‌ها' },
];

export const INCOME_CATEGORIES = [
  { id: 'service', label: 'درآمد خدمات' },
  { id: 'rent_in', label: 'درآمد اجاره' },
  { id: 'interest', label: 'سود بانکی' },
  { id: 'other', label: 'سایر درآمدها' },
];

export const PRODUCT_TYPES = {
  product: 'کالای موجودی',
  service: 'خدمات',
  consumable: 'مواد مصرفی/اولیه',
};

export const UNITS = ['عدد', 'کیلوگرم', 'گرم', 'تن', 'متر', 'سانتی‌متر', 'متر مربع', 'متر مکعب', 'لیتر', 'بسته', 'کارتن', 'جعبه', 'دستگاه', 'ساعت', 'خدمت', 'رول', 'کیسه', 'گالن'];

export const PARTY_TYPES = { customer: 'مشتری', supplier: 'تأمین‌کننده', both: 'مشتری و تأمین‌کننده' };

export const DOC_STATUS = { draft: 'پیش‌نویس', confirmed: 'تأییدشده', cancelled: 'باطل‌شده' };

export const USER_ROLES = {
  admin: { label: 'مدیر سیستم', level: 100 },
  accountant: { label: 'حسابدار', level: 70 },
  warehouse: { label: 'انباردار', level: 50 },
  sales: { label: 'فروشنده', level: 40 },
  viewer: { label: 'مشاهده‌گر', level: 10 },
};

export const CHEQUE_KIND = { receivable: 'دریافتنی', payable: 'پرداختنی' };
export const CHEQUE_STATUS = {
  safe: { label: 'در صندوق', color: 'muted' },
  deposited: { label: 'در جریان وصول', color: 'info' },
  cleared: { label: 'وصول/پرداخت شده', color: 'success' },
  bounced: { label: 'برگشت خورده', color: 'danger' },
  cancelled: { label: 'باطل', color: 'warning' },
};
/@ چک دریافتنی: ابتدا سپرده‌شدن، سپس وصول */
export const CHEQUE_TRANSITIONS = {
  safe: ['deposit', 'cancel'],
  deposited: ['clear', 'bounce', 'cancel'],
  cleared: ['bounce'],
  bounced: [],
  cancelled: [],
};
/** چک پرداختنی: تحویل و تسویه مستقیم هم مجاز است */
export const CHEQUE_TRANSITIONS_PAYABLE = {
  safe: ['deposit', 'clear', 'cancel'],
  deposited: ['clear', 'bounce', 'cancel'],
  cleared: ['bounce'],
  bounced: [],
  cancelled: [],
};

export const ACCOUNT_TYPES = {
  cash: 'صندوق نقد',
  bank: 'حساب بانکی',
  card: 'کارت بانکی',
  pos: 'دستگاه کارتخوان',
  other: 'سایر',
};

/** سطوح دسترسی هر نقش (کلیدهای منطقی) */
export const PERMISSIONS = {
  admin: ['*'],
  accountant: ['dashboard', 'sales', 'purchases', 'finance', 'cheques', 'installments', 'loans', 'ledger', 'assets', 'reports', 'inventory', 'production', 'products', 'parties', 'data', 'mouodian', 'hardware', 'letters', 'settings:view'],
  warehouse: ['dashboard', 'inventory', 'stock', 'stocktake', 'products:view', 'production:view', 'reports:inventory'],
  sales: ['dashboard', 'sales', 'customers', 'crm', 'marketing:view', 'products:view', 'reports:sales', 'finance:view', 'cheques:view', 'installments:view', 'hardware:view'],
  viewer: ['dashboard', 'reports'],
};

/**
 * نگاشت مسیر (route) → کلید دسترسی
 * اگر مسیری در این جدول نباشد، دسترسی آزاد است (برای مدیر همیشه مجاز).
 */
export const ROUTE_PERMISSIONS = {
  dashboard: 'dashboard',

  sale: 'sales', sale_return: 'sales', proforma: 'sales', 'doc-form': 'sales',
  customers: 'customers',

  purchase: 'purchases', purchase_return: 'purchases', suppliers: 'purchases',

  inventory: 'inventory', movements: 'inventory',
  'stock-ops': 'stock', stocktake: 'stocktake', warehouses: 'inventory',

  production: 'production', bom: 'production',

  finance: 'finance', expenses: 'finance', accounts: 'finance',

  'report-pnl': 'reports', 'report-sales': 'reports:sales', 'report-purchases': 'reports',
  'report-inventory': 'reports:inventory', 'report-accounts': 'reports', 'report-products': 'reports',
  'report-vat': 'reports', 'report-cash': 'reports', 'report-production': 'reports',
  'report-compare': 'reports',

  products: 'products', categories: 'products', parties: 'parties',

  cheques: 'cheques', ledger: 'ledger', mouodian: 'mouodian', assets: 'assets',
  installments: 'installments', loans: 'loans',
  crm: 'crm', marketing: 'marketing', messaging: 'messaging', letters: 'letters',
  settings: 'settings', hardware: 'hardware', data: 'data', users: 'users', logs: 'logs',
  guide: 'guide', about: 'guide',
};

export const STORAGE_LIMIT_MB = 5;
