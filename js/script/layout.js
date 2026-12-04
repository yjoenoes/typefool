// Screenplay layout engine: line wrapping, Final Draft-style pagination
// (MORE / CONT'D, keep-with-next, sentence-boundary splits), scene lengths,
// and title page layout. Pure functions, shared by the editor, preview and PDF export.

import { DEFAULT_SPECS, DEFAULT_PAGE, baseCue } from './elements.js';

export const CPI = 10;           // Courier 12 pt = 10 characters per inch
export const LPI = 6;            // 12 pt leading = 6 lines per inch
export const SMART_APOS = '’';

export function runsText(runs) { let s = ''; for (const r of runs || []) s += r.t; return s; }
export function flagsOf(r) { return (r.b ? 1 : 0) | (r.i ? 2 : 0) | (r.u ? 4 : 0) | (r.s ? 8 : 0); }

/** Per-character style flags for a list of runs. */
export function charFlags(runs, extra = 0) {
  const text = runsText(runs);
  const arr = new Uint8Array(text.length);
  let p = 0;
  for (const r of runs || []) { arr.fill(flagsOf(r) | extra, p, p + r.t.length); p += r.t.length; }
  return arr;
}

export function sliceRuns(text, flags, s, e) {
  const out = [];
  let i = s;
  while (i < e) {
    const f = flags[i] || 0;
    let j = i + 1;
    while (j < e && (flags[j] || 0) === f) j++;
    out.push({ t: text.slice(i, j), b: !!(f & 1), i: !!(f & 2), u: !!(f & 4), s: !!(f & 8) });
    i = j;
  }
  return out;
}

const LETTER = /\p{L}/u;

/** Greedy word wrap. Returns [start, end) offsets of each line. Breaks after spaces,
 *  after hyphens between letters, and after em/en dashes. '\n' forces a new line. */
export function wrapLines(text, width, firstWidth = width) {
  const out = [];
  const n = text.length;
  let lineNo = 0;
  const W = () => Math.max(1, lineNo === 0 ? firstWidth : width);
  let pos = 0;
  while (true) {
    const nl = text.indexOf('\n', pos);
    const segEnd = nl < 0 ? n : nl;
    // tokenize [pos, segEnd)
    const toks = [];
    let i = pos;
    const leadStart = i;
    while (i < segEnd) {
      let a = i;
      if (toks.length === 0) a = leadStart; // keep leading spaces with first token
      while (i < segEnd && text[i] === ' ') i++;
      if (i >= segEnd) break;
      if (toks.length === 0) a = leadStart; else a = i;
      let j = i;
      while (j < segEnd && text[j] !== ' ') j++;
      let joined = false, s = a;
      for (let k = i; k < j - 1; k++) {
        const ch = text[k];
        const breakAfter = (ch === '-' && k > i && LETTER.test(text[k - 1]) && LETTER.test(text[k + 1])) || ch === '—' || ch === '–';
        if (breakAfter) { toks.push([s, k + 1, joined]); joined = true; s = k + 1; }
      }
      toks.push([s, j, joined]);
      i = j;
    }
    if (!toks.length) { out.push([pos, pos]); lineNo++; }
    else {
      let ls = -1, le = -1, len = 0;
      for (const [a, b, joined] of toks) {
        if (ls >= 0) {
          const add = (joined ? 0 : (a - le)) + (b - a);
          if (len + add <= W()) { le = b; len += add; continue; }
          out.push([ls, le]); lineNo++; ls = -1;
        }
        let x = a;
        while (b - x > W()) { out.push([x, x + W()]); x += W(); lineNo++; }
        ls = x; le = b; len = b - x;
      }
      if (ls >= 0) { out.push([ls, le]); lineNo++; }
    }
    if (nl < 0) break;
    pos = nl + 1;
  }
  return out;
}

export function mergeSpecs(custom) {
  const out = {};
  for (const k of Object.keys(DEFAULT_SPECS)) out[k] = { ...DEFAULT_SPECS[k], ...(custom && custom[k] ? custom[k] : {}) };
  if (custom) for (const k of Object.keys(custom)) if (!out[k]) out[k] = { ...DEFAULT_SPECS.general, ...custom[k] };
  return out;
}

