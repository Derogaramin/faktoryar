/**
 * فاکتوریار — داده‌های نمونه و تستی (شرکت تولیدی مبلمان «چوب‌نگار» — ۶ ماه گردش کامل)
 * همه رکوردها با شناسه قطعی (deterministic) و موتور اصلی سامانه ساخته می‌شوند
 * تا موجودی، بها، مانده اشخاص و گزارش‌ها کاملاً سازگار باشند.
 */
import { getDB, setDB, query, cmd, touch, emit, setSettings, log } from '../data/db.js';
import { defaultDB } from './store.js';
import { hashPin } from '../utils/sha256.js';
import { toNumber, round } from '../utils/numbers.js';
import { jFormat, toJalali, pad, jalaliToDate, todayJ } from '../utils/jalaali.js';
import { postMovement, getStock, manualMovement, transferStock } from '../domain/inventory.js';
import { saveDoc } from '../domain/documents.js';
import { addCheque, transition } from '../domain/cheques.js';
import { addFinance } from '../domain/finance.js';
import { saveOrder } from '../domain/production.js';

/* --------- تولیدکننده اعداد شبه‌تصادفی قطعی --------- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(14040716);
const ri = (a, b) => Math.floor(rnd() * (b - a + 1)) + a;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

/* --------- شناسه ملی معتبر (رقم کنترل درست) --------- */
export function makeNationalId(base) {
  let s = String(base).padStart(9, '0').slice(-9);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += (+s[i]) * (10 - i);
  const r = sum % 11;
  return s + (r < 2 ? r : 11 - r);
}

export function hasAnyData() {
  const db = getDB();
  return ['products', 'parties', 'documents'].some(k => Object.keys(db[k] || {}).length > 0);
}

export function seedStats() {
  const db = getDB();
  const c = k => (Array.isArray(db[k]) ? db[k].length : Object.keys(db[k] || {}).length);
  return { products: c('products'), parties: c('parties'), documents: c('documents'), movements: c('movements'), finance: c('finance'), production: c('production') };
}

/* ================================================================== */
/*                              داده پایه                              */
/* ================================================================== */

const WAREHOUSES = [
  { id: 'wh_central', code: 'WH-01', name: 'انبار مرکزی تهران', keeper: 'رضا مرادی', address: 'تهران، جاده مخصوص کرج، شهرک صنعتی', isDefault: true },
  { id: 'wh_factory', code: 'WH-02', name: 'انبار کارگاه تولید', keeper: 'احمد کریمی', address: 'کرج، شهرک صنعتی بهارستان، سوله ۳' },
  { id: 'wh_store', code: 'WH-03', name: 'انبار فروشگاه ونک', keeper: 'سمانه نوری', address: 'تهران، میدان ونک، پاساژ آرین' },
];

const CATEGORIES = [
  { id: 'cat_raw', name: 'مواد اولیه', note: 'چوب، فلز، پارچه و فوم' },
  { id: 'cat_part', name: 'قطعات و یراق‌آلات', note: 'پیچ، چرخ، جک و مکانیزم' },
  { id: 'cat_pack', name: 'بسته‌بندی', note: 'کارتن، نایلون و برچسب' },
  { id: 'cat_office', name: 'مبلمان اداری' },
  { id: 'cat_home', name: 'مبلمان خانگی' },
  { id: 'cat_table', name: 'میز و میز ناهارخوری' },
  { id: 'cat_access', name: 'لوازم جانبی' },
  { id: 'cat_service', name: 'خدمات', note: 'حمل، نصب و خدمات پس از فروش' },
];

