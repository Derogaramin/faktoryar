/**
 * فاکتوریار — XML (سازنده + تجزیه‌گر بدون وابستگی، با round-trip نوع‌دار)
 */

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function typeName(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (typeof v === 'number') return Number.isInteger(v) ? 'int' : 'float';
  if (typeof v === 'boolean') return 'bool';
  if (typeof v === 'object') return 'object';
  return 'string';
}

/** تبدیل هر ساختار JS به XML با حفظ نوع داده */
export function toXML(data, rootName = 'faktoryar', options = {}) {
  const indentStr = options.pretty === false ? '' : '  ';
  const decl = '<?xml version="1.0" encoding="UTF-8"?>\n';

  function build(value, name, depth) {
    const ind = indentStr.repeat(depth);
    const t = typeName(value);
    if (value === null || value === undefined) return `${ind}<${name} type="null"/>\n`;
    if (t === 'array') {
      if (!value.length) return `${ind}<${name} type="array"/>\n`;
      let out = `${ind}<${name} type="array">\n`;
      for (const it of value) out += build(it, 'item', depth + 1);
      return out + `${ind}</${name}>\n`;
    }
    if (t === 'object') {
      const keys = Object.keys(value);
      if (!keys.length) return `${ind}<${name} type="object"/>\n`;
      let out = `${ind}<${name} type="object">\n`;
      for (const k of keys) out += build(value[k], safeTag(k), depth + 1);
      return out + `${ind}</${name}>\n`;
    }
    if (t === 'bool') return `${ind}<${name} type="bool">${value ? 'true' : 'false'}</${name}>\n`;
    if (t === 'int' || t === 'float') return `${ind}<${name} type="${t}">${esc(value)}</${name}>\n`;
    const s = String(value);
    if (!s) return `${ind}<${name} type="string"/>\n`;
    if (/[\n\r]/.test(s)) return `${ind}<${name} type="string"><![CDATA[${s}]]></${name}>\n`;
    return `${ind}<${name} type="string">${esc(s)}</${name}>\n`;
  }

  return decl + build(data, rootName, 0);
}

function safeTag(k) {
  const tag = String(k).replace(/[^a-zA-Z0-9_\-]/g, '_');
  return /^[a-zA-Z_]/.test(tag) ? tag : '_' + tag;
}

/** تجزیه XML تولیدشده توسط toXML به ساختار JS (بدون DOMParser — سازگار با file://) */
export function parseXML(text) {
  const s = String(text || '').replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!--[\s\S]*?-->/g, '');
  let pos = 0;

  function skipWS() { while (pos < s.length && /\s/.test(s[pos])) pos++; }

  function parseNode() {
    skipWS();
    if (s[pos] !== '<') return null;
    const closeTag = s.indexOf('>', pos);
    if (closeTag < 0) return null;
    let tagSrc = s.slice(pos + 1, closeTag);
    const selfClose = tagSrc.endsWith('/');
    if (selfClose) tagSrc = tagSrc.slice(0, -1);
    const nameMatch = tagSrc.match(/^([^\s/]+)/);
    const name = nameMatch ? nameMatch[1] : '';
    const attrs = {};
    const attrRe = /([\w:-]+)\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = attrRe.exec(tagSrc))) attrs[m[1]] = m[2];
    pos = closeTag + 1;

    if (selfClose) return { name, attrs, children: [], text: '' };

    const children = [];
    let text = '';
    while (pos < s.length) {
      skipWS();
      if (s.startsWith('<![CDATA[', pos)) {
        const end = s.indexOf(']]>', pos);
        text += s.slice(pos + 9, end < 0 ? s.length : end);
        pos = end < 0 ? s.length : end + 3;
        continue;
      }
      if (s.startsWith('</', pos)) {
        const end = s.indexOf('>', pos);
        pos = end + 1;
        break;
      }
      if (s[pos] === '<') {
        const child = parseNode();
        if (child) children.push(child);
      } else {
        const next = s.indexOf('<', pos);
        const chunk = s.slice(pos, next < 0 ? s.length : next);
        text += chunk;
        pos = next < 0 ? s.length : next;
      }
    }
    return { name, attrs, children, text: unescapeXml(text.trim()) };
  }

  function convert(node) {
    const t = node.attrs.type || (node.children.length ? 'object' : 'string');
    if (t === 'null') return null;
    if (t === 'array') return node.children.map(convert);
    if (t === 'object') {
      const o = {};
      for (const c of node.children) o[c.name.replace(/^_/, '')] = convert(c);
      return o;
    }
    if (t === 'bool') return node.text === 'true';
    if (t === 'int') return parseInt(node.text, 10) || 0;
    if (t === 'float') return parseFloat(node.text) || 0;
    return node.text;
  }

  const root = parseNode();
  if (!root) return null;
  return convert(root);
}