export function specFor(specs, p) { return specs[p.ft && specs[p.ft] ? p.ft : p.t] || specs.general; }

function apostrophe(s, smart) { return smart ? s.replace(/'/g, SMART_APOS) : s; }

/** Compute display cues with automatic (CONT'D), Final Draft style. Returns Map paraId -> extra text. */
export function autoContinueds(paras, page) {
  const res = new Map();
  if (!page.autoContd) return res;
  let last = null, interrupted = false;
  for (const p of paras) {
    const t = p.t;
    if (t === 'scene' || t === 'newact') { last = null; interrupted = false; continue; }
    if (t === 'character') {
      const text = runsText(p.r);
      const base = baseCue(text);
      if (base && base === last && interrupted && !/CONT['’]?D/i.test(text)) res.set(p.id, ' ' + apostrophe(page.contdText, page.smartQuotes));
      if (!(p.dual === 'L')) last = base;
      interrupted = false;
      continue;
    }
    if (t === 'paren' || t === 'dialogue' || t === 'lyrics' || t === 'outline') continue;
    if (t === 'transition') { interrupted = true; continue; }
    interrupted = true;
  }
  return res;
}

function displayOf(p, spec, contd) {
  let runs = p.r && p.r.length ? p.r : [{ t: '' }];
  if (spec.caps) runs = runs.map((r) => ({ ...r, t: r.t.toUpperCase() }));
  let text = runsText(runs);
  let extra = (spec.b ? 1 : 0) | (spec.i ? 2 : 0) | (spec.u ? 4 : 0);
  const flags = charFlags(runs, extra);
  if (contd) {
    const f2 = new Uint8Array(text.length + contd.length);
    f2.set(flags);
    if (extra) f2.fill(extra, text.length);
    return { text: text + contd, flags: f2 };
  }
  return { text, flags };
}

function lineObjs(text, flags, spec, startLine = 0) {
  const width = Math.max(1, Math.round((spec.r - spec.l) * CPI));
  const first = Math.max(1, Math.round((spec.r - (spec.l + (spec.f || 0))) * CPI));
  const offs = wrapLines(text, width, startLine === 0 ? first : width);
  return offs.map(([s, e], i) => ({ s, e, len: e - s, first: i === 0 && startLine === 0, runs: sliceRuns(text, flags, s, e) }));
}

function sentenceCuts(text) {
  const out = [];
  const re = /[.!?…]+["'”’)\]]*\s+/g;
  let m;
  while ((m = re.exec(text))) {
    const cut = m.index + m[0].trimEnd().length;
    const next = m.index + m[0].length;
    if (next < text.length) out.push([cut, next]);
  }
  return out;
}

/** Lay out a whole script into pages. */
export function layoutScript(paras, opts = {}) {
  const page = { ...DEFAULT_PAGE, ...(opts.page || {}) };
  const specs = mergeSpecs(opts.specs);
  const lpp = Math.max(10, Math.floor((page.h - page.top - page.bottom) * LPI + 1e-6));
  const contds = autoContinueds(paras, page);
  const contdLabel = apostrophe(page.contdText, page.smartQuotes);

  // ---- 1. build entries with wrapped lines
  const entries = [];
  for (const p of paras) {
    const spec = specFor(specs, p);
    if (spec.hidden || p.t === 'outline') continue;
    const { text, flags } = displayOf(p, spec, contds.get(p.id));
    entries.push({ p, spec, text, flags, lines: lineObjs(text, flags, spec) });
  }

  // ---- 2. group into blocks
  const blocks = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const t = e.p.t;
    if (t === 'character') {
      const sp = { cue: e, items: [] };
      let j = i + 1;
      while (j < entries.length && ['paren', 'dialogue', 'lyrics'].includes(entries[j].p.t) && (entries[j].p.dual || '') === (e.p.dual || '')) { sp.items.push(entries[j]); j++; }
      i = j - 1;
      if (e.p.dual === 'L') { blocks.push({ kind: 'dual', left: sp, right: null, sb: e.spec.sb, np: !!e.p.pb }); continue; }
      if (e.p.dual === 'R' && blocks.length && blocks[blocks.length - 1].kind === 'dual' && !blocks[blocks.length - 1].right) { blocks[blocks.length - 1].right = sp; continue; }
      blocks.push({ kind: 'speech', sp, sb: e.spec.sb, np: !!e.p.pb });
      continue;
    }
    blocks.push({ kind: 'single', e, sb: e.spec.sb, np: !!(e.p.pb || e.spec.np) });
  }

  const speechLines = (sp) => sp.cue.lines.length + sp.items.reduce((a, x) => a + x.lines.length, 0);
  const blockLines = (b) => b.kind === 'single' ? b.e.lines.length : b.kind === 'speech' ? speechLines(b.sp) : Math.max(speechLines(b.left), b.right ? speechLines(b.right) : 0);
  const keepNext = (b) => b.kind === 'single' && (b.e.p.t === 'scene' || b.e.p.t === 'shot' || b.e.p.t === 'newact');

  // ---- 3. place blocks on pages
  const pages = [];
  const breaks = [];
  let cur = null, used = 0;
  const newPage = () => { cur = { no: pages.length + 1, lines: [] }; pages.push(cur); used = 0; };
  newPage();
  const sceneStats = new Map();
  let curScene = null;
  const count = (n) => { if (curScene) curScene.lines += n; };
  let lastBreakPage = 0;
  const markBreak = (pid, line) => { if (cur.lines.length === 0 && lastBreakPage !== cur.no) { breaks.push({ pid, line, page: cur.no }); lastBreakPage = cur.no; } };

  const pushLine = (l, e, spec, kind = 'text', idx = 0) => {
    const xIn = idx === 0 && l.first ? spec.l + (spec.f || 0) : spec.l;
    cur.lines.push({ y: used, x: xIn, r: spec.r, al: spec.al || 'left', runs: l.runs, len: l.len, type: e ? e.p.t : 'more', pid: e ? e.p.id : null, kind });
    used++; count(1);
  };
  const blank = (n) => { used += n; count(n); };

  const placeEntryLines = (e, lines, startIdx = 0) => {
    markBreak(e.p.id, startIdx);
    lines.forEach((l, k) => pushLine(l, e, e.spec, 'text', startIdx + k));
  };

  const cueSpec = specs.character;
  const moreLine = () => {
    const txt = page.moreText;
    cur.lines.push({ y: used, x: cueSpec.l, r: cueSpec.r, al: 'left', runs: [{ t: txt }], len: txt.length, type: 'more', pid: null, kind: 'more' });
    used++; count(1);
  };

  function placeSpeech(sp, sb) {
    const total = speechLines(sp);
    if (used > 0 && used + sb + total <= lpp) { blank(sb); placeSpeechAll(sp); return; }
    if (used === 0) { placeSpeechSplit(sp, true); return; }
    // try to split on this page
    const avail = lpp - used - sb;
    const plan = page.more ? planSpeechSplit(sp, avail - 1) : null;
    if (plan) { blank(sb); doSpeechSplit(sp, plan); return; }
    newPage(); placeSpeechSplit(sp, true);
  }
  function placeSpeechAll(sp) {
    markBreak(sp.cue.p.id, 0);
    sp.cue.lines.forEach((l, k) => pushLine(l, sp.cue, sp.cue.spec, 'cue', k));
    for (const it of sp.items) it.lines.forEach((l, k) => pushLine(l, it, it.spec, 'text', k));
  }
  function placeSpeechSplit(sp, atTop) {
    const total = speechLines(sp);
    if (used + total <= lpp) { placeSpeechAll(sp); return; }
    const plan = planSpeechSplit(sp, lpp - used - 1, true);
    if (plan) { doSpeechSplit(sp, plan); return; }
    placeSpeechAll(sp); // pathological: overflow
  }
  // Find the latest split point. avail = lines available for cue + content (MORE line already reserved).
  function planSpeechSplit(sp, avail, force = false) {
    const cueN = sp.cue.lines.length;
    if (avail < cueN + 2) return null;
    let usedLines = cueN;
    const cands = [];
    for (let k = 0; k < sp.items.length; k++) {
      const it = sp.items[k];
      // split before item k (not before the first item)
      if (k > 0) {
        const prev = sp.items[k - 1];
        if (prev.p.t !== 'paren' && usedLines - cueN >= 2 && usedLines <= avail) cands.push({ k, before: true, firstLines: usedLines });
      }
      if (it.p.t !== 'paren') {
        const minEach = force ? 1 : 2;
        for (const [cut, next] of sentenceCuts(it.text)) {
          const a = lineObjs(it.text.slice(0, cut), it.flags.slice(0, cut), it.spec);
          const b = lineObjs(it.text.slice(next), it.flags.slice(next), it.spec);
          if (a.length < minEach || b.length < minEach) continue;
          const firstLines = usedLines + a.length;
          if (firstLines <= avail && (firstLines - cueN) >= 2) cands.push({ k, cut, next, a, b, firstLines });
        }
      }
      usedLines += it.lines.length;
    }
    if (!cands.length) {
      if (!force) return null;
      // hard split by lines inside the first dialogue that overflows
      let ul = cueN;
      for (let k = 0; k < sp.items.length; k++) {
        const it = sp.items[k];
        if (ul + it.lines.length > avail && it.p.t !== 'paren') {
          const n = Math.max(1, avail - ul);
          return { k, lineCut: n, firstLines: ul + n };
        }
        ul += it.lines.length;
      }
      return null;
    }
    cands.sort((x, y) => y.firstLines - x.firstLines);
    return cands[0];
  }
  function doSpeechSplit(sp, plan) {
    // first part
    markBreak(sp.cue.p.id, 0);
    sp.cue.lines.forEach((l, k) => pushLine(l, sp.cue, sp.cue.spec, 'cue', k));
    for (let k = 0; k < plan.k; k++) sp.items[k].lines.forEach((l, j) => pushLine(l, sp.items[k], sp.items[k].spec, 'text', j));
    const it = sp.items[plan.k];
    let rest = sp.items.slice(plan.k + 1);
    let contItem = null;
    if (plan.before) { rest = sp.items.slice(plan.k); }
    else if (plan.lineCut) {
      it.lines.slice(0, plan.lineCut).forEach((l, j) => pushLine(l, it, it.spec, 'text', j));
      contItem = { ...it, lines: it.lines.slice(plan.lineCut).map((l) => ({ ...l, first: false })), contFrom: plan.lineCut };
    } else {
      plan.a.forEach((l, j) => pushLine(l, it, it.spec, 'text', j));
      contItem = { ...it, lines: plan.b.map((l) => ({ ...l, first: false })), contFrom: plan.a.length };
    }
    moreLine();
    newPage();
    // continuation cue: CHARACTER (CONT'D)
    const cueText = runsText(sp.cue.p.r).toUpperCase();
    const baseText = cueText.replace(/\s*\(CONT['’]?D\)/gi, '').trim();
    const contCueText = baseText + ' ' + contdLabel;
    const cf = new Uint8Array(contCueText.length);
    const contCue = { ...sp.cue, text: contCueText, flags: cf, lines: lineObjs(contCueText, cf, sp.cue.spec) };
    const next = { cue: contCue, items: contItem ? [contItem, ...rest] : rest };
    if (contItem) markBreak(it.p.id, contItem.contFrom);
    else if (rest[0]) markBreak(rest[0].p.id, 0);
    if (!next.items.length) return;
    placeSpeechSplit(next, true);
  }

  function placeSingle(b, nextB) {
    const e = b.e;
    const t = e.p.t;
    if (t === 'scene' || t === 'newact') {
      curScene = t === 'scene' ? { pid: e.p.id, page: 0, lines: 0 } : curScene;
    }
    let sb = used === 0 ? 0 : b.sb;
    const n = e.lines.length;
    if (b.np && used > 0) { newPage(); sb = 0; }
    // keep with next
    if (keepNext(b) && nextB && used > 0) {
      const nsb = nextB.sb;
      const nl = blockLines(nextB);
      const need = sb + n + nsb + Math.min(nl, nextB.kind === 'speech' ? Math.min(nl, nextB.sp.cue.lines.length + 2) : 2);
      if (used + need > lpp) { newPage(); sb = 0; }
    }
    if (used + sb + n <= lpp) {
      blank(sb);
      if (t === 'scene') { curScene.page = cur.no; sceneStats.set(e.p.id, curScene); }
      placeEntryLines(e, e.lines);
      return;
    }
    const avail = lpp - used - sb;
    const splittable = (t === 'action' || t === 'general' || t === 'cast') && page.sentences !== false;
    if (splittable && used > 0 && avail >= 2) {
      const cuts = sentenceCuts(e.text).reverse();
      for (const [cut, next] of cuts) {
        const a = lineObjs(e.text.slice(0, cut), e.flags.slice(0, cut), e.spec);
        if (a.length > avail || a.length < 2) continue;
        const bl = lineObjs(e.text.slice(next), e.flags.slice(next), e.spec, 1);
        if (bl.length < 2) continue;
        blank(sb);
        placeEntryLines(e, a);
        newPage();
        markBreak(e.p.id, a.length);
        bl.forEach((l, k) => pushLine(l, e, e.spec, 'text', a.length + k));
        return;
      }
    }
    if (used > 0) { newPage(); sb = 0; }
    if (t === 'scene') { curScene.page = cur.no; sceneStats.set(e.p.id, curScene); }
    if (n <= lpp - used) { placeEntryLines(e, e.lines); return; }
    // longer than a page: hard split
    let idx = 0;
    while (idx < n) {
      const room = lpp - used;
      const chunk = e.lines.slice(idx, idx + room);
      markBreak(e.p.id, idx);
      chunk.forEach((l, k) => pushLine(l, e, e.spec, 'text', idx + k));
      idx += chunk.length;
      if (idx < n) newPage();
    }
  }

  function placeDual(b) {
    const L = b.left, R = b.right || { cue: null, items: [] };
    const sb = used === 0 ? 0 : b.sb;
    const lines = blockLines(b);
    if (used > 0 && used + sb + lines > lpp) newPage();
    else blank(sb);
    const top = used;
    const colL = { l: 1.5, r: 4.35 }, colR = { l: 4.65, r: 7.5 };
    const put = (sp, col) => {
      if (!sp || !sp.cue) return 0;
      let y = top;
      const emit = (entry, kind) => {
        const t = entry.p.t;
        const ind = t === 'character' ? 0.9 : t === 'paren' ? 0.4 : 0;
        const spec = { l: col.l + ind, r: t === 'paren' ? col.r - 0.4 : col.r, f: t === 'paren' ? -0.1 : 0 };
        const ls = lineObjs(entry.text, entry.flags, spec);
        ls.forEach((l, k) => { cur.lines.push({ y, x: k === 0 ? spec.l + spec.f : spec.l, r: spec.r, al: 'left', runs: l.runs, len: l.len, type: t, pid: entry.p.id, kind }); y++; });
      };
      markBreak(sp.cue.p.id, 0);
      emit(sp.cue, 'cue');
      sp.items.forEach((it) => emit(it, 'text'));
      return y - top;
    };
    const hl = put(L, colL), hr = put(R, colR);
    const h = Math.max(hl, hr);
    used = top + h; count(h);
  }

  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.kind === 'single') placeSingle(b, blocks[i + 1]);
    else if (b.kind === 'speech') {
      if (b.np && used > 0) newPage();
      placeSpeech(b.sp, used === 0 ? 0 : b.sb);
    } else placeDual(b);
  }
  if (pages.length > 1 && pages[pages.length - 1].lines.length === 0) pages.pop();

  // ---- 4. scene numbers and page numbers
  let sceneNo = 0;
  const numbers = new Map();
  for (const p of paras) if (p.t === 'scene') { sceneNo++; numbers.set(p.id, p.n || String(sceneNo)); }
  for (const pg of pages) {
    pg.extras = [];
    if (pg.no > 1 || page.headerFirst) {
      const label = `${pg.no}.`;
      pg.extras.push({ kind: 'pagenum', x: page.pageNumRight - label.length / CPI, yIn: page.header, text: label });
    }
    if (page.sceneNumbers) {
      for (const l of pg.lines) {
        if (l.type === 'scene' && l.kind === 'text' && l.runs && breaksStart(l, pg)) {
          const n = numbers.get(l.pid);
          if (n) {
            pg.extras.push({ kind: 'scenenum', x: page.numLeft, y: l.y, text: n });
            pg.extras.push({ kind: 'scenenum', x: page.numRight, y: l.y, text: n });
          }
        }
      }
    }
  }
  function breaksStart(l, pg) { const firstOfPara = pg.lines.find((x) => x.pid === l.pid); return firstOfPara === l; }

  // scene lengths in eighths
  const lpp8 = lpp / 8;
  for (const st of sceneStats.values()) st.eighths = Math.max(1, Math.round(st.lines / lpp8));

  return { pages, breaks, scenes: sceneStats, numbers, lpp, page, specs };
}

export function eighthsLabel(e) {
  const whole = Math.floor(e / 8), rem = e % 8;
  if (!whole) return `${rem}/8`;
  return rem ? `${whole} ${rem}/8` : `${whole}`;
}

/* ---------------- Title page ---------------- */

/** Line height in points for a title-page paragraph, matching Final Draft's 12 pt grid. */
function tpLineHeight(size) { return size <= 12 ? 12 : Math.ceil((size * 1.16) / 12) * 12; }

/** Lay out title page paragraphs: [{al, l, r, runs:[{t,b,i,u,size,font}], pb}] -> pages of positioned lines (points). */
export function layoutTitlePage(paras, pageOpts = {}) {
  const page = { ...DEFAULT_PAGE, ...pageOpts };
  const pages = [];
  let cur = { lines: [] }; pages.push(cur);
  let y = page.top * 72;
  const bottom = page.h * 72 - page.bottom * 72;
  for (const p of paras || []) {
    if (p.pb && cur.lines.length) { cur = { lines: [] }; pages.push(cur); y = page.top * 72; }
    const runs = (p.r && p.r.length) ? p.r : [{ t: '' }];
    const size = Math.max(12, ...runs.map((r) => r.size || 12));
    const lh = tpLineHeight(size);
    const l = p.l ?? 1.0, r = p.r2 ?? 7.5;
    const charW = (size * 0.6) / 72;
    const width = Math.max(1, Math.floor((r - l) / charW));
    const text = runsText(runs);
    const flags = charFlags(runs);
    const offs = wrapLines(text, width);
    for (const [s, e] of offs) {
      if (y + lh > bottom + 0.5) { cur = { lines: [] }; pages.push(cur); y = page.top * 72; }
      // runs with sizes for this slice
      const sl = [];
      let pos = 0;
      for (const rr of runs) {
        const a = Math.max(s, pos), b = Math.min(e, pos + rr.t.length);
        if (a < b) sl.push({ t: text.slice(a, b), b: !!rr.b, i: !!rr.i, u: !!rr.u, size: rr.size || 12 });
        pos += rr.t.length;
      }
      const wPt = sl.reduce((acc, rr) => acc + rr.t.length * rr.size * 0.6, 0);
      let xPt = l * 72;
      if (p.al === 'center') xPt = ((l + r) / 2) * 72 - wPt / 2;
      else if (p.al === 'right') xPt = r * 72 - wPt;
      cur.lines.push({ yPt: y, lh, size, xPt, runs: sl });
      if (p.pair && s === offs[0][0]) {
        const pr = [{ t: p.pair, size: 12 }];
        cur.lines.push({ yPt: y, lh, size: 12, xPt: 7.5 * 72 - p.pair.length * 7.2, runs: pr });
      }
      y += lh;
    }
  }
  return pages;
}

/** Build title page paragraphs from simple fields (used for new projects). */
export function titleFromFields(f = {}) {
  const P = (t, al = 'center', extra = {}) => ({ al, l: 1.0, r2: 7.5, r: [{ t: t || '', ...extra }] });
  const blank = (n) => Array.from({ length: n }, () => P(''));
  const out = [...blank(15), P((f.title || 'Untitled').toUpperCase(), 'center', { u: false }), ...blank(2), P(f.credit || 'Written by'), ...blank(1)];
  for (const a of String(f.author || '').split('\n')) out.push(P(a));
  if (f.source) { out.push(...blank(2)); for (const a of f.source.split('\n')) out.push(P(a)); }
  // pad to bottom area: approx line 44
  const used = out.length;
  out.push(...blank(Math.max(2, 44 - used)));
  const contact = String(f.contact || '').split('\n').filter(Boolean);
  const draft = [f.draft, f.date].filter(Boolean);
  const rows = Math.max(contact.length, draft.length);
  for (let i = 0; i < rows; i++) {
    const c = contact[i] || '';
    out.push({ al: 'left', l: 1.0, r2: 4.5, r: [{ t: c }], pair: draft[i] || '' });
  }
  return out;
}
