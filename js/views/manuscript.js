// Draft for prose and poetry: chapters, sections or poems in order, written in a calm page with word goals.
import { h, esc, uid, fmtDate, debounce, wordCount, plain, clamp, isTouch, MOD } from '../core/util.js';
import { formatOf, newSection, syncCards, cardForScene, manuscriptWords, STATUSES, entities as projectEntities, KINDS, targetWords } from '../core/model.js';
import { icon } from '../ui/icons.js';
import { richText } from '../ui/richtext.js';
import { menu, confirm, toast, emptyState, prompt } from '../ui/ui.js';
import { editCard } from './structure.js';


export default {
  mount(app, host, route) {
    const p = app.project;
    const fmt = formatOf(p);
    const unit = fmt === 'poetry' ? ['poem', 'Poems'] : p.kind === 'novel' ? ['chapter', 'Chapters'] : ['section', 'Sections'];
    syncCards(p);
    const view = h(`div.view.ms-view${fmt === 'poetry' ? '.poetry' : ''}`);
    host.append(view);
    const listPane = h('div.pane-list');
    const main = h('div.pane-main');
    view.append(listPane, main);
    const secs = () => p.manuscript.sections;
    let cur = secs().find((s) => s.id === route.sub) || secs()[0] || null;
    let editor = null;
    const startWords = manuscriptWords(p);

    /* ---------- list ---------- */
    const list = h('div.list');
    const addBtn = h('button.btn.primary.icon.sm', { title: `New ${unit[0]}`, 'aria-label': `New ${unit[0]}`, html: icon('plus') });
    addBtn.addEventListener('click', () => addSection(cur ? secs().indexOf(cur) + 1 : secs().length));
    const goal = h('div.pane-foot');
    listPane.append(h('div.pane-head', h('h2', unit[1]), h('span.count'), addBtn), h('div.pane-body', list), goal);
    function drawList() {
      listPane.querySelector('.count').textContent = secs().length || '';
      list.innerHTML = '';
      secs().forEach((s, i) => {
        const card = cardForScene(p, s.id);
        const st = STATUSES.find((x) => x.id === s.status) || STATUSES[2];
        const li = h(`div.li${cur === s ? '.on' : ''}`, { tabindex: 0, dataset: { sid: s.id } },
          h('div', { style: { width: '22px', flex: 'none', textAlign: 'right', fontWeight: 750, fontSize: '12.5px', color: 'var(--ink-3)', paddingTop: '1px' } }, String(i + 1)),
          h('div.grow', h('div.t', card && card.color ? h('span.swatch-dot', { style: { background: `var(--c-${card.color})`, marginRight: '6px' } }) : null, s.title || (fmt === 'poetry' ? 'Untitled poem' : `Untitled ${unit[0]}`)),
            s.summary || (card && card.summary) ? h('div.x', s.summary || card.summary) : (s.text ? h('div.x', s.text.slice(0, 120)) : null),
            h('div.m', h('span', `${(s.words || 0).toLocaleString('en-GB')} words`), h('span', st.label))));
        li.addEventListener('click', () => open(s.id));
        li.addEventListener('contextmenu', (e) => { e.preventDefault(); sectionMenu(s, { x: e.clientX, y: e.clientY }); });
        list.append(li);
      });
      const total = manuscriptWords(p);
      const T = targetWords(p);
      goal.innerHTML = '';
      goal.append(h('div.row.small', h('b', `${total.toLocaleString('en-GB')} words`), h('span.muted', T ? `of ${T.toLocaleString('en-GB')}` : ''), h('span.grow'), h('span.muted', total - startWords > 0 ? `+${(total - startWords).toLocaleString('en-GB')} today` : '')),
        T ? h('div.meter', { style: { marginTop: '6px' } }, h('i', { style: { width: `${clamp(total / T * 100, 0, 100)}%`, background: 'var(--spark)' } })) : null);
    }
    function sectionMenu(s, at) {
      const i = secs().indexOf(s);
      menu(at, [
        { label: 'Rename…', icon: 'pencil', onClick: async () => { const t = await prompt({ title: `Rename ${unit[0]}`, value: s.title }); if (t !== null) { s.title = t.trim(); touch(); drawList(); if (cur === s) drawMain(); } } },
        { label: 'Scene card…', icon: 'sticky-note', onClick: () => { syncCards(p); const c = cardForScene(p, s.id); if (c) editCard(app, c, () => { drawList(); }); } },
        { label: 'Move up', icon: 'arrow-up', disabled: i === 0 || null, onClick: () => move(s, -1) },
        { label: 'Move down', icon: 'arrow-down', disabled: i === secs().length - 1 || null, onClick: () => move(s, 1) },
        { label: 'Duplicate', icon: 'copy', onClick: () => { const c = { ...JSON.parse(JSON.stringify(s)), id: uid('s'), title: s.title ? s.title + ' (copy)' : '', created: Date.now(), updated: Date.now() }; secs().splice(i + 1, 0, c); syncCards(p); touch(); open(c.id); } },
        { heading: 'Status' },
        ...STATUSES.map((st) => ({ label: st.label, on: s.status === st.id, onClick: () => { s.status = st.id; touch(); drawList(); if (cur === s) drawMain(); } })),
        { sep: true },
        { label: `Delete ${unit[0]}…`, icon: 'trash-2', danger: true, onClick: async () => {
          if (!(await confirm({ title: `Delete “${s.title || 'this ' + unit[0]}”?`, text: `${s.words || 0} words. You can undo straight after.`, ok: 'Delete', danger: true }))) return;
          secs().splice(i, 1); syncCards(p); touch();
          if (cur === s) cur = secs()[Math.min(i, secs().length - 1)] || null;
          drawList(); drawMain();
          toast('Deleted', { action: 'Undo', onAction: () => { secs().splice(i, 0, s); syncCards(p); touch(); open(s.id); } });
        } },
      ]);
    }
    function move(s, d) { const i = secs().indexOf(s); const j = i + d; if (j < 0 || j >= secs().length) return; secs().splice(i, 1); secs().splice(j, 0, s); syncCards(p); touch(); drawList(); }
    function addSection(at) {
      const s = newSection(p.kind, { title: fmt === 'poetry' ? '' : p.kind === 'novel' ? `Chapter ${at + 1}` : '' });
      secs().splice(at, 0, s);
      syncCards(p);
      touch();
      open(s.id, true);
    }
    const touch = () => app.touch('manuscript');
    function open(id, focusTitle = false) {
      cur = secs().find((s) => s.id === id) || null;
      history.replaceState(null, '', `#/p/${p.id}/script/${encodeURIComponent(id)}`);
      view.classList.add('detail');
      drawList(); drawMain(focusTitle);
    }

    /* ---------- editor ---------- */
    function drawMain(focusTitle = false) {
      if (editor) { editor.destroy(); editor = null; }
      main.innerHTML = '';
      if (!cur) {
        main.append(emptyState({ icon: fmt === 'poetry' ? 'feather' : 'scroll-text', title: fmt === 'poetry' ? 'Your poems' : `Your ${KINDS[p.kind] ? KINDS[p.kind].toLowerCase() : 'draft'}`, text: fmt === 'poetry' ? 'One poem per page. Press Return for a new line; an empty line makes a stanza break.' : 'Write it in sections or chapters, in any order. Each one gets a card in Structure, and Review checks the draft against your notes and decisions.', actions: [h('button.btn.primary', { onclick: () => addSection(secs().length), html: icon('plus') + `New ${unit[0]}` })] }));
        app.setTopbar({ crumb: '' });
        return;
      }
      const s = cur;
      const title = h('textarea.doc-title', { rows: 1, placeholder: fmt === 'poetry' ? 'Title' : p.kind === 'novel' ? 'Chapter title' : 'Section title (optional)' });
      title.value = s.title || '';
      const fit = () => { title.style.height = 'auto'; title.style.height = title.scrollHeight + 'px'; };
      title.addEventListener('input', () => { s.title = title.value; s.updated = Date.now(); fit(); app.touch('manuscript', { silent: true }); listSoon(); app.setTopbar({ crumb: s.title }); });
      title.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(false); } });
      const summary = h('input.input', { value: s.summary || '', placeholder: fmt === 'poetry' ? 'A note to yourself about this poem' : 'In a line: what happens here, and why it matters', style: { border: 0, background: 'none', padding: 0, height: 'auto', fontSize: '14px', color: 'var(--ink-3)' } });
      summary.addEventListener('input', () => { s.summary = summary.value; const c = cardForScene(p, s.id); if (c) c.summary = summary.value; app.touch('manuscript', { silent: true }); listSoon(); });
      const words = h('span');
      const setWords = () => { words.textContent = `${(s.words || 0).toLocaleString('en-GB')} words`; };
      setWords();
      const status = h('button.chip', { html: icon('circle-dot') + esc((STATUSES.find((x) => x.id === s.status) || STATUSES[2]).label) });
      status.addEventListener('click', () => menu(status, STATUSES.map((st) => ({ label: st.label, on: s.status === st.id, onClick: () => { s.status = st.id; const c = cardForScene(p, s.id); if (c) c.status = st.id; touch(); drawList(); drawMain(); } }))));
      const cardBtn = h('button.chip', { html: icon('sticky-note') + 'Card' });
      cardBtn.addEventListener('click', () => { syncCards(p); const c = cardForScene(p, s.id); if (c) editCard(app, c, () => drawList()); });
      const focusBtn = h('button.btn.ghost.sm', { title: 'Hide the list and write', html: icon('maximize-2') + '<span class="hide-phone">Focus</span>' });
      focusBtn.addEventListener('click', () => { view.classList.toggle('writing'); });
      const more = h('button.btn.ghost.icon.sm', { 'aria-label': 'More', html: icon('ellipsis') });
      more.addEventListener('click', () => sectionMenu(s, more));
      editor = richText({
        html: s.html, toolbar: !isTouch || window.innerWidth > 700, placeholder: fmt === 'poetry' ? 'Begin the poem. Return for a new line; an empty line for a new stanza.' : 'Begin. Don’t look back until the section is done.',
        entities: () => projectEntities(p), focusDim: app.settings.focusMode, extraTools: [focusBtn, more],
        onChange(html, text) { s.html = html; s.text = text; s.words = wordCount(text); s.updated = Date.now(); setWords(); app.touch('manuscript', { silent: true }); listSoon(); },
        onMention: (ref) => app.reveal({ k: ref.kind === 'scene' ? 'para' : ref.kind, id: ref.id }),
        onLookup: (w) => app.lookup(w),
      });
      editor.editor.classList.add(fmt === 'poetry' ? 'poem' : 'manuscript');
      const doc = h('div.doc', title, h('div.doc-meta', words, h('span', '·'), status, cardBtn), summary, h('div', { style: { height: '18px' } }), editor.editor);
      if (editor.toolbar) main.append(editor.toolbar); else main.append(h('div.rt-toolbar', focusBtn, more));
      main.append(h('div.pane-body', doc));
      requestAnimationFrame(fit);
      if (focusTitle) setTimeout(() => title.focus(), 30);
      app.setTopbar({ crumb: s.title || '' });
      const pf = app.pendingFocus;
      if (pf && pf.k === 'section' && pf.id === s.id) {
        app.pendingFocus = null;
        if (pf.term) setTimeout(() => findInEditor(editor.editor, pf.term), 60);
      }
    }
    function findInEditor(root, term) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const lower = term.toLowerCase();
      let n;
      while ((n = w.nextNode())) {
        const i = n.nodeValue.toLowerCase().indexOf(lower);
        if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + term.length); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); n.parentElement.scrollIntoView({ block: 'center' }); return; }
      }
    }
    const listSoon = debounce(drawList, 500);

    const offBack = app.bus.on('back', () => { view.classList.remove('detail'); });
    drawList();
    drawMain();
    if (route.sub || cur) view.classList.add('detail');
    return {
      update(r) {
        const pf = app.pendingFocus;
        const id = pf && pf.k === 'section' ? pf.id : r.sub;
        if (id && (!cur || cur.id !== id)) open(id); else if (pf && pf.k === 'section') { app.pendingFocus = null; if (pf.term && editor) findInEditor(editor.editor, pf.term); }
      },
      destroy() { offBack(); if (editor) editor.destroy(); },
    };
  },
};
