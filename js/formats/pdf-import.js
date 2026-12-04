// Reading PDFs on the device with PDF.js (Mozilla, Apache 2.0): the text of any PDF with a text
// layer, and, for screenplays, the elements rebuilt from where each line sits on the page.
// A scanned PDF has no text to read; it can still be attached to a note.
import { uid } from '../core/util.js';

let lib = null;
async function pdfjs() {
  if (lib) return lib;
  lib = await import('../../assets/vendor/pdfjs/pdf.min.js');
  lib.GlobalWorkerOptions.workerSrc = new URL('../../assets/vendor/pdfjs/pdf.worker.min.js', import.meta.url).href;
  return lib;
}

/** Every line of every page: {x, y, w, size, text} in points, y measured from the top. */
export async function readPDF(buffer, { onProgress } = {}) {
  const L = await pdfjs();
  const task = L.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent({ disableNormalization: false });
    const items = tc.items.filter((it) => typeof it.str === 'string' && it.str.length).map((it) => {
      const [a, b, , d, e, f] = it.transform;
      const size = Math.hypot(a, b) || Math.abs(d) || 12;
      return { x: e, y: vp.height - f, w: it.width, size, str: it.str };
    });
    pages.push({ no: i, w: vp.width, h: vp.height, lines: toLines(items) });
    onProgress && onProgress(i, doc.numPages);
    page.cleanup();
  }
  const meta = await doc.getMetadata().catch(() => ({}));
  try { await task.destroy(); } catch {}
  return { pages, title: meta?.info?.Title || '' };
}
/** Group text items into lines by baseline, left to right, spaced by the gaps between them. */
function toLines(items) {
  items.sort((p, q) => p.y - q.y || p.x - q.x);
  const lines = [];
  for (const it of items) {
    const ln = lines.length ? lines[lines.length - 1] : null;
    if (ln && Math.abs(ln.y - it.y) <= Math.max(1.5, it.size * 0.25)) ln.items.push(it);
    else lines.push({ y: it.y, items: [it] });
  }
  return lines.map((ln) => {
    ln.items.sort((p, q) => p.x - q.x);
    let text = '', end = null;
    const size = ln.items[0].size;
    let lastIt = null;
    for (const it of ln.items) {
      // text printed twice in the same place (a fake bold) counts once
      if (lastIt && it.str === lastIt.str && Math.abs(it.x - lastIt.x) < it.size * 0.5) continue;
      lastIt = it;
      if (end !== null) { const gap = it.x - end; if (gap > size * 0.18 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += gap > size * 1.6 ? '   ' : ' '; }
      text += it.str;
      end = it.x + it.w;
    }
    return { x: ln.items[0].x, y: ln.y, w: end - ln.items[0].x, size, text: text.replace(/\s+$/, '') };
  }).filter((l) => l.text.trim());
}

/* ---------------- plain text ---------------- */
/** Paragraphs of a PDF as plain text: lines join until a gap or an indent change. */
export function pdfText(doc) {
  const out = [];
  for (const pg of doc.pages) {
    let para = null, lastY = 0, lastX = 0;
    for (const l of pg.lines) {
      if (/^\s*\d+\.?\s*$/.test(l.text) && (l.y < 60 || l.y > pg.h - 50)) continue; // page numbers
      const gap = l.y - lastY;
      if (para && gap < l.size * 1.7 && Math.abs(l.x - lastX) < l.size * 2) para.push(l.text.trim());
      else { if (para) out.push(para.join(' ')); para = [l.text.trim()]; }
      lastY = l.y; lastX = l.x;
    }
    if (para) out.push(para.join(' '));
  }
  return out.join('\n\n').replace(/[ \t]+/g, ' ').trim();
}

/* ---------------- screenplays ---------------- */
const HEADING = /^(?:\d+[A-Z]?\s+)?(INT\.?\/EXT|EXT\.?\/INT|I\/E|INT|EXT|EST)[.\s]/i;
const TRANSITION = /^[A-Z0-9 .'’\-]*(TO:|OUT\.|IN:|FADE OUT\.?|FADE TO BLACK\.?)$/;
const CUE = /^[\p{Lu}0-9 .'’\-&]+(\s*\([^)]*\))*\s*(\^)?$/u;
const IS_CAPS = (s) => s === s.toUpperCase() && /\p{L}/u.test(s);

/**
 * Rebuild screenplay elements from line positions. The action margin is the most common left edge;
 * everything else is measured from it (dialogue ≈ +1", parenthetical ≈ +1.5", character ≈ +2").
 * @returns {paras:[{id,t,r:[{t}]}], confidence: 0..1, title}
 */
export function pdfToScreenplay(doc) {
  // a first page with no scene headings is the title page: keep it, laid out as it was
  let titlePage = null;
  const first = doc.pages[0];
  if (doc.pages.length > 1 && first && !first.lines.some((l) => HEADING.test(l.text.trim()))) {
    const paras = [];
    let y = 72;
    for (const l of first.lines) {
      const blanks = Math.max(0, Math.round((l.y - y) / 12) - 1);
      for (let k = 0; k < Math.min(blanks, 40); k++) paras.push({ al: 'left', l: 1, r2: 7.5, r: [{ t: '' }] });
      const mid = l.x + l.w / 2;
      const al = Math.abs(mid - first.w / 2) < 36 ? 'center' : l.x > first.w / 2 ? 'right' : 'left';
      paras.push({ al, l: 1, r2: al === 'left' ? 4.5 : 7.5, r: [{ t: l.text.trim() }] });
      y = l.y;
    }
    titlePage = { mode: 'custom', paras };
  }
  // the page body: skip running headers, page numbers and margin scene numbers
  const xs = new Map();
  const all = [];
  for (const pg of (titlePage ? doc.pages.slice(1) : doc.pages)) {
    for (const l of pg.lines) {
      const top = l.y < 54, bottom = l.y > pg.h - 40;
      if ((top || bottom) && (/^\d+\.?$/.test(l.text.trim()) || /\b(CONTINUED|cont[’']d|Draft|Revision|Rev\.)\b/i.test(l.text))) continue;
      all.push({ ...l, page: pg.no, pw: pg.w });
      const k = Math.round(l.x / 3) * 3;
      xs.set(k, (xs.get(k) || 0) + 1);
    }
  }
  if (!all.length) return { paras: [], confidence: 0 };
  const margin = [...xs.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const kinds = all.map((l) => {
    let text = l.text.replace(/^\s*\d+[A-Z]?\s{2,}/, '').replace(/\s{2,}\d+[A-Z]?\s*$/, ''); // scene numbers in the margins
    const off = (l.x - margin) / 72;
    const right = l.x + l.w > l.pw - 1.65 * 72 && off > 2.5;
    let t;
    if (/^\(MORE\)$/i.test(text.trim())) t = 'more';
    else if (off < 0.45 && HEADING.test(text.trim())) t = 'scene';
    else if (right && IS_CAPS(text.trim()) && (TRANSITION.test(text.trim()) || /:$/.test(text.trim()))) t = 'transition';
    else if (off >= 1.7 && off < 3.2 && IS_CAPS(text.trim()) && CUE.test(text.trim()) && text.trim().length < 50) t = 'character';
    else if (off >= 1.2 && off < 2.0 && /^\(/.test(text.trim())) t = 'paren';
    else if (off >= 0.7 && off < 1.7) t = 'dialogue';
    else if (off < 0.45) t = IS_CAPS(text.trim()) && text.trim().length < 60 && /^(CUT TO|FADE|DISSOLVE|SMASH|MATCH)/.test(text.trim()) ? 'transition' : 'action';
    else if (off >= 1.2 && off < 2.0) t = 'paren';
    else t = 'action';
    return { ...l, text, t };
  });
  // join wrapped lines into paragraphs: same element, next line, no blank line between
  const firstOf = new Map();
  for (const l of kinds) if (!firstOf.has(l.page) && l.t !== 'more') firstOf.set(l.page, l);
  const paras = [];
  let cur = null, prev = null, lastCue = '';
  for (const l of kinds) {
    if (l.t === 'more') { prev = l; continue; }
    // a speech that runs over a page repeats the cue with (CONT'D): fold it back in
    if (l.t === 'character' && prev && prev.t === 'more') {
      const base = l.text.replace(/\s*\((CONT['’]?D|CONTINUED)\)\s*$/i, '').trim();
      if (base === lastCue) { prev = { ...l, t: 'cont' }; continue; }
    }
    const sameLine = prev && cur && l.page === prev.page && l.y - prev.y < l.size * 1.6 && l.y > prev.y;
    // a parenthetical that wraps keeps going until it closes, whatever its second line looks like
    const parenOpen = cur && cur.t === 'paren' && sameLine && !/\)\s*$/.test(cur.text) && l.t !== 'character';
    const joins = cur && sameLine && l.t === cur.t && ['action', 'dialogue', 'paren'].includes(l.t);
    const contJoin = cur && prev && prev.t === 'cont' && l.t === 'dialogue' && cur.t === 'dialogue';
    // action carries over a page break when the last line stopped mid-sentence
    const pageJoin = cur && prev && l.page === prev.page + 1 && l.t === 'action' && cur.t === 'action' && l === firstOf.get(l.page) && !/[.!?:”"’)…]\s*$/.test(cur.text);
    if (joins || contJoin || parenOpen || pageJoin) {
      cur.text += (/-$/.test(cur.text) ? '' : ' ') + l.text.trim();
    } else {
      // (CONT'D) on a cue is added when the page is laid out, so it isn't part of the name
      cur = { t: l.t, text: l.t === 'character' ? l.text.trim().replace(/\s*\((CONT['’]?D|CONTINUED)\)\s*$/i, '') : l.text.trim() };
      paras.push(cur);
      if (l.t === 'character') lastCue = l.text.replace(/\s*\((CONT['’]?D|CONTINUED)\)\s*$/i, '').trim();
    }
    prev = l;
  }
  // a paren on its own after dialogue starts a new paren paragraph; dialogue after a cue continues the speech
  const out = paras.map((x) => ({ id: uid('p'), t: x.t, r: [{ t: x.text }] }));
  const n = (t) => out.filter((x) => x.t === t).length;
  const confidence = Math.min(1, (n('scene') ? 0.4 : 0) + (n('character') > 2 ? 0.3 : 0) + (n('dialogue') > 2 ? 0.3 : 0));
  return { paras: out, titlePage, confidence, counts: { scene: n('scene'), character: n('character'), dialogue: n('dialogue'), action: n('action'), paren: n('paren'), transition: n('transition') } };
}
/** Does this PDF look like a screenplay? */
export function looksLikeScript(doc) {
  const lines = doc.pages.flatMap((p) => p.lines).slice(0, 4000);
  const heads = lines.filter((l) => HEADING.test(l.text.trim())).length;
  const mono = lines.filter((l) => Math.abs(l.size - 12) < 0.6).length / Math.max(1, lines.length);
  return heads >= 2 && mono > 0.5;
}
