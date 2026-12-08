// Command palette (⌘K) and search across stories (⌘⇧F).
import { h, esc, fuzzy, debounce, escapeRegExp, uid } from './core/util.js';
import { INBOX_ID, paraText, scenesOf, cardForScene, noteTitle, entities, sectionLabel, placesLabel, DRAFT_LABEL, formatOf } from './core/model.js';
import * as db from './core/db.js';
import { icon } from './ui/icons.js';
import { prompt, toast } from './ui/ui.js';
import { newNote } from './views/notebook.js';

const KIND_ICON = { character: 'user', place: 'map-pin', scene: 'clapperboard', section: 'scroll-text', motif: 'feather', decision: 'lock', beat: 'milestone' };

function snippet(text, q, n = 70) {
  const re = new RegExp(escapeRegExp(q.trim()).replace(/\s+/g, '\\s+'), 'i');
  const m = re.exec(text);
  if (!m) return esc(text.slice(0, n * 2)) + (text.length > n * 2 ? '…' : '');
  const a = Math.max(0, m.index - n), b = Math.min(text.length, m.index + m[0].length + n);
  return (a ? '…' : '') + esc(text.slice(a, m.index)) + '<mark>' + esc(m[0]) + '</mark>' + esc(text.slice(m.index + m[0].length, b)) + (b < text.length ? '…' : '');
}
const has = (text, q) => new RegExp(escapeRegExp(q.trim()).replace(/\s+/g, '\\s+'), 'i').test(text || '');

