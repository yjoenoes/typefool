// Script view: scene navigator, toolbar, the page, inspector, find & replace, page preview.
import { h, esc, uid, debounce, isTouch, isIOS, modKey, MOD, clamp } from '../core/util.js';
import { paraText, scenesOf, cardForScene, COLORS, STATUSES, syncCards, characterForCue } from '../core/model.js';
import { TYPES, PICKER, baseCue, parseHeading } from '../script/elements.js';
import { layoutTitlePage, eighthsLabel, runsText } from '../script/layout.js';
import { ScriptEditor, cloneP, replaceRange } from '../script/editor.js';
import { icon } from '../ui/icons.js';
import { menu, toast, confirm, prompt, emptyState, avatar, autoGrow } from '../ui/ui.js';
import { thesaurusPanel, proofPanel, tableReadPanel, notesPanel, checksPanel } from './inspector.js';
import { clipsPanel } from './filing.js';

export function renderPages(app, host, { zoom = 1 } = {}) {
  const lay = app.getLayout();
  const tp = app.project.titlePage;
  const tparas = tp ? (tp.mode === 'fields' ? tp.fieldsParas : tp.paras) : [];
  const tpages = tparas && tparas.some((x) => (x.r || []).some((r) => r.t && r.t.trim())) ? layoutTitlePage(tparas, lay.page) : [];
  host.innerHTML = '';
  host.style.setProperty('--pz', zoom);
  const page = lay.page;
  const mk = () => { const d = h('div.pv-page'); d.style.width = `calc(${page.w}in * var(--pz))`; d.style.height = `calc(${page.h}in * var(--pz))`; return d; };
  const runHTML = (r) => { let s = esc(r.t); if (r.u) s = `<u>${s}</u>`; if (r.i) s = `<i>${s}</i>`; if (r.b) s = `<b>${s}</b>`; return s; };
  for (const tpg of tpages) {
    const d = mk();
    for (const ln of tpg.lines) {
      let x = ln.xPt;
      for (const r of ln.runs) {
        const el = h('div.ln', { html: runHTML(r) });
        el.style.left = `calc(${x}pt * var(--pz))`; el.style.top = `calc(${ln.yPt + Math.max(0, (ln.lh - (r.size || 12) * 1.16) / 2)}pt * var(--pz))`;
        el.style.fontSize = `calc(${r.size || 12}pt * var(--pz))`;
        d.append(el);
        x += [...r.t].length * (r.size || 12) * 0.6;
      }
    }
    host.append(d);
  }
  for (const pg of lay.pages) {
    const d = mk();
    d.dataset.page = pg.no;
    for (const ln of pg.lines) {
      let xIn = ln.x;
      if (ln.al === 'right') xIn = ln.r - ln.len / 10; else if (ln.al === 'center') xIn = (ln.x + ln.r) / 2 - ln.len / 20;
      const el = h('div.ln', { html: ln.runs.map(runHTML).join('') });
      el.style.left = `calc(${xIn}in * var(--pz))`; el.style.top = `calc(${page.top * 72 + ln.y * 12}pt * var(--pz))`;
      if (ln.pid) el.dataset.pid = ln.pid;
      d.append(el);
    }
    for (const ex of pg.extras || []) {
      const el = h('div.pno', ex.text);
      el.style.left = `calc(${ex.x}in * var(--pz))`;
      el.style.top = ex.yIn !== undefined ? `calc(${ex.yIn}in * var(--pz))` : `calc(${page.top * 72 + ex.y * 12}pt * var(--pz))`;
      d.append(el);
    }
    host.append(d);
  }
  return { pages: lay.pages.length, title: tpages.length };
}