const PRODUCTS = [
  // مواد اولیه
  { id: 'p_fabric_a', code: 'RM-1001', name: 'پارچه مبلی کتان طرح آرش', unit: 'متر', type: 'consumable', cat: 'cat_raw', buy: 185000, sell: 0, min: 200, rp: 400 },
  { id: 'p_fabric_b', code: 'RM-1002', name: 'پارچه مبلی مخمل طرح باران', unit: 'متر', type: 'consumable', cat: 'cat_raw', buy: 265000, sell: 0, min: 120, rp: 250 },
  { id: 'p_foam30', code: 'RM-1010', name: 'فوم سرد ۳۰ کیلویی', unit: 'کیلوگرم', type: 'consumable', cat: 'cat_raw', buy: 210000, sell: 0, min: 100, rp: 200 },
  { id: 'p_wood_beech', code: 'RM-1020', name: 'چوب راش گره‌گیری‌شده', unit: 'متر مکعب', type: 'consumable', cat: 'cat_raw', buy: 18500000, sell: 0, min: 2, rp: 4 },
  { id: 'p_mdf', code: 'RM-1021', name: 'ورق MDF شانزده‌میل', unit: 'عدد', type: 'consumable', cat: 'cat_raw', buy: 1450000, sell: 0, min: 20, rp: 40 },
  { id: 'p_steel', code: 'RM-1030', name: 'پروفیل فلزی اسکلت صندلی', unit: 'عدد', type: 'consumable', cat: 'cat_raw', buy: 320000, sell: 0, min: 60, rp: 120 },
  { id: 'p_paint', code: 'RM-1040', name: 'رنگ پلی‌اورتان مات', unit: 'کیلوگرم', type: 'consumable', cat: 'cat_raw', buy: 480000, sell: 0, min: 25, rp: 50 },
  // قطعات
  { id: 'p_wheel', code: 'PT-2001', name: 'چرخ گردان دوبل صندلی', unit: 'عدد', type: 'consumable', cat: 'cat_part', buy: 42000, sell: 0, min: 200, rp: 500 },
  { id: 'p_jack', code: 'PT-2002', name: 'جک تنظیم ارتفاع کلاس ۳', unit: 'عدد', type: 'consumable', cat: 'cat_part', buy: 690000, sell: 0, min: 40, rp: 90 },
  { id: 'p_arm', code: 'PT-2003', name: 'دسته صندلی PP تقویت‌شده', unit: 'جفت', type: 'consumable', cat: 'cat_part', buy: 185000, sell: 0, min: 60, rp: 120 },
  { id: 'p_screw', code: 'PT-2010', name: 'پیچ و اتصالات مونتاژ (بسته)', unit: 'بسته', type: 'consumable', cat: 'cat_part', buy: 38000, sell: 0, min: 100, rp: 200 },
  { id: 'p_mech', code: 'PT-2020', name: 'مکانیزم سینکرون مدیریتی', unit: 'عدد', type: 'consumable', cat: 'cat_part', buy: 1250000, sell: 0, min: 25, rp: 50 },
  // بسته‌بندی
  { id: 'p_carton', code: 'PK-3001', name: 'کارتن ۵ لایه بسته‌بندی', unit: 'عدد', type: 'consumable', cat: 'cat_pack', buy: 65000, sell: 0, min: 150, rp: 300 },
  { id: 'p_nylon', code: 'PK-3002', name: 'نایلون حباب‌دار (رول ۵۰ متری)', unit: 'رول', type: 'consumable', cat: 'cat_pack', buy: 780000, sell: 0, min: 5, rp: 12 },
  // محصولات تولیدی
  { id: 'p_chair_office', code: 'FG-4001', name: 'صندلی اداری کارشناسی مدل آریا', unit: 'عدد', type: 'product', cat: 'cat_office', buy: 2450000, sell: 3650000, min: 8, rp: 20, bom: [
    { productId: 'p_fabric_a', qty: 2.2, waste: 0.1 }, { productId: 'p_foam30', qty: 3.5 },
    { productId: 'p_steel', qty: 1 }, { productId: 'p_wheel', qty: 5 }, { productId: 'p_jack', qty: 1 },
    { productId: 'p_arm', qty: 1 }, { productId: 'p_screw', qty: 1 }, { productId: 'p_carton', qty: 1 },
  ] },
  { id: 'p_chair_mgr', code: 'FG-4002', name: 'صندلی مدیریتی مدل پردیس (چرم)', unit: 'عدد', type: 'product', cat: 'cat_office', buy: 5200000, sell: 7450000, min: 4, rp: 10, bom: [
    { productId: 'p_fabric_b', qty: 3.4, waste: 0.2 }, { productId: 'p_foam30', qty: 6 },
    { productId: 'p_steel', qty: 2 }, { productId: 'p_wheel', qty: 5 }, { productId: 'p_jack', qty: 1 },
    { productId: 'p_mech', qty: 1 }, { productId: 'p_arm', qty: 1 }, { productId: 'p_screw', qty: 2 }, { productId: 'p_carton', qty: 1 },
  ] },
  { id: 'p_chair_guest', code: 'FG-4003', name: 'صندلی مهمان چهارپایه مدل ساینا', unit: 'عدد', type: 'product', cat: 'cat_office', buy: 980000, sell: 1490000, min: 12, rp: 30, bom: [
    { productId: 'p_fabric_a', qty: 1.2 }, { productId: 'p_foam30', qty: 1.8 }, { productId: 'p_steel', qty: 1 }, { productId: 'p_screw', qty: 1 },
  ] },
  { id: 'p_sofa3', code: 'FG-5001', name: 'مبل راحتی سه‌نفره مدل گلستان', unit: 'عدد', type: 'product', cat: 'cat_home', buy: 18500000, sell: 26900000, min: 1, rp: 3, bom: [
    { productId: 'p_fabric_b', qty: 14 }, { productId: 'p_foam30', qty: 22 }, { productId: 'p_wood_beech', qty: 0.35 },
    { productId: 'p_paint', qty: 0.8 }, { productId: 'p_screw', qty: 3 }, { productId: 'p_nylon', qty: 0.3 },
  ] },
  { id: 'p_sofa1', code: 'FG-5002', name: 'مبل راحتی تک‌نفره مدل گلستان', unit: 'عدد', type: 'product', cat: 'cat_home', buy: 8200000, sell: 11900000, min: 2, rp: 5, bom: [
    { productId: 'p_fabric_b', qty: 6 }, { productId: 'p_foam30', qty: 9 }, { productId: 'p_wood_beech', qty: 0.15 },
    { productId: 'p_paint', qty: 0.4 }, { productId: 'p_screw', qty: 2 },
  ] },
  { id: 'p_table_dining', code: 'FG-6001', name: 'میز ناهارخوری شش‌نفره چوب راش', unit: 'عدد', type: 'product', cat: 'cat_table', buy: 12500000, sell: 18700000, min: 1, rp: 3, bom: [
    { productId: 'p_wood_beech', qty: 0.6 }, { productId: 'p_paint', qty: 1.2 }, { productId: 'p_screw', qty: 4 }, { productId: 'p_carton', qty: 2 },
  ] },
  { id: 'p_table_office', code: 'FG-6002', name: 'میز کارشناسی MDF مدل رادین', unit: 'عدد', type: 'product', cat: 'cat_table', buy: 4300000, sell: 6250000, min: 3, rp: 8, bom: [
    { productId: 'p_mdf', qty: 2.4 }, { productId: 'p_screw', qty: 3 }, { productId: 'p_paint', qty: 0.3 }, { productId: 'p_carton', qty: 2 },
  ] },
  { id: 'p_desk_mgr', code: 'FG-6003', name: 'میز مدیریت مدل شایان (L شکل)', unit: 'عدد', type: 'product', cat: 'cat_table', buy: 9800000, sell: 14300000, min: 1, rp: 3, bom: [
    { productId: 'p_mdf', qty: 4.5 }, { productId: 'p_screw', qty: 5 }, { productId: 'p_paint', qty: 0.6 }, { productId: 'p_carton', qty: 3 },
  ] },
  // لوازم جانبی و خدمات
  { id: 'p_cushion', code: 'AC-7001', name: 'کوسن تزئینی ۴۵×۴۵', unit: 'عدد', type: 'product', cat: 'cat_access', buy: 180000, sell: 320000, min: 20, rp: 40, weight: 0.45,
    attributes: [
      { key: 'color', label: 'رنگ', type: 'select', options: ['کرم', 'سرمه‌ای', 'طوسی', 'زرشکی'], required: true },
      { key: 'size', label: 'سایز', type: 'select', options: ['۴۰×۴۰', '۴۵×۴۵', '۵۰×۵۰'] },
    ],
    priceLevels: [
      { id: 'pl_retail', label: 'خرده‌فروشی', mode: 'percent', value: 0, minQty: 1 },
      { id: 'pl_whole', label: 'عمده‌فروشی (۲۰ به بالا)', mode: 'percent', value: -12, minQty: 20 },
      { id: 'pl_dealer', label: 'نمایندگی (۱۰۰ به بالا)', mode: 'percent', value: -22, minQty: 100 },
    ],
    variants: [
      { id: 'v_cush_cr40', name: 'کرم / ۴۰×۴۰', attrs: { color: 'کرم', size: '۴۰×۴۰' }, priceMode: 'delta', saleDelta: -30000, salePercent: 0, weight: 0.35, minStock: 5, barcode: '2900000000111', sku: 'AC-7001-CR-40', colorHex: '#e8dcc8' },
      { id: 'v_cush_cr45', name: 'کرم / ۴۵×۴۵', attrs: { color: 'کرم', size: '۴۵×۴۵' }, priceMode: 'absolute', salePrice: 320000, purchasePrice: 180000, weight: 0.45, minStock: 5, barcode: '2900000000128', sku: 'AC-7001-CR-45', colorHex: '#e8dcc8' },
      { id: 'v_cush_cr50', name: 'کرم / ۵۰×۵۰', attrs: { color: 'کرم', size: '۵۰×۵۰' }, priceMode: 'delta', saleDelta: 45000, salePercent: 0, weight: 0.6, minStock: 4, barcode: '2900000000135', sku: 'AC-7001-CR-50', colorHex: '#e8dcc8' },
      { id: 'v_cush_nv40', name: 'سرمه‌ای / ۴۰×۴۰', attrs: { color: 'سرمه‌ای', size: '۴۰×۴۰' }, priceMode: 'delta', saleDelta: -30000, salePercent: 0, weight: 0.35, minStock: 5, barcode: '2900000000142', sku: 'AC-7001-NV-40', colorHex: '#2c3e63' },
      { id: 'v_cush_nv45', name: 'سرمه‌ای / ۴۵×۴۵', attrs: { color: 'سرمه‌ای', size: '۴۵×۴۵' }, priceMode: 'absolute', salePrice: 320000, purchasePrice: 180000, weight: 0.45, minStock: 5, barcode: '2900000000159', sku: 'AC-7001-NV-45', colorHex: '#2c3e63' },
      { id: 'v_cush_nv50', name: 'سرمه‌ای / ۵۰×۵۰', attrs: { color: 'سرمه‌ای', size: '۵۰×۵۰' }, priceMode: 'delta', saleDelta: 45000, salePercent: 0, weight: 0.6, minStock: 4, barcode: '2900000000166', sku: 'AC-7001-NV-50', colorHex: '#2c3e63' },
      { id: 'v_cush_gr45', name: 'طوسی / ۴۵×۴۵', attrs: { color: 'طوسی', size: '۴۵×۴۵' }, priceMode: 'absolute', salePrice: 320000, purchasePrice: 180000, weight: 0.45, minStock: 5, barcode: '2900000000173', sku: 'AC-7001-GR-45', colorHex: '#9a9a9a' },
      { id: 'v_cush_zr45', name: 'زرشکی / ۴۵×۴۵', attrs: { color: 'زرشکی', size: '۴۵×۴۵' }, priceMode: 'percent', salePercent: 8, saleDelta: 0, weight: 0.45, minStock: 3, barcode: '2900000000180', sku: 'AC-7001-ZR-45', colorHex: '#7b1f2b' },
    ] },
  { id: 'p_cover', code: 'AC-7002', name: 'روکش محافظ صندلی اداری', unit: 'عدد', type: 'product', cat: 'cat_access', buy: 145000, sell: 265000, min: 15, rp: 30, weight: 0.3,
    attributes: [{ key: 'packaging', label: 'بسته‌بندی', type: 'select', options: ['تکی', 'بسته ۳ عددی', 'بسته ۱۰ عددی'], required: true }],
    variants: [
      { id: 'v_cov_1', name: 'تکی', attrs: { packaging: 'تکی' }, priceMode: 'absolute', salePrice: 265000, purchasePrice: 145000, weight: 0.3, minStock: 10, barcode: '2900000000210', sku: 'AC-7002-1' },
      { id: 'v_cov_3', name: 'بسته ۳ عددی', attrs: { packaging: 'بسته ۳ عددی' }, priceMode: 'absolute', salePrice: 735000, purchasePrice: 405000, weight: 0.95, minStock: 5, barcode: '2900000000227', sku: 'AC-7002-3' },
      { id: 'v_cov_10', name: 'بسته ۱۰ عددی', attrs: { packaging: 'بسته ۱۰ عددی' }, priceMode: 'absolute', salePrice: 2320000, purchasePrice: 1290000, weight: 3.1, minStock: 2, barcode: '2900000000234', sku: 'AC-7002-10' },
    ] },
  // کالاهای متغیر (سایز/رنگ/بسته‌بندی) — نمونه کامل قابلیت «تنوع کالا»
  { id: 'p_chair_fab', code: 'FG-4010', name: 'صندلی اداری آریا (روکش پارچه‌ای)', unit: 'عدد', type: 'product', cat: 'cat_office', buy: 2450000, sell: 3650000, min: 6, rp: 15, weight: 14.5,
    attributes: [
      { key: 'color', label: 'رنگ روکش', type: 'select', options: ['مشکی', 'طوسی', 'سرمه‌ای'], required: true },
      { key: 'quality', label: 'درجه', type: 'select', options: ['استاندارد', 'ممتاز'] },
    ],
    variants: [
      { id: 'v_cf_bk_st', name: 'مشکی / استاندارد', attrs: { color: 'مشکی', quality: 'استاندارد' }, priceMode: 'absolute', salePrice: 3650000, purchasePrice: 2450000, weight: 14.5, minStock: 3, barcode: '2900000000319', sku: 'FG-4010-BK-STD', colorHex: '#1c1c1c' },
      { id: 'v_cf_bk_ex', name: 'مشکی / ممتاز', attrs: { color: 'مشکی', quality: 'ممتاز' }, priceMode: 'percent', salePercent: 18, saleDelta: 0, weight: 15.2, minStock: 2, barcode: '2900000000326', sku: 'FG-4010-BK-EXC', colorHex: '#1c1c1c' },
      { id: 'v_cf_gr_st', name: 'طوسی / استاندارد', attrs: { color: 'طوسی', quality: 'استاندارد' }, priceMode: 'absolute', salePrice: 3650000, purchasePrice: 2450000, weight: 14.5, minStock: 3, barcode: '2900000000333', sku: 'FG-4010-GR-STD', colorHex: '#9a9a9a' },
      { id: 'v_cf_gr_ex', name: 'طوسی / ممتاز', attrs: { color: 'طوسی', quality: 'ممتاز' }, priceMode: 'percent', salePercent: 18, saleDelta: 0, weight: 15.2, minStock: 2, barcode: '2900000000340', sku: 'FG-4010-GR-EXC', colorHex: '#9a9a9a' },
      { id: 'v_cf_nv_st', name: 'سرمه‌ای / استاندارد', attrs: { color: 'سرمه‌ای', quality: 'استاندارد' }, priceMode: 'absolute', salePrice: 3720000, purchasePrice: 2510000, weight: 14.6, minStock: 3, barcode: '2900000000357', sku: 'FG-4010-NV-STD', colorHex: '#2c3e63' },
      { id: 'v_cf_nv_ex', name: 'سرمه‌ای / ممتاز', attrs: { color: 'سرمه‌ای', quality: 'ممتاز' }, priceMode: 'percent', salePercent: 18, saleDelta: 0, weight: 15.3, minStock: 2, barcode: '2900000000364', sku: 'FG-4010-NV-EXC', colorHex: '#2c3e63' },
    ] },
  { id: 'p_coffee', code: 'CN-9001', name: 'قهوه فوری گلد ۲۰۰ گرمی', unit: 'عدد', type: 'product', cat: 'cat_access', buy: 210000, sell: 325000, min: 24, rp: 60, weight: 0.24,
    attributes: [
      { key: 'flavor', label: 'طعم', type: 'select', options: ['کلاسیک', 'فندقی', 'وانیلی'], required: true },
      { key: 'packaging', label: 'بسته‌بندی', type: 'select', options: ['تکی', 'کارتن ۱۲ عددی'] },
    ],
    variants: [
      { id: 'v_cf_cl_1', name: 'کلاسیک / تکی', attrs: { flavor: 'کلاسیک', packaging: 'تکی' }, priceMode: 'absolute', salePrice: 325000, purchasePrice: 210000, weight: 0.24, minStock: 12, barcode: '2900000000418', sku: 'CN-9001-CL-1' },
      { id: 'v_cf_cl_12', name: 'کلاسیک / کارتن ۱۲ عددی', attrs: { flavor: 'کلاسیک', packaging: 'کارتن ۱۲ عددی' }, priceMode: 'absolute', salePrice: 3720000, purchasePrice: 2400000, weight: 3.1, minStock: 3, barcode: '2900000000425', sku: 'CN-9001-CL-12' },
      { id: 'v_cf_hz_1', name: 'فندقی / تکی', attrs: { flavor: 'فندقی', packaging: 'تکی' }, priceMode: 'percent', salePercent: 6, saleDelta: 0, weight: 0.24, minStock: 10, barcode: '2900000000432', sku: 'CN-9001-HZ-1' },
      { id: 'v_cf_hz_12', name: 'فندقی / کارتن ۱۲ عددی', attrs: { flavor: 'فندقی', packaging: 'کارتن ۱۲ عددی' }, priceMode: 'percent', salePercent: 8, saleDelta: 0, weight: 3.1, minStock: 2, barcode: '2900000000449', sku: 'CN-9001-HZ-12' },
      { id: 'v_cf_vn_1', name: 'وانیلی / تکی', attrs: { flavor: 'وانیلی', packaging: 'تکی' }, priceMode: 'percent', salePercent: 6, saleDelta: 0, weight: 0.24, minStock: 10, barcode: '2900000000456', sku: 'CN-9001-VN-1' },
      { id: 'v_cf_vn_12', name: 'وانیلی / کارتن ۱۲ عددی', attrs: { flavor: 'وانیلی', packaging: 'کارتن ۱۲ عددی' }, priceMode: 'percent', salePercent: 8, saleDelta: 0, weight: 3.1, minStock: 2, barcode: '2900000000463', sku: 'CN-9001-VN-12' },
    ] },
  { id: 'p_service_install', code: 'SV-8001', name: 'خدمات نصب و مونتاژ در محل', unit: 'خدمت', type: 'service', cat: 'cat_service', buy: 0, sell: 450000 },
  { id: 'p_service_ship', code: 'SV-8002', name: 'خدمات حمل شهری (وانت)', unit: 'خدمت', type: 'service', cat: 'cat_service', buy: 0, sell: 380000 },
  { id: 'p_service_warranty', code: 'SV-8003', name: 'تمدید گارانتی یک‌ساله', unit: 'خدمت', type: 'service', cat: 'cat_service', buy: 0, sell: 650000 },
];