export function openPaletteUI(app, mode) {
  if (document.querySelector('.palette')) { document.querySelector('.palette input')?.focus(); return; }
  const scrim = h('div.scrim', { style: { alignItems: 'flex-start' } });
  const input = h('input', { placeholder: mode === 'search' ? 'Search notes, script, characters, places…' : 'Search, or type a command', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'Search' });
  const res = h('div.res', { role: 'listbox' });
  const pal = h('div.palette', { role: 'dialog', 'aria-label': 'Command palette' }, h('div.pin', { html: icon('search') }, input, h('span.kbd', 'esc')), res);
  scrim.append(pal);
  document.getElementById('overlays').append(scrim);
  setTimeout(() => input.focus(), 10);
  let flat = [], hi = 0, all = null;
  const close = () => { scrim.remove(); };
  scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) close(); });

  const p = app.project && app.project.id !== INBOX_ID ? app.project : null;
  const inbox = app.project && app.project.id === INBOX_ID ? app.project : null;

  function commands() {
    const C = [];
    const cmd = (ic, t, run, key = '') => C.push({ icon: ic, t, run, key });
    if (p) {
      for (const s of app.SECTIONS) cmd(s.icon, `Go to ${sectionLabel(p, s.id)}`, () => app.open(s.id), `⌥${s.key}`);
      cmd('plus', 'New note', () => { const n = newNote(); p.notes.unshift(n); app.touch('notes'); app.open('notebook', n.id); });
      cmd('user-plus', 'New character', () => { const c = app.newCharacter({ name: '' }); app.open('characters', c.id); });
      cmd('map-pin', `New ${placesLabel(p).one}`, () => { const pl = app.newPlace({ name: '' }); app.open('places', pl.id); });
      cmd('sticky-note', 'New scene idea card', async () => { const c = { id: uid('c'), pid: null, title: '', summary: '', color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [] }; p.cards.push(c); app.touch('cards'); app.pendingFocus = { k: 'card', id: c.id }; app.open('structure', 'cards'); });
      cmd('share', 'Export & share…', () => app.dialogs.exportDialog(), 'E');
      cmd('bookmark', 'Save a snapshot…', async () => { const n = await prompt({ title: 'Save a snapshot', placeholder: 'e.g. Draft 2 · after notes' }); if (n === null) return; const { takeSnapshot } = await import('./main.js'); await takeSnapshot(n.trim() || 'Snapshot'); toast('Snapshot saved'); });
      cmd('history', 'Drafts & snapshots…', () => app.dialogs.snapshots(), '⇧S');
      if (p.id !== INBOX_ID) cmd('activity', 'Activity: what changed, day by day', () => app.open('review', 'activity'));
      cmd('file-text', 'Title page…', () => app.dialogs.titlePage());
      cmd('sliders-horizontal', 'Story settings…', () => app.dialogs.projectSettings());
      cmd('upload', 'Import into this story…', () => app.importFlow({ into: p }));
      cmd('focus', app.settings.focusMode ? 'Turn off focus mode' : 'Focus on the current scene', () => { app.settings.focusMode = !app.settings.focusMode; app.saveSettings(); app.open('script'); });
      if (app.settings.partner !== false) cmd('message-circle-question', 'Ask me questions (writing partner)', async () => { const { openQuestions } = await import('./views/partner.js'); openQuestions(app, { section: 'all', noteId: app.focus?.noteId || null }); });
      cmd('message-circle-question', app.settings.partner !== false ? 'Turn the writing partner off' : 'Turn the writing partner on', () => { app.settings.partner = app.settings.partner === false; app.saveSettings(); toast(app.settings.partner ? 'Writing partner on' : 'Writing partner off. Checks still run.'); app.rerender(); });
      cmd('aperture', 'Develop notes with something new', async () => { const { developNotes, undevelopedNotes } = await import('./views/develop.js'); const ns = undevelopedNotes(p); if (!ns.length) { toast('Nothing new to develop'); return; } app.open('notebook'); developNotes(app, ns); });
      if (p.script.some((x) => x.t === 'scene')) cmd('split', 'Break down the script…', async () => { const { breakDown } = await import('./views/breakdown.js'); breakDown(app); });
      if (app.focus) cmd('focus', 'Show everything (stop focusing on one note)', async () => { const { setFocus } = await import('./views/partner.js'); setFocus(app, null); app.rerender(); });
    }
    cmd('timer', app.session ? 'Writing session: pause or stop' : 'Start a writing session', () => app.sessionSheet());
    cmd('lightbulb', 'Open Ideas', () => app.go('#/ideas'));
    cmd('house', 'Library', () => app.go('#/'));
    cmd('timer', 'Your writing: weeks, streaks and sessions', () => app.go('#/writing'));
    cmd('upload', 'Import a file…', () => app.importFlow());
    cmd('archive', 'Back up everything', () => app.dialogs.backupAll());
    for (const [id, label, ic] of [['system', 'Auto', 'monitor'], ['light', 'Light', 'sun'], ['paper', 'Paper', 'feather'], ['dark', 'Dark', 'moon'], ['midnight', 'Midnight', 'lightbulb']]) if (app.settings.theme !== id) cmd(ic, `Appearance: ${label}`, () => { app.settings.theme = id; app.saveSettings(); });
    cmd('settings', 'Settings', () => app.dialogs.settings(), ',');
    cmd('keyboard', 'Keyboard shortcuts', () => app.dialogs.shortcuts(), '/');
    cmd('smartphone', 'Install for offline use', () => app.dialogs.installHelp());
    for (const m of app.projects.filter((x) => !x.deleted && (!p || x.id !== p.id))) C.push({ icon: 'book-open', t: `Open “${m.title}”`, run: () => app.go(`#/p/${m.id}/script`) });
    return C;
  }

  async function sources() {
    if (all) return all;
    if (p) all = [p];
    else if (inbox) all = [inbox];
    else { try { all = (await db.allProjects()).filter((x) => !x.deleted); } catch { all = []; } }
    return all;
  }

  async function search(q) {
    const groups = [];
    const cmds = commands();
    if (mode !== 'search') {
      const list = q ? cmds.map((c) => ({ c, s: fuzzy(q, c.t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, q ? 7 : 12).map((x) => x.c) : cmds.slice(0, 12);
      if (list.length) groups.push({ title: q ? 'Commands' : 'Go to and do', items: list.map((c) => ({ icon: c.icon, t: c.t, s: c.key ? '⌘' + c.key : '', run: c.run })) });
    }
    if (q.trim().length >= 2) {
      const src = await sources();
      const multi = src.length > 1;
      for (const proj of src) {
        const where = (s) => (multi ? `${proj.id === INBOX_ID ? 'Ideas' : proj.title} · ${s}` : s);
        const go = (section, sub = '') => () => (proj.id === INBOX_ID ? app.go(`#/ideas${sub ? '/' + sub : ''}`) : app.go(`#/p/${proj.id}/${section}${sub ? '/' + encodeURIComponent(sub) : ''}`));
        // entities
        if (proj.id !== INBOX_ID) {
          const ents = entities(proj).map((e) => ({ e, s: fuzzy(q, e.title + ' ' + (e.sub || '')) })).filter((x) => x.s > 40).sort((a, b) => b.s - a.s).slice(0, 6);
          if (ents.length) groups.push({ title: where('Story'), items: ents.map(({ e }) => ({ icon: KIND_ICON[e.kind] || 'arrow-right', t: e.title, s: e.sub, run: () => { if (e.kind === 'scene') { app.pendingFocus = { k: 'para', id: e.id }; go('script')(); } else if (e.kind === 'section') { app.pendingFocus = { k: 'section', id: e.id }; go('script', e.id)(); } else if (e.kind === 'character') go('characters', e.id)(); else if (e.kind === 'place') go('places', e.id)(); else if (e.kind === 'decision') { app.pendingFocus = { k: 'decision', id: e.id }; go('story', 'decisions')(); } else if (e.kind === 'beat') { app.pendingFocus = { k: 'beat', id: e.id }; go('structure', 'beats')(); } else go('story', 'motifs')(); } })) });
        }
        // notes
        const notes = (proj.notes || []).filter((n) => !n.deleted && (has(noteTitle(n), q) || has(n.text, q))).slice(0, 8);
        if (notes.length) groups.push({ title: where(proj.id === INBOX_ID ? 'Ideas' : 'Notebook'), items: notes.map((n) => ({ icon: 'notebook-pen', t: noteTitle(n), snip: has(n.text, q) ? snippet(n.text, q) : '', run: () => { app.pendingFocus = { k: 'note', id: n.id, term: q }; go('notebook', n.id)(); } })) });
        // script
        if ((proj.script || []).length) {
          const hits = [];
          let sc = 0;
          for (const x of proj.script) { if (x.t === 'scene') sc++; const t = paraText(x); if (has(t, q)) hits.push({ x, sc, t }); if (hits.length > 40) break; }
          if (hits.length) groups.push({ title: where(`Script · ${hits.length > 40 ? '40+' : hits.length} match${hits.length === 1 ? '' : 'es'}`), items: hits.slice(0, 12).map(({ x, sc, t }) => ({ icon: 'clapperboard', t: sc ? `Scene ${sc}` : 'Opening', s: x.t === 'scene' ? 'Heading' : x.t[0].toUpperCase() + x.t.slice(1), snip: snippet(t, q, 50), run: () => { app.pendingFocus = { k: 'para', id: x.id, term: q }; go('script')(); } })) });
        }
        // prose and poetry drafts
        const secHits = (proj.manuscript?.sections || []).map((sec, i) => ({ sec, i })).filter(({ sec }) => has(sec.title, q) || has(sec.text, q)).slice(0, 10);
        if (secHits.length) groups.push({ title: where(DRAFT_LABEL[formatOf(p)]), items: secHits.map(({ sec, i }) => ({ icon: 'scroll-text', t: sec.title || `Section ${i + 1}`, snip: has(sec.text, q) ? snippet(sec.text, q, 50) : '', run: () => { app.pendingFocus = { k: 'section', id: sec.id, term: q }; go('script', sec.id)(); } })) });
        // story bible & cards
        if (proj.story) {
          const fields = [['logline', 'Logline'], ['premise', 'Premise'], ['theme', 'Theme'], ['synopsis', 'Synopsis'], ['onePage', 'One-page synopsis'], ['treatment', 'Treatment'], ['world', 'World & research'], ['tone', 'Tone & references']];
          const tmp = document.createElement('div');
          const items = [];
          for (const [k, l] of fields) { const v = proj.story[k]; if (!v) continue; tmp.innerHTML = v; const t = tmp.textContent; if (has(t, q)) items.push({ icon: 'book-open', t: l, snip: snippet(t, q), run: go('story', k) }); }
          for (const c of proj.cards || []) if (has(c.title, q) || has(c.summary, q) || has(c.notes, q)) items.push({ icon: 'sticky-note', t: c.title || 'Scene card', snip: snippet([c.summary, c.notes].filter(Boolean).join(' · '), q), run: () => { app.pendingFocus = { k: 'card', id: c.id }; go('structure', 'cards')(); } });
          if (items.length) groups.push({ title: where('Development'), items: items.slice(0, 8) });
        }
      }
      if (groups.length === (mode !== 'search' && groups[0] && groups[0].title === 'Commands' ? 1 : 0)) groups.push({ title: 'No matches', items: [] });
    }
    return groups;
  }

  async function draw() {
    const q = input.value;
    const groups = await search(q);
    if (q !== input.value) return;
    res.innerHTML = '';
    flat = [];
    for (const g of groups) {
      res.append(h('div.grp', g.title));
      for (const it of g.items) {
        const i = flat.length;
        const el = h(`div.ri${i === hi ? '.hi' : ''}`, { role: 'option' }, h('span', { html: icon(it.icon) }), h('div', { style: { minWidth: 0, flex: 1 } }, h('span.t', it.t), it.snip ? h('span.snip', { html: it.snip }) : null), it.s ? h('span.s', it.s) : null);
        el.addEventListener('pointermove', () => { if (hi !== i) { hi = i; mark(); } });
        el.addEventListener('click', () => runIt(i));
        flat.push({ it, el });
        res.append(el);
      }
    }
    if (hi >= flat.length) { hi = 0; mark(); }
  }
  function mark() { flat.forEach((f, i) => f.el.classList.toggle('hi', i === hi)); flat[hi]?.el.scrollIntoView({ block: 'nearest' }); }
  function runIt(i) { const f = flat[i]; if (!f) return; close(); setTimeout(() => f.it.run(), 0); }
  input.addEventListener('input', debounce(() => { hi = 0; draw(); }, 90));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(flat.length - 1, hi + 1); mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); mark(); }
    else if (e.key === 'Enter') { e.preventDefault(); runIt(hi); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
  });
  draw();
}