export default {
  mount(app, host, route) {
    const p = app.project;
    syncCards(p);
    const view = h('div.view.script-view.detail');
    host.append(view);
    let mode = app.settings.scriptMode === 'pages' ? 'pages' : 'write';
    let curScene = null;
    let sideTab = app.settings.scriptSideTab || 'scene';
    let sideOpen = app.settings.scriptSide !== false && window.innerWidth > 1180;
    let listOpen = app.settings.scriptList !== false && window.innerWidth > 900;
    const compact = () => window.innerWidth <= 700;

    /* ---------- panes ---------- */
    const listPane = h('div.pane-list');
    const main = h('div.script-main');
    const side = h('div.pane-side');
    view.append(listPane, main, side);
    const applyPanes = () => {
      const w = window.innerWidth;
      if (w > 900) { listPane.hidden = !listOpen; view.classList.remove('list-open'); }
      else if (w > 700) { listPane.hidden = false; view.classList.toggle('list-open', listOpen); }
      else { listPane.hidden = !listOpen; view.classList.toggle('list-open', listOpen); }
      side.hidden = !sideOpen;
    };

    /* ---------- editor ---------- */
    const rememberCaret = debounce((id) => { try { localStorage.setItem('tf-caret-' + p.id, id); } catch {} }, 600);
    let insp = {};
    const editor = new ScriptEditor(app, {
      onCaret: (para) => { updatePicker(para.t); trackScene(para); updateElBar(para.t); rememberCaret(para.id); },
      onChange: () => { refreshAfterEdit(); },
      onType: (t) => updatePicker(t),
      onAddNote: () => { openSide('notes'); setTimeout(() => insp.notes && insp.notes.addNote(), 30); },
      onNotePin: () => openSide('notes'),
    });
    const desk = h('div.desk');
    desk.append(editor.sheet);
    const preview = h('div.preview');
    const findBar = h('div.find-bar', { hidden: true });
    const toolbar = h('div.sc-toolbar');
    main.append(toolbar, findBar, desk, preview);

    /* ---------- toolbar ---------- */
    const navBtn = h('button.btn.ghost.icon.sm', { title: 'Scenes', 'aria-label': 'Scenes', html: icon('list-tree') });
    navBtn.addEventListener('click', () => { listOpen = !listOpen; app.settings.scriptList = listOpen; app.saveSettings(); applyPanes(); fitZoom(); });
    const picker = h('button.el-pick', { 'aria-label': 'Element type' });
    picker.addEventListener('pointerdown', (e) => e.preventDefault());
    picker.addEventListener('click', () => menu(picker, PICKER.map((t) => ({ label: TYPES[t].label, key: TYPES[t].key ? `${MOD}${TYPES[t].key}` : '', on: editor.curId && editor.para(editor.curId)?.t === t, onClick: () => { editor.ed.focus(); editor.setType(t); } }))));
    const fmt = (ic, flag, title) => { const b = h('button.btn.ghost.icon.sm', { title, 'aria-label': title, html: icon(ic) }); b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', () => editor.toggleMark(flag)); return b; };
    const dualBtn = h('button.btn.ghost.icon.sm', { title: `Dual dialogue (${MOD}⇧D)`, html: icon('columns-2') });
    dualBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    dualBtn.addEventListener('click', () => editor.toggleDual());
    const noteBtn = h('button.btn.ghost.icon.sm', { title: `Note on this line (${MOD}⇧N)`, html: icon('message-square-plus') });
    noteBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    noteBtn.addEventListener('click', () => { openSide('notes'); setTimeout(() => insp.notes && insp.notes.addNote(), 30); });
    const findBtn = h('button.btn.ghost.icon.sm', { title: `Find & replace (${MOD}F)`, html: icon('search') });
    findBtn.addEventListener('click', () => openFind());
    const modeSeg = h('div.seg');
    const setMode = (m) => { mode = m; app.settings.scriptMode = m; app.saveSettings(); modeSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === m)); drawMode(); };
    for (const [m, l, ic] of [['write', 'Write', 'pen-line'], ['pages', 'Pages', 'file-text']]) { const b = h(`button${mode === m ? '.on' : ''}`, { title: l, html: icon(ic, 'sm') + `<span class="hide-phone tb-label">${l}</span>` }); b.dataset.m = m; b.addEventListener('click', () => setMode(m)); modeSeg.append(b); }
    const viewBtn = h('button.btn.ghost.sm', { title: 'View options', html: icon('eye') + '<span class="tb-label">View</span>' + icon('chevron-down', 'sm') });
    const setZoom = (z) => { app.settings.scriptZoom = clamp(Math.round(z * 100) / 100, 0.6, 1.8); app.saveSettings(); fitZoom(); if (mode === 'pages') drawMode(); };
    const toggle = (k, after) => () => { app.settings[k] = !app.settings[k]; app.saveSettings(); after && after(); editor.refreshGutterSoon(); };
    viewBtn.addEventListener('click', () => menu(viewBtn, [
      { heading: `Zoom · ${Math.round((app.settings.scriptZoom || 1) * 100)}%` },
      { label: 'Zoom in', icon: 'zoom-in', onClick: () => setZoom((app.settings.scriptZoom || 1) + 0.1) },
      { label: 'Zoom out', icon: 'zoom-out', onClick: () => setZoom((app.settings.scriptZoom || 1) - 0.1) },
      { label: 'Actual size', icon: 'maximize-2', on: (app.settings.scriptZoom || 1) === 1, onClick: () => setZoom(1) },
      { sep: true },
      { label: 'Focus on this scene', icon: 'focus', on: !!app.settings.focusMode, onClick: toggle('focusMode', applyFocus) },
      { label: 'Typewriter scrolling', icon: 'align-center', on: !!app.settings.typewriter, onClick: toggle('typewriter') },
      { label: 'Page breaks', icon: 'minus', on: !!app.settings.showPageBreaks, onClick: toggle('showPageBreaks') },
      { label: 'Element names in margin', icon: 'type', on: !!app.settings.elementLabel, onClick: toggle('elementLabel') },
      { label: 'Scene numbers in margin', icon: 'hash', on: !!app.settings.sceneNumbersInEditor, onClick: toggle('sceneNumbersInEditor') },
      { sep: true },
      { label: 'Title page…', icon: 'file-text', onClick: () => app.dialogs.titlePage() },
      { label: 'Break down the script…', icon: 'split', onClick: async () => { const { breakDown } = await import('./breakdown.js'); breakDown(app); } },
      { label: 'Story settings…', icon: 'sliders-horizontal', onClick: () => app.dialogs.projectSettings() },
    ], { align: 'end' }));
    const sideBtn = h('button.btn.ghost.icon.sm', { title: 'Inspector', html: icon('panel-right') });
    sideBtn.addEventListener('click', () => { sideOpen = !sideOpen; app.settings.scriptSide = sideOpen; app.saveSettings(); applyPanes(); if (sideOpen) drawSide(); fitZoom(); });
    const stats = h('div.sc-stats');
    const moreBtn = h('button.btn.ghost.icon.sm.only-tighter', { title: 'Formatting and tools', html: icon('ellipsis') });
    moreBtn.addEventListener('pointerdown', (e) => e.preventDefault());
    moreBtn.addEventListener('click', () => menu(moreBtn, [
      { label: 'Bold', icon: 'bold', key: `${MOD}B`, onClick: () => editor.toggleMark('b') },
      { label: 'Italic', icon: 'italic', key: `${MOD}I`, onClick: () => editor.toggleMark('i') },
      { label: 'Underline', icon: 'underline', key: `${MOD}U`, onClick: () => editor.toggleMark('u') },
      { sep: true },
      { label: 'Dual dialogue', icon: 'columns-2', key: `${MOD}⇧D`, onClick: () => editor.toggleDual() },
      { label: 'Note on this line', icon: 'message-square-plus', key: `${MOD}⇧N`, onClick: () => { openSide('notes'); setTimeout(() => insp.notes && insp.notes.addNote(), 30); } },
      { label: 'Find and replace', icon: 'search', key: `${MOD}F`, onClick: () => openFind() },
    ]));
    const grpFmt = h('span.tb-grp.hide-tighter', fmt('bold', 'b', `Bold (${MOD}B)`), fmt('italic', 'i', `Italic (${MOD}I)`), fmt('underline', 'u', `Underline (${MOD}U)`), h('span.sep'), dualBtn, noteBtn, findBtn);
    toolbar.append(navBtn, picker, h('span.sep'), grpFmt, moreBtn, h('span.sep'), modeSeg, viewBtn, stats, sideBtn);
    // shed labels, then buttons, when the toolbar runs out of room
    const fitToolbar = () => {
      toolbar.classList.remove('tight', 'tighter');
      if (toolbar.scrollWidth > toolbar.clientWidth + 1) toolbar.classList.add('tight');
      if (toolbar.scrollWidth > toolbar.clientWidth + 1) toolbar.classList.add('tighter');
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitToolbar()) : null;
    if (ro) ro.observe(toolbar);
    function updatePicker(t) {
      const T = TYPES[t] || { label: t };
      picker.innerHTML = `<span>${esc(T.label)}</span><span class="k">${T.key ? MOD + T.key : ''}</span>` + icon('chevron-down', 'sm');
    }
    updatePicker('scene');

    /* ---------- stats ---------- */
    function drawStats() {
      const lay = app.getLayout();
      const scenes = p.script.filter((x) => x.t === 'scene').length;
      const pages = lay.pages.length;
      const lastFill = lay.pages.length ? (lay.pages[lay.pages.length - 1].lines.reduce((a, l) => Math.max(a, l.y), 0) + 1) / lay.lpp : 0;
      const minutes = Math.max(1, Math.round(pages - 1 + lastFill));
      stats.title = `${pages} page${pages === 1 ? '' : 's'} · ${scenes} scene${scenes === 1 ? '' : 's'} · about ${minutes} minute${minutes === 1 ? '' : 's'} of screen time`;
      stats.innerHTML = `<span>${pages} pp</span><span class="tb-label">${scenes} sc</span><span class="tb-label">≈ ${minutes} min</span>`;
    }

    /* ---------- scene navigator ---------- */
    const navList = h('div.list');
    const navCount = h('span.count');
    const addScene = h('button.btn.ghost.icon.sm', { title: 'New scene at the end', html: icon('plus') });
    addScene.addEventListener('click', () => {
      const n = { id: uid('p'), t: 'scene', r: [{ t: '' }] };
      editor.splice(p.script.length, 0, [n, { id: uid('p'), t: 'action', r: [{ t: '' }] }], { id: n.id, off: 0 });
      editor.ed.focus(); editor.reveal(n.id); setTimeout(() => editor.updateAC(true), 50);
    });
    listPane.append(h('div.pane-head', h('h2', 'Scenes'), navCount, addScene), h('div.pane-body', navList));
    function drawNav() {
      const lay = app.getLayout();
      const scenes = scenesOf(p).filter((s) => !s.opening);
      navCount.textContent = scenes.length || '';
      navList.innerHTML = '';
      // the title page sits above scene one, as in Final Draft's page view
      const tp = p.titlePage || {};
      const tpLines = (tp.mode === 'fields' ? tp.fieldsParas : tp.paras) || [];
      const tpText = tpLines.map((x) => (x.r || []).map((r) => r.t).join('')).filter((t) => t.trim());
      const tpLi = h('div.li.tp-li', { tabindex: 0, title: 'Edit the title page' }, h('div', { style: { width: '26px', flex: 'none', display: 'flex', justifyContent: 'flex-end', color: 'var(--ink-3)', paddingTop: '1px' }, html: icon('file-text', 'sm') }),
        h('div.grow', h('div.t', 'Title page'), h('div.m', h('span', tpText.length ? tpText.slice(0, 2).join(' · ').slice(0, 60) : 'Not set up yet'))));
      tpLi.addEventListener('click', () => app.dialogs.titlePage());
      tpLi.addEventListener('keydown', (e) => { if (e.key === 'Enter') app.dialogs.titlePage(); });
      navList.append(tpLi);
      if (!scenes.length) { navList.append(h('p.small.muted', { style: { padding: '12px' } }, 'Scenes appear here as you write scene headings (INT. / EXT.).')); return; }
      const flagCount = new Map();
      for (const f of app.flags) if (f.sev !== 'info') for (const r of f.refs) if (r.k === 'para') { const sc = sceneOfPara(r.id); if (sc) flagCount.set(sc, (flagCount.get(sc) || 0) + 1); }
      for (const s of scenes) {
        const card = cardForScene(p, s.id);
        const st = lay.scenes.get(s.id);
        const li = h(`div.li${curScene === s.id ? '.on' : ''}`, { tabindex: 0 });
        li.dataset.sid = s.id;
        li.append(h('div', { style: { width: '26px', flex: 'none', textAlign: 'right', fontWeight: 750, fontSize: '12.5px', color: 'var(--ink-3)', paddingTop: '1px' } }, String(s.no)),
          h('div.grow',
            h('div.t', { style: { fontFamily: 'var(--mono)', fontSize: '12.5px', textTransform: 'uppercase' } }, card && card.color ? h('span.swatch-dot', { style: { background: `var(--c-${card.color})`, marginRight: '6px' } }) : null, s.heading || 'NEW SCENE'),
            card && (card.title || card.summary) ? h('div.x', card.title ? h('b', card.title + ' ') : null, card.summary || '') : null,
            h('div.m', st ? h('span', `p. ${st.page}`) : null, st ? h('span', eighthsLabel(st.eighths) + ' pg') : null, flagCount.get(s.id) ? h('span', { style: { color: 'var(--warn)' }, html: icon('circle-alert', 'sm') + flagCount.get(s.id) }) : null)));
        li.addEventListener('click', () => { editor.reveal(s.id); if (window.innerWidth <= 900) { listOpen = false; applyPanes(); } });
        li.addEventListener('contextmenu', (e) => { e.preventDefault(); sceneMenu(s, { x: e.clientX, y: e.clientY }); });
        enableDrag(li, s);
        navList.append(li);
      }
    }
    function sceneOfPara(pid) { let cur = null; for (const x of p.script) { if (x.t === 'scene') cur = x.id; if (x.id === pid) return cur; } return null; }
    function sceneMenu(s, at) {
      const card = cardForScene(p, s.id);
      menu(at, [
        { label: 'Go to scene', icon: 'arrow-right', onClick: () => editor.reveal(s.id) },
        { label: 'Edit scene card', icon: 'sticky-note', onClick: () => { editor.reveal(s.id); openSide('scene'); } },
        { heading: 'Colour' },
        ...Object.keys(COLORS).map((c) => ({ label: c[0].toUpperCase() + c.slice(1), on: card && card.color === c, onClick: () => { if (card) { card.color = card.color === c ? '' : c; app.touch('cards'); drawNav(); } } })),
        { sep: true },
        { label: 'Duplicate scene', icon: 'copy', onClick: () => { const all = scenesOf(p).find((x) => x.id === s.id); const block = p.script.slice(all.start, all.end).map((x) => ({ ...cloneP(x), id: uid('p'), src: undefined, sig: undefined })); editor.splice(all.end, 0, block, { id: block[0].id, off: 0 }); } },
        { label: 'Delete scene…', icon: 'trash-2', danger: true, onClick: async () => { const all = scenesOf(p).find((x) => x.id === s.id); if (await confirm({ title: 'Delete this scene?', text: `“${s.heading || 'Untitled'}” and everything in it until the next scene heading. You can undo with ${MOD}Z.`, ok: 'Delete scene', danger: true })) { editor.splice(all.start, all.end - all.start, [], null); } } },
      ]);
    }
    function moveScene(fromId, beforeId) {
      const scenes = scenesOf(p);
      const from = scenes.find((x) => x.id === fromId);
      if (!from || fromId === beforeId) return;
      const block = p.script.slice(from.start, from.end);
      const rest = [...p.script.slice(0, from.start), ...p.script.slice(from.end)];
      let at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length;
      if (at < 0) at = rest.length;
      const next = [...rest.slice(0, at), ...block, ...rest.slice(at)];
      const removed = p.script.map(cloneP);
      p.script.splice(0, p.script.length, ...next);
      editor.pushUndo({ index: 0, removed, inserted: p.script.map(cloneP), selBefore: null, selAfter: { id: fromId, off: 0 }, kind: 'move', t: Date.now() });
      syncCards(p);
      editor.render();
      editor.changed();
      app.touch('script');
      drawNav();
      editor.reveal(fromId);
      toast('Scene moved', { action: 'Undo', onAction: () => editor.undo() });
    }
    function enableDrag(li, s) {
      let timer = null, dragging = false, ghost = null, startY = 0, over = null;
      const start = (e) => {
        dragging = true;
        ghost = li.cloneNode(true); ghost.style.cssText = `position:fixed;left:${li.getBoundingClientRect().left}px;width:${li.offsetWidth}px;z-index:140;pointer-events:none;background:var(--surface);box-shadow:var(--sh-3);opacity:.95;border-radius:10px`;
        document.body.append(ghost); li.style.opacity = '.35';
      };
      li.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        startY = e.clientY;
        if (e.pointerType === 'touch') timer = setTimeout(() => { start(e); try { li.setPointerCapture(e.pointerId); } catch {} navigator.vibrate?.(10); }, 380);
      });
      li.addEventListener('pointermove', (e) => {
        if (!dragging && e.pointerType !== 'touch' && e.buttons === 1 && Math.abs(e.clientY - startY) > 6) { start(e); try { li.setPointerCapture(e.pointerId); } catch {} }
        if (!dragging) { if (timer && Math.abs(e.clientY - startY) > 8) { clearTimeout(timer); timer = null; } return; }
        e.preventDefault();
        ghost.style.top = (e.clientY - 18) + 'px';
        const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('.li[data-sid]');
        navList.querySelectorAll('.drop-mark').forEach((x) => x.classList.remove('drop-mark'));
        over = t && t !== li ? t : null;
        if (over) over.classList.add('drop-mark');
      });
      const end = (e) => {
        clearTimeout(timer); timer = null;
        if (!dragging) return;
        dragging = false; ghost.remove(); li.style.opacity = '';
        navList.querySelectorAll('.drop-mark').forEach((x) => x.classList.remove('drop-mark'));
        if (over) {
          const r = over.getBoundingClientRect();
          const after = e.clientY > r.top + r.height / 2;
          let beforeId = over.dataset.sid;
          if (after) { const next = over.nextElementSibling; beforeId = next ? next.dataset.sid : null; }
          moveScene(s.id, beforeId);
        }
        over = null;
      };
      li.addEventListener('pointerup', end);
      li.addEventListener('pointercancel', end);
    }
    function trackScene(para) {
      const sid = sceneOfPara(para.id);
      if (sid === curScene) return;
      curScene = sid;
      navList.querySelectorAll('.li').forEach((li) => li.classList.toggle('on', li.dataset.sid === sid));
      const on = navList.querySelector('.li.on'); if (on) on.scrollIntoView({ block: 'nearest' });
      applyFocus();
      if (sideOpen && (sideTab === 'scene' || sideTab === 'checks')) drawSide();
      const sc = scenesOf(p).find((x) => x.id === sid);
      app.setTopbar({ crumb: sc ? `Scene ${sc.no}` : '' });
    }
    function applyFocus() {
      const on = app.settings.focusMode;
      editor.sheet.classList.toggle('focus', !!on);
      editor.ed.querySelectorAll('.in-focus').forEach((x) => x.classList.remove('in-focus'));
      if (!on) return;
      const sc = scenesOf(p).find((x) => x.id === curScene) || scenesOf(p)[0];
      if (!sc) return;
      for (let i = sc.start; i < sc.end; i++) { const el = editor.elOf(p.script[i].id); if (el) el.classList.add('in-focus'); }
    }

    /* ---------- inspector ---------- */
    const TABS = [['scene', 'Scene', 'sticky-note'], ['notes', 'Notes', 'message-square'], ['words', 'Words', 'book-a'], ['proof', 'Proof', 'spell-check'], ['read', 'Read', 'volume-2'], ['checks', 'Checks', 'shield-check']];
    function openSide(tab) { sideOpen = true; sideTab = tab; app.settings.scriptSide = true; app.settings.scriptSideTab = tab; app.saveSettings(); applyPanes(); drawSide(); }
    function drawSide() {
      if (!sideOpen) return;
      if (insp.read) insp.read.stop();
      side.innerHTML = '';
      const tabs = h('div.tabs');
      for (const [id, l] of TABS) { const b = h(`button.tab${sideTab === id ? '.on' : ''}`, l); b.addEventListener('click', () => { sideTab = id; app.settings.scriptSideTab = id; app.saveSettings(); drawSide(); }); tabs.append(b); }
      const close = h('button.btn.ghost.icon.sm', { 'aria-label': 'Close inspector', html: icon('x'), style: { marginLeft: 'auto' } });
      close.addEventListener('click', () => { sideOpen = false; app.settings.scriptSide = false; app.saveSettings(); applyPanes(); });
      side.append(h('div.row', { style: { borderBottom: '1px solid var(--line)', paddingRight: '8px' } }, tabs, close));
      tabs.style.borderBottom = '0'; tabs.style.flex = '1';
      const body = h('div.pane-body');
      side.append(body);
      insp = {};
      if (sideTab === 'scene') body.append(scenePanel());
      else if (sideTab === 'notes') { insp.notes = notesPanel(app, editor); body.append(insp.notes.el); }
      else if (sideTab === 'words') {
        insp.words = thesaurusPanel(app, { onPick: (w) => replaceSelectionWith(w) });
        body.append(insp.words.el);
        const s = getSelection();
        const word = s && !s.isCollapsed ? s.toString().trim() : wordAtCaret();
        if (word) insp.words.lookup(word); else insp.words.focus();
      } else if (sideTab === 'proof') {
        const getItems = (scope) => {
          const sc = scenesOf(p).find((x) => x.id === curScene);
          const range = scope === 'all' || !sc ? [0, p.script.length] : [sc.start, sc.end];
          return p.script.slice(range[0], range[1]).map((x) => ({ id: x.id, text: paraText(x), kind: ['dialogue', 'paren', 'lyrics'].includes(x.t) ? (x.lang ? 'skip' : 'dialogue') : ['scene', 'character', 'transition', 'shot'].includes(x.t) ? 'skip' : 'action', reveal: (a, b) => { editor.reveal(x.id); editor.setCaret(x.id, a, x.id, b); editor.flash(x.id, a, b); } }));
        };
        getItems.multiScope = true;
        insp.proof = proofPanel(app, { getItems, apply: (item, a, b, sg) => { const para = editor.para(item.id); if (!para) return; editor.replaceInPara(para, a, b, sg, a + sg.length); } });
        body.append(insp.proof.el);
        insp.proof.run();
      } else if (sideTab === 'read') { insp.read = tableReadPanel(app, editor); body.append(insp.read.el); }
      else if (sideTab === 'checks') { const sc = scenesOf(p).find((x) => x.id === curScene); body.append(checksPanel(app, { sceneId: curScene, scenePids: sc ? p.script.slice(sc.start, sc.end).map((x) => x.id) : [] }).el); }
    }
    function wordAtCaret() {
      const s = editor.getSel(); if (!s) return '';
      const t = paraText(editor.para(s.pid));
      let a = s.off, b = s.off;
      while (a > 0 && /[\p{L}'’-]/u.test(t[a - 1])) a--;
      while (b < t.length && /[\p{L}'’-]/u.test(t[b])) b++;
      return t.slice(a, b);
    }
    function replaceSelectionWith(w) {
      const s = editor.getSel();
      if (!s) { navigator.clipboard?.writeText(w); toast(`Copied “${w}”`); return; }
      const para = editor.para(s.pid);
      if (!s.collapsed && !s.multi) { editor.replaceInPara(para, s.start.off, s.end.off, w, s.start.off + w.length); return; }
      const t = paraText(para); let a = s.off, b = s.off;
      while (a > 0 && /[\p{L}'’-]/u.test(t[a - 1])) a--;
      while (b < t.length && /[\p{L}'’-]/u.test(t[b])) b++;
      if (a === b) { editor.replaceInPara(para, s.off, s.off, w, s.off + w.length); return; }
      editor.replaceInPara(para, a, b, w, a + w.length);
    }
    function scenePanel() {
      const box = h('div.insp-body');
      const sc = scenesOf(p).find((x) => x.id === curScene);
      if (!sc || sc.opening) { box.append(h('p.small.muted', 'Put the cursor in a scene to see and edit its card: summary, characters, story date, status and beat.')); return box; }
      syncCards(p);
      const card = cardForScene(p, sc.id);
      const lay = app.getLayout();
      const st = lay.scenes.get(sc.id);
      const T = (key, label, rows = 2, ph = '') => {
        const ta = h('textarea.textarea.auto-grow', { rows, placeholder: ph }); ta.value = card[key] || '';
        ta.addEventListener('input', () => { card[key] = ta.value; app.touch('cards', { silent: true }); drawNavSoon(); });
        autoGrow(ta);
        return h('div.field', h('label', label), ta);
      };
      box.append(h('div', h('div.small.muted', `Scene ${sc.no}${st ? ` · page ${st.page} · ${eighthsLabel(st.eighths)} pg` : ''}`), h('div', { style: { font: '700 13px var(--mono)', textTransform: 'uppercase', marginTop: '4px' } }, sc.heading || 'Untitled scene')));
      box.append(T('title', 'Card title', 1, 'A short name for this scene'), T('summary', 'Summary', 3, 'What happens, and why it matters'));
      // status & colour
      const status = h('select.select', ...STATUSES.map((s) => h('option', { value: s.id, selected: card.status === s.id || null }, s.label)));
      status.addEventListener('change', () => { card.status = status.value; app.touch('cards'); });
      const colors = h('div.row', { style: { flexWrap: 'wrap', gap: '6px' } });
      for (const c of ['', ...Object.keys(COLORS)]) {
        const b = h('button', { title: c || 'No colour', style: { width: '24px', height: '24px', borderRadius: '50%', border: card.color === c ? '2px solid var(--ink)' : '1px solid var(--line-2)', background: c ? `var(--c-${c})` : 'var(--surface)' } });
        b.addEventListener('click', () => { card.color = c; app.touch('cards'); drawNav(); drawSide(); });
        colors.append(b);
      }
      box.append(h('div.grid2', { style: { gridTemplateColumns: '1fr', gap: '12px' } }, h('div.field', h('label', 'Status'), status), h('div.field', h('label', 'Colour'), colors)));
      // story time
      const date = h('input.input', { type: 'date', value: card.date || '' });
      date.addEventListener('change', () => { card.date = date.value; app.touch('cards'); });
      const time = h('input.input', { type: 'time', value: card.time || '' });
      time.addEventListener('change', () => { card.time = time.value; app.touch('cards'); });
      const fb = h('input.switch', { type: 'checkbox' }); fb.checked = !!card.flashback;
      fb.addEventListener('change', () => { card.flashback = fb.checked; app.touch('cards'); });
      box.append(h('div.field', h('label', 'Story date and time'), h('div.row', date, time)), h('label.row.small', fb, 'Flashback or out of order'));
      // beat
      const beat = h('select.select', h('option', { value: '' }, 'No beat'), ...p.beats.items.map((b) => h('option', { value: b.id, selected: card.beat === b.id || null }, b.name)));
      beat.addEventListener('change', () => { card.beat = beat.value; app.touch('cards'); });
      box.append(h('div.field', h('label', 'Beat'), beat));
      // characters in scene
      const speakers = [...new Set(p.script.slice(sc.start, sc.end).filter((x) => x.t === 'character').map((x) => baseCue(paraText(x))))];
      const chips = h('div.tags');
      for (const sp of speakers) { const c = characterForCue(p, sp); chips.append(h('button.chip', { onclick: () => c ? app.open('characters', c.id) : null }, c ? (c.name || sp) : sp)); }
      for (const cid of card.chars || []) { const c = p.characters.find((x) => x.id === cid); if (c && !speakers.includes((c.cue || c.name || '').toUpperCase())) chips.append(h('span.chip.on', c.name || c.cue, h('button.x', { html: icon('x', 'sm'), onclick: () => { card.chars = card.chars.filter((x) => x !== cid); app.touch('cards'); drawSide(); } }))); }
      const addC = h('button.chip', { html: icon('plus') + 'Add' });
      addC.addEventListener('click', () => menu(addC, p.characters.filter((c) => !(card.chars || []).includes(c.id)).map((c) => ({ label: c.name || c.cue, onClick: () => { card.chars = [...(card.chars || []), c.id]; app.touch('cards'); drawSide(); } })).concat(p.characters.length ? [] : [{ label: 'No characters yet', disabled: true }])));
      chips.append(addC);
      box.append(h('div.field', h('label', 'In this scene'), chips, h('div.hint', 'Speakers are detected from the script. Add silent presences by hand.')));
      box.append(T('notes', 'Scene notes', 2, 'Purpose, subtext, what changes'));
      box.append(clipsPanel(app, (to) => to.kind === 'card' && to.id === card.id, { onChange: drawSide }));
      return box;
    }
    const drawNavSoon = debounce(() => drawNav(), 500);

    /* ---------- find & replace ---------- */
    let findState = { q: '', i: 0, hits: [] };
    function openFind() {
      findBar.hidden = false;
      findBar.innerHTML = '';
      const q = h('input.input', { type: 'search', placeholder: 'Find in script', value: findState.q });
      const r = h('input.input', { placeholder: 'Replace with' });
      const caseT = h('button.btn.ghost.sm', { title: 'Match case' }, 'Aa');
      const wordT = h('button.btn.ghost.sm', { title: 'Whole words', html: icon('whole-word', 'sm') });
      let matchCase = false, whole = false;
      caseT.addEventListener('click', () => { matchCase = !matchCase; caseT.classList.toggle('on', matchCase); run(); });
      wordT.addEventListener('click', () => { whole = !whole; wordT.classList.toggle('on', whole); run(); });
      const n = h('span.n');
      const prev = h('button.btn.ghost.icon.sm', { 'aria-label': 'Previous', html: icon('chevron-up') });
      const next = h('button.btn.ghost.icon.sm', { 'aria-label': 'Next', html: icon('chevron-down') });
      const rep = h('button.btn.sm', 'Replace');
      const repAll = h('button.btn.sm', 'All');
      const close = h('button.btn.ghost.icon.sm', { 'aria-label': 'Close find', html: icon('x') });
      findBar.append(h('div.search', { html: icon('search') }, q), caseT, wordT, n, prev, next, r, rep, repAll, close);
      const run = () => {
        findState.q = q.value;
        findState.hits = [];
        if (CSS.highlights) { CSS.highlights.delete('tf-find'); CSS.highlights.delete('tf-find-cur'); }
        if (!q.value) { n.textContent = ''; return; }
        const esc2 = q.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(whole ? `(?<![\\p{L}\\p{N}])${esc2}(?![\\p{L}\\p{N}])` : esc2, matchCase ? 'gu' : 'giu');
        for (const para of p.script) { const t = paraText(para); let m; re.lastIndex = 0; while ((m = re.exec(t))) { findState.hits.push({ id: para.id, a: m.index, b: m.index + m[0].length }); if (!m[0].length) re.lastIndex++; } }
        if (CSS.highlights) CSS.highlights.set('tf-find', new Highlight(...findState.hits.map((x) => editor.rangeFor(x.id, x.a, x.b)).filter(Boolean)));
        findState.i = Math.min(findState.i, Math.max(0, findState.hits.length - 1));
        n.textContent = findState.hits.length ? `${findState.i + 1} of ${findState.hits.length}` : 'No matches';
        show();
      };
      const show = () => {
        const x = findState.hits[findState.i];
        if (!x) return;
        n.textContent = `${findState.i + 1} of ${findState.hits.length}`;
        const el = editor.elOf(x.id); if (el) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const rg = editor.rangeFor(x.id, x.a, x.b);
        if (rg && CSS.highlights) CSS.highlights.set('tf-find-cur', new Highlight(rg));
      };
      const go = (d) => { if (!findState.hits.length) return; findState.i = (findState.i + d + findState.hits.length) % findState.hits.length; show(); };
      q.addEventListener('input', debounce(run, 150));
      q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); });
      prev.addEventListener('click', () => go(-1)); next.addEventListener('click', () => go(1));
      rep.addEventListener('click', () => { const x = findState.hits[findState.i]; if (!x) return; const para = editor.para(x.id); editor.replaceInPara(para, x.a, x.b, r.value, x.a + r.value.length); run(); });
      repAll.addEventListener('click', () => {
        if (!findState.hits.length) return;
        const byPara = new Map();
        for (const x of findState.hits) { if (!byPara.has(x.id)) byPara.set(x.id, []); byPara.get(x.id).push(x); }
        const removed = p.script.map(cloneP);
        for (const [id, hits] of byPara) { const para = editor.para(id); for (const x of hits.sort((a, b) => b.a - a.a)) para.r = replaceRange(para.r, x.a, x.b, r.value); }
        editor.pushUndo({ index: 0, removed, inserted: p.script.map(cloneP), selBefore: null, selAfter: null, kind: 'replace', t: Date.now() });
        const count = findState.hits.length;
        editor.render(); editor.changed(); run();
        toast(`Replaced ${count} match${count === 1 ? '' : 'es'}`, { action: 'Undo', onAction: () => editor.undo() });
      });
      close.addEventListener('click', closeFind);
      setTimeout(() => { q.focus(); q.select(); }, 20);
      if (q.value) run();
    }
    function closeFind() { findBar.hidden = true; if (CSS.highlights) { CSS.highlights.delete('tf-find'); CSS.highlights.delete('tf-find-cur'); } editor.ed.focus(); }

    /* ---------- zoom to fit ---------- */
    function fitZoom() {
      const user = app.settings.scriptZoom || 1;
      if (compact()) { editor.sheet.style.setProperty('--z', 1); return; }
      const avail = desk.clientWidth - 40;
      const natural = 85 * 0.6 * 16; // 85 characters of 16 px Courier
      const z = avail > 200 ? Math.min(user, Math.max(0.55, avail / natural)) : user;
      editor.sheet.style.setProperty('--z', Math.round(z * 1000) / 1000);
      editor.refreshGutterSoon();
    }

    /* ---------- modes ---------- */
    function drawMode() {
      desk.hidden = mode !== 'write';
      preview.hidden = mode !== 'pages';
      if (mode === 'pages') {
        const avail = preview.clientWidth - 40;
        const z = Math.min(1.25, Math.max(0.35, avail / (8.5 * 96))) * (app.settings.scriptZoom || 1);
        renderPages(app, preview, { zoom: z });
        preview.querySelectorAll('.ln[data-pid]').forEach((el) => el.addEventListener('dblclick', () => { setMode('write'); setTimeout(() => editor.reveal(el.dataset.pid), 50); }));
      }
      const isCompact = compact();
      editor.sheet.classList.toggle('compact', isCompact);
    }

    /* ---------- mobile element bar ---------- */
    const elBar = h('div.el-bar');
    for (const t of ['scene', 'action', 'character', 'paren', 'dialogue', 'transition', 'shot']) {
      const b = h('button', TYPES[t].short);
      b.dataset.t = t;
      b.addEventListener('pointerdown', (e) => e.preventDefault());
      b.addEventListener('click', () => editor.setType(t));
      elBar.append(b);
    }
    const undoB = h('button', { html: icon('undo-2', 'sm') }); undoB.addEventListener('pointerdown', (e) => e.preventDefault()); undoB.addEventListener('click', () => editor.undo());
    elBar.append(undoB);
    document.body.append(elBar);
    function updateElBar(t) { elBar.querySelectorAll('button[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t)); }
    const vv = window.visualViewport;
    function placeElBar() {
      const show = compact() && document.activeElement === editor.ed;
      elBar.classList.toggle('show', show);
      if (!show) return;
      const bottom = vv ? (window.innerHeight - (vv.height + vv.offsetTop)) : 0;
      elBar.style.bottom = Math.max(0, bottom) + 'px';
    }
    vv && vv.addEventListener('resize', placeElBar);
    vv && vv.addEventListener('scroll', placeElBar);
    editor.ed.addEventListener('focus', placeElBar);
    editor.ed.addEventListener('blur', () => setTimeout(placeElBar, 100));

    /* ---------- refresh on edits ---------- */
    const refreshAfterEdit = debounce(() => {
      app.getLayout();
      drawStats();
      drawNav();
      editor.refreshGutter();
      if (mode === 'pages') drawMode();
    }, 350);
    const offChange = app.bus.on('change', (scope) => { if (scope === 'cards') drawNavSoon(); });
    const offBack = app.bus.on('back', () => { if (sideOpen && window.innerWidth <= 1180) { sideOpen = false; applyPanes(); return; } listOpen = !listOpen; applyPanes(); });
    const offFlags = app.bus.on('flags', () => { editor.applyFlags(); drawNav(); if (sideOpen && sideTab === 'checks') drawSide(); });
    const offSettings = app.bus.on('settings', () => { editor.ed.spellcheck = !!app.settings.spellcheck; editor.refreshGutterSoon(); });
    const onKey = (e) => {
      if (modKey(e) && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openFind(); }
      if (modKey(e) && e.altKey && e.code === 'KeyT') { e.preventDefault(); openSide('words'); }
    };
    document.addEventListener('keydown', onKey);
    const onResize = debounce(() => { applyPanes(); drawMode(); fitZoom(); placeElBar(); }, 150);
    window.addEventListener('resize', onResize);

    app.inspector = { lookup: (w) => { openSide('words'); setTimeout(() => insp.words && insp.words.lookup(w), 20); } };

    applyPanes();
    drawMode();
    fitZoom();
    drawStats();
    drawNav();
    drawSide();
    applyFocus();
    // initial caret / reveal
    const pf = app.pendingFocus;
    if (pf && pf.k === 'para') { app.pendingFocus = null; setTimeout(() => { editor.reveal(pf.id, { term: pf.term }); }, 80); }
    else if (route.sub && editor.para(route.sub)) setTimeout(() => editor.reveal(route.sub), 80);
    else {
      let last = null;
      try { last = localStorage.getItem('tf-caret-' + p.id); } catch {}
      if (last && editor.para(last)) setTimeout(() => editor.reveal(last), 80);
      else if (!isTouch) setTimeout(() => {
        const blank = p.script.length <= 3 ? p.script.find((x) => !paraText(x)) : null;
        const first = blank || p.script[0];
        if (first) { editor.ed.focus({ preventScroll: true }); editor.setCaret(first.id, blank ? 0 : 0); }
      }, 60);
    }
    if (!p.script.some((x) => paraText(x).trim())) setTimeout(() => { const first = p.script[0]; if (first && first.t === 'scene') editor.updateAC(true); }, 300);
    app.setTopbar({ crumb: 'Script' });

    return {
      update(r) { route = r; const pf2 = app.pendingFocus; if (pf2 && pf2.k === 'para') { app.pendingFocus = null; editor.reveal(pf2.id, { term: pf2.term }); } else if (r.sub && editor.para(r.sub)) editor.reveal(r.sub); },
      destroy() { if (insp.read) insp.read.stop(); ro && ro.disconnect(); editor.destroy(); elBar.remove(); offChange(); offBack(); offFlags(); offSettings(); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', onResize); vv && vv.removeEventListener('resize', placeElBar); vv && vv.removeEventListener('scroll', placeElBar); app.inspector = null; if (CSS.highlights) ['tf-find', 'tf-find-cur', 'tf-flag', 'tf-conflict', 'tf-read'].forEach((k) => CSS.highlights.delete(k)); },
      editor,
    };
  },
};
