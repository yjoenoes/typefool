// Screenplay editor: Final Draft-style elements on a contenteditable page.
// The model (project.script) is the source of truth; typing inside one paragraph is
// handled natively (best for autocorrect, dictation and IME) and read back, while
// structural edits (Enter, merges, multi-paragraph selections, paste) go through the model.

import { h, esc, uid, debounce, writeDebounce, isTouch, isIOS, modKey, clen } from '../core/util.js';
import { paraText, blankPara } from '../core/model.js';
import { TYPES, ENTER_NEXT, TAB_EMPTY, SHIFT_TAB_EMPTY, SCENE_INTROS, TIMES, EXTENSIONS, TRANSITIONS, looksLikeScene, looksLikeTransition, baseCue, parseHeading, PICKER } from './elements.js';
import { runsText } from './layout.js';

const ZW = /​/g;
const CAPS_TYPES = new Set(['scene', 'character', 'transition', 'shot', 'newact', 'endact', 'cast']);
const NO_SPELL = new Set(['scene', 'character', 'transition', 'shot']);
const PH = { scene: 'INT. LOCATION - DAY', action: 'Action', character: 'CHARACTER', paren: '(beat)', dialogue: 'Dialogue', transition: 'CUT TO:', shot: 'SHOT', general: 'General', lyrics: 'Lyrics', newact: 'ACT ONE', endact: 'END OF ACT ONE' };

export const cloneP = (p) => JSON.parse(JSON.stringify(p));
const flagOf = (r) => (r.b ? 1 : 0) | (r.i ? 2 : 0) | (r.u ? 4 : 0) | (r.s ? 8 : 0);
export function normRuns(runs) {
  const out = [];
  for (const r of runs) {
    if (!r.t) continue;
    const prev = out[out.length - 1];
    if (prev && flagOf(prev) === flagOf(r) && (prev.fx || '') === (r.fx || '')) prev.t += r.t;
    else out.push({ t: r.t, ...(r.b && { b: true }), ...(r.i && { i: true }), ...(r.u && { u: true }), ...(r.s && { s: true }), ...(r.fx && { fx: r.fx }) });
  }
  return out.length ? out : [{ t: '' }];
}
/** Split runs at offset -> [left, right] */
export function splitRuns(runs, off) {
  const L = [], R = [];
  let pos = 0;
  for (const r of runs) {
    const end = pos + r.t.length;
    if (end <= off) L.push({ ...r });
    else if (pos >= off) R.push({ ...r });
    else { L.push({ ...r, t: r.t.slice(0, off - pos) }); R.push({ ...r, t: r.t.slice(off - pos) }); }
    pos = end;
  }
  return [normRuns(L), normRuns(R)];
}
export function sliceRunsRange(runs, s, e) { const [, rest] = splitRuns(runs, s); const [mid] = splitRuns(rest, e - s); return mid; }
export function replaceRange(runs, s, e, text) {
  const [a, rest] = splitRuns(runs, s);
  const [, c] = splitRuns(rest, e - s);
  const style = (sliceRunsRange(runs, s, Math.max(s + 1, e))[0]) || a[a.length - 1] || {};
  const ins = text ? [{ ...style, t: text }] : [];
  return normRuns([...a, ...ins, ...c]);
}
function fxAttr(r) { return r.fx ? ` data-fx="${esc(typeof r.fx === 'string' ? r.fx : JSON.stringify(r.fx))}"` : ''; }

export function runsHTML(runs) {
  let html = '';
  for (const r of runs) {
    if (!r.t) continue;
    let s = esc(r.t).replace(/\n/g, '<br>');
    if (r.s) s = `<s>${s}</s>`; if (r.u) s = `<u>${s}</u>`; if (r.i) s = `<i>${s}</i>`; if (r.b) s = `<b>${s}</b>`;
    if (r.fx) s = `<span${fxAttr(r)}>${s}</span>`;
    html += s;
  }
  const text = runsText(runs);
  if (!text) return '<br>';
  if (text.endsWith('\n')) html += '<br>';
  return html;
}

function lastLeaf(el) { let n = el; while (n && n.lastChild) n = n.lastChild; return n; }

/** Read runs from a paragraph element. */
export function readEl(el) {
  const runs = [];
  const tail = lastLeaf(el);
  const walk = (node, st) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { const t = c.nodeValue.replace(ZW, ''); if (t) runs.push({ ...st, t }); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName;
      if (tag === 'BR') { if (c === tail) continue; runs.push({ ...st, t: '\n' }); continue; }
      if (c.classList && c.classList.contains('gx')) continue;
      const s2 = { ...st };
      if (tag === 'B' || tag === 'STRONG') s2.b = true;
      else if (tag === 'I' || tag === 'EM') s2.i = true;
      else if (tag === 'U') s2.u = true;
      else if (tag === 'S' || tag === 'STRIKE' || tag === 'DEL') s2.s = true;
      if (c.dataset && c.dataset.fx) { try { s2.fx = JSON.parse(c.dataset.fx); } catch { s2.fx = c.dataset.fx; } }
      const st2 = c.style;
      if (st2) {
        if (st2.fontWeight === 'bold' || +st2.fontWeight >= 600) s2.b = true;
        if (st2.fontStyle === 'italic') s2.i = true;
        if (/underline/.test(st2.textDecoration || st2.textDecorationLine || '')) s2.u = true;
        if (/line-through/.test(st2.textDecoration || st2.textDecorationLine || '')) s2.s = true;
      }
      if (c.tagName === 'DIV' || c.tagName === 'P') { if (runs.length && !runs[runs.length - 1].t.endsWith('\n')) runs.push({ ...st, t: '\n' }); }
      walk(c, s2);
    }
  };
  walk(el, {});
  return normRuns(runs.map((r) => ({ ...r, fx: r.fx && typeof r.fx === 'object' ? r.fx : r.fx })));
}

/** Character offset of (node, off) inside paragraph el. */
function offsetIn(el, node, off) {
  if (!el.contains(node) && node !== el) return 0;
  const r = document.createRange();
  r.setStart(el, 0);
  try { r.setEnd(node, off); } catch { return 0; }
  const frag = r.cloneContents();
  let n = 0;
  const walk = (x) => { for (const c of x.childNodes) { if (c.nodeType === 3) n += c.nodeValue.replace(ZW, '').length; else if (c.nodeType === 1) { if (c.tagName === 'BR') n += 1; else if (!(c.classList && c.classList.contains('gx'))) walk(c); } } };
  walk(frag);
  const total = paraLen(el);
  return Math.min(n, total);
}
function paraLen(el) { return runsText(readEl(el)).length; }

