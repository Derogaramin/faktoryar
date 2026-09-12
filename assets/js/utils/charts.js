/**
 * فاکتوریار — نمودارهای سبک SVG (بدون وابستگی خارجی، سازگار با تم روز/شب و RTL)
 */
import { toFa, getNumberSettings } from './numbers.js';
import { jMonthLabel } from './jalaali.js';

const PAL = ['#2f6df6', '#12b886', '#f59f00', '#e8590c', '#7048e8', '#0ca678', '#d6336c', '#1098ad', '#5c940d', '#c2255c'];
const fmt = (v) => {
  const n = Math.abs(v) >= 1e9 ? (v / 1e9).toFixed(1) + ' میلیارد'
    : Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + ' میلیون'
      : Math.abs(v) >= 1e3 ? (v / 1e3).toFixed(Math.abs(v) >= 1e5 ? 0 : 1) + ' هزار'
        : String(Math.round(v));
  return getNumberSettings().faDigits ? toFa(n) : n;
};

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

/** نمودار خطی/سطحی */
export function lineChart(labels, datasets, opts = {}) {
  const W = opts.width || 760, H = opts.height || 280;
  const padL = 62, padR = 18, padT = 18, padB = 40;
  const iw = W - padL - padR, ih = H - padT - padB;
  const all = datasets.flatMap(d => d.data.map(Number)).filter(v => isFinite(v));
  let max = all.length ? Math.max(...all, 0) : 1;
  let min = opts.minZero === false ? Math.min(...all, 0) : 0;
  if (max === min) max = min + 1;
  const niceMax = niceCeil(max);
  const X = i => padL + (labels.length <= 1 ? iw / 2 : (i * iw) / (labels.length - 1));
  const Y = v => padT + ih - ((v - min) / (niceMax - min)) * ih;

  let grid = '', axisLbl = '';
  const steps = 4;
  for (let s = 0; s <= steps; s++) {
    const v = min + ((niceMax - min) * s) / steps;
    const y = Y(v);
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${s === 0 ? '' : '3 4'}"/>`;
    axisLbl += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--muted)">${esc(fmt(v))}</text>`;
  }

  const maxXLabels = Math.min(labels.length, opts.maxLabels || 12);
  const stepX = Math.ceil(labels.length / maxXLabels) || 1;
  let xLabels = '';
  labels.forEach((l, i) => {
    if (i % stepX !== 0 && i !== labels.length - 1) return;
    xLabels += `<text x="${X(i)}" y="${H - 14}" text-anchor="middle" font-size="10.5" fill="var(--muted)">${esc(l)}</text>`;
  });

  let body = '';
  datasets.forEach((ds, di) => {
    const color = ds.color || PAL[di % PAL.length];
    const pts = ds.data.map((v, i) => `${X(i)},${Y(Number(v) || 0)}`).join(' ');
    if (opts.area !== false) {
      body += `<polygon points="${X(0)},${Y(min)} ${pts} ${X(labels.length - 1)},${Y(min)}" fill="${color}" opacity="0.12"/>`;
    }
    body += `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>`;
    ds.data.forEach((v, i) => {
      body += `<circle cx="${X(i)}" cy="${Y(Number(v) || 0)}" r="3" fill="var(--card)" stroke="${color}" stroke-width="2"><title>${esc(labels[i])} — ${esc(ds.label || '')}: ${esc(fmt(v))}</title></circle>`;
    });
  });

  const legend = datasets.map((d, i) =>
    `<span class="lg"><i style="background:${d.color || PAL[i % PAL.length]}"></i>${esc(d.label || '')}</span>`).join('');

  return `<div class="chart-wrap">${opts.legend === false ? '' : `<div class="chart-legend">${legend}</div>`}
  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" class="chart-svg" role="img">${grid}${axisLbl}${xLabels}${body}</svg></div>`;
}

/** نمودار میله‌ای (گروهی یا تکی) */
export function barChart(labels, datasets, opts = {}) {
  const W = opts.width || 760, H = opts.height || 280;
  const padL = 62, padR = 18, padT = 18, padB = 44;
  const iw = W - padL - padR, ih = H - padT - padB;
  const all = datasets.flatMap(d => d.data.map(Number)).filter(v => isFinite(v));
  const max = niceCeil(all.length ? Math.max(...all, 1) : 1);
  const n = labels.length || 1;
  const groupW = iw / n;
  const barW = Math.max(4, (groupW * 0.62) / datasets.length);

  let grid = '', lbl = '';
  for (let s = 0; s <= 4; s++) {
    const v = (max * s) / 4, y = padT + ih - (v / max) * ih;
    grid += `<line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="var(--border)" stroke-width="1" stroke-dasharray="${s === 0 ? '' : '3 4'}"/>`;
    lbl += `<text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="var(--muted)">${esc(fmt(v))}</text>`;
  }
  let bars = '', xLabels = '';
  const stepX = Math.ceil(n / (opts.maxLabels || 12)) || 1;
  labels.forEach((l, i) => {
    const cx = padL + groupW * i + groupW / 2;
    if (i % stepX === 0 || i === n - 1) {
      xLabels += `<text x="${cx}" y="${H - 20}" text-anchor="middle" font-size="10.5" fill="var(--muted)">${esc(l)}</text>`;
    }
    datasets.forEach((ds, di) => {
      const v = Number(ds.data[i]) || 0;
      const bh = Math.max(0, (v / max) * ih);
      const x = cx - (datasets.length * barW) / 2 + di * barW;
      const color = ds.color || PAL[di % PAL.length];
      bars += `<rect x="${x}" y="${padT + ih - bh}" width="${barW - 2}" height="${bh}" rx="3" fill="${color}" opacity="0.92"><title>${esc(l)} — ${esc(ds.label || '')}: ${esc(fmt(v))}</title></rect>`;
    });
  });
  const legend = datasets.map((d, i) => `<span class="lg"><i style="background:${d.color || PAL[i % PAL.length]}"></i>${esc(d.label || '')}</span>`).join('');
  return `<div class="chart-wrap">${opts.legend === false ? '' : `<div class="chart-legend">${legend}</div>`}
  <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" class="chart-svg" role="img">${grid}${lbl}${xLabels}${bars}</svg></div>`;
}

