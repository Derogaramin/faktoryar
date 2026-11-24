/**
 * فاکتوریار — زمان‌اجرای سخت‌افزار (مدیر اتصال و رویدادها)
 * ------------------------------------------------------------------
 * این ماژول «حال‌دار» است و لایه رابط کاربری را به پارسرهای خالص
 * services/hardware.js وصل می‌کند:
 *   - بارکدخوان کیبورد-وج (سراسری، روی document)
 *   - ترازوی دیجیتال (سریال یا دستی)
 *   - پرینتر فروشگاهی (سریال یا مرورگر)
 *   - کارتخوان (دستی/سریال)
 *
 * همه رویدادها روی document منتشر می‌شوند تا نماها بدون وابستگی مستقیم
 * بتوانند گوش دهند:
 *   'hw-scan'    → {code, product, variant, match}
 *   'hw-weight'  → {weight, unit, kg, stable, source:'scale'|'manual'}
 *   'hw-print'   → {ok, bytes, mode, message}
 *   'hw-pos'     → {tx}
 *   'hw-status'  → {barcode, scale, printer, pos}
 */
import { settings, setSettings, repo, log } from '../data/db.js';
import {
  createBarcodeBuffer, resolveScan, normalizeScanCode, parseScaleStream, parsePosSerial,
  createSerialDevice, capabilities, buildReceipt, escRaster, rgbaToMonochrome, concatBytes,
  normalizeHardwareSettings, buildZplLabel, normalizePosTx, SCALE_SERIAL_PRESETS,
} from './hardware.js';
import { toNumber, round } from '../utils/numbers.js';

/* ================= وضعیت ================= */
const state = {
  barcode: { connected: false, mode: 'wedge', lastCode: '', lastAt: null, count: 0, listening: false },
  scale: { connected: false, mode: 'manual', last: null, lastAt: null, count: 0, reading: false, error: '' },
  printer: { connected: false, mode: 'manual', lastJob: null, count: 0, error: '' },
  pos: { connected: false, mode: 'manual', last: null, count: 0, error: '' },
};
let barcodeBuf = null;
let scaleDev = null, printerDev = null, posDev = null;
let scaleStream = '';
let posStream = '';
let globalListenerAttached = false;

/** تنظیمات سخت‌افزار (ادغام‌شده با پیش‌فرض‌ها) */
export function hwSettings() {
  const st = settings();
  return normalizeHardwareSettings(st.hardware || {});
}

/** ذخیره تنظیمات سخت‌افزار */
export function saveHwSettings(patch = {}) {
  const cur = hwSettings();
  const next = { ...cur };
  for (const [k, v] of Object.entries(patch || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) next[k] = { ...(cur[k] || {}), ...v };
    else next[k] = v;
  }
  setSettings({ hardware: next });
  applySettings();
  return hwSettings();
}

/** وضعیت جاری برای نمایش در رابط کاربری */
export function hwStatus() {
  const caps = capabilities();
  return {
    caps,
    barcode: { ...state.barcode, supported: caps.keyboardWedge || caps.hid || caps.serial },
    scale: { ...state.scale, supported: caps.serial },
    printer: { ...state.printer, supported: caps.serial || caps.usb },
    pos: { ...state.pos, supported: caps.serial },
  };
}

function emitStatus() {
  if (typeof document === 'undefined') return;
  try { document.dispatchEvent(new CustomEvent('hw-status', { detail: hwStatus() })); } catch { /* بدون DOM */ }
}
function emit(name, detail) {
  if (typeof document === 'undefined') return;
  try { document.dispatchEvent(new CustomEvent(name, { detail })); } catch { /* بدون DOM */ }
}

/* ================= ۱) بارکدخوان ================= */

/**
 * فعال‌سازی گوش‌دادن سراسری به بارکدخوان کیبوردی.
 * اگر کاربر در حال تایپ در یک فیلد متنی باشد، اسکن نادیده گرفته می‌شود
 * تا متن عادی به‌اشتباه به فاکتور نرود (مگر فیلد بارکد/جست‌وجو فعال باشد).
 */