/** Find (node, offset) for a character offset in paragraph el. */
function pointAt(el, off) {
  let remaining = off;
  const tail = lastLeaf(el);
  let found = null;
  const walk = (x) => {
    for (const c of x.childNodes) {
      if (found) return;
      if (c.nodeType === 3) {
        const len = c.nodeValue.length;
        if (remaining <= len) { found = [c, remaining]; return; }
        remaining -= len;
      } else if (c.nodeType === 1) {
        if (c.tagName === 'BR') {
          if (c === tail) { found = [c.parentNode, Array.prototype.indexOf.call(c.parentNode.childNodes, c)]; return; }
          if (remaining === 0) { found = [c.parentNode, Array.prototype.indexOf.call(c.parentNode.childNodes, c)]; return; }
          remaining -= 1;
          if (remaining === 0) { found = [c.parentNode, Array.prototype.indexOf.call(c.parentNode.childNodes, c) + 1]; return; }
        } else walk(c);
      }
    }
  };
  walk(el);
  return found || [el, el.childNodes.length];
}

export class ScriptEditor {
  constructor(app, opts = {}) {
    this.app = app;
    this.p = app.project;
    this.opts = opts;
    this.undoStack = [];
    this.redoStack = [];
    this.typing = null;
    this.curId = null;
    this.ac = null;
    this.sheet = h('div.sheet');
    this.ed = h('div.ed', { contenteditable: 'true', spellcheck: String(app.settings.spellcheck), autocapitalize: 'sentences', autocorrect: 'on', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Screenplay' });
    this.gutter = h('div.gutter');
    this.sheet.append(this.ed, this.gutter);
    this.styleEl = h('style');
    this.sheet.append(this.styleEl);
    this.changed = writeDebounce(() => { this.app.touch('script'); this.opts.onChange && this.opts.onChange(); }, 250);
    this.bind();
    this.applySpecs();
    this.render();
  }

  get paras() { return this.p.script; }
  idx(id) { return this.paras.findIndex((p) => p.id === id); }
  para(id) { return this.paras.find((p) => p.id === id); }
  elOf(id) { return this.ed.querySelector(`.el[data-id="${CSS.escape(id)}"]`); }

  /* ---------- specs to CSS ---------- */
  applySpecs() {
    const specs = this.app.specs();
    let css = '';
    for (const [t, s] of Object.entries(specs)) {
      const ml = ((s.l - 1.5) * 10).toFixed(2), w = ((s.r - s.l) * 10).toFixed(2), ti = ((s.f || 0) * 10).toFixed(2);
      css += `.sheet .el.t-${t}{margin-left:${ml}ch;width:calc(${w}ch + .4px);margin-top:${s.sb || 0}em;${ti !== '0.00' ? `text-indent:${ti}ch;` : ''}${s.al === 'right' ? 'text-align:right;' : s.al === 'center' ? 'text-align:center;' : ''}${s.caps ? 'text-transform:uppercase;' : ''}${s.b ? 'font-weight:700;' : ''}${s.i ? 'font-style:italic;' : ''}${s.u ? 'text-decoration:underline;' : ''}}\n`;
    }
    this.styleEl.textContent = css;
  }

  /* ---------- rendering ---------- */
  elHTML(p) {
    const ph = PH[p.t] || '';
    const empty = !paraText(p);
    const attrs = [`class="el t-${p.t}${p.al === 'center' ? ' al-center' : ''}${empty ? ' empty' : ''}"`, `data-id="${p.id}"`, `data-t="${p.t}"`, `data-ph="${esc(ph)}"`];
    if (NO_SPELL.has(p.t) || p.lang) attrs.push('spellcheck="false"');
    if (p.lang) attrs.push(`lang="${esc(p.lang)}"`);
    return `<div ${attrs.join(' ')}>${runsHTML(p.r || [{ t: '' }])}</div>`;
  }
  render() {
    const html = [];
    const ps = this.paras;
    if (!ps.length) ps.push(blankPara('scene'));
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      if (p.dual === 'L') {
        const L = [], R = [];
        let j = i;
        while (j < ps.length && ps[j].dual === 'L') L.push(ps[j++]);
        while (j < ps.length && ps[j].dual === 'R') R.push(ps[j++]);
        html.push(`<div class="dual" data-dual="1"><div class="col">${L.map((x) => this.elHTML(x)).join('')}</div><div class="col">${R.map((x) => this.elHTML(x)).join('')}</div></div>`);
        i = j - 1;
        continue;
      }
      html.push(this.elHTML(p));
    }
    this.ed.innerHTML = html.join('');
    this.refreshGutterSoon();
  }
  rerenderPara(p) {
    const el = this.elOf(p.id);
    if (!el) return this.render();
    const tmp = document.createElement('div');
    tmp.innerHTML = this.elHTML(p);
    el.replaceWith(tmp.firstChild);
  }

  /* ---------- selection ---------- */
  getSel() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    const r = s.getRangeAt(0);
    if (!this.ed.contains(r.startContainer)) return null;
    const elA = this.closestEl(r.startContainer), elB = this.closestEl(r.endContainer);
    if (!elA || !elB) return null;
    const a = { id: elA.dataset.id, off: offsetIn(elA, r.startContainer, r.startOffset) };
    const b = { id: elB.dataset.id, off: offsetIn(elB, r.endContainer, r.endOffset) };
    let ia = this.idx(a.id), ib = this.idx(b.id);
    let start = a, end = b;
    if (ia > ib || (ia === ib && a.off > b.off)) { start = b; end = a; [ia, ib] = [ib, ia]; }
    return { start, end, ia, ib, collapsed: r.collapsed, multi: ia !== ib, pid: start.id, off: start.off };
  }
  closestEl(n) { while (n && n !== this.ed) { if (n.nodeType === 1 && n.classList.contains('el')) return n; n = n.parentNode; } return null; }
  setCaret(id, off = 0, id2 = null, off2 = null) {
    const el = this.elOf(id);
    if (!el) return;
    const [n, o] = pointAt(el, Math.max(0, off));
    const r = document.createRange();
    r.setStart(n, o);
    if (id2) { const el2 = this.elOf(id2); if (el2) { const [n2, o2] = pointAt(el2, off2 ?? 0); r.setEnd(n2, o2); } }
    else r.collapse(true);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    this.onCaretMove(true);
  }
  focusEnd(id) { const p = this.para(id); this.setCaret(id, paraText(p).length); }