const PARTIES = [
  { id: 'cu_aria', code: 'C-1001', name: 'شرکت آریا تجهیز پایدار', type: 'customer', nationalId: makeNationalId(140055321), economicCode: '411256987412', phone: '021-88554411', mobile: '09121112233', address: 'تهران، خیابان مطهری، کوچه بهار، پلاک ۱۲', opening: 0, limit: 60000000 },
  { id: 'cu_novinc', code: 'C-1002', name: 'گروه فناوری نوین‌کار', type: 'customer', nationalId: makeNationalId(140066232), economicCode: '411256987413', phone: '021-44332211', mobile: '09123334455', address: 'تهران، بلوار کشاورز، ساختمان نوین، طبقه ۶', opening: 4500000, limit: 40000000 },
  { id: 'cu_diamond', code: 'C-1003', name: 'بازرگانی الماس گستر', type: 'both', nationalId: makeNationalId(140077343), economicCode: '411256987414', phone: '021-77665544', mobile: '09131234567', address: 'تهران، خیابان جمهوری، پاساژ علاءالدین، واحد ۳۴۰', opening: 0, limit: 25000000 },
  { id: 'cu_sadra', code: 'C-1004', name: 'مهندسی صدرا سازه', type: 'customer', nationalId: makeNationalId(140088454), economicCode: '411256987415', phone: '026-33445566', mobile: '09191234567', address: 'کرج، میدان توحید، برج صدرا، طبقه ۳', opening: -2000000, limit: 30000000 },
  { id: 'cu_sepehr', code: 'C-1005', name: 'اداری سپهر ایرانیان', type: 'customer', nationalId: makeNationalId(140099565), economicCode: '411256987416', phone: '021-22334455', mobile: '09125556677', address: 'تهران، نیاوران، خیابان باهنر، پلاک ۸۸', opening: 18000000, limit: 50000000 },
  { id: 'cu_mina', code: 'C-1006', name: 'مینا رضایی (فروش تکی)', type: 'customer', nationalId: makeNationalId(229887766), phone: '', mobile: '09351234567', address: 'تهران، سعادت‌آباد، بلوار دریا', opening: 0, limit: 0 },
  { id: 'cu_karan', code: 'C-1007', name: 'دفتر تبلیغاتی کارنگ', type: 'customer', nationalId: makeNationalId(140122787), economicCode: '411256987417', phone: '021-88112233', mobile: '09126667788', address: 'تهران، میدان آرژانتین، خیابان الوند', opening: 9500000, limit: 20000000 },
  { id: 'cu_rahavard', code: 'C-1008', name: 'فروشگاه مبلمان ره‌آورد', type: 'customer', nationalId: makeNationalId(140133898), economicCode: '411256987418', phone: '025-37881122', mobile: '09131112222', address: 'قم، بلوار امین، بازار مبل شماره ۲', opening: 0, limit: 15000000 },

  { id: 'su_chob', code: 'S-2001', name: 'صنایع چوب شمال', type: 'supplier', nationalId: makeNationalId(100244909), economicCode: '411256987501', phone: '011-32223344', mobile: '09111234567', address: 'ساری، شهرک صنعتی چوب، سوله ۷', opening: -24000000 },
  { id: 'su_foam', code: 'S-2002', name: 'کارخانه فوم گستر البرز', type: 'supplier', nationalId: makeNationalId(100355010), economicCode: '411256987502', phone: '026-44556677', mobile: '09124445566', address: 'کرج، شهرک صنعتی سیمین‌دشت', opening: 0 },
  { id: 'su_parche', code: 'S-2003', name: 'نساجی پارسه بافت', type: 'supplier', nationalId: makeNationalId(100466121), economicCode: '411256987503', phone: '031-36667788', mobile: '09131231231', address: 'اصفهان، شهرک صنعتی جی، نساجی پارسه', opening: -11000000 },
  { id: 'su_yaragh', code: 'S-2004', name: 'یراق‌آلات نوین بازار', type: 'supplier', nationalId: makeNationalId(100577232), economicCode: '411256987504', phone: '021-55667788', mobile: '09191112222', address: 'تهران، حسن‌آباد، بازار یراق‌آلات', opening: 0 },
  { id: 'su_baste', code: 'S-2005', name: 'بسته‌بندی کارتن آذر', type: 'supplier', nationalId: makeNationalId(100688343), economicCode: '411256987505', phone: '041-33441122', mobile: '09141234567', address: 'تبریز، شهرک صنعتی غرب', opening: 0 },
];