export function attachBarcodeListener() {
  if (globalListenerAttached || typeof document === 'undefined') return false;
  const cfg = hwSettings().barcode;
  barcodeBuf = createBarcodeBuffer({
    maxIntervalMs: toNumber(cfg.minIntervalMs, 60),
    minLength: toNumber(cfg.minLength, 4),
    terminator: cfg.terminator || 'Enter',
    prefix: cfg.prefix || '', suffix: cfg.suffix || '',
  });
  document.addEventListener('keydown', (e) => {
    const s = hwSettings().barcode;
    if (!s.enabled) return;
    if (s.mode !== 'wedge') return;
    // اگر کاربر در حال ویرایش متن چندخطی است، مزاحم نشو
    const t = e.target;
    const typing = t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(text|search|number|tel)$/.test(t.type || 'text')));
    if (typing) return;
    const code = barcodeBuf.feed(e);
    if (!code) return;
    e.preventDefault();
    e.stopPropagation();
    handleScan(code, { source: 'wedge' });
  }, true);
  globalListenerAttached = true;
  state.barcode.listening = true;
  emitStatus();
  return true;
}

export function detachBarcodeListener() {
  globalListenerAttached = false;
  state.barcode.listening = false;
  barcodeBuf = null;
  emitStatus();
}

/**
 * پردازش یک کد اسکن‌شده (از هر منبع: کیبورد، سریال، یا ورود دستی)
 * @returns {{code:string, product:Object|null, variant:Object|null, match:string}}
 */
export function handleScan(rawCode, { source = 'manual', silent = false } = {}) {
  const code = normalizeScanCode(rawCode);
  const res = resolveScan(repo.products(), code);
  state.barcode.lastCode = code;
  state.barcode.lastAt = new Date().toISOString();
  state.barcode.count++;
  state.barcode.connected = true;
  state.barcode.mode = source;
  emit('hw-scan', { code, ...res, source });
  emitStatus();
  if (!silent) {
    const cfg = hwSettings().barcode;
    if (cfg.beepOnScan) beep();
    if (!res.product) {
      log('بارکد ناشناخته اسکن شد', 'hardware', '', code);
      if (cfg.unknownAction === 'notify') emit('hw-scan-unknown', { code });
    }
  }
  return { code, ...res };
}

/** بوق کوتاه (بدون نیاز به سخت‌افزار) */
export function beep(freq = 1200, ms = 90) {
  if (typeof window === 'undefined' || !window.AudioContext) return false;
  try {
    const ctx = beep._ctx || (beep._ctx = new window.AudioContext());
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = freq;
    g.gain.value = 0.05;
    o.connect(g); g.connect(ctx.destination);
    o.start();
    setTimeout(() => { try { o.stop(); } catch { /* already */ } }, ms);
    return true;
  } catch { return false; }
}

/* ================= ۲) ترازوی دیجیتال ================= */

/** اتصال ترازو از طریق Web Serial */
export async function connectScale(options = {}) {
  const cfg = hwSettings().scale;
  if (cfg.mode !== 'serial') throw new Error('حالت ترازو روی «دستی» است؛ برای اتصال سریال، حالت را در تنظیمات عوض کنید.');
  const preset = SCALE_SERIAL_PRESETS[cfg.protocol] || SCALE_SERIAL_PRESETS.custom;
  scaleDev = createSerialDevice({
    baudRate: toNumber(cfg.baudRate, preset.baudRate),
    dataBits: toNumber(cfg.dataBits, preset.dataBits),
    stopBits: toNumber(cfg.stopBits, preset.stopBits),
    parity: cfg.parity || preset.parity,
  });
  try {
    await scaleDev.open(options);
    state.scale.connected = true;
    state.scale.mode = 'serial';
    state.scale.error = '';
    await scaleDev.startRead((bytes) => {
      scaleStream += String.fromCharCode(...Array.from(bytes).map(b => b & 0xff));
      if (scaleStream.length > 4096) scaleStream = scaleStream.slice(-2048);
      const w = parseScaleStream(scaleStream, cfg.protocol === 'bcd' ? 'bcd' : 'auto');
      if (w) { scaleStream = ''; pushWeight(w, 'scale'); }
    });
    log('اتصال ترازوی دیجیتال', 'hardware', '', `پروتکل ${cfg.protocol} @ ${cfg.baudRate}`);
    emitStatus();
    return true;
  } catch (e) {
    state.scale.error = e.message || String(e);
    state.scale.connected = false;
    emitStatus();
    throw e;
  }
}