  /* ---------- undo ---------- */
  pushUndo(entry) { this.undoStack.push(entry); if (this.undoStack.length > 400) this.undoStack.shift(); this.redoStack.length = 0; }
  /** Replace count paragraphs at index with newParas, recording undo. */
  splice(index, count, newParas, selAfter, kind = 'edit') {
    const removed = this.paras.slice(index, index + count).map(cloneP);
    const selBefore = this.getSelLite();
    this.paras.splice(index, count, ...newParas);
    this.pushUndo({ index, removed, inserted: newParas.map(cloneP), selBefore, selAfter, kind, t: Date.now() });
    this.typing = null;
    this.patchDOM(removed, newParas);
    if (selAfter) this.setCaret(selAfter.id, selAfter.off);
    this.changed();
    this.refreshGutterSoon();
  }
  getSelLite() { const s = this.getSel(); return s ? { id: s.start.id, off: s.start.off } : null; }
  patchDOM(removed, inserted) {
    const anyDual = removed.some((p) => p.dual) || inserted.some((p) => p.dual);
    if (anyDual) { this.render(); return; }
    const tmp = document.createElement('div');
    tmp.innerHTML = inserted.map((p) => this.elHTML(p)).join('');
    const nodes = [...tmp.childNodes];
    if (removed.length) {
      const oldEls = removed.map((r) => this.elOf(r.id)).filter(Boolean);
      if (oldEls.length !== removed.length || oldEls.some((e) => e.closest('.dual'))) { this.render(); return; }
      oldEls[0].before(...nodes);
      oldEls.forEach((e) => e.remove());
      return;
    }
    if (!inserted.length) return;
    const i = this.idx(inserted[0].id);
    const prev = this.paras[i - 1], next = this.paras[i + inserted.length];
    const prevEl = prev && this.elOf(prev.id), nextEl = next && this.elOf(next.id);
    if (prevEl && !prevEl.closest('.dual')) { prevEl.after(...nodes); return; }
    if (nextEl && !nextEl.closest('.dual')) { nextEl.before(...nodes); return; }
    if (!prev && !next) { this.ed.append(...nodes); return; }
    this.render();
  }
  undo() {
    this.commitTyping();
    const e = this.undoStack.pop();
    if (!e) return;
    const cur = this.paras.slice(e.index, e.index + e.inserted.length).map(cloneP);
    this.paras.splice(e.index, e.inserted.length, ...e.removed.map(cloneP));
    this.redoStack.push({ ...e, inserted: cur });
    this.render();
    if (e.selBefore && this.para(e.selBefore.id)) this.setCaret(e.selBefore.id, e.selBefore.off);
    this.changed();
  }
  redo() {
    const e = this.redoStack.pop();
    if (!e) return;
    this.paras.splice(e.index, e.removed.length, ...e.inserted.map(cloneP));
    this.undoStack.push(e);
    this.render();
    const s = e.selAfter || (e.inserted[0] && { id: e.inserted[e.inserted.length - 1].id, off: paraText(e.inserted[e.inserted.length - 1]).length });
    if (s && this.para(s.id)) this.setCaret(s.id, s.off);
    this.changed();
  }
  beginTyping(id) {
    const t = this.typing;
    if (t && t.id === id && Date.now() - t.last < 1500) { t.last = Date.now(); return; }
    this.commitTyping();
    const i = this.idx(id);
    if (i < 0) return;
    this.typing = { id, index: i, before: cloneP(this.paras[i]), selBefore: this.getSelLite(), last: Date.now() };
  }
  commitTyping() {
    const t = this.typing;
    if (!t) return;
    this.typing = null;
    const p = this.para(t.id);
    if (!p || JSON.stringify(p.r) === JSON.stringify(t.before.r)) return;
    this.pushUndo({ index: this.idx(t.id), removed: [t.before], inserted: [cloneP(p)], selBefore: t.selBefore, selAfter: this.getSelLite(), kind: 'type', t: Date.now() });
  }

  /* ---------- sync from DOM ---------- */
  syncPara(el) {
    if (!el) return null;
    const p = this.para(el.dataset.id);
    if (!p) return null;
    const runs = readEl(el);
    p.r = runs;
    const empty = !runsText(runs);
    el.classList.toggle('empty', empty);
    // keep a <br> so empty paragraphs keep their height
    if (empty && !el.querySelector('br')) el.innerHTML = '<br>';
    return p;
  }
  normalizeDOM() {
    // stray text or elements outside paragraphs (rare browser behaviour)
    let changed = false;
    for (const n of [...this.ed.childNodes]) {
      if (n.nodeType === 1 && (n.classList.contains('el') || n.classList.contains('dual'))) continue;
      if (n.nodeType === 3 && !n.nodeValue.trim()) { n.remove(); continue; }
      changed = true;
      const text = n.textContent;
      n.remove();
      if (text) { const last = this.paras[this.paras.length - 1]; last.r = normRuns([...last.r, { t: text }]); }
    }
    if (changed) this.render();
    return changed;
  }