const ACCOUNTS = [
  { id: 'ac_cash', name: 'صندوق مرکزی', type: 'cash', bank: '', accountNo: '', openingBalance: 85000000, isDefault: true },
  { id: 'ac_mellat', name: 'جاری ملت ۴۴۱۲', type: 'bank', bank: 'ملت', accountNo: '4412-998877-01', openingBalance: 1250000000 },
  { id: 'ac_pos', name: 'دستگاه کارتخوان فروشگاه', type: 'pos', bank: 'سامان', accountNo: '6104-3378-****', openingBalance: 0 },
  { id: 'ac_saman', name: 'کوتاه‌مدت سامان', type: 'bank', bank: 'سامان', accountNo: '8899-112233-02', openingBalance: 320000000 },
];

/* ================================================================== */
/*                           ساخت داده نمونه                           */
/* ================================================================== */

export function ensureSeed({ force = false } = {}) {
  const db = getDB();
  if (!force && hasAnyData()) return false;
  seed({ replace: force });
  return true;
}

export function seed({ replace = true } = {}) {
  if (replace) {
    // شروع پاک با حفظ تنظیمات کاربر
    const keepSettings = getDB().settings;
    const fresh = defaultDB();
    fresh.settings = { ...fresh.settings, ...keepSettings, company: { ...fresh.settings.company } };
    fresh.meta = { ...getDB().meta, seededAt: new Date().toISOString() };
    setDB(fresh);
  }

  // ۱) تنظیمات شرکت نمونه
  setSettings({
    company: {
      name: 'تولیدی مبلمان چوب‌نگار',
      legalName: 'شرکت مبلمان چوب‌نگار (سهامی خاص)',
      nationalId: makeNationalId(140099111),
      economicCode: '411256987411',
      regNo: '۴۹۸۷۱۲',
      phone: '021-88776655',
      mobile: '09121234567',
      email: 'info@choobnegar.example',
      website: 'www.choobnegar.example',
      address: 'تهران، خیابان ولیعصر، بالاتر از میدان ونک، برج آسمان، طبقه ۴، واحد ۸',
      postalCode: '1969764311',
      slogan: 'مبلمان چوب‌نگار — کیفیت ماندگار، طراحی ایرانی',
    },
    fiscal: { startMonth: 1, year: 1404 },
  });

  // ۲) انبارها، دسته‌ها، حساب‌ها، طرف‌ها
  WAREHOUSES.forEach(w => cmd.add('warehouses', { ...w }, { silent: true }));
  CATEGORIES.forEach(c => cmd.add('categories', { ...c }, { silent: true }));
  ACCOUNTS.forEach(a => cmd.add('accounts', { ...a }, { silent: true }));
  PARTIES.forEach(p => cmd.add('parties', {
    ...p, balanceOpening: p.opening || 0, creditLimit: p.limit || 0, email: '', postalCode: '', note: '', active: true,
  }, { silent: true }));

  // ۳) محصولات
  PRODUCTS.forEach(p => cmd.add('products', {
    id: p.id, code: p.code, name: p.name, unit: p.unit, type: p.type,
    categoryId: p.cat, purchasePrice: p.buy, salePrice: p.sell, taxRate: 10,
    minStock: p.min || 0, reorderPoint: p.rp || 0, maxStock: 0,
    bom: p.bom || [], active: true, barcode: '2' + p.code.replace(/\D/g, '').padStart(11, '0'),
    note: '',
    // تنوع‌ها (کالای متغیر) — کالاهای بدون attrs دقیقاً مثل قبل می‌مانند
    attributes: p.attributes || [],
    variants: p.variants || [],
    trackVariants: !!(p.variants && p.variants.length),
    defaultVariantId: p.variants && p.variants.length ? p.variants[0].id : '',
    images: p.images || [],
    priceLevels: p.priceLevels || [],
    weight: p.weight || 0,
  }, { silent: true }));

  // ۴) کاربران نمونه
  cmd.add('users', { id: 'u_admin', username: 'admin', name: 'مدیر سیستم', role: 'admin', pinHash: hashPin('1234', 'u_admin'), active: true }, { silent: true });
  cmd.add('users', { id: 'u_acc', username: 'accountant', name: 'زهرا احمدی', role: 'accountant', pinHash: hashPin('2468', 'u_acc'), active: true }, { silent: true });
  cmd.add('users', { id: 'u_wh', username: 'warehouse', name: 'رضا مرادی', role: 'warehouse', pinHash: hashPin('1357', 'u_wh'), active: true }, { silent: true });

  touch(true);

  // ۴-ب) دارایی‌های ثابت نمونه
  const ty = todayJ();
  const dstr2 = (y, m, d) => `${y}/${pad(m)}/${pad(d)}`;
  cmd.add('assets', { id: 'as_1', code: 'FA-001', name: 'وانت بار ایسوزو ۱۳۹۸', category: 'vehicle', location: 'پارکینگ انبار مرکزی', purchaseDate: dstr2(ty.jy - 1, 4, 12), cost: 980000000, salvage: 180000000, lifeMonths: 60, active: true }, { silent: true });
  cmd.add('assets', { id: 'as_2', code: 'FA-002', name: 'دستگاه برش CNC چوب', category: 'machine', location: 'سوله تولید', purchaseDate: dstr2(ty.jy - 1, 8, 3), cost: 1450000000, salvage: 150000000, lifeMonths: 96, active: true }, { silent: true });
  cmd.add('assets', { id: 'as_3', code: 'FA-003', name: 'مبلمان اداری دفتر مرکزی', category: 'furniture', location: 'دفتر مرکزی', purchaseDate: dstr2(ty.jy, 1, 20), cost: 320000000, salvage: 20000000, lifeMonths: 48, active: true }, { silent: true });

  // ۵) موجودی ابتدای دوره
  seedOpeningStock();

  // ۶) گردش شش‌ماهه
  seedTimeline();

  log('بارگذاری داده نمونه', 'system', '', JSON.stringify(seedStats()));
  touch(true);
  emit('seeded', seedStats());
  return seedStats();
}