/** ثبت وزن (از ترازو یا ورود دستی) */
export function pushWeight(w, source = 'manual') {
  const cfg = hwSettings().scale;
  const rec = { ...w, source, at: new Date().toISOString() };
  if (toNumber(cfg.tare)) {
    rec.gross = w.weight;
    rec.weight = round(toNumber(w.weight) - toNumber(cfg.tare), 4);
    rec.kg = round(toNumber(w.kg) - toNumber(cfg.tare) / (w.unit === 'g' ? 1000 : 1), 4);
  }
  state.scale.last = rec;
  state.scale.lastAt = rec.at;
  state.scale.count++;
  state.scale.connected = source === 'scale' ? true : state.scale.connected;
  emit('hw-weight', rec);
  emitStatus();
  return rec;
}

/** خواندن دستی وزن (وقتی ترازو سریال نداریم یا کاربر مقدار را وارد می‌کند) */
export function setManualWeight(value, unit = 'kg') {
  const kg = unit === 'g' ? toNumber(value) / 1000 : toNumber(value);
  return pushWeight({ weight: toNumber(value), unit, kg: round(kg, 4), stable: true, net: true, zero: !toNumber(value), negative: toNumber(value) < 0, raw: 'manual' }, 'manual');
}

/** آخرین وزن خوانده‌شده (فقط اگر پایدار باشد، در صورت تنظیم) */
export function lastWeight({ requireStable = true } = {}) {
  const cfg = hwSettings().scale;
  const w = state.scale.last;
  if (!w) return null;
  if (requireStable && cfg.stableOnly && !w.stable) return null;
  return w;
}

export async function disconnectScale() {
  try { if (scaleDev) await scaleDev.close(); } catch { /* ignore */ }
  scaleDev = null;
  state.scale.connected = false;
  state.scale.reading = false;
  emitStatus();
  return true;
}

/* ================= ۳) پرینتر فروشگاهی ================= */

/** اتصال پرینتر سریال */
export async function connectPrinter(options = {}) {
  const cfg = hwSettings().printer;
  if (cfg.mode !== 'serial' && cfg.mode !== 'usb') throw new Error('حالت پرینتر روی «چاپ مرورگر/دستی» است.');
  printerDev = createSerialDevice({
    baudRate: toNumber(cfg.baudRate, 9600), dataBits: toNumber(cfg.dataBits, 8),
    stopBits: toNumber(cfg.stopBits, 1), parity: cfg.parity || 'none',
  });
  await printerDev.open(options);
  state.printer.connected = true;
  state.printer.error = '';
  log('اتصال پرینتر فروشگاهی', 'hardware', '', `ESC/POS @ ${cfg.baudRate}`);
  emitStatus();
  return true;
}

/**
 * چاپ رسید فروشگاهی
 * @param {Object} spec مشخصه رسید (همان ورودی buildReceipt)
 * @param {Object} opts {viaSerial:boolean}
 * @returns {{ok:boolean, bytes:number, mode:string, message:string}}
 */
