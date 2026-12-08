// Notebook: Evernote-style notes with folders, tags, free-writing and filing to the story.
import { logEvent } from '../core/activity.js';
import { h, esc, uid, fmtDate, relTime, debounce, fuzzy, excerpt, wordCount, isTouch, isIOS, pickFiles, readFile, sanitize, deliverFile, safeName, MOD, plain } from '../core/util.js';
import { INBOX_ID, noteTitle, entities as projectEntities } from '../core/model.js';
import { icon } from '../ui/icons.js';
import { richText } from '../ui/richtext.js';
import { menu, prompt, confirm, toast, modal, foot, emptyState } from '../ui/ui.js';
import { fileTo, clipsPanel } from './filing.js';
import * as db from '../core/db.js';
import { developNotes, undevelopedNotes } from './develop.js';
import { resizeImage } from '../core/util.js';
import { noteRenames } from '../core/sync.js';
import { saveVersion, versions as noteVersions } from '../core/history.js';
import { wordDiff } from '../core/diff.js';
import { setFocus, renameChoice, partnerOn } from './partner.js';
import { sessionChip } from './session.js';

export function newNote(fields = {}) {
  return { id: uid('n'), title: '', html: '<p><br></p>', text: '', words: 0, created: Date.now(), updated: Date.now(), tags: [], folder: '', pinned: false, superseded: false, ...fields };
}