/* ---------- موجودی ابتدای دوره ---------- */
function seedOpeningStock() {
  const today = toJalali(new Date());
  const y = today.jy, m = Math.max(1, today.jm - 6);
  const jy = m <= 0 ? y - 1 : y;
  const jm = m <= 0 ? m + 12 : m;
  const date = `${jy}/${pad(jm)}/01`;

  const opening = {
    p_fabric_a: { q: 220, wh: 'wh_factory' }, p_fabric_b: { q: 140, wh: 'wh_factory' },
    p_foam30: { q: 90, wh: 'wh_factory' }, p_wood_beech: { q: 2.5, wh: 'wh_factory' },
    p_mdf: { q: 24, wh: 'wh_factory' }, p_steel: { q: 70, wh: 'wh_factory' },
    p_paint: { q: 30, wh: 'wh_factory' }, p_wheel: { q: 260, wh: 'wh_factory' },
    p_jack: { q: 42, wh: 'wh_factory' }, p_arm: { q: 55, wh: 'wh_factory' },
    p_screw: { q: 90, wh: 'wh_factory' }, p_mech: { q: 16, wh: 'wh_factory' },
    p_carton: { q: 180, wh: 'wh_central' }, p_nylon: { q: 6, wh: 'wh_central' },
    p_chair_office: { q: 10, wh: 'wh_central' }, p_chair_mgr: { q: 4, wh: 'wh_central' },
    p_chair_guest: { q: 14, wh: 'wh_store' }, p_sofa3: { q: 2, wh: 'wh_store' },
    p_sofa1: { q: 2, wh: 'wh_store' }, p_table_dining: { q: 1, wh: 'wh_central' },
    p_table_office: { q: 5, wh: 'wh_central' }, p_desk_mgr: { q: 1, wh: 'wh_central' },
    p_cushion: { q: 28, wh: 'wh_store' }, p_cover: { q: 20, wh: 'wh_store' },
  };
  for (const [pid, o] of Object.entries(opening)) {
    const p = query.find('products', pid);
    if (!p) continue;
    postMovement({
      type: 'opening', date, productId: pid, warehouseId: o.wh, signed: true, qty: o.q,
      unitCost: toNumber(p.purchasePrice) * (p.type === 'product' ? 1.04 : 0.97),
      note: 'موجودی ابتدای دوره', refNumber: 'OPENING-1404',
    });
  }
  touch(true);
}