export async function printReceipt(spec = {}, opts = {}) {
  const cfg = hwSettings().printer;
  const width = toNumber(cfg.charsPerLine, cfg.paperWidth >= 80 ? 32 : 24);
  const full = { width, faDigits: cfg.faDigits !== false, cut: !!cfg.cut, drawer: !!cfg.openDrawer, beep: !!cfg.beep, ...spec };
  let bytes = buildReceipt(full);
  // چند نسخه
  if (toNumber(cfg.copies, 1) > 1) {
    const n = toNumber(cfg.copies, 1);
    bytes = concatBytes(...Array.from({ length: n }, () => bytes));
  }
  if (opts.viaSerial || (cfg.mode === 'serial' && state.printer.connected && printerDev)) {
    try {
      await printerDev.write(bytes);
      state.printer.count++;
      state.printer.lastJob = { at: new Date().toISOString(), bytes: bytes.length, mode: 'serial' };
      emit('hw-print', { ok: true, bytes: bytes.length, mode: 'serial' });
      emitStatus();
      return { ok: true, bytes: bytes.length, mode: 'serial', message: 'رسید به پرینتر ارسال شد' };
    } catch (e) {
      state.printer.error = e.message || String(e);
      emit('hw-print', { ok: false, bytes: bytes.length, mode: 'serial', message: state.printer.error });
      emitStatus();
      return { ok: false, bytes: bytes.length, mode: 'serial', message: state.printer.error };
    }
  }
  // حالت مرورگر: به‌جای بایت، HTML چاپ می‌شود (در services/print.js)
  state.printer.lastJob = { at: new Date().toISOString(), bytes: bytes.length, mode: 'browser' };
  emit('hw-print', { ok: true, bytes: bytes.length, mode: 'browser' });
  return { ok: true, bytes: bytes.length, mode: 'browser', message: 'برای چاپ روی پرینتر سریال، اتصال آن را در بخش سخت‌افزار برقرار کنید؛ فعلاً بایت‌های ESC/POS آماده است.' };
}

/**
 * چاپ فارسی به‌صورت تصویر (Raster) — راه‌حل مطمئن وقتی پرینتر shaping عربی ندارد
 * @param {HTMLCanvasElement|Object} canvasOrImage
 */
export async function printRaster(canvas, opts = {}) {
  const cfg = hwSettings().printer;
  if (!canvas || typeof canvas.getContext !== 'function') throw new Error('برای چاپ تصویر، یک بوم (canvas) معتبر لازم است');
  const ctx = canvas.getContext('2d');
  const w = canvas.width, hh = canvas.height;
  const img = ctx.getImageData(0, 0, w, hh);
  const mono = rgbaToMonochrome(img.data, w, hh, { threshold: opts.threshold === undefined ? 0.5 : opts.threshold });
  const bytes = concatBytes(
    buildReceipt({ width: toNumber(cfg.charsPerLine, 32), faDigits: false, cut: false, feed: 0, header: cfg.headerLines && cfg.headerLines.length ? { company: cfg.headerLines[0] } : null }),
    escRaster(mono.bits, { width: w, height: hh }),
    buildReceipt({ width: toNumber(cfg.charsPerLine, 32), faDigits: false, lines: [], cut: !!cfg.cut, feed: 3, drawer: !!cfg.openDrawer }),
  );
  if (printerDev && state.printer.connected) {
    await printerDev.write(bytes);
    state.printer.count++;
    emit('hw-print', { ok: true, bytes: bytes.length, mode: 'raster' });
    return { ok: true, bytes: bytes.length, mode: 'raster' };
  }
  return { ok: false, bytes: bytes.length, mode: 'raster', message: 'پرینتر سریال متصل نیست' };
}

/** چاپ برچسب ZPL (برچسب‌زن‌ها) */
export async function printLabel(o = {}) {
  const cfg = hwSettings().printer;
  const zpl = buildZplLabel({ widthDots: cfg.labelWidthDots, heightDots: cfg.labelHeightDots, ...o });
  if (printerDev && state.printer.connected) {
    const bytes = new TextEncoder().encode(zpl);
    await printerDev.write(bytes);
    state.printer.count++;
    emit('hw-print', { ok: true, bytes: bytes.length, mode: 'zpl' });
    return { ok: true, bytes: bytes.length, mode: 'zpl' };
  }
  return { ok: false, bytes: zpl.length, mode: 'zpl', message: 'برچسب‌زن متصل نیست', zpl };
}

export async function disconnectPrinter() {
  try { if (printerDev) await printerDev.close(); } catch { /* ignore */ }
  printerDev = null;
  state.printer.connected = false;
  emitStatus();
  return true;
}

/* ================= ۴) کارتخوان ================= */