  /* ---------- events ---------- */
  bind() {
    const ed = this.ed;
    ed.addEventListener('beforeinput', (e) => this.onBeforeInput(e));
    ed.addEventListener('input', (e) => this.onInput(e));
    ed.addEventListener('keydown', (e) => this.onKeyDown(e));
    ed.addEventListener('paste', (e) => this.onPaste(e));
    ed.addEventListener('copy', (e) => this.onCopy(e, false));
    ed.addEventListener('cut', (e) => this.onCopy(e, true));
    ed.addEventListener('drop', (e) => { e.preventDefault(); });
    ed.addEventListener('focus', () => this.opts.onFocus && this.opts.onFocus());
    ed.addEventListener('compositionend', () => { const s = this.getSel(); if (s) { this.syncPara(this.elOf(s.pid)); this.changed(); } });
    this._selHandler = () => this.onCaretMove();
    document.addEventListener('selectionchange', this._selHandler);
    this._resize = debounce(() => this.refreshGutter(), 120);
    window.addEventListener('resize', this._resize);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => this.refreshGutter());
  }
  destroy() {
    this.commitTyping();
    document.removeEventListener('selectionchange', this._selHandler);
    window.removeEventListener('resize', this._resize);
    this.closeAC();
    this.changed.flush && this.changed.flush();
  }

  onBeforeInput(e) {
    const t = e.inputType;
    if (t === 'historyUndo') { e.preventDefault(); this.undo(); return; }
    if (t === 'historyRedo') { e.preventDefault(); this.redo(); return; }
    if (t === 'insertParagraph') { e.preventDefault(); this.onEnter(); return; }
    if (t === 'insertLineBreak') { e.preventDefault(); this.insertText('\n'); return; }
    if (t === 'formatBold') { e.preventDefault(); this.toggleMark('b'); return; }
    if (t === 'formatItalic') { e.preventDefault(); this.toggleMark('i'); return; }
    if (t === 'formatUnderline') { e.preventDefault(); this.toggleMark('u'); return; }
    if (t.startsWith('format')) { e.preventDefault(); return; }
    const s = this.getSel();
    if (!s) return;
    if (s.multi) {
      if (t.startsWith('delete') || t === 'insertText' || t === 'insertReplacementText' || t === 'insertCompositionText') {
        e.preventDefault();
        const data = t === 'insertReplacementText' ? (e.dataTransfer && e.dataTransfer.getData('text/plain')) : e.data;
        this.deleteSelection(s, data || '');
      }
      return;
    }
    const p = this.para(s.pid);
    const len = paraText(p).length;
    if (s.collapsed && s.off === 0 && (t === 'deleteContentBackward' || t === 'deleteWordBackward' || t === 'deleteSoftLineBackward' || t === 'deleteHardLineBackward')) { e.preventDefault(); this.mergeBackward(s); return; }
    if (s.collapsed && s.off >= len && (t === 'deleteContentForward' || t === 'deleteWordForward')) { e.preventDefault(); this.mergeForward(s); return; }
    if (!s.collapsed && s.start.off === 0 && s.end.off >= len && t.startsWith('delete')) { e.preventDefault(); this.replaceInPara(p, 0, len, '', 0); return; }
    // native edit inside one paragraph
    this.beginTyping(s.pid);
    if (t === 'insertText' && e.data && this.app.settings.smartQuotes && /["']/.test(e.data)) {
      e.preventDefault();
      const before = paraText(p).slice(0, s.start.off);
      const q = e.data === '"' ? (/(^|[\s(\[{—–-])$/.test(before) ? '“' : '”') : (/(^|[\s(\[{—–-])$/.test(before) ? '‘' : '’');
      document.execCommand('insertText', false, q);
    }
  }
  onInput(e) {
    if (this.normalizeDOM()) return;
    const s = this.getSel();
    const el = s ? this.elOf(s.pid) : null;
    if (!el) return;
    const p = this.syncPara(el);
    if (!p) return;
    if (this.typing && this.typing.id === p.id) this.typing.last = Date.now();
    // auto-detect element type while typing
    const text = paraText(p);
    if ((p.t === 'action' || p.t === 'general') && /^(INT|EXT|EST|INT\.?\/EXT|I\/E)[.\s]/i.test(text) && text.length < 12 && e.data && /[ .]/.test(e.data)) { this.commitTyping(); this.setType('scene', { keepCaret: true }); }
    else if ((p.t === 'dialogue') && text === '(' ) { this.commitTyping(); this.setType('paren', { keepCaret: true }); }
    this.changed();
    this.updateAC();
    if (this.app.settings.typewriter) this.typewriterScroll();
  }

  onKeyDown(e) {
    const mod = modKey(e);
    if (this.ac && this.acKey(e)) return;
    if (e.key === 'Enter' && !e.isComposing && !mod) {
      e.preventDefault();
      if (e.shiftKey) this.insertText('\n'); else this.onEnter();
      return;
    }
    if (e.key === 'Tab' && !mod && !e.altKey) { e.preventDefault(); this.onTab(e.shiftKey); return; }
    if (mod && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) this.redo(); else this.undo(); return; }
    if (mod && !e.altKey && e.key.toLowerCase() === 'y' && !(navigator.platform || '').includes('Mac')) { e.preventDefault(); this.redo(); return; }
    if (mod && !e.shiftKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) { e.preventDefault(); this.toggleMark(e.key.toLowerCase()); return; }
    // element shortcuts: Cmd/Ctrl + 1..9, Ctrl+Alt + 1..9
    const digit = /^Digit([0-9])$/.exec(e.code || '');
    if (digit && ((mod && !e.altKey && !e.shiftKey) || (e.ctrlKey && e.altKey))) {
      const t = Object.keys(TYPES).find((k) => TYPES[k].key === digit[1]);
      if (t) { e.preventDefault(); this.setType(t); return; }
    }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'd') { e.preventDefault(); this.toggleDual(); return; }
    if (mod && e.shiftKey && e.key.toLowerCase() === 'n') { e.preventDefault(); this.opts.onAddNote && this.opts.onAddNote(); return; }
    if (mod && e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); this.jumpScene(e.key === 'ArrowDown' ? 1 : -1); return; }
    if (e.key === 'Escape' && this.ac) { this.closeAC(); }
  }

  /* ---------- structure editing ---------- */
  onEnter() {
    if (this.ac && this.ac.items.length && this.ac.hi >= 0) { this.acceptAC(); return; }
    this.commitTyping();
    let s = this.getSel();
    if (!s) return;
    if (!s.collapsed) { this.deleteSelection(s, ''); s = this.getSel(); if (!s) return; }
    const i = this.idx(s.pid);
    const p = this.paras[i];
    let text = paraText(p);
    const off = s.off;
    const np = (t) => ({ id: uid('p'), t, r: [{ t: '' }], ...(p.dual ? { dual: p.dual } : {}) });
    if (!text.trim()) {
      const conv = { dialogue: 'action', paren: 'action', character: 'action', lyrics: 'action', action: 'scene', scene: 'action', transition: 'scene', shot: 'action', general: 'action' }[p.t];
      if (conv && !(p.dual)) { this.setType(conv); return; }
      if (p.dual) { const q = { ...cloneP(p), t: 'action', dual: undefined }; delete q.dual; this.splice(i, 1, [q], { id: q.id, off: 0 }); return; }
    }
    let t = p.t;
    const atEnd = off >= text.length;
    if (atEnd && (t === 'action' || t === 'general')) {
      if (looksLikeScene(text)) t = 'scene';
      else if (looksLikeTransition(text)) t = 'transition';
      else if (/^[A-Z0-9 .'’\-]+(\s*\([^)]*\))?$/.test(text.trim()) && text.trim().length < 40 && this.knownCue(baseCue(text))) t = 'character';
      else if (/^>.*<$/.test(text.trim())) { p.al = 'center'; p.r = [{ t: text.trim().slice(1, -1).trim() }]; }
    }
    if (t !== p.t) { const q = { ...cloneP(p), t }; this.splice(i, 1, [q], null); }
    const cur = this.paras[i];
    if (atEnd) {
      const n = np(ENTER_NEXT[cur.t] || 'action');
      if (cur.t === 'character' && cur.dual) n.t = 'dialogue';
      this.splice(i + 1, 0, [n], { id: n.id, off: 0 });
      this.afterNewPara(n);
      return;
    }
    if (off === 0) {
      const n = np(cur.t === 'scene' ? 'action' : cur.t);
      this.splice(i, 0, [n], { id: cur.id, off: 0 });
      return;
    }
    const [L, R] = splitRuns(cur.r, off);
    const a = { ...cloneP(cur), r: L };
    const b = { id: uid('p'), t: cur.t, r: R, ...(cur.dual ? { dual: cur.dual } : {}), ...(cur.al ? { al: cur.al } : {}) };
    this.splice(i, 1, [a, b], { id: b.id, off: 0 });
  }
  afterNewPara(n) {
    if (n.t === 'scene' || n.t === 'character' || n.t === 'transition') setTimeout(() => this.updateAC(true), 0);
  }
  knownCue(base) {
    if (!base) return false;
    if (this.p.characters.some((c) => [c.cue, c.name, ...(c.aliases || [])].filter(Boolean).some((n) => n.toUpperCase() === base))) return true;
    return this.paras.some((p) => p.t === 'character' && baseCue(paraText(p)) === base);
  }
  onTab(shift) {
    if (this.ac && this.ac.items.length) { this.acceptAC(); return; }
    this.commitTyping();
    const s = this.getSel();
    if (!s) return;
    const i = this.idx(s.pid);
    const p = this.paras[i];
    const text = paraText(p);
    if (!text.trim()) { this.setType((shift ? SHIFT_TAB_EMPTY : TAB_EMPTY)[p.t] || 'action'); return; }
    if (!shift && s.off >= text.length && (p.t === 'character' || p.t === 'dialogue')) {
      const n = { id: uid('p'), t: 'paren', r: [{ t: '()' }], ...(p.dual ? { dual: p.dual } : {}) };
      this.splice(i + 1, 0, [n], { id: n.id, off: 1 });
      return;
    }
    if (!shift && p.t === 'paren' && s.off >= text.length - 1) {
      const n = { id: uid('p'), t: 'dialogue', r: [{ t: '' }], ...(p.dual ? { dual: p.dual } : {}) };
      this.splice(i + 1, 0, [n], { id: n.id, off: 0 });
    }
  }
  setType(t, { keepCaret = false } = {}) {
    this.commitTyping();
    const s = this.getSel();
    if (!s) return;
    const ia = s.ia, ib = s.ib;
    const out = [];
    for (let k = ia; k <= ib; k++) {
      const p = cloneP(this.paras[k]);
      let text = paraText(p);
      if (t === 'paren' && p.t !== 'paren') { if (!/^\(/.test(text)) p.r = normRuns([{ t: '(' }, ...p.r]); if (!/\)$/.test(paraText(p))) p.r = normRuns([...p.r, { t: ')' }]); }
      if (p.t === 'paren' && t !== 'paren' && /^\(.*\)$/.test(text)) { p.r = replaceRange(replaceRange(p.r, text.length - 1, text.length, ''), 0, 1, ''); }
      p.t = t;
      if (t === 'scene' || t === 'transition') { delete p.dual; }
      out.push(p);
    }
    const first = out[0];
    const oldText = paraText(this.paras[ia]);
    let off = s.start.off;
    if (t === 'paren' && !oldText.startsWith('(')) off += 1;
    if (this.paras[ia].t === 'paren' && t !== 'paren' && /^\(.*\)$/.test(oldText)) off = Math.max(0, off - 1);
    const ft = paraText(first);
    off = Math.min(off, ft.length - (t === 'paren' && ft.endsWith(')') ? 1 : 0));
    this.splice(ia, ib - ia + 1, out, { id: first.id, off: Math.max(0, off) });
    this.opts.onType && this.opts.onType(t);
    this.afterNewPara(first);
  }
  insertText(text) {
    const s = this.getSel();
    if (!s) return;
    if (!s.collapsed) { this.deleteSelection(s, text); return; }
    const p = this.para(s.pid);
    this.replaceInPara(p, s.off, s.off, text, s.off + text.length);
  }
  replaceInPara(p, a, b, text, caretOff) {
    const i = this.idx(p.id);
    const q = { ...cloneP(p), r: replaceRange(p.r, a, b, text) };
    this.splice(i, 1, [q], { id: q.id, off: caretOff });
  }
  mergeBackward(s) {
    this.commitTyping();
    const i = this.idx(s.pid);
    if (i <= 0) { const p = this.paras[0]; if (p.t !== 'action' && p.t !== 'scene' && !paraText(p)) this.setType('action'); return; }
    const p = this.paras[i], prev = this.paras[i - 1];
    if (!paraText(p) && p.t !== prev.t && p.t !== 'action' && !['scene'].includes(p.t)) {
      // first Backspace on an empty element of a new type: just remove it
    }
    const prevLen = paraText(prev).length;
    if (!paraText(p)) { this.splice(i - 1, 2, [cloneP(prev)], { id: prev.id, off: prevLen }); return; }
    const merged = { ...cloneP(prev), r: normRuns([...prev.r, ...p.r]) };
    this.splice(i - 1, 2, [merged], { id: merged.id, off: prevLen });
  }
  mergeForward(s) {
    this.commitTyping();
    const i = this.idx(s.pid);
    if (i >= this.paras.length - 1) return;
    const p = this.paras[i], next = this.paras[i + 1];
    const len = paraText(p).length;
    const merged = { ...cloneP(p), r: normRuns([...p.r, ...next.r]) };
    this.splice(i, 2, [merged], { id: merged.id, off: len });
  }
  deleteSelection(s, insert = '') {
    this.commitTyping();
    const a = this.paras[s.ia], b = this.paras[s.ib];
    const [L] = splitRuns(a.r, s.start.off);
    const [, R] = splitRuns(b.r, s.end.off);
    const merged = { ...cloneP(a), r: normRuns([...L, ...(insert ? [{ ...(L[L.length - 1] || {}), t: insert }] : []), ...R]) };
    this.splice(s.ia, s.ib - s.ia + 1, [merged], { id: merged.id, off: s.start.off + insert.length });
  }
  toggleMark(flag) {
    this.commitTyping();
    const s = this.getSel();
    if (!s || s.collapsed) return;
    const out = [];
    let all = true;
    for (let k = s.ia; k <= s.ib; k++) {
      const p = this.paras[k];
      const a = k === s.ia ? s.start.off : 0, b = k === s.ib ? s.end.off : paraText(p).length;
      for (const r of sliceRunsRange(p.r, a, b)) if (r.t && !r[flag]) all = false;
    }
    for (let k = s.ia; k <= s.ib; k++) {
      const p = cloneP(this.paras[k]);
      const a = k === s.ia ? s.start.off : 0, b = k === s.ib ? s.end.off : paraText(p).length;
      const [L, rest] = splitRuns(p.r, a);
      const [M, R] = splitRuns(rest, b - a);
      p.r = normRuns([...L, ...M.map((r) => { const x = { ...r }; if (all) delete x[flag]; else x[flag] = true; return x; }), ...R]);
      out.push(p);
    }
    const sel = { start: s.start, end: s.end };
    this.splice(s.ia, s.ib - s.ia + 1, out, null);
    this.setCaret(sel.start.id, sel.start.off, sel.end.id, sel.end.off);
  }
  toggleDual() {
    this.commitTyping();
    const s = this.getSel();
    if (!s) return;
    const ps = this.paras;
    let i = s.ia;
    // find the speech containing caret
    while (i > 0 && ['dialogue', 'paren', 'lyrics'].includes(ps[i].t)) i--;
    if (ps[i].t !== 'character') { this.app.toast?.('Put the cursor in the second of two speeches to make them dual dialogue.'); return; }
    let end = i + 1; while (end < ps.length && ['dialogue', 'paren', 'lyrics'].includes(ps[end].t)) end++;
    if (ps[i].dual) {
      // undo dual for the whole group
      let a = i; while (a > 0 && ps[a - 1].dual) a--;
      let b = i; while (b < ps.length - 1 && ps[b + 1].dual) b++;
      const out = ps.slice(a, b + 1).map((p) => { const q = cloneP(p); delete q.dual; delete q.dg; return q; });
      this.splice(a, b - a + 1, out, { id: s.start.id, off: s.start.off });
      return;
    }
    let j = i - 1; while (j > 0 && ['dialogue', 'paren', 'lyrics'].includes(ps[j].t)) j--;
    if (j < 0 || ps[j].t !== 'character') { this.app.toast?.('Dual dialogue needs another speech right before this one.'); return; }
    const out = ps.slice(j, end).map((p, k) => { const q = cloneP(p); q.dual = j + k < i ? 'L' : 'R'; delete q.dg; return q; });
    this.splice(j, end - j, out, { id: s.start.id, off: s.start.off });
  }
  jumpScene(dir) {
    const s = this.getSel();
    const i = s ? s.ia : 0;
    const ps = this.paras;
    let k = i + dir;
    while (k >= 0 && k < ps.length && ps[k].t !== 'scene') k += dir;
    if (k >= 0 && k < ps.length) this.reveal(ps[k].id);
  }

  /* ---------- clipboard ---------- */
  selectedParas(s) {
    const out = [];
    for (let k = s.ia; k <= s.ib; k++) {
      const p = cloneP(this.paras[k]);
      const a = k === s.ia ? s.start.off : 0, b = k === s.ib ? s.end.off : paraText(p).length;
      p.r = sliceRunsRange(p.r, a, b);
      out.push(p);
    }
    return out;
  }
  onCopy(e, cut) {
    const s = this.getSel();
    if (!s || s.collapsed) return;
    if (!s.multi) { if (cut) this.beginTyping(s.pid); return; }
    e.preventDefault();
    const ps = this.selectedParas(s);
    const text = ps.map((p) => paraText(p)).join('\n\n');
    e.clipboardData.setData('text/plain', text);
    e.clipboardData.setData('application/x-typefool', JSON.stringify(ps));
    if (cut) this.deleteSelection(s, '');
  }
  async onPaste(e) {
    const cd = e.clipboardData;
    if (!cd) return;
    const own = cd.getData('application/x-typefool');
    const text = cd.getData('text/plain');
    e.preventDefault();
    let s = this.getSel();
    if (!s) return;
    if (!s.collapsed) { this.deleteSelection(s, ''); s = this.getSel(); }
    let incoming = null;
    if (own) { try { incoming = JSON.parse(own).map((p) => ({ ...p, id: uid('p') })); } catch {} }
    if (!incoming) {
      const clean = (text || '').replace(/\r\n?/g, '\n');
      if (!clean.includes('\n')) { this.insertText(clean); return; }
      const { textToScript } = await import('../formats/fountain.js');
      const parsed = textToScript(clean);
      const structured = parsed.some((p) => p.t !== 'action');
      incoming = structured ? parsed : clean.split(/\n{2,}/).map((b) => ({ id: uid('p'), t: 'action', r: [{ t: b }] }));
    }
    if (!incoming.length) return;
    this.commitTyping();
    const i = this.idx(s.pid);
    const p = this.paras[i];
    const [L, R] = splitRuns(p.r, s.off);
    const first = { ...cloneP(p), r: normRuns([...L, ...incoming[0].r]) };
    if (!paraText({ r: L })) first.t = incoming[0].t;
    const mid = incoming.slice(1, -1);
    let out;
    if (incoming.length === 1) out = [{ ...first, r: normRuns([...first.r, ...R]) }];
    else {
      const lastIn = incoming[incoming.length - 1];
      const last = { ...lastIn, id: uid('p'), r: normRuns([...lastIn.r, ...R]) };
      out = [first, ...mid, last];
    }
    const lastP = out[out.length - 1];
    this.splice(i, 1, out, { id: lastP.id, off: paraText(lastP).length - paraText({ r: R }).length });
  }

  /* ---------- caret tracking ---------- */
  onCaretMove(force = false) {
    const s = this.getSel();
    if (!s) return;
    if (this.typing && this.typing.id !== s.pid) this.commitTyping();
    const p = this.para(s.pid);
    if (!p) return;
    if (force || this.curId !== s.pid) {
      this.curId = s.pid;
      // keyboard hints for iOS
      const caps = CAPS_TYPES.has(p.t);
      this.ed.setAttribute('autocapitalize', caps ? 'characters' : 'sentences');
      this.ed.setAttribute('autocorrect', caps ? 'off' : 'on');
      this.opts.onCaret && this.opts.onCaret(p);
      this.drawCurrentLabel();
      if (!this.ac || this.ac.pid !== s.pid) this.closeAC();
    }
  }
  reveal(id, { term, select = false, off = 0 } = {}) {
    const el = this.elOf(id);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (!isTouch) this.ed.focus({ preventScroll: true });
    const p = this.para(id);
    if (term) {
      const t = paraText(p);
      const k = t.toLowerCase().indexOf(term.toLowerCase());
      if (k >= 0) { this.setCaret(id, k, id, k + term.length); this.flash(id, k, k + term.length); return; }
    }
    this.setCaret(id, off);
    if (select) this.flash(id, 0, paraText(p).length);
  }
  flash(id, a, b) {
    if (typeof CSS === 'undefined' || !CSS.highlights) return;
    const r = this.rangeFor(id, a, b);
    if (!r) return;
    CSS.highlights.set('tf-find-cur', new Highlight(r));
    clearTimeout(this._flashT);
    this._flashT = setTimeout(() => CSS.highlights.delete('tf-find-cur'), 2200);
  }
  rangeFor(id, a, b) {
    const el = this.elOf(id);
    if (!el) return null;
    const [n1, o1] = pointAt(el, a), [n2, o2] = pointAt(el, b);
    const r = new Range();
    try { r.setStart(n1, o1); r.setEnd(n2, o2); } catch { return null; }
    return r;
  }
  typewriterScroll() {
    const s = getSelection();
    if (!s.rangeCount) return;
    const rect = s.getRangeAt(0).getBoundingClientRect();
    const sc = this.sheet.closest('.desk');
    if (!sc || !rect.height) return;
    const target = sc.getBoundingClientRect().top + sc.clientHeight * 0.42;
    sc.scrollBy({ top: rect.top - target, behavior: 'smooth' });
  }

  /* ---------- SmartType autocomplete ---------- */
  suggestions(p, text) {
    const T = text.toUpperCase();
    const uniq = (a) => [...new Set(a.filter(Boolean))];
    if (p.t === 'scene') {
      const m = /^((?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E)\.?)(\s*)(.*)$/i.exec(text);
      if (!m) return { from: 0, items: SCENE_INTROS.filter((x) => x.startsWith(T)).map((x) => ({ v: x + ' ', k: 'intro' })) };
      if (!m[2]) return { from: 0, items: SCENE_INTROS.filter((x) => x.startsWith(T) && x !== T).map((x) => ({ v: x + ' ', k: 'intro' })) };
      const rest = m[3];
      const dash = rest.lastIndexOf(' - ');
      if (dash >= 0) {
        const typed = rest.slice(dash + 3).toUpperCase();
        const used = this.paras.filter((x) => x.t === 'scene').map((x) => parseHeading(paraText(x)).time);
        return { from: m[1].length + m[2].length + dash + 3, items: uniq([...TIMES, ...used]).filter((x) => x.startsWith(typed) && x !== typed).slice(0, 12).map((v) => ({ v, k: 'time' })) };
      }
      const typed = rest.toUpperCase();
      const locs = uniq([...this.p.places.flatMap((pl) => [pl.heading, pl.name]).map((x) => (x || '').toUpperCase()), ...this.paras.filter((x) => x.t === 'scene' && x.id !== p.id).map((x) => parseHeading(paraText(x)).loc.toUpperCase()), ...((this.p.fdxSmart && this.p.fdxSmart.locations) || []).map((x) => x.toUpperCase())]);
      return { from: m[1].length + m[2].length, items: locs.filter((x) => x.startsWith(typed) && x !== typed).slice(0, 12).map((v) => ({ v: v + ' - ', k: 'place' })) };
    }
    if (p.t === 'character') {
      const paren = text.lastIndexOf('(');
      if (paren >= 0 && !text.slice(paren).includes(')')) {
        const typed = text.slice(paren + 1).toUpperCase();
        return { from: paren, items: EXTENSIONS.filter((x) => x.startsWith(typed)).map((v) => ({ v: `(${v})`, k: 'extension' })) };
      }
      const counts = new Map();
      for (const x of this.paras) if (x.t === 'character' && x.id !== p.id) { const b = baseCue(paraText(x)); counts.set(b, (counts.get(b) || 0) + 1); }
      for (const c of this.p.characters) { const b = (c.cue || c.name || '').toUpperCase(); if (b) counts.set(b, (counts.get(b) || 0) + 0.5); }
      const items = [...counts.entries()].filter(([b]) => b && b.startsWith(T) && b !== T).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([v]) => ({ v, k: 'character' }));
      return { from: 0, items };
    }
    if (p.t === 'transition') return { from: 0, items: TRANSITIONS.filter((x) => x.startsWith(T) && x !== T).map((v) => ({ v, k: 'transition' })) };
    if (p.t === 'shot') return { from: 0, items: T ? [] : [], noShow: true };
    return { from: 0, items: [] };
  }
  updateAC(force = false) {
    const s = this.getSel();
    if (!s || !s.collapsed) { this.closeAC(); return; }
    const p = this.para(s.pid);
    if (!p || !['scene', 'character', 'transition'].includes(p.t)) { this.closeAC(); return; }
    const text = paraText(p);
    if (s.off < text.length) { this.closeAC(); return; }
    const res = this.suggestions(p, text);
    if (!res.items.length || (!force && !text && p.t !== 'scene')) { this.closeAC(); return; }
    if (!text && p.t === 'character' && !force) { this.closeAC(); return; }
    this.showAC(p, res);
  }
  showAC(p, res) {
    if (!this.ac) {
      const el = h('div.ac', { role: 'listbox' });
      document.getElementById('overlays').append(el);
      this.ac = { el, items: [], hi: 0, pid: p.id, from: 0 };
    }
    const ac = this.ac;
    ac.items = res.items; ac.from = res.from; ac.pid = p.id; ac.hi = 0;
    ac.el.innerHTML = '';
    res.items.forEach((it, i) => {
      const b = h(`button${i === 0 ? '.hi' : ''}`, { role: 'option', html: `<span>${esc(it.v.trim())}</span><span class="k">${it.k}</span>` });
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); ac.hi = i; this.acceptAC(); });
      ac.el.append(b);
    });
    const s = getSelection();
    const r = s.rangeCount ? s.getRangeAt(0).getBoundingClientRect() : null;
    const elRect = this.elOf(p.id).getBoundingClientRect();
    const x = (r && r.left) || elRect.left, y = ((r && r.bottom) || elRect.bottom) + 6;
    ac.el.style.left = Math.max(8, Math.min(x, window.innerWidth - 260)) + 'px';
    ac.el.style.top = (y + ac.el.offsetHeight > window.innerHeight - 10 ? Math.max(8, elRect.top - ac.el.offsetHeight - 6) : y) + 'px';
  }
  acKey(e) {
    const ac = this.ac;
    if (!ac || !ac.items.length) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      ac.hi = (ac.hi + (e.key === 'ArrowDown' ? 1 : -1) + ac.items.length) % ac.items.length;
      [...ac.el.children].forEach((b, i) => b.classList.toggle('hi', i === ac.hi));
      ac.el.children[ac.hi].scrollIntoView({ block: 'nearest' });
      return true;
    }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); this.acceptAC(); return true; }
    if (e.key === 'Escape') { e.preventDefault(); this.closeAC(); return true; }
    return false;
  }
  acceptAC() {
    const ac = this.ac;
    if (!ac) return;
    const it = ac.items[ac.hi];
    this.closeAC();
    if (!it) return;
    this.commitTyping();
    const p = this.para(ac.pid);
    if (!p) return;
    const text = paraText(p);
    const next = text.slice(0, ac.from) + it.v;
    this.replaceInPara(p, ac.from, text.length, it.v, next.length);
    if (it.k === 'intro' || it.k === 'place') setTimeout(() => this.updateAC(true), 0);
  }
  closeAC() { if (this.ac) { this.ac.el.remove(); this.ac = null; } }

  /* ---------- gutter: page breaks, labels, notes, flags ---------- */
  refreshGutterSoon() { clearTimeout(this._gt); this._gt = setTimeout(() => this.refreshGutter(), 60); }
  refreshGutter() {
    const g = this.gutter;
    g.innerHTML = '';
    const sheetRect = this.sheet.getBoundingClientRect();
    if (!sheetRect.width) return;
    const layout = this.app.getLayout();
    const compact = this.sheet.classList.contains('compact');
    if (layout && this.app.settings.showPageBreaks && !compact) {
      for (const b of layout.breaks) {
        if (b.page <= 1) continue;
        const el = this.elOf(b.pid);
        if (!el) continue;
        const r = el.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(el).lineHeight) || 16;
        const y = r.top - sheetRect.top + b.line * lh - (b.line ? 0 : this.spaceBeforePx(el)) / 2;
        const line = h('div.pb', { style: { top: (y - 2) + 'px' } }, h('span', `${b.page}.`));
        g.append(line);
      }
    }
    // scene numbers in margin
    if (this.app.settings.sceneNumbersInEditor && !compact) {
      let n = 0;
      for (const p of this.paras) if (p.t === 'scene') {
        n++;
        const el = this.elOf(p.id); if (!el) continue;
        const r = el.getBoundingClientRect();
        g.append(h('div.snum', { style: { top: (r.top - sheetRect.top) + 'px' } }, p.n || String(n)));
      }
    }
    // note pins
    for (const p of this.paras) if (p.notes && p.notes.some((n) => !n.done)) {
      const el = this.elOf(p.id); if (!el) continue;
      const r = el.getBoundingClientRect();
      const b = h('button.note-pin', { title: p.notes.filter((n) => !n.done).map((n) => n.text).join('\n'), style: { top: (r.top - sheetRect.top - 2) + 'px' }, html: '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 17a2 2 0 0 1-2 2H6.828a2 2 0 0 0-1.414.586l-2.202 2.202A.71.71 0 0 1 2 21.286V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2z"/></svg>' });
      b.addEventListener('click', () => this.opts.onNotePin && this.opts.onNotePin(p));
      g.append(b);
    }
    this.drawCurrentLabel();
    this.applyFlags();
  }
  spaceBeforePx(el) { return parseFloat(getComputedStyle(el).marginTop) || 0; }
  drawCurrentLabel() {
    this.gutter.querySelector('.cur-el')?.remove();
    if (!this.app.settings.elementLabel || this.sheet.classList.contains('compact')) return;
    const p = this.curId && this.para(this.curId);
    const el = p && this.elOf(p.id);
    if (!el) return;
    const sheetRect = this.sheet.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    this.gutter.append(h('div.cur-el', { style: { top: (r.top - sheetRect.top + 3) + 'px' } }, (TYPES[p.t] || {}).short || p.t));
  }
  applyFlags() {
    this.ed.querySelectorAll('.el.flagged').forEach((e) => e.classList.remove('flagged', 'conflict', 'warn', 'info'));
    const flags = this.app.flags || [];
    const best = new Map();
    const rank = { conflict: 0, warn: 1, info: 2 };
    for (const f of flags) for (const r of f.refs) if (r.k === 'para') { const cur = best.get(r.id); if (!cur || rank[f.sev] < rank[cur]) best.set(r.id, f.sev); }
    for (const [id, sev] of best) { if (sev === 'info' && !this.app.settings.showInfoFlags) continue; const el = this.elOf(id); if (el) el.classList.add('flagged', sev); }
    // term highlights for conflicts
    if (typeof CSS !== 'undefined' && CSS.highlights) {
      const cr = [], wr = [];
      for (const f of flags) for (const r of f.refs) if (r.k === 'para' && r.term && f.sev !== 'info') {
        const p = this.para(r.id); if (!p) continue;
        const t = paraText(p).toLowerCase(); const term = r.term.toLowerCase();
        let k = t.indexOf(term);
        while (k >= 0) { const rg = this.rangeFor(r.id, k, k + term.length); if (rg) (f.sev === 'conflict' ? cr : wr).push(rg); k = t.indexOf(term, k + term.length); }
      }
      CSS.highlights.set('tf-conflict', new Highlight(...cr));
      CSS.highlights.set('tf-flag', new Highlight(...wr));
    }
  }
}
