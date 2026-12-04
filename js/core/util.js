// Shared helpers: DOM, text, dates, ids, files, events.

export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

let _seq = 0;
export const uid = (p = '') => p + Date.now().toString(36) + (_seq++ % 1296).toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 7);

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Debounced function. flush() runs a pending call now (and does nothing if none is pending); cancel() drops it. */
export function debounce(fn, ms) {
  let t, pending = false, last = [];
  const d = (...a) => { clearTimeout(t); pending = true; last = a; t = setTimeout(() => { pending = false; fn(...last); }, ms); };
  d.flush = (...a) => { clearTimeout(t); if (pending || a.length) { pending = false; fn(...(a.length ? a : last)); } };
  d.cancel = () => { clearTimeout(t); pending = false; };
  d.pending = () => pending;
  return d;
}
/* Writes held back a moment (an editor passing its text to the story). Every save calls flushWrites() first, so
   pressing ⌘S, switching apps or closing the window never leaves the last few keystrokes behind. */
const waiting = new Set();
export function writeDebounce(fn, ms) {
  const d = debounce((...a) => { waiting.delete(w); fn(...a); }, ms);
  const w = (...a) => { waiting.add(w); d(...a); };
  w.flush = (...a) => { waiting.delete(w); d.flush(...a); };
  w.cancel = () => { waiting.delete(w); d.cancel(); };
  w.pending = () => d.pending();
  return w;
}
export function flushWrites() { for (const w of [...waiting]) { try { w.flush(); } catch (e) { console.error(e); } } }
export function throttle(fn, ms) { let last = 0, t; return (...a) => { const now = Date.now(); clearTimeout(t); if (now - last >= ms) { last = now; fn(...a); } else t = setTimeout(() => { last = Date.now(); fn(...a); }, ms - (now - last)); }; }
export const idle = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 800 }) : setTimeout(fn, 60));

