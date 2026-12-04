// Importers for notes: Evernote (.enex), Markdown, plain text and HTML. Output is HTML
// that the app sanitises before storing.
import { parseXML, kids, kid, attr, textOf, escText } from '../core/xml.js';

/* ---------- MD5 (for matching Evernote attachments) ---------- */
function md5hex(bytes) {
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const len = bytes.length, nBlocks = ((len + 8) >> 6) + 1;
  const W = new Uint32Array(nBlocks * 16);
  for (let i = 0; i < len; i++) W[i >> 2] |= bytes[i] << ((i % 4) * 8);
  W[len >> 2] |= 0x80 << ((len % 4) * 8);
  W[nBlocks * 16 - 2] = (len * 8) >>> 0;
  W[nBlocks * 16 - 1] = Math.floor((len * 8) / 2 ** 32);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  for (let blk = 0; blk < nBlocks; blk++) {
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const s = S[(i >> 4) * 4 + (i % 4)];
      const tmp = D; D = C; C = B;
      const x = (A + F + K[i] + W[blk * 16 + g]) >>> 0;
      B = (B + ((x << s) | (x >>> (32 - s)))) >>> 0; A = tmp;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  return [a0, b0, c0, d0].map((v) => [0, 8, 16, 24].map((s) => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

function b64ToBytes(b64) {
  const bin = atob(b64.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function enexDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/.exec(s || '');
  if (!m) return Date.now();
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
}

/** Parse an Evernote export. Returns [{title, html, created, updated, tags}] */
export function importENEX(src) {
  const doc = parseXML(src);
  const root = kid(doc, 'en-export');
  if (!root) throw new Error('This is not an Evernote export (.enex) file.');
  const notes = [];
  for (const n of kids(root, 'note')) {
    const title = textOf(kid(n, 'title')).trim() || 'Untitled note';
    const contentEl = kid(n, 'content');
    let enml = contentEl ? contentEl.children.map((c) => c.text ?? '').join('') : '';
    const res = new Map();
    for (const r of kids(n, 'resource')) {
      const dataEl = kid(r, 'data');
      const mime = textOf(kid(r, 'mime')).trim();
      const attrs = kid(r, 'resource-attributes');
      const fname = attrs ? textOf(kid(attrs, 'file-name')).trim() : '';
      if (!dataEl) continue;
      try {
        const b64 = textOf(dataEl).replace(/\s+/g, '');
        const hash = md5hex(b64ToBytes(b64));
        res.set(hash, { mime, b64, fname });
      } catch { /* skip */ }
    }
    let html = enml.replace(/<\?xml[\s\S]*?\?>/g, '').replace(/<!DOCTYPE[\s\S]*?>/gi, '');
    html = html.replace(/<en-note[^>]*>/i, '').replace(/<\/en-note>/i, '');
    html = html.replace(/<en-todo([^>]*)\/?>(?:<\/en-todo>)?/gi, (_, a) => (/checked="true"/i.test(a) ? '☑ ' : '☐ '));
    html = html.replace(/<en-media([^>]*)\/?>(?:<\/en-media>)?/gi, (_, a) => {
      const hash = (/hash="([0-9a-f]+)"/i.exec(a) || [])[1];
      const r = hash && res.get(hash.toLowerCase());
      if (r && /^image\/(png|jpe?g|gif|webp)$/i.test(r.mime) && r.b64.length < 4_000_000) return `<img src="data:${r.mime};base64,${r.b64}" alt="${escText(r.fname || 'image')}">`;
      return `<p><i>[Attachment${r && r.fname ? ': ' + escText(r.fname) : ''} not imported]</i></p>`;
    });
    html = html.replace(/<en-crypt[\s\S]*?<\/en-crypt>/gi, '<p><i>[Encrypted text not imported]</i></p>');
    notes.push({
      title, html,
      created: enexDate(textOf(kid(n, 'created'))),
      updated: enexDate(textOf(kid(n, 'updated')) || textOf(kid(n, 'created'))),
      tags: kids(n, 'tag').map(textOf).map((t) => t.trim()).filter(Boolean),
    });
  }
  return notes;
}

/* ---------- Markdown ---------- */
function mdInline(s) {
  let t = escText(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<b><i>$1</i></b>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/__([^_]+)__/g, '<b>$1</b>');
  t = t.replace(/(^|[^\w*])\*([^*\n]+)\*/g, '$1<i>$2</i>').replace(/(^|[^\w_])_([^_\n]+)_/g, '$1<i>$2</i>');
  t = t.replace(/~~([^~]+)~~/g, '<s>$1</s>').replace(/==([^=]+)==/g, '<mark>$1</mark>');
  t = t.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2">$1</a>');
  return t;
}

export function markdownToHTML(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let list = null, para = [];
  const flushP = () => { if (para.length) { out.push(`<p>${para.map(mdInline).join('<br>')}</p>`); para = []; } };
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { flushP(); closeList(); continue; }
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(l))) { flushP(); closeList(); const lv = Math.min(3, m[1].length); out.push(`<h${lv}>${mdInline(m[2])}</h${lv}>`); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { flushP(); closeList(); out.push('<hr>'); continue; }
    if ((m = /^\s*>\s?(.*)$/.exec(l))) { flushP(); closeList(); out.push(`<blockquote>${mdInline(m[1])}</blockquote>`); continue; }
    if ((m = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(l))) { flushP(); if (list !== 'ul data-check') { closeList(); out.push('<ul data-check>'); list = 'ul data-check'; } out.push(`<li${m[1].trim() ? ' data-checked' : ''}>${mdInline(m[2])}</li>`); continue; }
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(l))) { flushP(); if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(l))) { flushP(); if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${mdInline(m[1])}</li>`); continue; }
    closeList();
    para.push(l);
  }
  flushP(); closeList();
  return out.join('').replace(/<\/(ul data-check)>/g, '</ul>');
}

export function textToHTML(text) {
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((b) => `<p>${escText(b).replace(/\n/g, '<br>')}</p>`).join('');
}

/** HTML element -> Markdown (used for exporting notes). */
export function htmlToMarkdown(root) {
  const inline = (n) => {
    let s = '';
    for (const c of n.childNodes) {
      if (c.nodeType === 3) { s += c.nodeValue; continue; }
      if (c.nodeType !== 1) continue;
      const t = c.tagName.toLowerCase();
      const inner = inline(c);
      if (t === 'b' || t === 'strong') s += `**${inner}**`;
      else if (t === 'i' || t === 'em') s += `*${inner}*`;
      else if (t === 's' || t === 'del') s += `~~${inner}~~`;
      else if (t === 'mark') s += `==${inner}==`;
      else if (t === 'br') s += '\n';
      else if (t === 'a' && c.getAttribute('href')) s += `[${inner}](${c.getAttribute('href')})`;
      else s += inner;
    }
    return s;
  };
  const out = [];
  for (const c of root.childNodes) {
    if (c.nodeType === 3) { if (c.nodeValue.trim()) out.push(c.nodeValue.trim()); continue; }
    if (c.nodeType !== 1) continue;
    const t = c.tagName.toLowerCase();
    if (/^h[1-6]$/.test(t)) out.push('#'.repeat(+t[1]) + ' ' + inline(c));
    else if (t === 'ul' || t === 'ol') {
      const check = c.hasAttribute('data-check');
      [...c.children].forEach((li, i) => out.push((t === 'ol' ? `${i + 1}. ` : '- ') + (check ? (li.hasAttribute('data-checked') ? '[x] ' : '[ ] ') : '') + inline(li)));
    } else if (t === 'blockquote') out.push('> ' + inline(c));
    else if (t === 'hr') out.push('---');
    else out.push(inline(c));
    out.push('');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
