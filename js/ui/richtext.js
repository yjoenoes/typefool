// Rich-text editor for notes and story documents (contenteditable with native undo).
import { h, esc, sanitize, debounce, writeDebounce, isTouch, modKey, wordCount, fuzzy } from '../core/util.js';
import { icon } from './icons.js';
import { menu, popover } from './ui.js';

try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch {}

export function plainOf(el) {
  let out = '';
  const walk = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeType === 1) {
        const t = c.tagName;
        if (t === 'BR') { out += '\n'; continue; }
        const block = /^(P|DIV|LI|H1|H2|H3|BLOCKQUOTE|UL|OL)$/.test(t);
        if (block && out && !out.endsWith('\n')) out += '\n';
        walk(c);
        if (block && !out.endsWith('\n')) out += '\n';
      }
    }
  };
  walk(el);
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * opts: { html, placeholder, toolbar:boolean, onChange(html, text), entities: ()=>[{kind,id,title,sub}], onMention(ref), onClip(range,text), onLookup(word), onSelectionText(text), compact }
 */
export function richText(opts = {}) {
  const ed = h('div.prose', { contenteditable: 'true', spellcheck: 'true', 'data-placeholder': opts.placeholder || 'Start writing…', role: 'textbox', 'aria-multiline': 'true' });
  ed.innerHTML = opts.html ? sanitize(opts.html) : '';
  if (!ed.innerHTML.trim()) ed.innerHTML = '<p><br></p>';
  const root = h('div.rt');
  let toolbar = null;
  const emit = writeDebounce(() => { opts.onChange && opts.onChange(sanitize(ed.innerHTML), plainOf(ed)); }, 350);
  const refreshEmpty = () => ed.classList.toggle('is-empty', !ed.textContent.trim() && !ed.querySelector('img,hr,li'));
  refreshEmpty();

  const cmd = (c, v = null) => { ed.focus(); document.execCommand(c, false, v); emit(); refreshEmpty(); updateToolbar(); updateToolbar.flush(); };
  const block = (tag) => {
    const cur = currentBlock();
    const same = cur && cur.tagName.toLowerCase() === tag;
    cmd('formatBlock', same ? 'p' : tag);
  };
  function currentBlock() {
    const s = getSelection();
    if (!s.rangeCount) return null;
    let n = s.anchorNode;
    while (n && n !== ed) { if (n.nodeType === 1 && /^(P|H1|H2|H3|BLOCKQUOTE|LI|DIV)$/.test(n.tagName)) return n; n = n.parentNode; }
    return null;
  }
  function checklist() {
    const cur = currentBlock();
    const ul = cur && cur.closest('ul');
    if (ul && ul.hasAttribute('data-check')) { cmd('insertUnorderedList'); return; }
    if (!ul) cmd('insertUnorderedList');
    const s = getSelection();
    const u = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement).closest('ul');
    if (u && ed.contains(u)) u.setAttribute('data-check', '');
    emit();
  }
  function highlight() {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed) return;
    const anc = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    const mk = anc && anc.closest('mark:not(.clip)');
    if (mk && ed.contains(mk)) { mk.replaceWith(...mk.childNodes); emit(); return; }
    const frag = s.getRangeAt(0).cloneContents();
    const d = document.createElement('div'); d.append(frag);
    if (d.querySelector('p,li,h1,h2,h3,blockquote,div')) { cmd('hiliteColor', 'rgba(255,214,10,.45)'); return; }
    cmd('insertHTML', `<mark>${d.innerHTML}</mark>`);
  }
  const ACTIONS = {
    h1: () => block('h1'), h2: () => block('h2'), h3: () => block('h3'), p: () => cmd('formatBlock', 'p'), quote: () => block('blockquote'),
    bold: () => cmd('bold'), italic: () => cmd('italic'), underline: () => cmd('underline'), strike: () => cmd('strikeThrough'),
    mark: highlight, ul: () => cmd('insertUnorderedList'), ol: () => cmd('insertOrderedList'), check: checklist, hr: () => cmd('insertHorizontalRule'),
    clear: () => { cmd('removeFormat'); cmd('formatBlock', 'p'); }, mention: () => startMention(true),
  };

  if (opts.toolbar) {
    toolbar = h('div.rt-toolbar');
    const B = (ic, act, title) => { const b = h('button.btn.ghost.icon.sm', { title, 'aria-label': title, html: icon(ic) }); b.dataset.act = act; b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', () => ACTIONS[act]()); return b; };
    const headBtn = h('button.btn.ghost.sm', { title: 'Text style', html: icon('type', 'sm') + '<span class="tl">Text</span>' + icon('chevron-down', 'sm') });
    headBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    headBtn.addEventListener('click', () => menu(headBtn, [
      { label: 'Body text', onClick: ACTIONS.p }, { label: 'Heading', icon: 'heading-1', onClick: ACTIONS.h1 }, { label: 'Subheading', icon: 'heading-2', onClick: ACTIONS.h2 },
      { label: 'Small heading', icon: 'heading-3', onClick: ACTIONS.h3 }, { label: 'Quote', icon: 'quote', onClick: ACTIONS.quote },
    ]));
    // formatting scrolls sideways if the column is too narrow; the note's own tools stay pinned on the right
    const fmt = h('div.rt-fmt', headBtn, h('span.sep'),
      B('bold', 'bold', 'Bold (⌘B)'), B('italic', 'italic', 'Italic (⌘I)'), B('underline', 'underline', 'Underline (⌘U)'), B('strikethrough', 'strike', 'Strikethrough (⌘⇧X)'), B('highlighter', 'mark', 'Highlight (⌘⇧H)'),
      h('span.sep'), B('list', 'ul', 'Bulleted list (⌘⇧8)'), B('list-ordered', 'ol', 'Numbered list (⌘⇧7)'), B('list-checks', 'check', 'Checklist (⌘⇧9)'), B('minus', 'hr', 'Divider'),
      opts.entities ? h('span.sep') : null, opts.entities ? B('at-sign', 'mention', 'Mention a character, place or scene (@)') : null);
    toolbar.append(fmt);
    if (opts.extraTools) toolbar.append(h('div.rt-extra', h('span.sep'), ...opts.extraTools));
    root.append(toolbar);
  }
  root.append(ed);

  // asking the browser which styles are on is slow in a long note, so it waits for a pause in the typing
  const updateToolbar = debounce(() => {
    if (!toolbar || !document.contains(ed)) return;
    const st = { bold: document.queryCommandState('bold'), italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'), strike: document.queryCommandState('strikeThrough') };
    toolbar.querySelectorAll('[data-act]').forEach((b) => b.classList.toggle('on', !!st[b.dataset.act]));
  }, 140);

  // ---- markdown-style shortcuts at line start
  ed.addEventListener('input', (e) => {
    emit(); refreshEmpty();
    if (e.inputType !== 'insertText' || e.data !== ' ') { if (e.inputType === 'insertText' && e.data === '@' && opts.entities) startMention(false); return; }
    const blk = currentBlock();
    if (!blk || blk.tagName === 'LI') return;
    const t = blk.textContent;
    const rules = [[/^#\s$/, 'h1'], [/^##\s$/, 'h2'], [/^###\s$/, 'h3'], [/^[-*]\s$/, 'ul'], [/^1[.)]\s$/, 'ol'], [/^\[\s?\]\s$/, 'check'], [/^>\s$/, 'quote']];
    for (const [re, act] of rules) if (re.test(t.replace(/ /g, ' '))) { blk.textContent = ''; blk.append(h('br')); placeCaret(blk); ACTIONS[act](); return; }
    if (/^-{3}\s$/.test(t)) { blk.textContent = ''; blk.append(h('br')); placeCaret(blk); ACTIONS.hr(); }
  });
  ed.addEventListener('keydown', (e) => {
    const mod = modKey(e);
    if (mod && e.shiftKey) {
      const k = e.key.toLowerCase();
      const map = { x: 'strike', h: 'mark', '7': 'ol', '8': 'ul', '9': 'check', '&': 'ol', '*': 'ul', '(': 'check' };
      if (map[k] || map[e.code?.replace('Digit', '')]) { e.preventDefault(); ACTIONS[map[k] || map[e.code.replace('Digit', '')]](); }
    }
    if (mod && !e.shiftKey && ['b', 'i', 'u'].includes(e.key.toLowerCase())) setTimeout(() => { emit(); updateToolbar(); updateToolbar.flush(); }, 0);
    if (e.key === 'Enter' && !e.shiftKey) {
      // leave an empty checklist/list item on Enter
      const blk = currentBlock();
      if (blk && blk.tagName === 'LI' && !blk.textContent.trim()) { e.preventDefault(); cmd(blk.parentElement.tagName === 'OL' ? 'insertOrderedList' : 'insertUnorderedList'); }
      else if (blk && /^H[1-3]$/.test(blk.tagName)) {
        const s = getSelection();
        if (s.isCollapsed && atEnd(blk, s)) { e.preventDefault(); const p = h('p', h('br')); blk.after(p); placeCaret(p); emit(); }
      }
    }
  });
  function atEnd(el, s) { const r = document.createRange(); r.selectNodeContents(el); r.setStart(s.anchorNode, s.anchorOffset); return !r.toString().length; }
  function placeCaret(el, end = false) { const r = document.createRange(); r.selectNodeContents(el); r.collapse(!end); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }

  // checklist toggling & mention clicks
  ed.addEventListener('click', (e) => {
    const li = e.target.closest('ul[data-check] > li');
    if (li) {
      const r = li.getBoundingClientRect();
      const em = parseFloat(getComputedStyle(li).fontSize);
      if (e.clientX - r.left < em * 1.5) { li.toggleAttribute('data-checked'); emit(); e.preventDefault(); }
    }
    const m = e.target.closest('a.mention');
    if (m && opts.onMention) { e.preventDefault(); const [kind, id] = (m.dataset.ref || ':').split(':'); opts.onMention({ kind, id }); }
    const clip = e.target.closest('mark.clip');
    if (clip && opts.onClipClick) { opts.onClipClick(clip.dataset.clip, clip); }
  });

  ed.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!cd) return;
    e.preventDefault();
    const imgs = [...(cd.files || [])].filter((f) => /^image\//.test(f.type));
    if (imgs.length && !cd.getData('text/plain')) {
      import('../core/util.js').then(async ({ resizeImage }) => { for (const f of imgs) { const url = await resizeImage(f, 1600); document.execCommand('insertHTML', false, `<img src="${url}" alt=""><p><br></p>`); } emit(); refreshEmpty(); });
      return;
    }
    const html = cd.getData('text/html');
    const text = cd.getData('text/plain');
    if (html) document.execCommand('insertHTML', false, sanitize(html, { keepClips: false }));
    else if (text) {
      const paras = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
      if (paras.length === 1) document.execCommand('insertText', false, text);
      else document.execCommand('insertHTML', false, paras.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''));
    }
    emit(); refreshEmpty();
  });
  ed.addEventListener('drop', (e) => {
    const f = e.dataTransfer?.files?.[0];
    if (f && /^image\//.test(f.type)) {
      e.preventDefault();
      import('../core/util.js').then(({ resizeImage }) => resizeImage(f, 1600).then((url) => { ed.focus(); document.execCommand('insertHTML', false, `<img src="${url}" alt="">`); emit(); }));
    }
  });
  document.addEventListener('selectionchange', onSel);
  let lastRange = null, curTop = null;
  function onSel() {
    if (!document.contains(ed)) { document.removeEventListener('selectionchange', onSel); return; }
    const s = getSelection();
    if (s && s.rangeCount && ed.contains(s.anchorNode)) lastRange = s.getRangeAt(0).cloneRange();
    if (!s.rangeCount || !ed.contains(s.anchorNode)) { hideSelbar(); return; }
    updateToolbar();
    if (opts.focusDim) { const b = currentBlock(); const top = b ? (b.closest('.prose > *') || b) : null; if (top !== curTop) { if (curTop) curTop.classList.remove('cur'); if (top) top.classList.add('cur'); curTop = top; } }
    if (s.isCollapsed) { hideSelbar(); return; }
    showSelbar();
  }

  // ---- selection bar
  let selbar = null;
  function hideSelbar() { if (selbar) { selbar.remove(); selbar = null; } }
  const showSelbar = debounce(() => {
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed || !ed.contains(s.anchorNode)) return;
    const r = s.getRangeAt(0).getBoundingClientRect();
    if (!r.width && !r.height) return;
    hideSelbar();
    const text = s.toString().trim();
    selbar = h('div.selbar');
    const B = (ic, label, fn) => { const b = h('button', { html: icon(ic) + (label ? `<span>${label}</span>` : '') }); b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', () => { fn(); }); return b; };
    if (!isTouch || !toolbar) selbar.append(B('bold', '', ACTIONS.bold), B('italic', '', ACTIONS.italic), B('highlighter', '', ACTIONS.mark), h('span.sep'));
    if (opts.onClip) selbar.append(B('pin', 'File to…', () => { const range = s.getRangeAt(0).cloneRange(); hideSelbar(); opts.onClip(range, text); }));
    if (opts.onLookup && /^[\p{L}'’ -]{2,40}$/u.test(text)) selbar.append(B('book-a', 'Look up', () => { hideSelbar(); opts.onLookup(text); }));
    if (opts.onSelectionAction) for (const a of opts.onSelectionAction(text)) selbar.append(B(a.icon, a.label, () => { hideSelbar(); a.run(text, s.getRangeAt(0)); }));
    document.getElementById('overlays').append(selbar);
    const y = r.top - selbar.offsetHeight - 10;
    selbar.style.top = (y < 60 ? r.bottom + 10 : y) + 'px';
    selbar.style.left = Math.max(8, Math.min(window.innerWidth - selbar.offsetWidth - 8, r.left + r.width / 2 - selbar.offsetWidth / 2)) + 'px';
  }, isTouch ? 450 : 200);
  ed.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== ed) hideSelbar(); }, 150));

  // ---- @mentions
  let mentionPop = null;
  function startMention(inserted) {
    if (!opts.entities) return;
    const s = getSelection();
    if (!s.rangeCount) return;
    if (!inserted) { /* '@' already typed */ } else { document.execCommand('insertText', false, '@'); }
    const anchorRange = s.getRangeAt(0).cloneRange();
    const rect = anchorRange.getBoundingClientRect();
    const input = h('input.input', { placeholder: 'Character, place, scene…' });
    const list = h('div', { style: { maxHeight: '240px', overflow: 'auto', marginTop: '6px' } });
    const all = opts.entities();
    let items = [], hi = 0;
    const KIND_ICON = { character: 'user', place: 'map-pin', scene: 'clapperboard', motif: 'feather', decision: 'lock', beat: 'milestone' };
    const draw = () => {
      const q = input.value;
      items = all.map((e) => ({ e, s: fuzzy(q, e.title + ' ' + (e.sub || '')) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, 30).map((x) => x.e);
      list.innerHTML = '';
      items.forEach((it, i) => {
        const b = h(`button.menu-item${i === hi ? '.hi' : ''}`, { html: icon(KIND_ICON[it.kind] || 'circle') + `<span>${esc(it.title)}</span><span class="key">${esc(it.sub || it.kind)}</span>` });
        b.addEventListener('click', () => pick(it));
        list.append(b);
      });
      if (!items.length) list.append(h('div.small.muted', { style: { padding: '8px' } }, all.length ? 'No match' : 'Add characters, places or scenes to mention them.'));
    };
    const pick = (it) => {
      mentionPop.close();
      ed.focus();
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(anchorRange);
      // remove the typed '@'
      const r = sel.getRangeAt(0);
      if (r.startContainer.nodeType === 3 && r.startOffset > 0 && r.startContainer.nodeValue[r.startOffset - 1] === '@') { r.setStart(r.startContainer, r.startOffset - 1); r.deleteContents(); }
      document.execCommand('insertHTML', false, `<a class="mention" data-ref="${it.kind}:${it.id}" contenteditable="false">${esc(it.title)}</a>&nbsp;`);
      emit();
    };
    input.addEventListener('input', () => { hi = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(items.length - 1, hi + 1); draw(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); draw(); }
      else if (e.key === 'Enter') { e.preventDefault(); if (items[hi]) pick(items[hi]); }
      else if (e.key === 'Escape') { mentionPop.close(); ed.focus(); }
    });
    mentionPop = popover({ x: rect.left, y: rect.bottom, getBoundingClientRect: () => rect }, h('div', { style: { padding: '8px' } }, input, list), { width: 300 });
    draw();
    setTimeout(() => input.focus(), 10);
  }

  return {
    el: root, editor: ed, toolbar,
    getHTML: () => sanitize(ed.innerHTML), getText: () => plainOf(ed),
    setHTML(html) { ed.innerHTML = html ? sanitize(html) : '<p><br></p>'; refreshEmpty(); },
    focus(end = true) { ed.focus(); const r = document.createRange(); r.selectNodeContents(ed); r.collapse(!end); const s = getSelection(); s.removeAllRanges(); s.addRange(r); },
    flush() { emit.flush(); },
    words: () => wordCount(ed.textContent),
    destroy({ flush = true } = {}) { hideSelbar(); updateToolbar.cancel(); document.removeEventListener('selectionchange', onSel); if (flush) emit.flush(); else emit.cancel(); },
    exec: (a) => ACTIONS[a] && ACTIONS[a](),
    /** Insert HTML where the caret was last (file pickers and dialogs take the focus away). */
    insertHTML(html) {
      ed.focus();
      const s = getSelection();
      if (lastRange && ed.contains(lastRange.startContainer)) { s.removeAllRanges(); s.addRange(lastRange); }
      else { const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false); s.removeAllRanges(); s.addRange(r); }
      document.execCommand('insertHTML', false, html);
      emit(); refreshEmpty();
    },
  };
}