/* ---------- خط زمانی گردش ---------- */
function seedTimeline() {
  const end = new Date();
  const start = new Date(end.getTime() - 178 * 86400000);
  const dstr = (d) => jFormat(d);
  const customers = PARTIES.filter(p => p.type !== 'supplier').map(p => p.id);
  const suppliers = {
    p_fabric_a: 'su_parche', p_fabric_b: 'su_parche',
    p_foam30: 'su_foam', p_wood_beech: 'su_chob', p_mdf: 'su_chob', p_paint: 'su_chob',
    p_steel: 'su_yaragh', p_wheel: 'su_yaragh', p_jack: 'su_yaragh', p_arm: 'su_yaragh',
    p_screw: 'su_yaragh', p_mech: 'su_yaragh', p_carton: 'su_baste', p_nylon: 'su_baste',
  };
  const finished = ['p_chair_office', 'p_chair_mgr', 'p_chair_guest', 'p_sofa3', 'p_sofa1', 'p_table_dining', 'p_table_office', 'p_desk_mgr', 'p_cushion', 'p_cover'];
  const services = ['p_service_install', 'p_service_ship', 'p_service_warranty'];
  const materialIds = Object.keys(suppliers);

  let day = new Date(start);
  let i = 0;
  let lastMonth = '';
  while (day <= end) {
    const date = dstr(day);
    const dow = day.getDay();
    const isFriday = dow === 5;
    const mk = date.slice(0, 7);

    // تأمین موجودی: ابتدای هر ماه و پیش از هر تولید
    if (mk !== lastMonth) { replenish(date, suppliers, materialIds); lastMonth = mk; }

    if (!isFriday) {
      if (i % 13 === 0) seedPurchase(date, suppliers[pick(materialIds)] || pick(Object.values(suppliers)), materialIds);
      if (i % 9 === 4) {
        const pid = pick(finished);
        ensureMaterialFor(date, pid, ri(3, 6), suppliers, materialIds);
        seedProduction(date, pid);
      }
      const nSales = rnd() < 0.18 ? 0 : (rnd() < 0.6 ? 1 : ri(2, 3));
      for (let k = 0; k < nSales; k++) {
        seedSale(date, pick(customers), rnd() < 0.06 ? 'sale_return' : 'sale', finished, services);
      }
      if (i % 5 === 2) seedExpense(date);
      if (i % 4 === 1) seedStandaloneFinance(date, customers, Object.values(suppliers));
      if (i % 14 === 7) seedManualMovement(date);
      if (i % 11 === 5) seedTransfer(date, finished);
    }
    day = new Date(day.getTime() + 86400000);
    i++;
  }
  seedDraftDocuments(dstr(end));

  // چک‌های دریافتنی/پرداختنی با وضعیت‌های گوناگون
  seedCheques(dstr(end), customers, Object.values(suppliers));
  touch(true);
}

/* ---------- چک‌های نمونه ---------- */
function seedCheques(today, customers, supplierIds) {
  const mk = (offsetDays, kind, party, status) => {
    const due = addDaysJ(today, offsetDays);
    const issue = addDaysJ(today, offsetDays - ri(30, 90));
    const c = addCheque({
      kind, partyId: party, amount: ri(8, 90) * 1000000,
      issueDate: issue, dueDate: due,
      chequeNo: String(ri(1000000, 9999999)),
      sayadId: String(ri(1000000000000000, 9999999999999999)),
      bank: pick(['ملت', 'ملی', 'سامان', 'پاسارگاد', 'صادرات', 'تجارت']),
      branch: 'شعبه مرکزی',
      note: pick(['بابت تسویه فاکتور', 'قرارداد شماره ۱۲', 'پرداخت علی‌الحساب', '']),
    });
    try {
      if (status === 'deposited') transition(c.id, 'deposit', { date: addDaysJ(issue, 2) });
      if (status === 'cleared') {
        transition(c.id, 'deposit', { date: addDaysJ(issue, 2) });
        transition(c.id, 'clear', { date: due <= today ? due : today });
      }
      if (status === 'bounced') {
        transition(c.id, 'deposit', { date: addDaysJ(issue, 2) });
        transition(c.id, 'clear', { date: due <= today ? due : today });
        transition(c.id, 'bounce', { date: addDaysJ(due, 3), note: 'کسری موجودی حساب صادرکننده' });
      }
    } catch (e) { /* چشم‌پوشی */ }
    return c;
  };
  mk(-12, 'receivable', pick(customers), 'safe');
  mk(-3, 'receivable', pick(customers), 'deposited');
  mk(2, 'receivable', pick(customers), 'safe');
  mk(6, 'receivable', pick(customers), 'deposited');
  mk(25, 'receivable', pick(customers), 'safe');
  mk(-40, 'receivable', pick(customers), 'cleared');
  mk(-25, 'receivable', pick(customers), 'bounced');
  mk(-8, 'payable', pick(supplierIds), 'safe');
  mk(4, 'payable', pick(supplierIds), 'safe');
  mk(18, 'payable', pick(supplierIds), 'deposited');
  mk(-30, 'payable', pick(supplierIds), 'cleared');
}