/** نمودار دونات/دایره‌ای */
export function donutChart(items, opts = {}) {
  const size = opts.size || 220, r = size / 2 - 8, ir = r * (opts.inner ?? 0.62);
  const total = items.reduce((a, b) => a + (Number(b.value) || 0), 0);
  const cx = size / 2, cy = size / 2;
  let angle = -Math.PI / 2, paths = '';
  const shown = total ? items : [];
  shown.forEach((it, i) => {
    const val = Number(it.value) || 0;
    if (!val) return;
    const sweep = (val / total) * Math.PI * 2;
    const color = it.color || PAL[i % PAL.length];
    paths += arcPath(cx, cy, r, ir, angle, angle + sweep, color,
      `${esc(it.label)}: ${esc(fmt(val))} (${esc(percentOf(val, total))})`);
    angle += sweep;
  });
  if (!shown.length) {
    paths = `<circle cx="${cx}" cy="${cy}" r="${(r + ir) / 2}" fill="none" stroke="var(--border)" stroke-width="${r - ir}"/>`;
  }
  const legend = items.slice(0, opts.maxLegend || 8).map((it, i) =>
    `<span class="lg"><i style="background:${it.color || PAL[i % PAL.length]}"></i>${esc(it.label)} <b>${esc(percentOf(Number(it.value) || 0, total))}</b></span>`).join('');
  const center = opts.centerText !== undefined
    ? `<text x="${cx}" y="${cy - 4}" text-anchor="middle" font-size="13" font-weight="700" fill="var(--text)">${esc(opts.centerText)}</text>
       <text x="${cx}" y="${cy + 16}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(opts.centerSub || '')}</text>` : '';
  return `<div class="chart-wrap donut">${opts.legend === false ? '' : `<div class="chart-legend">${legend}</div>`}
  <svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" class="chart-svg" role="img">${paths}${center}</svg></div>`;
}

function percentOf(v, total) {
  const p = total ? (v / total) * 100 : 0;
  const s = p.toFixed(1) + '%';
  return getNumberSettings().faDigits ? toFa(s) : s;
}

function arcPath(cx, cy, r, ir, a0, a1, color, title) {
  const large = (a1 - a0) > Math.PI ? 1 : 0;
  const p = (rad, ang) => [cx + rad * Math.cos(ang), cy + rad * Math.sin(ang)];
  const [x0, y0] = p(r, a0), [x1, y1] = p(r, a1);
  const [x2, y2] = p(ir, a1), [x3, y3] = p(ir, a0);
  return `<path d="M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${ir},${ir} 0 ${large} 0 ${x3},${y3} Z" fill="${color}" stroke="var(--card)" stroke-width="1.5"><title>${title}</title></path>`;
}

/** نمودار میله‌ای افقی (رتبه‌بندی) */
export function hbarChart(items, opts = {}) {
  const max = niceCeil(Math.max(1, ...items.map(i => Number(i.value) || 0)));
  const rows = items.slice(0, opts.max || 8).map((it, i) => {
    const v = Number(it.value) || 0;
    const pct = (v / max) * 100;
    const color = it.color || PAL[i % PAL.length];
    return `<div class="hbar-row">
      <span class="hbar-label" title="${esc(it.label)}">${esc(it.label)}</span>
      <span class="hbar-track"><span class="hbar-fill" style="width:${pct.toFixed(2)}%;background:${color}"></span></span>
      <span class="hbar-value">${esc(fmt(v))}</span>
    </div>`;
  }).join('');
  return `<div class="hbar">${rows || '<div class="empty-sm">داده‌ای برای نمایش نیست</div>'}</div>`;
}

/**
 * جرقه‌نما (sparkline) واکنش‌گرا برای کارت‌های KPI
 * با preserveAspectRatio="none" و width=100% در هر عرض کارت کشیده می‌شود.
 */
export function sparkline(values, color = '#2f6df6', W = 120, H = 34) {
  const vals = values.map(Number);
  if (!vals.length) return '';
  const max = Math.max(...vals, 1), min = Math.min(...vals, 0);
  const rng = max - min || 1;
  const pts = vals.map((v, i) => {
    const x = vals.length === 1 ? W / 2 : (i * W) / (vals.length - 1);
    const y = H - 3 - ((v - min) / rng) * (H - 6);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const last = pts.split(' ').pop().split(',');
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="spg-${color.replace('#', '')}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${color}" stop-opacity="0.28"/><stop offset="1" stop-color="${color}" stop-opacity="0.02"/>
    </linearGradient></defs>
    <polygon points="0,${H} ${pts} ${W},${H}" fill="url(#spg-${color.replace('#', '')})"/>
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${last[0]}" cy="${last[1]}" r="2.4" fill="${color}" stroke="#fff" stroke-width="1"/>
  </svg>`;
}

function niceCeil(v) {
  if (v <= 0) return 1;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const f = v / base;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * base;
}

export { PAL };

/** برچسب ماه برای نمودارها */
export function monthLabel(k) {
  const s = String(k);
  return /^\d{4}\/\d{2}$/.test(s) ? jMonthLabel(s) : s;
}
