// Small XML parser that keeps source offsets, so untouched parts of a file
// (Final Draft, Evernote, Word) can be written back byte-for-byte.

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][\w.-]*);/g, (m, e) => {
    if (e[0] === '#') {
      const n = (e[1] === 'x' || e[1] === 'X') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return Number.isFinite(n) ? String.fromCodePoint(n) : m; } catch { return m; }
    }
    if (e === 'nbsp') return ' ';
    return ENT[e] ?? m;
  });
}

export const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const escAttr = (s) => escText(s).replace(/"/g, '&quot;');

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;

/** Parse XML text into a tree of {name, attrs:[[k,v]], children, start, end, openEnd, closeStart}. Text nodes are {text, start, end}. */
export function parseXML(src) {
  const root = { name: '#root', attrs: [], children: [], start: 0, end: src.length, openEnd: 0 };
  const stack = [root];
  let last = 0, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(src))) {
    const top = stack[stack.length - 1];
    if (m.index > last) top.children.push({ text: decodeEntities(src.slice(last, m.index)), start: last, end: m.index });
    last = TOKEN.lastIndex;
    if (m[1] !== undefined) { top.children.push({ text: m[1], cdata: true, start: m.index, end: last }); continue; }
    if (m[2] !== undefined) {
      let i = stack.length - 1;
      while (i > 0 && stack[i].name !== m[2]) i--;
      if (i > 0) {
        for (let j = stack.length - 1; j >= i; j--) { stack[j].end = last; if (stack[j].closeStart === undefined) stack[j].closeStart = m.index; }
        stack.length = i;
      }
      continue;
    }
    if (m[3] !== undefined) {
      const el = { name: m[3], attrs: parseAttrs(m[4]), children: [], start: m.index, openEnd: last, end: last };
      top.children.push(el);
      if (m[5]) { el.selfClosing = true; el.closeStart = last; }
      else stack.push(el);
    }
  }
  if (last < src.length) stack[stack.length - 1].children.push({ text: decodeEntities(src.slice(last)), start: last, end: src.length });
  return root;
}

function parseAttrs(s) {
  const out = [];
  if (!s) return out;
  const re = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(s))) out.push([m[1], decodeEntities(m[2] ?? m[3])]);
  return out;
}

export function attr(el, k) { if (!el || !el.attrs) return undefined; for (const [a, v] of el.attrs) if (a === k) return v; return undefined; }
export function kids(el, name) { return el ? el.children.filter((c) => c.name && (!name || c.name === name)) : []; }
export function kid(el, name) { return el ? el.children.find((c) => c.name === name) : undefined; }
export function textOf(el) { if (!el) return ''; if (el.text !== undefined) return el.text; return el.children.map(textOf).join(''); }
export function findAll(el, name, out = []) { if (!el || !el.children) return out; for (const c of el.children) { if (c.name === name) out.push(c); if (c.children) findAll(c, name, out); } return out; }
export function find(el, name) { if (!el || !el.children) return undefined; for (const c of el.children) { if (c.name === name) return c; const r = c.children && find(c, name); if (r) return r; } return undefined; }
export function attrsToString(attrs) { return attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join(''); }