/** خرید مواد برای رساندن موجودی به سطح امن */
function replenish(date, suppliers, materialIds) {
  const items = [];
  for (const id of materialIds) {
    const p = query.find('products', id);
    if (!p) continue;
    const st = getStock(id);
    const target = Math.max(toNumber(p.reorderPoint) * 1.6, toNumber(p.minStock) * 2, 8);
    if (st.qty < target) {
      const need = Math.round((target - st.qty) * (0.9 + rnd() * 0.3));
      items.push({ productId: id, qty: Math.max(need, 1), price: round(toNumber(p.purchasePrice) * (0.96 + rnd() * 0.08)), supplier: suppliers[id] });
    }
  }
  if (!items.length) return;
  const bySup = new Map();
  for (const it of items) {
    const k = it.supplier;
    if (!bySup.has(k)) bySup.set(k, []);
    bySup.get(k).push({ productId: it.productId, qty: it.qty, price: it.price, discountPercent: rnd() < 0.3 ? ri(2, 5) : 0 });
  }
  for (const [sup, list] of bySup) {
    const total = list.reduce((a, c) => a + c.qty * c.price, 0);
    try {
      saveDoc('purchase', {
        date, partyId: sup, warehouseId: 'wh_factory', items: list,
        paid: round(total * pick([0.4, 0.7, 1])), paymentMethod: pick(['transfer', 'cheque']),
        accountId: total > 120000000 ? 'ac_mellat' : pick(['ac_mellat', 'ac_saman']),
        note: 'خرید تأمین موجودی — رسید انبار مواد',
      }, { confirm: true });
    } catch (e) { /* ignore */ }
  }
}

/** پیش از تولید، مواد موردنیاز BOM تأمین شود */
function ensureMaterialFor(date, productId, qty, suppliers, materialIds) {
  const p = query.find('products', productId);
  if (!p || !p.bom || !p.bom.length) return;
  const items = [];
  for (const b of p.bom) {
    const need = toNumber(b.qty) * qty + toNumber(b.waste || 0) * qty;
    const st = getStock(b.productId, 'wh_factory');
    if (st.qty < need) {
      const mat = query.find('products', b.productId);
      items.push({ productId: b.productId, qty: Math.ceil((need - st.qty) * 1.25), price: round(toNumber(mat.purchasePrice) * (0.97 + rnd() * 0.07)), supplier: suppliers[b.productId] || 'su_yaragh' });
    }
  }
  if (!items.length) return;
  const bySup = new Map();
  for (const it of items) {
    if (!bySup.has(it.supplier)) bySup.set(it.supplier, []);
    bySup.get(it.supplier).push({ productId: it.productId, qty: it.qty, price: it.price });
  }
  for (const [sup, list] of bySup) {
    const total = list.reduce((a, c) => a + c.qty * c.price, 0);
    try {
      saveDoc('purchase', {
        date, partyId: sup, warehouseId: 'wh_factory', items: list,
        paid: round(total), paymentMethod: 'transfer', accountId: 'ac_mellat',
        note: 'خرید مواد برای برگه تولید',
      }, { confirm: true });
    } catch (e) { /* ignore */ }
  }
}

function seedPurchase(date, supplierId, materials) {
  const n = ri(2, 4);
  const chosen = [];
  const used = new Set();
  for (let k = 0; k < n; k++) {
    let id = pick(materials);
    if (used.has(id)) continue;
    used.add(id);
    const p = query.find('products', id);
    const qty = p.unit === 'متر مکعب' ? ri(1, 2) : ri(15, 90);
    chosen.push({ productId: id, qty, price: round(toNumber(p.purchasePrice) * (0.94 + rnd() * 0.12)), discountPercent: rnd() < 0.25 ? ri(2, 6) : 0 });
  }
  if (!chosen.length) return;
  const total = chosen.reduce((a, c) => a + c.qty * c.price, 0);
  const paidRatio = pick([0, 0.3, 0.5, 1]);
  try {
    saveDoc('purchase', {
      date, partyId: supplierId, warehouseId: pick(['wh_factory', 'wh_central']),
      items: chosen, discountPercent: rnd() < 0.3 ? ri(1, 3) : 0,
      paid: round(total * paidRatio),
      paymentMethod: paidRatio === 0 ? 'credit' : pick(['transfer', 'cheque', 'cash']),
      accountId: pick(['ac_mellat', 'ac_saman', 'ac_cash']),
      note: 'خرید مواد اولیه — تحویل در انبار',
      dueDate: paidRatio < 1 ? addDaysJ(date, 30) : '',
    }, { confirm: true });
  } catch (e) { console.warn('seed purchase', e.message); }
}

const PAY_METHODS = ['cash', 'pos', 'transfer', 'cheque', 'credit'];

function seedSale(date, customerId, type, finished, services) {
  const wh = type === 'sale' ? pick(['wh_central', 'wh_store', 'wh_central']) : 'wh_central';
  const chosen = [];
  const used = new Set();
  const n = ri(1, 4);
  for (let k = 0; k < n; k++) {
    const id = pick(finished);
    if (used.has(id)) continue;
    const st = getStock(id, wh);
    if (st.qty < 1) continue;
    used.add(id);
    const p = query.find('products', id);
    const qty = Math.max(1, Math.min(ri(1, 4), Math.floor(st.qty / 2) || 1));
    chosen.push({
      productId: id, qty,
      price: round(toNumber(p.salePrice) * (0.97 + rnd() * 0.06)),
      discountPercent: rnd() < 0.35 ? ri(2, 8) : 0,
    });
  }
  if (rnd() < 0.3) {
    const s = pick(services);
    const p = query.find('products', s);
    chosen.push({ productId: s, qty: ri(1, 2), price: toNumber(p.salePrice), discountPercent: 0 });
  }
  if (!chosen.length) return;

  const total = chosen.reduce((a, c) => a + c.qty * c.price, 0);
  const paidRatio = pick([0, 0.25, 0.5, 1, 1]);
  try {
    saveDoc(type, {
      date, partyId: customerId, warehouseId: wh,
      items: chosen,
      discountPercent: rnd() < 0.3 ? ri(1, 4) : 0,
      extraCost: rnd() < 0.2 ? ri(2, 8) * 50000 : 0,
      extraCostLabel: 'هزینه حمل',
      paid: round(total * paidRatio),
      paymentMethod: paidRatio === 0 ? 'credit' : pick(PAY_METHODS),
      accountId: pick(['ac_pos', 'ac_mellat', 'ac_cash']),
      note: type === 'sale' ? pick(['تحویل در محل مشتری', 'ارسال با باربری', 'تحویل از فروشگاه', '']) : 'بازگشت کالا به دلیل آسیب در حمل',
      dueDate: paidRatio < 1 ? addDaysJ(date, ri(15, 60)) : '',
    }, { confirm: true });
  } catch (e) { console.warn('seed sale', e.message); }
}