export function unescapeXml(s) {
  return String(s ?? '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&');
}

/** ساخت XML صورتحساب الکترونیکی (ساختار نوع اول — سازگار با الگوی سامانه مؤدیان) */
export function invoiceToTaxXML(inv, opts = {}) {
  const L = (n, v, attrs = '') => `      <${n}${attrs}>${esc(v)}</${n}>\n`;
  const party = (p, tag) => {
    if (!p) return `    <${tag}/>\n`;
    return `    <${tag}>\n` +
      L('inid', p.nationalId || '') +
      L('shenaseMeli', p.nationalId || '') +
      L('codeEghtesadi', p.economicCode || '') +
      L('name', p.name || '') +
      L('address', p.address || '') +
      L('postalCode', p.postalCode || '') +
      L('phone', p.phone || '') +
      `    </${tag}>\n`;
  };
  let items = '';
  (inv.items || []).forEach((it, i) => {
    items += `    <row>\n` +
      L('id', i + 1) +
      L('productCode', it.code || '') +
      L('description', it.name || '') +
      L('unit', it.unit || '') +
      L('quantity', it.qty) +
      L('unitPrice', it.price) +
      L('grossAmount', it.gross) +
      L('discountAmount', it.discountTotal || 0) +
      L('netAmount', it.net) +
      L('vatRate', it.taxRate || 0) +
      L('vatAmount', it.vat) +
      L('totalAmount', it.net + (it.vat || 0)) +
      `    </row>\n`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Invoice>\n` +
    `  <Header>\n` +
    L('taxId', opts.taxId || inv.taxUid || '') +
    L('invoiceNumber', inv.docNumber || '') +
    L('invoiceDate', opts.dateGregorian || '') +
    L('invoiceDateJalali', inv.date || '') +
    L('invoicePattern', 1) +
    L('currency', opts.currency || 'Rial') +
    `  </Header>\n` +
    `  <Parties>\n` + party(opts.seller, 'Seller') + party(opts.buyer, 'Buyer') + `  </Parties>\n` +
    `  <Items>\n${items}  </Items>\n` +
    `  <Totals>\n` +
    L('totalGross', inv.sumGross || 0) +
    L('totalDiscount', inv.totalDiscount || 0) +
    L('totalNet', inv.totalNet || 0) +
    L('totalVat', inv.totalVat || 0) +
    L('totalPayable', inv.total || 0) +
    L('paid', inv.paid || 0) +
    L('remaining', inv.balance || 0) +
    `  </Totals>\n` +
    `</Invoice>\n`;
}

/** ساخت XML ساده و خوانا برای گزارش‌ها (بدون type) */
export function reportToXML(title, rows, rootName = 'report') {
  let out = `<?xml version="1.0" encoding="UTF-8"?>\n<${rootName} title="${esc(title)}" generatedAt="${esc(new Date().toISOString())}">\n`;
  for (const r of rows) {
    out += '  <row>\n';
    for (const [k, v] of Object.entries(r)) {
      const val = (v && typeof v === 'object') ? JSON.stringify(v) : v;
      out += `    <${safeTag(k)}>${esc(val ?? '')}</${safeTag(k)}>\n`;
    }
    out += '  </row>\n';
  }
  return out + `</${rootName}>\n`;
}
