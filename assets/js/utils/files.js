/**
 * فاکتوریار — ابزار فایل (دانلود/آپلود/تصویر)
 */
import { downloadBlob } from './dom.js';
import { jNow } from './jalaali.js';

export function downloadText(text, filename, mime = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type: mime }), filename);
}

export function downloadJSON(obj, filename) {
  downloadText(JSON.stringify(obj, null, 2), filename || `faktoryar-backup-${stamp()}.json`, 'application/json;charset=utf-8');
}

export function downloadXML(text, filename) {
  downloadText(text, filename || `faktoryar-${stamp()}.xml`, 'application/xml;charset=utf-8');
}

export function downloadCSV(text, filename) {
  downloadText(text, filename || `faktoryar-${stamp()}.csv`, 'text/csv;charset=utf-8');
}

export function stamp() { return jNow(false).replace(/\//g, '-') + '-' + new Date().toTimeString().slice(0, 8).replace(/:/g, ''); }

/** انتخاب فایل و خواندن محتوای متنی */
export function pickFile(accept = '', encoding = 'utf-8') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (!f) { input.remove(); return resolve(null); }
      const reader = new FileReader();
      reader.onload = () => { input.remove(); resolve({ name: f.name, size: f.size, content: reader.result, file: f }); };
      reader.onerror = () => { input.remove(); reject(reader.error); };
      reader.readAsText(f, encoding);
    });
    input.click();
  });
}

export function pickFileBinary(accept = '') {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const f = input.files && input.files[0];
      if (!f) { input.remove(); return resolve(null); }
      const reader = new FileReader();
      reader.onload = () => { input.remove(); resolve({ name: f.name, size: f.size, dataUrl: reader.result, file: f }); };
      reader.onerror = () => { input.remove(); reject(reader.error); };
      reader.readAsDataURL(f);
    });
    input.click();
  });
}

/** فشرده‌سازی تصویر لوگو به dataURL کوچک */
export function compressImage(dataUrl, maxSize = 320, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      if (width > maxSize || height > maxSize) {
        const r = Math.min(maxSize / width, maxSize / height);
        width = Math.round(width * r); height = Math.round(height * r);
      }
      const c = document.createElement('canvas');
      c.width = width; c.height = height;
      c.getContext('2d').drawImage(img, 0, 0, width, height);
      resolve(c.toDataURL('image/png', quality));
    };
    img.onerror = reject;
    img.src = dataUrl;
  });
}

/** خواندن فایل انتخابی به آبجکت JSON */
export async function readJSONFile() {
  const f = await pickFile('.json,application/json');
  if (!f) return null;
  try { return JSON.parse(f.content); }
  catch (e) { throw new Error('فایل JSON معتبر نیست: ' + e.message); }
}