export async function connectPos(options = {}) {
  const cfg = hwSettings().pos;
  if (cfg.mode !== 'serial') throw new Error('حالت کارتخوان روی «ثبت دستی» است.');
  posDev = createSerialDevice({ baudRate: toNumber(cfg.baudRate, 9600) });
  await posDev.open(options);
  state.pos.connected = true;
  state.pos.error = '';
  await posDev.startRead((bytes) => {
    posStream += String.fromCharCode(...Array.from(bytes).map(b => b & 0xff));
    if (/[\r\n]/.test(posStream)) {
      const line = posStream.split(/[\r\n]/).filter(Boolean).pop() || '';
      posStream = '';
      const tx = parsePosSerial(line);
      if (tx) recordPosTx(tx);
    }
  });
  log('اتصال کارتخوان', 'hardware', '', `ترمینال ${cfg.terminalId || '—'}`);
  emitStatus();
  return true;
}

/** ثبت یک تراکنش کارتخوان (دستی یا از سریال) */
export function recordPosTx(raw = {}) {
  const cfg = hwSettings().pos;
  const tx = normalizePosTx({ ...raw, terminalId: raw.terminalId || cfg.terminalId, merchantId: raw.merchantId || cfg.merchantId });
  if (cfg.maskCard !== false) tx.cardNumber = tx.cardNumber;   // normalizePosTx قبلاً پوشانده است
  state.pos.last = tx;
  state.pos.count++;
  state.pos.error = '';
  emit('hw-pos', { tx });
  emitStatus();
  log('تراکنش کارتخوان ثبت شد', 'hardware', '', `${tx.status} — ${tx.amount}`);
  return tx;
}

export async function disconnectPos() {
  try { if (posDev) await posDev.close(); } catch { /* ignore */ }
  posDev = null;
  state.pos.connected = false;
  emitStatus();
  return true;
}

/* ================= راه‌اندازی ================= */

/** اعمال تنظیمات جاری (پس از تغییر در فرم تنظیمات) */
export function applySettings() {
  const cfg = hwSettings();
  if (barcodeBuf) {
    barcodeBuf = createBarcodeBuffer({
      maxIntervalMs: toNumber(cfg.barcode.minIntervalMs, 60),
      minLength: toNumber(cfg.barcode.minLength, 4),
      terminator: cfg.barcode.terminator || 'Enter',
      prefix: cfg.barcode.prefix || '', suffix: cfg.barcode.suffix || '',
    });
  }
  state.barcode.mode = cfg.barcode.mode;
  state.scale.mode = cfg.scale.mode;
  state.printer.mode = cfg.printer.mode;
  state.pos.mode = cfg.pos.mode;
  emitStatus();
  return cfg;
}

/** راه‌اندازی در شروع برنامه */
export function initHardware() {
  if (typeof document === 'undefined') return { attached: false };
  const cfg = hwSettings();
  const attached = cfg.barcode.enabled && cfg.barcode.mode === 'wedge' ? attachBarcodeListener() : false;
  emitStatus();
  return { attached, caps: capabilities() };
}

/** پاک‌سازی همه اتصال‌ها (برای خروج/تست) */
export async function shutdownHardware() {
  detachBarcodeListener();
  await disconnectScale();
  await disconnectPrinter();
  await disconnectPos();
  state.barcode.count = 0; state.scale.count = 0; state.printer.count = 0; state.pos.count = 0;
  emitStatus();
  return true;
}

/** بازنشانی وضعیت (برای آزمون) */
export function _resetForTests() {
  state.barcode = { connected: false, mode: 'wedge', lastCode: '', lastAt: null, count: 0, listening: false };
  state.scale = { connected: false, mode: 'manual', last: null, lastAt: null, count: 0, reading: false, error: '' };
  state.printer = { connected: false, mode: 'manual', lastJob: null, count: 0, error: '' };
  state.pos = { connected: false, mode: 'manual', last: null, count: 0, error: '' };
  scaleStream = ''; posStream = '';
  detachBarcodeListener();
  return state;
}

export { state as _state };