/** Tiny DOM builder: h('div.cls#id', {attrs}, children...) */
export function h(sel, attrs, ...children) {
  const m = /^([a-z0-9-]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
  const el = document.createElement(m[1] || 'div');
  (m[2] || '').replace(/([.#])([\w-]+)/g, (_, k, v) => { if (k === '.') el.classList.add(v); else el.id = v; });
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'style' && typeof v === 'object') { for (const [sk, sv] of Object.entries(v)) { if (sv == null) continue; if (sk.startsWith('--')) el.style.setProperty(sk, sv); else el.style[sk] = sv; } }
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}

export function emitter() {
  const m = new Map();
  return {
    on(ev, fn) { if (!m.has(ev)) m.set(ev, new Set()); m.get(ev).add(fn); return () => m.get(ev)?.delete(fn); },
    emit(ev, data) { for (const fn of [...(m.get(ev) || [])]) { try { fn(data); } catch (e) { console.error(e); } } },
  };
}

/* ---------- text ---------- */
import { normalize, wordCount, levenshtein, escapeRegExp, termRegex, parseISODate, WEEKDAYS } from './text.js';
export { normalize, wordCount, levenshtein, escapeRegExp, termRegex, parseISODate, WEEKDAYS };
export function plain(html) { const d = document.createElement('div'); d.innerHTML = html || ''; d.querySelectorAll('br').forEach((b) => b.replaceWith('\n')); d.querySelectorAll('p,div,li,h1,h2,h3,blockquote').forEach((b) => b.append('\n')); return d.textContent.replace(/\n{3,}/g, '\n\n').trim(); }
export function excerpt(text, n = 140) { const t = String(text || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; }
export function titleCase(s) { return String(s || '').toLowerCase().replace(/(^|[\s\-'(])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()); }
export function fuzzy(q, text) {
  q = normalize(q).trim(); const t = normalize(text);
  if (!q) return 1;
  const i = t.indexOf(q);
  if (i >= 0) return 100 - i * 0.5 - (t.length - q.length) * 0.02 + (i === 0 || /\W/.test(t[i - 1]) ? 20 : 0);
  let ti = 0, score = 0;
  for (const c of q) { const k = t.indexOf(c, ti); if (k < 0) return 0; score += k === ti ? 2 : 1; ti = k + 1; }
  return score;
}

/** Smart quotes for typed text. */
export function smarten(s) {
  return s.replace(/(^|[\s(\[{—–-])"/g, '$1“').replace(/"/g, '”')
    .replace(/(^|[\s(\[{—–-])'/g, '$1‘').replace(/'/g, '’');
}

/* ---------- dates ---------- */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function fmtDate(ts, withTime = false) {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const same = d.toDateString() === now.toDateString();
  const t = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (same) return withTime ? `Today ${t}` : 'Today';
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return withTime ? `Yesterday ${t}` : 'Yesterday';
  const s = `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ' ' + d.getFullYear() : ''}`;
  return withTime ? `${s}, ${t}` : s;
}
export function relTime(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 45) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return fmtDate(ts);
}
export function localISO(d = new Date()) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* ---------- platform ---------- */
const NAV = typeof navigator !== 'undefined' ? navigator : { userAgent: '', platform: '', maxTouchPoints: 0 };
const MQ = (q) => (typeof matchMedia === 'function' ? matchMedia(q).matches : false);
export const isIOS = /iPad|iPhone|iPod/.test(NAV.userAgent) || (NAV.platform === 'MacIntel' && NAV.maxTouchPoints > 1);
export const isMac = /Mac/.test(NAV.platform) && !isIOS;
export const isTouch = MQ('(pointer: coarse)');
export const isStandalone = () => MQ('(display-mode: standalone)') || (typeof window !== 'undefined' && window.navigator.standalone === true);
export const MOD = isMac || isIOS ? '⌘' : 'Ctrl';
/** A friendly name for this device, used in backups so you can tell where a file came from. */
export function defaultDeviceName() {
  if (isIOS) return typeof screen !== 'undefined' && Math.min(screen.width, screen.height) >= 600 ? 'iPad' : 'iPhone';
  if (isMac) return 'Mac';
  const ua = NAV.userAgent || '';
  return /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'PC' : 'computer';
}
export const modKey = (e) => (isMac || isIOS ? e.metaKey : e.ctrlKey);

/* ---------- files ---------- */
export function safeName(s) { return String(s || 'Untitled').replace(/[\\/:*?"<>|#&'’]+/g, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled'; }

/** Save or share a file. Prefers the share sheet (AirDrop, Save to Files) on Apple devices. */
export async function deliverFile(data, filename, mime, { share = 'auto' } = {}) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const file = new File([blob], filename, { type: mime });
  const canShare = navigator.canShare && navigator.share && (() => { try { return navigator.canShare({ files: [file] }); } catch { return false; } })();
  if ((share === true || (share === 'auto' && (isIOS))) && canShare) {
    try { await navigator.share({ files: [file], title: filename }); return 'shared'; }
    catch (e) { if (e && e.name === 'AbortError') return 'cancelled'; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.rel = 'noopener';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
  return 'downloaded';
}
export function canShareFiles() {
  try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] })); } catch { return false; }
}

export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept) input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.append(input);
    input.addEventListener('change', () => { resolve([...input.files]); input.remove(); }, { once: true });
    window.addEventListener('focus', () => setTimeout(() => { if (!input.files || !input.files.length) { resolve([]); input.remove(); } }, 1200), { once: true });
    input.click();
  });
}

export function readFile(file, as = 'text') {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result); r.onerror = () => rej(r.error);
    if (as === 'text') r.readAsText(file); else if (as === 'dataurl') r.readAsDataURL(file); else r.readAsArrayBuffer(file);
  });
}

export async function resizeImage(file, max = 900, quality = 0.82) {
  const url = await readFile(file, 'dataurl');
  const img = await new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = url; });
  const s = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', quality);
}

/* ---------- HTML sanitising (notes, imports, paste) ---------- */
const ALLOWED = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'MARK', 'H1', 'H2', 'H3', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'HR', 'A', 'IMG', 'SPAN', 'CODE', 'PRE', 'DIV']);
export function sanitize(html, { keepClips = true } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const walk = (node) => {
    for (const el of [...node.children]) {
      const tag = el.tagName;
      if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'META', 'LINK', 'TITLE', 'HEAD', 'SVG', 'MATH', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT'].includes(tag)) { el.remove(); continue; }
      walk(el);
      if (!ALLOWED.has(tag)) {
        if (['TABLE', 'TBODY', 'THEAD', 'TR', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'FONT', 'CENTER'].includes(tag)) { el.replaceWith(...el.childNodes); continue; }
        if (['TD', 'TH'].includes(tag)) { el.append(' '); el.replaceWith(...el.childNodes); continue; }
        if (['H4', 'H5', 'H6'].includes(tag)) { const n = document.createElement('h3'); n.append(...el.childNodes); el.replaceWith(n); continue; }
        el.replaceWith(...el.childNodes); continue;
      }
      // style-based bold/italic from pasted rich text
      const st = el.getAttribute('style') || '';
      const attrs = [...el.attributes].map((a) => a.name);
      for (const a of attrs) {
        const keep = (tag === 'A' && a === 'href') || (tag === 'IMG' && (a === 'src' || a === 'alt')) ||
          (a === 'data-check' || a === 'data-checked') || (keepClips && (a === 'data-clip' || a === 'data-ref' || a === 'class' && (el.classList.contains('clip') || el.classList.contains('mention')))) ||
          (keepClips && ((tag === 'LI' && a === 'data-ans') || (tag === 'H3' && a === 'data-devday') || (tag === 'UL' && a === 'data-devlog')));
        if (!keep) el.removeAttribute(a);
      }
      if (tag === 'A') { const href = el.getAttribute('href') || ''; if (!/^(https?:|mailto:)/i.test(href)) el.removeAttribute('href'); else { el.setAttribute('target', '_blank'); el.setAttribute('rel', 'noopener'); } }
      if (tag === 'IMG' && !/^data:image\/(png|jpe?g|gif|webp);/i.test(el.getAttribute('src') || '')) { el.remove(); continue; }
      if (tag === 'SPAN' && !el.attributes.length) {
        let wrapped = el;
        if (/font-weight:\s*(bold|[6-9]00)/.test(st)) { const b = document.createElement('b'); b.append(...el.childNodes); wrapped = b; }
        if (/font-style:\s*italic/.test(st)) { const i = document.createElement('i'); i.append(...(wrapped === el ? el.childNodes : [wrapped])); wrapped = i; }
        if (wrapped !== el) el.replaceWith(wrapped); else el.replaceWith(...el.childNodes);
      }
      if (tag === 'DIV') { const p = document.createElement('p'); p.append(...el.childNodes); el.replaceWith(p); }
    }
  };
  walk(tpl.content);
  return tpl.innerHTML.replace(/<p><\/p>/g, '');
}

/** Character count of code points (for screenplay widths). */
export const clen = (s) => [...s].length;