export default {
  mount(app, host, route) {
    const p = app.project;
    const isInbox = p.id === INBOX_ID;
    const view = h('div.view');
    host.append(view);
    let filter = { q: '', folder: 'all', tag: '' };
    let current = null, editor = null, attHost = null;

    const listPane = h('div.pane-list');
    const mainPane = h('div.pane-main');
    view.append(listPane, mainPane);

    /* ---------- list ---------- */
    const search = h('input.input', { type: 'search', placeholder: 'Search notes' });
    search.addEventListener('input', debounce(() => { filter.q = search.value; drawList(); }, 120));
    const addBtn = h('button.btn.primary.icon.sm', { title: `New note`, 'aria-label': 'New note', html: icon('plus') });
    addBtn.addEventListener('click', () => createNote());
    const moreBtn = h('button.btn.ghost.icon.sm', { 'aria-label': 'Notebook options', html: icon('ellipsis') });
    moreBtn.addEventListener('click', () => menu(moreBtn, [
      { heading: 'Sort by' },
      { label: 'Last edited', on: app.settings.sortNotes === 'updated', onClick: () => { app.settings.sortNotes = 'updated'; app.saveSettings(); drawList(); } },
      { label: 'Date created', on: app.settings.sortNotes === 'created', onClick: () => { app.settings.sortNotes = 'created'; app.saveSettings(); drawList(); } },
      { label: 'Last opened', on: app.settings.sortNotes === 'opened', onClick: () => { app.settings.sortNotes = 'opened'; app.saveSettings(); drawList(); } },
      { label: 'Title', on: app.settings.sortNotes === 'title', onClick: () => { app.settings.sortNotes = 'title'; app.saveSettings(); drawList(); } },
      { sep: true },
      ...(isInbox ? [] : [{ label: `Develop notes with something new (${undevelopedNotes(p).length})`, icon: 'aperture', disabled: !undevelopedNotes(p).length || null, onClick: () => developNotes(app, undevelopedNotes(p), { onDone: () => { drawList(); if (current) drawEditor(); } }) }, { sep: true }]),
      { label: 'Import notes…', icon: 'upload', onClick: () => importNotes() },
      { label: 'Export all notes (Word)', icon: 'file-down', onClick: () => app.exports.notesDocx(p.notes) },
      { label: 'Export all notes (Markdown)', icon: 'file-down', onClick: () => exportMarkdown(p.notes) },
      { sep: true }, { label: 'New checklist', icon: 'list-checks', onClick: () => createNote({ title: 'List', html: '<ul data-check><li><br></li></ul>' }) }, { label: 'New folder…', icon: 'folder-plus', onClick: () => newFolder() },
    ], { align: 'end' }));
    const count = h('span.count');
    const folderBar = h('div.folders');
    const list = h('div.list');
    listPane.append(
      h('div.pane-head', h('h2', isInbox ? 'Ideas' : 'Notebook'), count, moreBtn, addBtn),
      h('div', { style: { padding: '0 14px 10px' } }, h('div.search', { html: icon('search') }, search)),
      folderBar,
      h('div.pane-body', list),
    );

    function notes() {
      let ns = p.notes.filter((n) => !n.deleted);
      if (filter.folder === 'pinned') ns = ns.filter((n) => n.pinned);
      else if (filter.folder === 'superseded') ns = ns.filter((n) => n.superseded);
      else if (filter.folder !== 'all') ns = ns.filter((n) => n.folder === filter.folder);
      if (filter.tag) ns = ns.filter((n) => (n.tags || []).includes(filter.tag));
      if (filter.q) ns = ns.map((n) => ({ n, s: fuzzy(filter.q, noteTitle(n) + ' ' + (n.text || '') + ' ' + (n.tags || []).join(' ')) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.n);
      else {
        const k = app.settings.sortNotes;
        ns.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (k === 'title' ? noteTitle(a).localeCompare(noteTitle(b)) : (b[k] || 0) - (a[k] || 0)));
      }
      return ns;
    }
    function drawFolders() {
      folderBar.innerHTML = '';
      const chip = (id, label, ic) => {
        const b = h(`button.chip${filter.folder === id ? '.on' : ''}`, { html: (ic ? icon(ic) : '') + esc(label) });
        b.addEventListener('click', () => { filter.folder = id; drawFolders(); drawList(); });
        if (!['all', 'pinned', 'superseded'].includes(id)) b.addEventListener('contextmenu', (e) => { e.preventDefault(); folderMenu(id, b); });
        return b;
      };
      folderBar.append(chip('all', 'All'), chip('pinned', 'Pinned', 'pin'));
      for (const f of p.folders || []) { const c = chip(f.id, f.name, 'folder'); const n = p.notes.filter((x) => !x.deleted && x.folder === f.id).length; if (n) c.append(h('span', { style: { opacity: 0.6, marginLeft: '2px' } }, String(n))); folderBar.append(c); }
      const addF = h('button.chip', { title: 'New folder', 'aria-label': 'New folder', html: icon('folder-plus') });
      addF.addEventListener('click', () => newFolder());
      if (p.notes.some((n) => n.superseded)) folderBar.append(chip('superseded', 'Superseded', 'history'));
      const tags = [...new Set(p.notes.flatMap((n) => n.tags || []))].sort();
      for (const t of tags.slice(0, 30)) {
        const b = h(`button.chip${filter.tag === t ? '.on' : ''}`, '#' + t);
        b.addEventListener('click', () => { filter.tag = filter.tag === t ? '' : t; drawFolders(); drawList(); });
        folderBar.append(b);
      }
      folderBar.append(addF);
    }
    function folderMenu(id, anchor) {
      const f = p.folders.find((x) => x.id === id);
      menu(anchor, [
        { label: 'Rename folder…', icon: 'pencil', onClick: async () => { const n = await prompt({ title: 'Rename folder', value: f.name }); if (n) { f.name = n.trim(); app.touch('notes'); drawFolders(); } } },
        { label: 'Delete folder', icon: 'trash-2', danger: true, onClick: () => { p.folders = p.folders.filter((x) => x.id !== id); p.notes.forEach((n) => { if (n.folder === id) n.folder = ''; }); filter.folder = 'all'; app.touch('notes'); drawFolders(); drawList(); } },
      ]);
    }
    async function newFolder() {
      const n = await prompt({ title: 'New folder', placeholder: 'e.g. Research, Dreams, Dialogue' });
      if (!n || !n.trim()) return;
      p.folders.push({ id: uid('f'), name: n.trim() });
      app.touch('notes'); drawFolders();
    }
    function drawList() {
      const ns = notes();
      count.textContent = ns.length || '';
      list.innerHTML = '';
      if (!ns.length) {
        list.append(h('div.empty', { style: { height: 'auto', padding: '40px 16px' } }, h('p', filter.q ? 'No notes match.' : isInbox ? 'No ideas yet. Catch one from the Library or press +.' : 'No notes yet.')));
        return;
      }
      for (const n of ns) {
        const li = h(`div.li${current && current.id === n.id ? '.on' : ''}${n.superseded ? '.superseded' : ''}`, { tabindex: 0 });
        li.append(h('div.grow',
          h('div.t', n.pinned ? h('span.pin', { html: icon('pin', 'sm') }) : null, ' ', noteTitle(n)),
          h('div.x', excerpt((n.text || '').replace(noteTitle(n), ''), 160) || (n.scan ? 'A handwritten page, to type up' : 'Empty note')),
          h('div.m', h('span', fmtDate(n.updated, true)), n.folder ? h('span', '· ' + ((p.folders || []).find((f) => f.id === n.folder)?.name || '')) : null, ...(n.tags || []).slice(0, 3).map((t) => h('span', '#' + t)), clipCount(n) ? h('span', { title: 'Passages filed from this note', html: icon('arrow-right', 'sm') + clipCount(n) }) : null, (n.attachments || []).length ? h('span', { title: 'Attachments', html: icon('paperclip', 'sm') + n.attachments.length }) : null)));
        li.addEventListener('click', () => openNote(n.id));
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter') openNote(n.id); });
        li.addEventListener('contextmenu', (e) => { e.preventDefault(); noteMenu(n, { x: e.clientX, y: e.clientY }); });
        list.append(li);
      }
    }
    const clipCount = (n) => (p.clips || []).filter((c) => c.from && c.from.noteId === n.id).length;

    /* ---------- editor ---------- */
    let base = null; // the note as it was when opened: for history and for noticing renames
    function closeCurrent() {
      if (editor) { editor.flush && editor.flush(); editor.destroy(); editor = null; }
      if (current && base && base.id === current.id && base.html !== current.html && !isInbox) saveVersion(p.id, current, { html: base.html, text: base.text, words: base.words, at: base.at }).catch(console.warn);
      base = null;
    }
    function openNote(id, focus = false) {
      closeCurrent();
      current = p.notes.find((n) => n.id === id) || null;
      if (current) {
        base = { id: current.id, html: current.html, text: current.text, words: current.words, at: current.updated, renameText: current.text };
        // opened, like Evernote and Google Docs keep: not an edit, so the story isn't marked changed
        if (Date.now() - (current.opened || 0) > 60000) current.opens = (current.opens || 0) + 1;
        current.opened = Date.now();
        app.touchQuiet();
      }
      if (route.sub !== id) history.replaceState(null, '', isInbox ? `#/ideas/${id}` : `#/p/${p.id}/notebook/${encodeURIComponent(id)}`);
      route.sub = id;
      view.classList.add('detail');
      drawList();
      drawEditor(focus);
    }
    function drawEditor(focus) {
      if (editor) { editor.destroy(); editor = null; }
      mainPane.innerHTML = '';
      if (!current) {
        mainPane.append(emptyState({ icon: isInbox ? 'lightbulb' : 'notebook-pen', title: isInbox ? 'Your ideas, all in one place' : 'Write freely, then develop it', text: isInbox ? 'Ideas live here until they become stories. When one’s ready, turn it into a new story or move it into one you’re writing (the ••• menu on the note), and Develop it there.' : 'Free-write here, or paste in something from Notes or Evernote. When there’s something in it, press Develop: Type Fool suggests where each passage belongs, and the writing partner asks what it leaves open.', actions: [h('button.btn.primary', { onclick: () => createNote(), html: icon('plus') + 'New note' }), h('button.btn', { onclick: () => importNotes(), html: icon('upload') + 'Import notes' })] }));
        app.setTopbar({ crumb: '' });
        return;
      }
      const n = current;
      const titleEl = h('textarea.doc-title', { rows: 1, placeholder: 'Title' });
      titleEl.value = n.title || '';
      const fitTitle = () => { titleEl.style.height = 'auto'; titleEl.style.height = titleEl.scrollHeight + 'px'; };
      titleEl.addEventListener('input', () => { n.title = titleEl.value; n.updated = Date.now(); fitTitle(); app.touch('notes', { silent: true }); drawListSoon(); app.setTopbar({ crumb: noteTitle(n) }); });
      titleEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); editor.focus(false); } });
      const meta = h('div.doc-meta');
      const drawMeta = () => {
        meta.innerHTML = '';
        const edited = h('button.linkish.meta-link', { title: 'See earlier versions', onclick: () => { editor && editor.flush(); noteHistory(n); } }, `Edited ${relTime(n.updated)}`);
        meta.append(h('span', `Created ${fmtDate(n.created, true)}`), h('span', '·'), edited, h('span', '·'), h('span.words', `${n.words || 0} words`));
        if (!isInbox) {
          const fb = h('button.chip', { html: icon('folder') + esc((p.folders || []).find((f) => f.id === n.folder)?.name || 'No folder') });
          fb.addEventListener('click', () => menu(fb, [{ label: 'No folder', on: !n.folder, onClick: () => { n.folder = ''; app.touch('notes'); drawMeta(); drawList(); } }, ...(p.folders || []).map((f) => ({ label: f.name, on: n.folder === f.id, onClick: () => { n.folder = f.id; app.touch('notes'); drawMeta(); drawList(); } })), { sep: true }, { label: 'New folder…', icon: 'plus', onClick: newFolder }]));
          meta.append(fb);
        }
        for (const t of n.tags || []) {
          const c = h('span.chip', '#' + t, h('button.x', { 'aria-label': 'Remove tag', html: icon('x', 'sm'), onclick: () => { n.tags = n.tags.filter((x) => x !== t); app.touch('notes'); drawMeta(); drawFolders(); drawList(); } }));
          meta.append(c);
        }
        const tb = h('button.chip', { html: icon('tag') + 'Tag' });
        tb.addEventListener('click', async () => { const t = await prompt({ title: 'Add tags', placeholder: 'e.g. act2, research, dialogue', hint: 'Separate several tags with commas.' }); if (t) { n.tags = [...new Set([...(n.tags || []), ...t.split(',').map((x) => x.trim().replace(/^#/, '')).filter(Boolean)])]; app.touch('notes'); drawMeta(); drawFolders(); drawList(); } });
        meta.append(tb);
        if (n.superseded) meta.append(h('span.chip.warn', { html: icon('history') + 'Superseded' }));
        if (!isInbox) {
          const hb = h('button.chip', { 'aria-label': 'History: earlier versions of this note', 'data-tip': 'history', html: icon('history') + 'History' });
          hb.addEventListener('click', () => { editor && editor.flush(); noteHistory(n); });
          noteVersions(n.id).then((vs) => { if (vs.length) hb.innerHTML = icon('history') + `History · ${vs.length}`; }).catch(() => {});
          meta.append(hb);
        }
      };
      drawMeta();
      const fwBtn = h('button.btn.ghost.sm', { 'aria-label': 'Free-write', 'data-tip': 'freewrite', html: icon('maximize-2') + '<span class="hide-phone">Free-write</span>' });
      fwBtn.addEventListener('click', () => freeWrite(n));
      const pinBtn = h(`button.btn.ghost.icon.sm${n.pinned ? '.on' : ''}`, { title: n.pinned ? 'Pinned. Click to unpin' : 'Pin to the top', 'aria-pressed': String(!!n.pinned), html: icon('pin') });
      pinBtn.addEventListener('click', () => { n.pinned = !n.pinned; app.touch('notes'); drawEditor(); drawList(); });
      const more = h('button.btn.ghost.icon.sm', { 'aria-label': 'Note options', html: icon('ellipsis') });
      more.addEventListener('click', () => noteMenu(n, more));
      const sortBtn = h('button.btn.sm.develop-btn', { 'aria-label': 'Develop: file what this note says into the story', 'data-tip': 'develop', html: icon('aperture') + '<span class="hide-phone">Develop</span>' });
      sortBtn.addEventListener('click', () => { editor && editor.flush(); developNotes(app, [n], { onDone: () => { drawEditor(); drawList(); } }); });
      const attachBtn = h('button.btn.ghost.icon.sm', { title: 'Attach a photo, file or voice note', 'aria-label': 'Attach', html: icon('paperclip') });
      attachBtn.addEventListener('pointerdown', (e) => e.preventDefault());
      attachBtn.addEventListener('click', () => menu(attachBtn, [
        { label: 'Photo or image…', icon: 'image', onClick: async () => { const fs = await pickFiles({ accept: 'image/*', multiple: true }); for (const f of fs) { const url = await resizeImage(f, 1600); editor.insertHTML(`<img src="${url}" alt=""><p><br></p>`); } } },
        { label: 'Handwritten page, to type up…', icon: 'pen-line', onClick: () => addPages(n) },
        { label: 'File: PDF, audio, video, document…', icon: 'file', onClick: async () => { const fs = await pickFiles({ multiple: true }); if (fs.length) addAttachments(n, fs); } },
        { label: 'Record a voice note', icon: 'mic', disabled: !(navigator.mediaDevices && typeof MediaRecorder !== 'undefined') || null, onClick: () => recordAudio(n) },
      ]));
      editor = richText({
        html: n.html, toolbar: !isTouch || window.innerWidth > 700, placeholder: isInbox ? 'Write the idea down. Shape it later.' : 'Write. Don’t judge it yet. Type @ to mention a character, place or scene.',
        entities: isInbox ? null : () => projectEntities(p), focusDim: app.settings.focusMode,
        extraTools: isInbox ? [attachBtn, fwBtn, pinBtn, more] : [sortBtn, attachBtn, fwBtn, pinBtn, more],
        onChange(html, text) { n.html = html; n.text = text; n.words = wordCount(text); n.updated = Date.now(); app.touch('notes', { silent: true }); drawListSoon(); if (text.trim()) mainPane.querySelector('.scan-help')?.remove(); const w = meta.querySelector('.words'); if (w) w.textContent = `${n.words} words`; watchRenames(); keepVersions(); },
        onMention: (ref) => app.reveal({ k: ref.kind === 'scene' ? 'para' : ref.kind, id: ref.id }),
        onClip: isInbox ? null : (range, text) => fileTo(app, { note: n, range, text, onDone: () => { n.html = editor.getHTML(); app.touch('notes'); drawList(); drawClips(); } }),
        onClipClick: (cid) => { const c = (p.clips || []).find((x) => x.id === cid); if (c) showClip(c); },
        onLookup: (w) => app.lookup(w),
      });
      const clipsBox = h('div');
      const drawClips = () => {
        clipsBox.innerHTML = '';
        const mine = (p.clips || []).filter((c) => c.from && c.from.noteId === n.id);
        if (!mine.length) return;
        clipsBox.append(h('div.section-title', `Filed from this note (${mine.length})`));
        for (const c of mine) {
          const t = describeTarget(app, c.to);
          const b = h('button.chip', { style: { margin: '0 6px 6px 0' }, html: icon('arrow-right') + esc(t) });
          b.addEventListener('click', () => app.reveal(targetRef(c.to)));
          clipsBox.append(b);
        }
      };
      drawClips();
      const attBox = h('div');
      attHost = attBox;
      renderAttachments(n, attBox);
      const renameBox = h('div');
      const watchRenames = debounce(() => {
        if (isInbox || !base || base.id !== n.id) return;
        const found = noteRenames(p, base.renameText, n.text || '').filter((r) => !(n.renames || []).some((x) => x.from === r.from && x.to === r.to));
        if (!found.length) return;
        n.renames = [...(n.renames || []), ...found];
        base.renameText = n.text;
        app.touch('notes', { silent: true });
        drawRenames();
      }, 1600);
      const drawRenames = () => {
        renameBox.innerHTML = '';
        for (const r of (n.renames || []).slice(0, 2)) {
          const ent = r.kind === 'character' ? p.characters.find((c) => c.id === r.id) : p.places.find((x) => x.id === r.id);
          if (!ent) continue;
          renameBox.append(h('div.rename-bar', h('span', { html: icon('pencil') }),
            h('div.grow', h('b', `${r.from} → ${r.to}`), h('span.muted', ` You changed this name in the note. What does it mean?`)),
            h('button.btn.sm.primary', { onclick: () => renameChoice(app, n, r, { onDone: () => { base.renameText = n.text; drawRenames(); drawList(); } }) }, 'Decide…'),
            h('button.btn.ghost.icon.sm', { 'aria-label': 'Later', title: 'Later: it stays in Review', html: icon('x'), onclick: () => { renameBox.innerHTML = ''; } })));
        }
      };
      drawRenames();
      let lastVersion = Date.now();
      const keepVersions = () => {
        // a long session keeps a version every ten minutes, so an afternoon's work is never one step
        if (isInbox || !base || Date.now() - lastVersion < 10 * 60000 || base.html === n.html) return;
        saveVersion(p.id, n, { html: base.html, text: base.text, words: base.words, at: base.at }).catch(console.warn);
        base = { ...base, html: n.html, text: n.text, words: n.words, at: Date.now() };
        lastVersion = Date.now();
      };
      const scanHelp = n.scan && (n.attachments || []).some((a) => /^image\//.test(a.type)) && !(n.text || '').trim() ? scanHelpBox() : null;
      const doc = h('div.doc', titleEl, meta, renameBox, ...(n.scan ? [scanHelp, attBox] : []), editor.editor, n.scan ? null : attBox, clipsBox);
      const body = h('div.pane-body', doc);
      if (editor.toolbar) mainPane.append(editor.toolbar);
      else mainPane.append(h('div.rt-toolbar', ...(isInbox ? [] : [sortBtn]), attachBtn, fwBtn, pinBtn, more));
      mainPane.append(body);
      requestAnimationFrame(fitTitle);
      if (focus) setTimeout(() => (n.title ? editor.focus(true) : titleEl.focus()), 30);
      app.setTopbar({ crumb: noteTitle(n) });
      // focus requested from elsewhere
      if (app.pendingFocus && app.pendingFocus.k === 'note' && app.pendingFocus.id === n.id) {
        const term = app.pendingFocus.term; app.pendingFocus = null;
        if (term) setTimeout(() => highlightTerm(editor.editor, term), 60);
      }
    }
    const drawListSoon = debounce(drawList, 400);

    /* ---------- attachments ---------- */
    const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
    const kindOf = (a) => /^image\//.test(a.type) ? 'image' : /^audio\//.test(a.type) || /\.(m4a|mp3|wav|aac|ogg|webm)$/i.test(a.name) ? 'audio' : /^video\//.test(a.type) ? 'video' : /pdf/.test(a.type) || /\.pdf$/i.test(a.name) ? 'pdf' : 'file';
    const KIND_ICON = { image: 'image', audio: 'music', video: 'video', pdf: 'file-text', file: 'file' };
    async function addAttachments(n, files) {
      let added = 0;
      for (const f of files) {
        if (f.size > 250 * 1048576) { toast(`“${f.name}” is over 250 MB, too large to keep here.`); continue; }
        const id = uid('f');
        try { await db.putFile({ id, projectId: p.id, noteId: n.id, name: f.name || 'Attachment', type: f.type || '', size: f.size, blob: f, created: Date.now() }); }
        catch (e) { toast(`Couldn’t store “${f.name}”: ${(e && e.message) || 'storage refused it'}`, { kind: 'bad' }); continue; }
        n.attachments = [...(n.attachments || []), { id, name: f.name || 'Attachment', type: f.type || '', size: f.size, created: Date.now() }];
        added++;
      }
      if (!added) return;
      n.updated = Date.now();
      app.touch('notes');
      if (current === n && attHost) renderAttachments(n, attHost);
      drawList();
      toast(`Attached ${added} file${added === 1 ? '' : 's'}`);
    }
    async function openAttachment(a) {
      const rec = await db.getFile(a.id);
      if (!rec) { toast('This file is no longer on this device.'); return; }
      const url = URL.createObjectURL(rec.blob);
      const k = kindOf(a);
      const view = k === 'image' ? h('img', { src: url, alt: a.name, style: { maxWidth: '100%', borderRadius: '10px', display: 'block', margin: '0 auto' } })
        : k === 'audio' ? h('audio', { src: url, controls: true, style: { width: '100%' } })
        : k === 'video' ? h('video', { src: url, controls: true, playsinline: true, style: { width: '100%', borderRadius: '10px' } })
        : k === 'pdf' ? h('iframe', { src: url, title: a.name, style: { width: '100%', height: '68vh', border: '1px solid var(--line)', borderRadius: '10px', background: '#fff' } })
        : h('div.empty', { style: { height: 'auto' } }, h('div.art', { html: icon('file') }), h('p', 'This kind of file opens in another app. Use Save or share to open it there.'));
      const liftTip = k === 'image' && canLiftText ? h('p.small.muted', { style: { margin: '10px 0 0', textAlign: 'center' } }, isIOS ? 'Touch and hold the words to select them, or tap the Live Text button, then Copy.' : 'Select the words with the pointer to copy them (Live Text).') : null;
      modal({ title: a.name, sub: `${fmtSize(a.size)} · added ${fmtDate(a.created, true)}`, size: k === 'pdf' || k === 'video' ? 'xwide' : 'wide', body: liftTip ? h('div', view, liftTip) : view,
        foot: (api) => foot(h('button.btn', { onclick: () => deliverFile(rec.blob, a.name, a.type || 'application/octet-stream', { share: 'auto' }), html: icon('share') + 'Save or share' }), h('button.btn.primary', { onclick: () => api.close() }, 'Done')),
        onClose: () => setTimeout(() => URL.revokeObjectURL(url), 1000) });
    }
    const attachmentItems = (n, a, host) => [
          { label: 'Open', icon: 'eye', onClick: () => openAttachment(a) },
          { label: 'Save or share…', icon: 'share', onClick: async () => { const rec = await db.getFile(a.id); if (rec) deliverFile(rec.blob, a.name, a.type || 'application/octet-stream', { share: 'auto' }); } },
          { label: 'Rename…', icon: 'pencil', onClick: async () => { const t = await prompt({ title: 'Rename attachment', value: a.name }); if (t && t.trim()) { a.name = t.trim(); app.touch('notes'); renderAttachments(n, host); } } },
          { sep: true },
          { label: 'Remove', icon: 'trash-2', danger: true, onClick: async () => { if (!(await confirm({ title: `Remove “${a.name}”?`, text: 'The file is deleted from this device.', ok: 'Remove', danger: true }))) return; n.attachments = n.attachments.filter((x) => x !== a); await db.deleteFile(a.id).catch(() => {}); app.touch('notes'); renderAttachments(n, host); drawList(); } },

    ];
    function renderAttachments(n, host) {
      for (const u of host._urls || []) URL.revokeObjectURL(u);
      host._urls = [];
      const blobURL = (img, a) => db.getFile(a.id).then((rec) => { if (rec && img.isConnected !== false) { const u = URL.createObjectURL(rec.blob); host._urls.push(u); img.src = u; } }).catch(() => {});
      host.innerHTML = '';
      let list = n.attachments || [];
      if (!list.length) return;
      // a page to type up: shown whole, above the text, as a plain picture (so the device can read the words in it)
      if (n.scan) {
        const pages = list.filter((a) => kindOf(a) === 'image');
        if (pages.length) {
          host.append(h('div.scan-pages', ...pages.map((a, i) => {
            const img = h('img', { alt: pages.length > 1 ? `Page ${i + 1}` : 'The page', loading: 'lazy' });
            blobURL(img, a);
            return h('figure.scan-page', img, h('figcaption', h('span', pages.length > 1 ? `Page ${i + 1} of ${pages.length}` : 'The page', ' · ', fmtDate(a.created, true)),
              h('span.row', { style: { gap: '2px' } }, h('button.btn.ghost.sm', { onclick: () => openAttachment(a), html: icon('maximize-2') + 'Larger' }),
                h('button.btn.ghost.icon.sm', { 'aria-label': 'Page options', html: icon('ellipsis'), onclick: (e) => menu(e.currentTarget, attachmentItems(n, a, host), { align: 'end' }) }))));
          })));
          list = list.filter((a) => kindOf(a) !== 'image');
          if (!list.length) return;
        }
      }
      const box = h('div.att-box');
      box.append(h('div.section-title', `Attachments (${list.length})`));
      const grid = h('div.att-grid');
      for (const a of list) {
        const k = kindOf(a);
        const more = h('button.btn.ghost.icon.sm', { 'aria-label': 'Attachment options', html: icon('ellipsis') });
        const thumb = k === 'image' ? h('img.att-thumb', { alt: '' }) : null;
        if (thumb) blobURL(thumb, a);
        const card = h('div.att', { tabindex: 0 }, thumb || h('span.att-ico', { html: icon(KIND_ICON[k]) }), h('div.grow', h('div.att-name', a.name), h('div.small.muted', `${fmtSize(a.size)} · ${fmtDate(a.created)}`)), more);
        more.addEventListener('click', (e) => { e.stopPropagation(); menu(more, attachmentItems(n, a, host), { align: 'end' }); });
        card.addEventListener('click', () => openAttachment(a));
        card.addEventListener('keydown', (e) => { if (e.key === 'Enter') openAttachment(a); });
        if (k === 'audio') {
          const audio = h('audio', { controls: true, preload: 'none' });
          audio.addEventListener('click', (e) => e.stopPropagation());
          db.getFile(a.id).then((rec) => { if (rec) audio.src = URL.createObjectURL(rec.blob); });
          card.append(audio);
        }
        grid.append(card);
      }
      box.append(grid);
      host.append(box);
    }
    /* ---------- handwriting: a photo of a page above the note, and the device's own reading of it ---------- */
    // Safari reads text, handwriting included, in pictures on the page (Live Text, on the device, offline)
    const canLiftText = isIOS || (/Safari\//.test(navigator.userAgent) && !/Chrome|Chromium|CriOS|FxiOS|Edg\//.test(navigator.userAgent));
    async function addPages(n) {
      const fs = await pickFiles({ accept: 'image/*', multiple: true });
      if (!fs.length) return;
      n.scan = true;
      await addAttachments(n, fs);
      if (current === n) drawEditor();
    }
    function scanHelpBox() {
      const how = isIOS ? 'Touch and hold the words in the photo, tap Copy, then paste below. Or tap below, tap again and choose Scan Text to read a page with the camera.'
        : canLiftText ? 'Select the words in the photo with the pointer, copy, and paste them below. Safari can read handwriting in pictures.'
          : 'Type it up below, or open this note in Safari on a Mac, iPhone or iPad, where you can select the words in the photo and copy them.';
      const el = h('div.scan-help', h('span.scan-ic', { html: icon('pen-line') }), h('div.grow', h('b', 'Type it up. '), how, h('span.muted', ' The photo stays with the note.')),
        h('button.btn.ghost.icon.sm', { 'aria-label': 'Hide', html: icon('x'), onclick: () => el.remove() }));
      return el;
    }
    function scanGuide(n) {
      const steps = isIOS ? [
        ['Tap where the words should go', 'In this note, below anything that’s already there.'],
        ['Tap again, then choose Scan Text', 'It’s in the small menu that appears. The first time, Type Fool may ask to use the camera.'],
        ['Point at the page, then tap Insert', 'Hold it flat and steady. The handwriting arrives as text you can edit; check names and unusual words.'],
      ] : [
        ['Take a photo of the page', 'With your phone, or any camera.'],
        ['Add it to this note', 'It sits above the text, so you can see the page while you type.'],
        ['Lift the words off it', canLiftText ? 'Select them in the photo with the pointer, copy, and paste below (Live Text).' : 'In Safari on a Mac, iPhone or iPad you can select the words in the photo and copy them. Here, type them up.'],
      ];
      modal({ title: 'Scan handwriting', size: 'narrow',
        body: h('div', h('ol.scan-steps', ...steps.map(([t, d]) => h('li', h('b', t), h('div.small.muted', d)))),
          h('p.small.muted', { style: { margin: '12px 0 0' } }, 'Your device reads the handwriting itself, offline. It works best with clear writing, in the languages Live Text supports (Settings → General → Language & Region).')),
        foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'),
          isIOS ? h('button.btn.primary', { onclick: () => { api.close(); if (current === n && editor) { editor.focus(true); toast('Now tap the page again and choose Scan Text.', { timeout: 6000 }); } } }, 'Start')
            : h('button.btn.primary', { html: icon('image') + 'Add a photo…', onclick: () => { api.close(); addPages(n); } })) });
    }
    async function recordAudio(n) {
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
      catch { toast('Type Fool needs permission to use the microphone.'); return; }
      const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const started = Date.now();
      const clock = h('div', { style: { font: '700 38px var(--ui)', fontVariantNumeric: 'tabular-nums', textAlign: 'center', margin: '8px 0 4px' } }, '0:00');
      const dot = h('span', { style: { display: 'inline-block', width: '10px', height: '10px', borderRadius: '50%', background: 'var(--bad)', marginRight: '8px' } });
      let timer = null, saved = false;
      const cleanup = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); };
      const m = modal({
        title: 'Voice note', size: 'narrow',
        body: h('div', h('p.muted', { style: { textAlign: 'center' } }, dot, 'Recording. Say the idea out loud; it stays on this device.'), clock),
        foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Discard'), h('button.btn.primary', { html: icon('square') + 'Stop and attach', onclick: () => { saved = true; rec.stop(); } })),
        onClose: () => { if (!saved && rec.state !== 'inactive') { rec.onstop = null; rec.stop(); } cleanup(); },
      });
      rec.onstop = async () => {
        cleanup();
        if (!saved) return;
        m.close();
        const blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/mp4').split(';')[0] });
        const ext = /webm/.test(blob.type) ? 'webm' : /ogg/.test(blob.type) ? 'ogg' : 'm4a';
        const d = new Date();
        const name = `Voice note ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}.${ext}`;
        await addAttachments(n, [new File([blob], name, { type: blob.type })]);
      };
      rec.start(1000);
      timer = setInterval(() => { const s = Math.floor((Date.now() - started) / 1000); clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 250);
    }

    function showClip(c) {
      const t = describeTarget(app, c.to);
      menu(document.activeElement || mainPane, [
        { heading: 'Filed to ' + t },
        { label: 'Go to ' + t, icon: 'arrow-right', onClick: () => app.reveal(targetRef(c.to)) },
        { label: 'Remove the mark here', icon: 'unlink', onClick: () => { editor.editor.querySelectorAll(`mark.clip[data-clip="${c.id}"]`).forEach((m) => m.replaceWith(...m.childNodes)); current.html = editor.getHTML(); app.touch('notes'); } },
      ]);
    }

    function noteMenu(n, anchor) {
      menu(anchor, [
        { label: n.pinned ? 'Unpin' : 'Pin to top', icon: 'pin', onClick: () => { n.pinned = !n.pinned; app.touch('notes'); drawList(); if (current === n) drawEditor(); } },
        { label: n.superseded ? 'Mark as current' : 'Mark as superseded', icon: 'history', onClick: () => { n.superseded = !n.superseded; app.touch('notes'); drawList(); drawFolders(); if (current === n) drawEditor(); } },
        { label: 'Duplicate', icon: 'copy', onClick: () => { const c = { ...JSON.parse(JSON.stringify(n)), id: uid('n'), title: noteTitle(n) + ' (copy)', created: Date.now(), updated: Date.now() }; delete c.dev; delete c.renames; p.notes.unshift(c); app.touch('notes'); openNote(c.id); } },
        ...(isInbox ? [] : [
          { label: 'History…', icon: 'history', onClick: () => noteHistory(n) },
          { label: 'Scan handwriting…', icon: 'pen-line', onClick: () => scanGuide(n) },
        { label: 'Note info', icon: 'info', onClick: () => noteInfo(n) },
          app.focus && app.focus.noteId === n.id ? { label: 'Stop focusing on this note', icon: 'focus', onClick: () => { setFocus(app, null); toast('Sections show everything again'); } }
            : { label: 'Focus the story on this note', icon: 'focus', onClick: () => { setFocus(app, n.id); toast('Characters, Locations, Structure and Story now show what came from this note. The script is never filtered.', { timeout: 6500 }); } },
        ]),
        ...(isInbox ? [
          { label: 'Turn into a new story…', icon: 'sparkles', onClick: () => promote(n) },
          { label: 'Move to a story…', icon: 'arrow-right', onClick: () => moveToStory(n) },
        ] : [{ label: 'Move to Ideas', icon: 'lightbulb', onClick: () => moveToInbox(n) }]),
        { sep: true },
        { label: 'Export as Word', icon: 'file-down', onClick: () => app.exports.notesDocx([n], noteTitle(n)) },
        { label: 'Export as Markdown', icon: 'file-down', onClick: () => exportMarkdown([n], noteTitle(n)) },
        { sep: true },
        { label: 'Delete note', icon: 'trash-2', danger: true, onClick: () => deleteNote(n) },
      ]);
    }
    function deleteNote(n) {
      const idx = p.notes.indexOf(n);
      p.notes.splice(idx, 1);
      app.touch('notes');
      if (current === n) { current = null; view.classList.remove('detail'); drawEditor(); }
      drawList(); drawFolders();
      toast('Note deleted', { action: 'Undo', onAction: () => { p.notes.splice(idx, 0, n); app.touch('notes'); drawList(); drawFolders(); } });
    }
    function createNote(fields = {}) {
      const n = newNote({ folder: ['all', 'pinned', 'superseded'].includes(filter.folder) ? '' : filter.folder, ...fields });
      p.notes.unshift(n);
      app.touch('notes');
      openNote(n.id, true);
      return n;
    }

    async function promote(n) {
      const title = await prompt({ title: 'New story from this idea', value: noteTitle(n), label: 'Working title' });
      if (!title) return;
      const story = await app.createProject({ title: title.trim(), author: app.settings.author });
      const full = await (await import('../core/db.js')).loadProject(story.id);
      full.notes.unshift({ ...n, id: uid('n'), folder: 'f_ideas' });
      full.story.logline = '';
      await app.addProject(full);
      n.superseded = true; app.touch('notes');
      toast('Story created from your idea.', { action: 'Open', onAction: () => app.go(`#/p/${story.id}/notebook`) });
    }
    async function moveToStory(n) {
      const items = app.projects.filter((x) => !x.deleted).map((pr) => ({ label: pr.title, icon: 'book-open', onClick: async () => {
        const db = await import('../core/db.js');
        const full = await db.loadProject(pr.id);
        full.notes.unshift({ ...n }); full.updated = Date.now();
        await db.saveProject(full);
        p.notes = p.notes.filter((x) => x !== n); app.touch('notes');
        current = null; drawList(); drawEditor();
        toast(`Moved to “${pr.title}”`, { action: 'Open', onAction: () => app.go(`#/p/${pr.id}/notebook/${n.id}`) });
      } }));
      if (!items.length) { toast('No stories yet. Turn the idea into a new story instead.'); return; }
      menu(mainPane.querySelector('.rt-toolbar') || mainPane, [{ heading: 'Move to' }, ...items]);
    }
    async function moveToInbox(n) {
      const { loadInbox } = await import('../main.js');
      const db = await import('../core/db.js');
      const inbox = await loadInbox();
      inbox.notes.unshift({ ...n }); inbox.updated = Date.now();
      await db.saveProject(inbox);
      p.notes = p.notes.filter((x) => x !== n); app.touch('notes');
      current = null; drawList(); drawEditor();
      toast('Moved to Ideas');
    }

    async function importNotes() {
      const files = await pickFiles({ multiple: true });
      if (!files.length) return;
      let added = 0;
      const { importENEX, markdownToHTML, textToHTML } = await import('../formats/notes-import.js');
      for (const f of files) {
        const name = f.name.replace(/\.[^.]+$/, '');
        try {
          if (/\.enex$/i.test(f.name)) {
            const ns = importENEX(await readFile(f));
            for (const x of ns) { const html = sanitize(x.html); p.notes.push(newNote({ title: x.title, html, text: plain(html), words: wordCount(plain(html)), created: x.created, updated: x.updated, tags: x.tags, source: 'Evernote' })); added++; }
          } else if (/\.docx$/i.test(f.name)) {
            const { docxToHTML } = await import('../formats/docx.js');
            const r = await docxToHTML(await readFile(f, 'buffer'));
            p.notes.push(newNote({ title: name, html: sanitize(r.html), text: r.text, words: wordCount(r.text), created: f.lastModified || Date.now(), updated: f.lastModified || Date.now(), source: 'Word' })); added++;
          } else if (/\.(md|markdown)$/i.test(f.name)) {
            const md = await readFile(f); const html = sanitize(markdownToHTML(md));
            p.notes.push(newNote({ title: name, html, text: plain(html), words: wordCount(md), created: f.lastModified || Date.now(), updated: f.lastModified || Date.now() })); added++;
          } else if (/\.html?$/i.test(f.name)) {
            const html = sanitize(await readFile(f));
            p.notes.push(newNote({ title: name, html, text: plain(html), words: wordCount(plain(html)), created: f.lastModified || Date.now(), updated: f.lastModified || Date.now() })); added++;
          } else {
            const t = await readFile(f);
            p.notes.push(newNote({ title: name, html: textToHTML(t), text: t, words: wordCount(t), created: f.lastModified || Date.now(), updated: f.lastModified || Date.now() })); added++;
          }
        } catch (e) { toast(`Could not import ${f.name}: ${e.message}`, { kind: 'bad' }); }
      }
      if (added) { app.touch('notes'); drawFolders(); drawList(); toast(`Imported ${added} note${added > 1 ? 's' : ''}. Original dates kept.`); }
    }
    async function exportMarkdown(ns, name = (isInbox ? 'Ideas' : p.title) + ' notes') {
      const { htmlToMarkdown } = await import('../formats/notes-import.js');
      const parts = ns.map((n) => { const d = document.createElement('div'); d.innerHTML = n.html || ''; return `# ${noteTitle(n)}\n\n_${fmtDate(n.created, true)}_${(n.tags || []).length ? ' · ' + n.tags.map((t) => '#' + t).join(' ') : ''}\n\n${htmlToMarkdown(d)}`; });
      await deliverFile(parts.join('\n\n---\n\n'), safeName(name) + '.md', 'text/markdown');
    }

    /* ---------- note info ---------- */
    async function noteInfo(n) {
      const vs = isInbox ? [] : await noteVersions(n.id).catch(() => []);
      const filed = (p.clips || []).filter((c) => c.from && c.from.noteId === n.id).length;
      const answers = (p.answers || []).filter((a) => a.noteId === n.id).length;
      const chars = (n.text || '').length;
      const row = (k, v) => h('div.info-row', h('span', k), h('b', v));
      modal({ title: noteTitle(n), sub: 'Note info', size: 'narrow',
        body: h('div.info',
          row('Created', fmtDate(n.created, true)),
          row('Last edited', `${fmtDate(n.updated, true)} (${relTime(n.updated)})`),
          row('Last opened', n.opened ? `${fmtDate(n.opened, true)}${n.opens ? ` · ${n.opens} time${n.opens === 1 ? '' : 's'}` : ''}` : '–'),
          row('Length', `${(n.words || 0).toLocaleString('en-GB')} words · ${chars.toLocaleString('en-GB')} characters · ${Math.max(1, Math.round((n.words || 0) / 230))} min read`),
          isInbox ? null : row('Versions', vs.length ? `${vs.length}, the oldest ${fmtDate(vs[vs.length - 1].at)}` : 'None yet'),
          isInbox ? null : row('Developed', n.dev ? fmtDate(n.dev.at, true) : 'Not yet'),
          isInbox ? null : row('Linked to the story', `${filed} passage${filed === 1 ? '' : 's'} filed · ${answers} partner answer${answers === 1 ? '' : 's'}`),
          (n.attachments || []).length ? row('Attachments', String(n.attachments.length)) : null,
          n.source || n.imported ? row('Came from', n.source || 'An import') : null),
        foot: (api) => foot(isInbox ? null : h('button.btn', { onclick: () => { api.close(); noteHistory(n); }, html: icon('history') + 'History' }), h('button.btn.primary', { onclick: () => api.close() }, 'Done')) });
    }

    /* ---------- history ---------- */
    async function noteHistory(n) {
      const list = await noteVersions(n.id);
      const body = h('div.hist');
      const left = h('div.hist-list');
      const right = h('div.hist-view');
      body.append(left, right);
      const m = modal({ title: `History of “${noteTitle(n)}”`, sub: list.length ? 'Each version is what the note said before a session of changes. Pick one to compare with now.' : '', size: 'xwide', body });
      if (!list.length) { body.innerHTML = ''; body.append(emptyState({ icon: 'history', title: 'No earlier versions yet', text: 'A version is kept each time you leave a note you’ve changed, every ten minutes while you keep writing, and before the writing partner adds to it.' })); return; }
      const rows = [{ at: n.updated, html: n.html, text: n.text, words: n.words, now: true }, ...list];
      let sel = 1;
      const draw = () => {
        left.innerHTML = '';
        rows.forEach((v, i) => {
          const next = rows[i - 1];
          const dw = next ? (next.words || 0) - (v.words || 0) : 0;
          const b = h(`button.hist-item${i === sel ? '.on' : ''}`, h('div', h('b', v.now ? 'Now' : fmtDate(v.at, true))), h('div.small.muted', `${v.words || 0} words${!v.now && next ? ` · then ${dw >= 0 ? '+' : ''}${dw}` : ''}`), v.why ? h('div.small.faint', v.why) : null);
          b.addEventListener('click', () => { sel = i; draw(); });
          left.append(b);
        });
        right.innerHTML = '';
        const v = rows[sel];
        if (v.now) { right.append(h('div.prose.prose-sm', { html: n.html })); return; }
        const ops = wordDiff(v.text || plain(v.html), n.text || plain(n.html));
        const diff = h('div.hist-diff');
        for (const o of ops) diff.append(o.op === 'eq' ? document.createTextNode(o.t) : h(o.op === 'ins' ? 'ins' : 'del', o.t));
        const added = ops.filter((o) => o.op === 'ins' && o.t.trim()).length, removed = ops.filter((o) => o.op === 'del' && o.t.trim()).length;
        right.append(h('div.row', { style: { marginBottom: '10px', flexWrap: 'wrap' } }, h('span.small.muted.grow', `${fmtDate(v.at, true)} compared with now: ${added} added, ${removed} taken out`),
          h('button.btn.sm', { onclick: () => { navigator.clipboard?.writeText(v.text || plain(v.html)).then(() => toast('Copied that version')); }, html: icon('copy') + 'Copy' }),
          h('button.btn.sm.primary', { onclick: async () => {
            await saveVersion(p.id, n, { why: 'Before restoring an older version' });
            n.html = v.html; n.text = v.text || plain(v.html); n.words = v.words || wordCount(n.text); n.updated = Date.now();
            logEvent(p, 'restore', `Restored “${noteTitle(n)}” to its version from ${fmtDate(v.at, true)}`, { k: 'note', id: n.id });
            app.touch('notes'); m.close();
            if (current === n) { if (editor) { editor.destroy({ flush: false }); editor = null; } base = { id: n.id, html: n.html, text: n.text, words: n.words, at: n.updated, renameText: n.text }; drawEditor(); }
            drawList(); toast('Restored. The version you replaced is in History too.');
          }, html: icon('rotate-ccw') + 'Restore this version' })), diff);
      };
      draw();
    }

    /* ---------- free-write ---------- */
    function freeWrite(n) {
      const overlay = h('div.freewrite');
      const start = Date.now();
      const startWords = n.words || 0;
      let target = 0, strict = false, timerId;
      const clock = h('span.fw-clock', '0 min');
      const wc = h('span.tnum', '0 words');
      const goal = h('div.word-goal', h('i', { style: { width: '0%' } }));
      // the timer is the writing session's, so a sprint started here carries on when you leave
      const sessionBtn = sessionChip();
      const strictBtn = h('button.btn.ghost.sm', { title: 'No going back: Backspace and Delete are off, just keep writing', html: icon('lock-open') + 'Keep going mode' });
      strictBtn.addEventListener('click', () => { strict = !strict; strictBtn.classList.toggle('on', strict); strictBtn.innerHTML = icon(strict ? 'lock' : 'lock-open') + 'Keep going mode'; fw.editor.focus(); });
      const done = h('button.btn.sm', { html: icon('minimize-2') + 'Done' });
      const fw = richText({ html: n.html, placeholder: 'Just write. Nothing here has to be good.', onChange(html, text) { n.html = html; n.text = text; n.words = wordCount(text); n.updated = Date.now(); app.touch('notes', { silent: true }); } });
      fw.editor.addEventListener('keydown', (e) => { if (strict && (e.key === 'Backspace' || e.key === 'Delete')) { e.preventDefault(); } });
      fw.editor.addEventListener('beforeinput', (e) => { if (strict && /^delete/.test(e.inputType)) e.preventDefault(); });
      overlay.append(
        h('div.fw-bar', h('b', { style: { color: 'var(--ink-2)' } }, noteTitle(n)), clock, wc, goal, h('span.grow'), sessionBtn, strictBtn, done),
        h('div.fw-body', fw.editor));
      document.body.append(overlay);
      fw.focus(true);
      const tick = () => {
        const el = Math.floor((Date.now() - start) / 1000);
        clock.textContent = `${Math.floor(el / 60)} min`; // minutes, not ticking seconds
        const added = Math.max(0, fw.words() - startWords);
        wc.textContent = `${added} new words`;
        goal.firstChild.style.width = Math.min(100, (added / (app.settings.goal || 500)) * 100) + '%';
      };
      timerId = setInterval(tick, 1000); tick();
      const close = () => { clearInterval(timerId); sessionBtn._off && sessionBtn._off(); fw.destroy(); overlay.remove(); document.removeEventListener('keydown', esc); if (current === n) drawEditor(); drawList(); };
      const esc = (e) => { if (e.key === 'Escape') close(); };
      document.addEventListener('keydown', esc);
      done.addEventListener('click', close);
    }

    /* ---------- wiring ---------- */
    const offBack = app.bus.on('back', () => { closeCurrent(); view.classList.remove('detail'); current = null; drawList(); });
    // the writing partner or a sync wrote into a note: show it, unless that note isn't on screen
    const offExt = app.bus.on('note:external', (id) => {
      if (!current || current.id !== id) { drawList(); return; }
      const sc = mainPane.querySelector('.pane-body')?.scrollTop || 0;
      if (editor) { editor.destroy({ flush: false }); editor = null; }
      if (base && base.id === id) base.renameText = current.text;
      drawEditor(); drawList();
      requestAnimationFrame(() => { const b = mainPane.querySelector('.pane-body'); if (b) b.scrollTop = sc; });
    });
    drawFolders();
    drawList();
    if (route.sub && p.notes.some((n) => n.id === route.sub)) openNote(route.sub);
    else if (!isTouch && window.innerWidth > 700) { const first = notes()[0]; if (first) openNote(first.id); else drawEditor(); }
    else drawEditor();

    return {
      update(r) { route = r; if (r.sub && (!current || current.id !== r.sub)) openNote(r.sub); },
      destroy() { offBack(); offExt(); closeCurrent(); },
      newNote: () => createNote(),
    };
  },
};

export function highlightTerm(root, term) {
  if (!term || typeof CSS === 'undefined' || !CSS.highlights) return;
  const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const m = re.exec(n.nodeValue);
    if (m) {
      const r = new Range(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      CSS.highlights.set('tf-find-cur', new Highlight(r));
      n.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
      setTimeout(() => CSS.highlights.delete('tf-find-cur'), 2600);
      return;
    }
  }
}

export function describeTarget(app, to) {
  const p = app.project;
  if (!to) return '';
  if (to.kind === 'story') return ({ logline: 'Logline', premise: 'Premise', theme: 'Theme', synopsis: 'Synopsis', onePage: 'One-page synopsis', treatment: 'Treatment', world: 'World & research', tone: 'Tone & references', questions: 'Open questions' })[to.field] || 'Story';
  if (to.kind === 'character') { const c = p.characters.find((x) => x.id === to.id); return (c ? c.name || c.cue : 'Character') + (to.field ? ' · ' + to.field : ''); }
  if (to.kind === 'place') { const c = p.places.find((x) => x.id === to.id); return c ? c.name : 'Location'; }
  if (to.kind === 'card') { const c = p.cards.find((x) => x.id === to.id); return c ? (c.title || 'Scene card') : 'Scene card'; }
  if (to.kind === 'decision') { const c = p.decisions.find((x) => x.id === to.id); return c ? c.title : 'Decision'; }
  if (to.kind === 'motif') { const c = p.motifs.find((x) => x.id === to.id); return c ? c.name : 'Motif'; }
  if (to.kind === 'beat') { const c = p.beats.items.find((x) => x.id === to.id); return c ? c.name : 'Beat'; }
  return to.kind;
}
export function targetRef(to) {
  if (!to) return null;
  if (to.kind === 'story') return { k: 'story', id: to.field };
  return { k: to.kind, id: to.id };
}
export { clipsPanel };