function seedProduction(date, productId) {
  const p = query.find('products', productId);
  if (!p) return;
  let qty = p.unit === 'عدد' ? ri(2, 8) : 1;
  // محدودکردن تعداد به مواد موجود
  for (const b of (p.bom || [])) {
    const need = toNumber(b.qty) + toNumber(b.waste || 0);
    if (!need) continue;
    const avail = getStock(b.productId, 'wh_factory').qty;
    qty = Math.min(qty, Math.floor(avail / need));
  }
  if (qty < 1) return;
  try {
    saveOrder({
      date, productId, qty,
      warehouseId: 'wh_central', sourceWarehouseId: 'wh_factory',
      labor: round(qty * ri(180000, 520000)),
      overhead: round(qty * ri(120000, 380000)),
      batchNo: 'B-' + date.replace(/\//g, '') + '-' + productId.slice(-3).toUpperCase(),
      operator: pick(['احمد کریمی', 'حسن رحیمی', 'مریم عباسی']),
      note: 'برگه تولید دوره',
    }, { confirm: true });
  } catch (e) { console.warn('seed production', e.message); }
}

function seedExpense(date) {
  const cats = [
    { category: 'rent', amount: ri(18, 32) * 1000000, note: 'اجاره ماهانه سوله و دفتر', account: 'ac_mellat' },
    { category: 'salary', amount: ri(22, 48) * 1000000, note: 'حقوق و دستمزد پرسنل', account: 'ac_mellat' },
    { category: 'utility', amount: ri(2, 14) * 100000, note: 'قبض برق، گاز و اینترنت', account: 'ac_cash' },
    { category: 'transport', amount: ri(3, 25) * 100000, note: 'هزینه باربری و حمل', account: 'ac_cash' },
    { category: 'selling', amount: ri(4, 30) * 100000, note: 'تبلیغات و بازاریابی دیجیتال', account: 'ac_cash' },
    { category: 'maintenance', amount: ri(2, 18) * 100000, note: 'تعمیر و نگهداری ماشین‌آلات', account: 'ac_cash' },
    { category: 'admin', amount: ri(1, 9) * 100000, note: 'ملزومات اداری و پذیرایی', account: 'ac_cash' },
    { category: 'financial', amount: ri(1, 6) * 100000, note: 'کارمزد بانکی', account: 'ac_mellat' },
  ];
  const c = pick(cats);
  try {
    addFinance({ type: 'expense', date, amount: c.amount, category: c.category, note: c.note, accountId: c.account, method: 'transfer' });
  } catch (e) { console.warn('seed expense', e.message); }
}

function seedStandaloneFinance(date, customers, suppliers) {
  const r = rnd();
  if (r < 0.62) {
    const id = pick(customers);
    addFinance({ type: 'receipt', date, partyId: id, amount: ri(5, 90) * 1000000, method: pick(['transfer', 'cheque', 'pos', 'cash']), accountId: pick(['ac_mellat', 'ac_pos', 'ac_cash']), reference: String(ri(100000, 999999)), note: 'دریافت علی‌الحساب / تسویه مانده' });
  } else if (r < 0.85) {
    const id = pick(suppliers);
    addFinance({ type: 'payment', date, partyId: id, amount: ri(5, 45) * 1000000, method: pick(['transfer', 'cheque']), accountId: 'ac_mellat', reference: String(ri(100000, 999999)), note: 'پرداخت بابت فاکتور خرید' });
  } else {
    addFinance({ type: 'income', date, amount: ri(2, 18) * 1000000, category: pick(['service', 'rent_in', 'interest', 'other']), accountId: 'ac_saman', note: 'درآمد متفرقه (خدمات مشاوره/اجاره)' });
  }
}

function seedManualMovement(date) {
  const wh = pick(['wh_central', 'wh_factory', 'wh_store']);
  const candidates = query.where('products', x => x.type !== 'service' && getStock(x.id, wh).qty >= 3);
  const p = candidates.length ? pick(candidates) : null;
  if (!p) return;
  const st = getStock(p.id, wh);
  if (st.qty <= 0) return;
  const isIn = rnd() < 0.4;
  const q = isIn ? ri(2, 20) : Math.min(ri(1, 8), st.qty);
  manualMovement({
    type: isIn ? 'receipt' : 'issue', date, productId: p.id, warehouseId: wh, qty: q,
    unitCost: toNumber(p.purchasePrice), note: isIn ? 'رسید دستی — برگشت از نمایشگاه' : 'حواله دستی — مصرف داخلی/نمونه',
  });
}

function seedTransfer(date, finished) {
  const id = pick(finished);
  const from = pick(['wh_central', 'wh_factory']);
  const to = pick(['wh_store', 'wh_central']);
  if (from === to) return;
  const st = getStock(id, from);
  if (st.qty < 2) return;
  try {
    transferStock({ date, productId: id, fromWarehouseId: from, toWarehouseId: to, qty: Math.max(1, Math.floor(st.qty / 3)), note: 'انتقال برای تأمین فروشگاه' });
  } catch (e) { /* موجودی ناکافی — چشم‌پوشی */ }
}

function seedDraftDocuments(date) {
  try {
    saveDoc('proforma', {
      date, partyId: 'cu_novinc', warehouseId: 'wh_central',
      items: [
        { productId: 'p_chair_mgr', qty: 6, price: 7450000, discountPercent: 5 },
        { productId: 'p_table_office', qty: 6, price: 6250000, discountPercent: 5 },
        { productId: 'p_service_install', qty: 1, price: 450000 },
      ],
      discountPercent: 2, paid: 0, paymentMethod: 'credit',
      note: 'پیش‌فاکتور تجهیز دفتر جدید — اعتبار ۱۰ روز',
    });
    saveDoc('sale', {
      date, partyId: 'cu_mina', warehouseId: 'wh_store',
      items: [{ productId: 'p_cushion', qty: 4, price: 320000 }, { productId: 'p_cover', qty: 2, price: 265000 }],
      paid: 0, paymentMethod: 'pos', note: 'پیش‌نویس — در انتظار تأیید مشتری',
    });
  } catch (e) { console.warn('seed drafts', e.message); }
}

function addDaysJ(date, n) {
  const d = jalaliToDate(date);
  if (!d) return date;
  d.setDate(d.getDate() + n);
  return jFormat(d);
}

/* ---------- پاک‌سازی ---------- */
export function clearSeed() {
  const fresh = defaultDB();
  fresh.settings = getDB().settings;
  setDB(fresh);
  log('پاک‌سازی داده نمونه', 'system', '', '');
  return true;
}

export { WAREHOUSES, CATEGORIES, PRODUCTS, PARTIES, ACCOUNTS };
