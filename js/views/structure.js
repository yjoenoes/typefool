// Structure: beat sheet with page targets, scene-card corkboard (drag to reorder the script), story timeline.
import { h, esc, uid, fmtDate, debounce, fuzzy, clamp, isTouch } from '../core/util.js';
import { parseISODate, WEEKDAYS } from '../core/text.js';
import { paraText, scenesOf, cardForScene, syncCards, characterForCue, COLORS, STATUSES, BEAT_TEMPLATES, beatsFrom, KINDS, formatOf, unitsOf, newSection, manuscriptWords, targetWords, DRAFT_NOUN, UNIT_LABEL } from '../core/model.js';
import { termRegex } from '../core/text.js';
import { baseCue } from '../script/elements.js';
import { eighthsLabel } from '../script/layout.js';
import { icon } from '../ui/icons.js';
import { menu, confirm, prompt, toast, emptyState, autoGrow, avatar, modal, foot, segmented } from '../ui/ui.js';
import { questionsButton, autoAsk, inFocus, focusChip } from './partner.js';
import { clipsPanel } from './filing.js';

const TARGETS = { feature: 110, short: 15, pilot: 55, episode: 30, other: 90 };
export const targetPages = (p) => (formatOf(p) === 'screenplay' ? +p.settings.targetPages || TARGETS[p.kind] || 100 : Math.max(1, Math.round((targetWords(p) || 3000) / 250)));
const isScript = (p) => formatOf(p) === 'screenplay';
/** Manuscript pages are estimated at 250 words each (Courier 12, double-spaced). */
function proseLayout(p) {
  let words = 0;
  const scenes = new Map();
  for (const s of p.manuscript.sections) { scenes.set(s.id, { page: Math.floor(words / 250) + 1, eighths: 0, words: s.words || 0 }); words += s.words || 0; }
  return { pages: { length: Math.max(1, Math.ceil(words / 250)) }, scenes, lpp: 25, prose: true };
}
const layoutFor = (app) => (isScript(app.project) ? app.getLayout() : proseLayout(app.project));
const unitList = (p) => (isScript(p) ? scenesOf(p).filter((s) => !s.opening) : unitsOf(p));
export function moveSection(app, fromId, beforeId) {
  const secs = app.project.manuscript.sections;
  const prev = secs.slice();
  const i = secs.findIndex((x) => x.id === fromId);
  if (i < 0 || fromId === beforeId) return null;
  const [sec] = secs.splice(i, 1);
  let at = beforeId ? secs.findIndex((x) => x.id === beforeId) : secs.length;
  if (at < 0) at = secs.length;
  secs.splice(at, 0, sec);
  syncCards(app.project); app.touch('manuscript');
  return () => { secs.splice(0, secs.length, ...prev); syncCards(app.project); app.touch('manuscript'); };
}
/** Who is in each section of a prose draft: profiled characters named in its text. */
function proseCast(p) {
  const map = new Map();
  for (const sec of p.manuscript.sections) {
    const m = new Map();
    for (const c of p.characters) { const names = [c.name, c.cue, ...(c.aliases || [])].filter((n) => n && n.length > 1); if (names.some((n) => termRegex(n, true, 'iu').test(sec.text || ''))) m.set(c.id, c); }
    map.set(sec.id, m);
  }
  return map;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Move a scene (heading to next heading) before another scene, or to the end. Returns an undo function. */
export function moveSceneBlock(app, fromId, beforeId) {
  const p = app.project;
  const scenes = scenesOf(p);
  const from = scenes.find((x) => x.id === fromId);
  if (!from || fromId === beforeId) return null;
  const prev = p.script.slice();
  const block = p.script.slice(from.start, from.end);
  const rest = [...p.script.slice(0, from.start), ...p.script.slice(from.end)];
  let at = beforeId ? rest.findIndex((x) => x.id === beforeId) : rest.length;
  if (at < 0) at = rest.length;
  p.script.splice(0, p.script.length, ...rest.slice(0, at), ...block, ...rest.slice(at));
  syncCards(p);
  app.touch('script');
  return () => { p.script.splice(0, p.script.length, ...prev); syncCards(p); app.touch('script'); };
}

/** Speakers per scene as character ids (or raw cues when there is no profile). */
function sceneCast(p) {
  const map = new Map();
  let sid = null;
  for (const x of p.script) {
    if (x.t === 'scene') { sid = x.id; map.set(sid, new Map()); continue; }
    if (x.t === 'character' && sid) { const base = baseCue(paraText(x)); if (!base) continue; const c = characterForCue(p, base); map.get(sid).set(c ? c.id : base, c || { name: base, cue: base, color: 'grey' }); }
  }
  return map;
}

/* ---------- scene card editor (modal) ---------- */
export function editCard(app, card, onDone) {
  const p = app.project;
  const isScript = formatOf(p) === 'screenplay';
  const sc = card.pid ? (isScript ? scenesOf(p) : unitsOf(p)).find((s) => s.id === card.pid) : null;
  const lay = isScript ? app.getLayout() : null;
  const st = sc && lay ? lay.scenes.get(sc.id) : null;
  const touch = () => { app.touch('cards', { silent: true }); };
  const ta = (k, label, rows, ph) => { const t = h('textarea.textarea.auto-grow', { rows, placeholder: ph }); t.value = card[k] || ''; t.addEventListener('input', () => { card[k] = t.value; touch(); }); autoGrow(t); return h('div.field', h('label', label), t); };
  const title = h('input.input', { value: card.title || '', placeholder: 'A short name for this scene' });
  title.addEventListener('input', () => { card.title = title.value; touch(); });
  const status = h('select.select', ...STATUSES.map((s) => h('option', { value: s.id, selected: card.status === s.id || null }, s.label)));
  status.addEventListener('change', () => { card.status = status.value; touch(); });
  const beat = h('select.select', h('option', { value: '' }, 'No beat'), ...p.beats.items.map((b) => h('option', { value: b.id, selected: card.beat === b.id || null }, b.name)));
  beat.addEventListener('change', () => { card.beat = beat.value; touch(); });
  const date = h('input.input', { type: 'date', value: card.date || '' });
  date.addEventListener('change', () => { card.date = date.value; touch(); });
  const time = h('input.input', { type: 'time', value: card.time || '' });
  time.addEventListener('change', () => { card.time = time.value; touch(); });
  const fb = h('input.switch', { type: 'checkbox', checked: card.flashback || null });
  fb.addEventListener('change', () => { card.flashback = fb.checked; touch(); });
  const colors = h('div.row', { style: { flexWrap: 'wrap', gap: '6px' } });
  const drawColors = () => { colors.innerHTML = ''; for (const c of ['', ...Object.keys(COLORS)]) { const b = h('button', { title: c || 'No colour', 'aria-label': c || 'No colour', style: { width: '26px', height: '26px', borderRadius: '50%', border: card.color === c ? '2px solid var(--ink)' : '1px solid var(--line-2)', background: c ? `var(--c-${c})` : 'var(--surface)' } }); b.addEventListener('click', () => { card.color = c; touch(); drawColors(); }); colors.append(b); } };
  drawColors();
  const chars = h('div.tags');
  const drawChars = () => {
    chars.innerHTML = '';
    for (const cid of card.chars || []) { const c = p.characters.find((x) => x.id === cid); if (c) chars.append(h('span.chip.on', c.name || c.cue, h('button.x', { 'aria-label': 'Remove', html: icon('x', 'sm'), onclick: () => { card.chars = card.chars.filter((x) => x !== cid); touch(); drawChars(); } }))); }
    const add = h('button.chip', { html: icon('plus') + 'Character' });
    add.addEventListener('click', () => menu(add, p.characters.filter((c) => !(card.chars || []).includes(c.id)).map((c) => ({ label: c.name || c.cue, onClick: () => { card.chars = [...(card.chars || []), c.id]; touch(); drawChars(); } })).concat(p.characters.length ? [] : [{ label: 'No characters yet', disabled: true }])));
    chars.append(add);
  };
  drawChars();
  const heading = sc && isScript ? h('div', { style: { font: '700 13px var(--mono)', textTransform: 'uppercase' } }, sc.heading || 'Untitled scene') : null;
  const m = modal({
    title: sc ? (isScript ? `Scene ${sc.no}` : sc.title) : 'Idea card', sub: sc && st ? `Page ${st.page} · ${eighthsLabel(st.eighths)} pg` : sc ? `${(sc.words || 0).toLocaleString('en-GB')} words` : (isScript ? 'Not in the script yet' : `Not in the ${DRAFT_NOUN[formatOf(p)]} yet`), size: 'wide',
    body: h('div.col', { style: { gap: '14px' } }, heading,
      h('div.field', h('label', 'Card title'), title),
      ta('summary', 'Summary', 3, 'What happens, and why it matters'),
      h('div.grid2', h('div.field', h('label', 'Status'), status), h('div.field', h('label', 'Beat'), beat),
        h('div.field', h('label', 'Story date and time'), h('div.row', date, time)), h('div.field', h('label', 'Colour'), colors)),
      h('label.row.small', fb, 'Flashback, dream or out of order'),
      h('div.field', h('label', 'Characters'), chars, h('div.hint', sc ? 'Speakers in the scene are counted automatically. Add silent presences here.' : 'Who is in this scene.')),
      ta('notes', 'Notes', 2, 'Purpose, subtext, what changes'),
      clipsPanel(app, (to) => to.kind === 'card' && to.id === card.id)),
    foot: (api) => foot(
      h('div.left', sc ? null : h('button.btn.danger', { onclick: async () => { if (await confirm({ title: 'Delete this idea card?', ok: 'Delete', danger: true })) { p.cards = p.cards.filter((x) => x !== card); app.touch('cards'); api.close(); } } }, 'Delete')),
      sc ? h('button.btn', { onclick: () => { api.close(); app.reveal({ k: isScript ? 'para' : 'section', id: sc.id }); }, html: icon(isScript ? 'clapperboard' : 'scroll-text') + (isScript ? 'Open in script' : `Open in ${DRAFT_NOUN[formatOf(p)]}`) }) : h('button.btn', { onclick: () => { api.close(); insertCard(app, card); }, html: icon(isScript ? 'clapperboard' : 'scroll-text') + (isScript ? 'Put in the script…' : `Put in the ${DRAFT_NOUN[formatOf(p)]}…`) }),
      h('button.btn.primary', { onclick: () => api.close() }, 'Done')),
    onClose: () => { app.touch('cards'); onDone && onDone(); },
  });
  return m;
}

/** Turn an idea card into a scene in the script. */
export async function insertCard(app, card, onDone) {
  const p = app.project;
  if (formatOf(p) !== 'screenplay') {
    const secs = p.manuscript.sections;
    const where = h('select.select', h('option', { value: '' }, 'At the end'), ...secs.map((x, i) => h('option', { value: x.id }, `Before ${i + 1}. ${x.title || 'Untitled'}`.slice(0, 70))));
    modal({
      title: `Put this card in the ${DRAFT_NOUN[formatOf(p)]}`, size: 'narrow',
      body: h('div.col', { style: { gap: '14px' } }, h('div.field', h('label', 'Where'), where), h('p.small.muted', { style: { margin: 0 } }, 'A new section is added with the card’s title and summary, ready to write.')),
      foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: () => {
        const sec = newSection(p.kind, { title: card.title || '', summary: card.summary || '' });
        let at = where.value ? secs.findIndex((x) => x.id === where.value) : secs.length;
        if (at < 0) at = secs.length;
        secs.splice(at, 0, sec);
        card.pid = sec.id; card.status = 'draft';
        syncCards(p); app.touch('manuscript'); api.close();
        toast(`Added to the ${DRAFT_NOUN[formatOf(p)]}`, { action: 'Open', onAction: () => app.reveal({ k: 'section', id: sec.id }) });
        onDone && onDone();
      } }, 'Add section')),
    });
    return;
  }
  const scenes = scenesOf(p).filter((s) => !s.opening);
  const headIn = h('input.input', { value: card.heading || '', placeholder: 'INT. PLACE - DAY', style: { fontFamily: 'var(--mono)', textTransform: 'uppercase' } });
  const where = h('select.select', h('option', { value: '' }, 'At the end'), ...scenes.map((s) => { const c = cardForScene(p, s.id); return h('option', { value: s.id }, `Before ${s.no}. ${(c && c.title) || s.heading || 'Untitled'}`.slice(0, 70)); }));
  if (card.beat) { // suggest a position from the beat
    const later = p.cards.filter((c) => c.pid && c.beat && p.beats.items.findIndex((b) => b.id === c.beat) > p.beats.items.findIndex((b) => b.id === card.beat));
    if (later.length) where.value = later[0].pid;
  }
  modal({
    title: 'Put this card in the script', size: 'narrow',
    body: h('div.col', { style: { gap: '14px' } }, h('div.field', h('label', 'Scene heading'), headIn), h('div.field', h('label', 'Where'), where), h('p.small.muted', { style: { margin: 0 } }, 'The card’s summary goes in as an outline note under the heading, so you can write over it.')),
    foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: () => {
      const head = { id: uid('p'), t: 'scene', r: [{ t: headIn.value.trim().toUpperCase() }] };
      const add = [head];
      if ((card.summary || '').trim()) add.push({ id: uid('p'), t: 'outline', r: [{ t: card.summary.trim() }] });
      add.push({ id: uid('p'), t: 'action', r: [{ t: '' }] });
      let at = where.value ? p.script.findIndex((x) => x.id === where.value) : p.script.length;
      if (at < 0) at = p.script.length;
      p.script.splice(at, 0, ...add);
      card.pid = head.id; card.status = 'draft';
      syncCards(p);
      app.touch('script');
      api.close();
      toast('Scene added to the script', { action: 'Open', onAction: () => app.reveal({ k: 'para', id: head.id }) });
      onDone && onDone();
    } }, 'Add scene')),
  });
  setTimeout(() => headIn.focus(), 40);
}

export default {
  mount(app, host, route) {
    const p = app.project;
    syncCards(p);
    let mode = ['beats', 'cards', 'timeline'].includes(route.sub) ? route.sub : (app.settings.structureMode || 'cards');
    const view = h('div.view');
    host.append(view);
    const main = h('div.pane-main', { style: { background: 'var(--bg)' } });
    view.append(main);
    const head = h('div.pane-head', { style: { flexWrap: 'wrap', borderBottom: '1px solid var(--line)', background: 'var(--surface)' } });
    const body = h('div.pane-body');
    main.append(head, body);
    let filter = { q: '', who: '', status: '' };

    function setMode(m) { mode = m; app.settings.structureMode = m; app.saveSettings(); history.replaceState(null, '', `#/p/${p.id}/structure/${m}`); draw(); }
    const qBtn = questionsButton(app, 'structure', { onDone: () => draw() });
    function draw() {
      head.innerHTML = '';
      body.innerHTML = '';
      const seg = segmented([{ id: 'beats', label: 'Beats', icon: 'milestone' }, { id: 'cards', label: 'Cards', icon: 'layout-grid' }, { id: 'timeline', label: 'Timeline', icon: 'calendar-days' }], mode, setMode);
      head.append(seg, h('span.grow'));
      app.setTopbar({ crumb: { beats: 'Beat sheet', cards: 'Scene cards', timeline: 'Timeline' }[mode] });
      const chip = focusChip(app, { onClear: () => draw(), what: 'what came from' });
      if (chip) body.append(h('div', { style: { padding: '12px 18px 0' } }, chip));
      if (mode === 'beats') drawBeats();
      else if (mode === 'cards') drawCards();
      else drawTimeline();
      head.append(qBtn); qBtn.refresh();
    }

    /* ---------------- beats ---------------- */
    function drawBeats() {
      const target = isScript(p) ? h('input.input', { type: 'number', min: 1, max: 400, value: String(targetPages(p)), style: { width: '76px', height: '30px' }, title: 'Target length in pages' }) : h('input.input', { type: 'number', min: 100, max: 500000, step: 500, value: String(targetWords(p) || 3000), style: { width: '96px', height: '30px' }, title: 'Target length in words' });
      target.addEventListener('change', () => { if (isScript(p)) p.settings.targetPages = clamp(+target.value || TARGETS[p.kind] || 100, 1, 400); else p.settings.targetWords = clamp(+target.value || 3000, 100, 500000); app.touch('settings'); draw(); });
      const tplBtn = h('button.btn.sm', { html: icon('layout-template') + `<span class="hide-phone">${esc((BEAT_TEMPLATES[p.beats.tpl] || BEAT_TEMPLATES.blank).name)}</span>` + icon('chevron-down', 'sm') });
      tplBtn.addEventListener('click', () => menu(tplBtn, [{ heading: 'Beat template' }, ...Object.entries(BEAT_TEMPLATES).map(([k, t]) => ({ label: t.name, on: p.beats.tpl === k, onClick: () => changeTemplate(k) }))]));
      const addB = h('button.btn.sm', { html: icon('plus') + '<span class="hide-phone">Beat</span>' });
      addB.addEventListener('click', () => addBeat());
      head.append(h('label.row.small.muted', target, h('span.hide-phone', isScript(p) ? 'pages' : 'words')), tplBtn, addB);
      const items = [...p.beats.items].sort((a, b) => a.pct - b.pct);
      if (!items.length) { body.append(emptyState({ icon: 'milestone', title: 'No beats yet', text: 'Pick a structure to start from, or build your own beat by beat. Beats are guides, not rules: assign scenes to see where they actually land.', actions: [tplBtn.cloneNode(true), h('button.btn', { onclick: () => addBeat(), html: icon('plus') + 'Add a beat' })] })); body.querySelector('.empty .btn')?.addEventListener('click', (e) => tplBtn.click()); return; }
      const T = targetPages(p);
      const lay = layoutFor(app);
      const total = Math.max(1, lay.pages.length);
      const scenes = unitList(p);
      const generic = ['kish', 'short', 'blank'].includes(p.beats.tpl);
      const acts = generic ? [['Beginning', 0, 25], ['Middle', 25, 75], ['End', 75, 101]] : [['Act One', 0, 25], ['Act Two', 25, 75], ['Act Three', 75, 101]];
      const board = h('div.board', h('div.small.muted', { style: { marginBottom: '14px' } }, isScript(p) ? `Targets for ${T} pages. The script is ${lay.pages.length} page${lay.pages.length === 1 ? '' : 's'} now. Assign scenes to a beat to see where it really lands.` : `Targets for about ${(T * 250).toLocaleString('en-GB')} words (${T} manuscript pages at 250 words). The ${DRAFT_NOUN[formatOf(p)]} is ${manuscriptWords(p).toLocaleString('en-GB')} words now. Assign sections to a beat to see where it really lands.`));
      const grid = h('div.beat-acts');
      for (const [label, a, b] of acts) {
        const col = h('div.act-col', h('h4', h('span', label), h('span', `pp. ${Math.max(1, Math.round(a / 100 * T) + (a ? 1 : 0))}–${Math.round(Math.min(100, b) / 100 * T)}`)));
        for (const beat of items.filter((x) => x.pct >= a && x.pct < b)) col.append(beatCard(beat, T, total, scenes, lay));
        grid.append(col);
      }
      board.append(grid);
      body.append(board);
    }
    function beatCard(beat, T, total, scenes, lay) {
      const tp = Math.max(1, Math.round(beat.pct / 100 * T) + (beat.pct ? 1 : 0));
      const cards = p.cards.filter((c) => c.beat === beat.id);
      const placed = cards.filter((c) => c.pid).map((c) => ({ c, s: scenes.find((s) => s.id === c.pid), st: lay.scenes.get(c.pid) })).filter((x) => x.s).sort((a, b) => a.s.no - b.s.no);
      const actual = placed.length ? placed[0].st?.page : null;
      const off = actual && Math.abs(actual - tp) > Math.max(3, T * 0.08);
      const notes = h('textarea', { rows: 1, placeholder: 'What happens here in your story?' });
      notes.value = beat.notes || '';
      notes.addEventListener('input', () => { beat.notes = notes.value; app.touch('beats', { silent: true }); });
      autoGrow(notes);
      const mini = h('div.cards-mini');
      for (const x of placed) mini.append(h('button.chip', { title: x.s.heading, style: x.c.color ? { boxShadow: `inset 3px 0 0 var(--c-${x.c.color})` } : null, onclick: () => editCard(app, x.c, draw) }, `${x.s.no}. ${(x.c.title || x.s.heading || '').slice(0, 26)}`));
      for (const c of cards.filter((c) => !c.pid)) mini.append(h('button.chip', { style: { borderStyle: 'dashed' }, onclick: () => editCard(app, c, draw), html: icon('lightbulb') + esc((c.title || 'Idea').slice(0, 26)) }));
      const assign = h('button.chip', { html: icon('plus') + 'Scene' });
      assign.addEventListener('click', () => menu(assign, [{ heading: 'Scenes in this beat' }, ...scenes.map((s) => { const c = cardForScene(p, s.id); return c ? { label: `${s.no}. ${(c.title || s.heading || 'Untitled').slice(0, 44)}`, on: c.beat === beat.id, onClick: () => { c.beat = c.beat === beat.id ? '' : beat.id; app.touch('cards'); draw(); } } : null; }).filter(Boolean), ...(scenes.length ? [] : [{ label: 'No scenes in the script yet', disabled: true }]), { sep: true }, { label: 'New idea card for this beat', icon: 'lightbulb', onClick: () => { const c = { id: uid('c'), pid: null, title: '', summary: '', color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: beat.id, notes: '', motifs: [] }; p.cards.push(c); app.touch('cards'); editCard(app, c, draw); } }]));
      mini.append(assign);
      const moreB = h('button.btn.ghost.icon.sm', { 'aria-label': 'Beat options', html: icon('ellipsis'), style: { width: '24px', height: '22px' } });
      moreB.addEventListener('click', () => menu(moreB, [
        { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await prompt({ title: 'Rename beat', value: beat.name }); if (n && n.trim()) { beat.name = n.trim(); app.touch('beats'); draw(); } } },
        { label: 'Move to…', icon: 'move-horizontal', onClick: async () => { const n = await prompt({ title: 'Where does this beat fall?', label: 'Percent of the way through (0–100)', value: String(beat.pct) }); if (n !== null && n !== '' && Number.isFinite(+n)) { beat.pct = clamp(+n, 0, 100); app.touch('beats'); draw(); } } },
        { label: 'Edit description…', icon: 'text', onClick: async () => { const n = await prompt({ title: beat.name, label: 'What this beat does', value: beat.desc || '', multiline: true }); if (n !== null) { beat.desc = n; app.touch('beats'); draw(); } } },
        { sep: true },
        { label: 'Delete beat', icon: 'trash-2', danger: true, onClick: () => { const i = p.beats.items.indexOf(beat); p.beats.items.splice(i, 1); for (const c of p.cards) if (c.beat === beat.id) c.beat = ''; app.touch('beats'); draw(); toast('Beat deleted', { action: 'Undo', onAction: () => { p.beats.items.splice(i, 0, beat); app.touch('beats'); draw(); } }); } },
      ]));
      const el = h('div.beat', { dataset: { bid: beat.id } },
        h('div.bh', h('b', beat.name), h('span.pct', `p. ${tp} · ${Math.round(beat.pct)}%`), moreB),
        beat.desc ? h('div.bd', beat.desc) : null,
        notes, mini,
        actual ? h(`div.small${off ? '.off' : '.muted'}`, { style: { marginTop: '8px' }, html: icon(off ? 'circle-alert' : 'circle-check', 'sm') + ` Lands on p. ${actual}${off ? ` (target ${tp})` : ''}` }) : null);
      if (app.focus) el.classList.add(inFocus(app, 'beat', beat) ? 'lens-on' : 'lens-dim');
      return el;
    }
    async function changeTemplate(k) {
      if (k === p.beats.tpl) return;
      const hasWork = p.beats.items.some((b) => (b.notes || '').trim()) || p.cards.some((c) => c.beat);
      if (hasWork && !(await confirm({ title: `Switch to ${BEAT_TEMPLATES[k].name}?`, text: 'Beats with notes are kept and placed by their position; empty beats are replaced. Scene assignments to removed beats are cleared.', ok: 'Switch' }))) return;
      const keep = p.beats.items.filter((b) => (b.notes || '').trim() || p.cards.some((c) => c.beat === b.id));
      const fresh = beatsFrom(k).filter((b) => !keep.some((x) => x.name.toLowerCase() === b.name.toLowerCase()));
      p.beats = { tpl: k, items: [...keep, ...fresh].sort((a, b) => a.pct - b.pct) };
      const ids = new Set(p.beats.items.map((b) => b.id));
      for (const c of p.cards) if (c.beat && !ids.has(c.beat)) c.beat = '';
      app.touch('beats'); draw();
    }
    async function addBeat() {
      const name = await prompt({ title: 'New beat', label: 'Name', placeholder: 'e.g. The Ceremony' });
      if (!name || !name.trim()) return;
      const pct = await prompt({ title: name.trim(), label: 'How far through the story? (0–100%)', value: '50' });
      if (pct === null) return;
      p.beats.items.push({ id: uid('b'), name: name.trim(), pct: clamp(+pct || 0, 0, 100), desc: '', notes: '', cards: [] });
      app.touch('beats'); draw();
    }

    /* ---------------- cards ---------------- */
    function drawCards() {
      const search = h('input.input', { type: 'search', placeholder: 'Filter cards', value: filter.q, style: { height: '30px', width: '170px' } });
      search.addEventListener('input', debounce(() => { filter.q = search.value; drawGrid(); }, 150));
      const whoBtn = h(`button.btn.sm${filter.who ? '.on' : ''}`, { html: icon('users') + `<span class="hide-phone">${filter.who ? esc((p.characters.find((c) => c.id === filter.who) || {}).name || 'Character') : 'Everyone'}</span>` });
      whoBtn.addEventListener('click', () => menu(whoBtn, [{ label: 'Everyone', on: !filter.who, onClick: () => { filter.who = ''; draw(); } }, ...p.characters.map((c) => ({ label: c.name || c.cue, on: filter.who === c.id, onClick: () => { filter.who = c.id; draw(); } }))]));
      const addI = h('button.btn.primary.sm', { html: icon('plus') + '<span class="hide-phone">Idea card</span>' });
      addI.addEventListener('click', () => { const c = { id: uid('c'), pid: null, title: '', summary: '', color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [] }; p.cards.push(c); app.touch('cards'); editCard(app, c, draw); });
      head.append(h('div.search.hide-phone', { html: icon('search') }, search), whoBtn, addI);
      const wrap = h('div.board');
      body.append(wrap);
      const drawGrid = () => {
        wrap.innerHTML = '';
        const lay = layoutFor(app);
        const scenes = unitList(p);
        const cast = isScript(p) ? sceneCast(p) : proseCast(p);
        const flagN = new Map();
        for (const f of app.flags) if (f.sev !== 'info') for (const r of f.refs) { if (r.k === 'section') flagN.set(r.id, (flagN.get(r.id) || 0) + 1); else if (r.k === 'para') { let sid = null; for (const x of p.script) { if (x.t === 'scene') sid = x.id; if (x.id === r.id) break; } if (sid) flagN.set(sid, (flagN.get(sid) || 0) + 1); } }
        const match = (c, s) => {
          if (filter.who) { const inCast = s && cast.get(s.id)?.has(filter.who); if (!inCast && !(c.chars || []).includes(filter.who)) return false; }
          if (filter.q) return fuzzy(filter.q, [c.title, c.summary, c.notes, s ? s.heading : ''].join(' ')) > 0;
          return true;
        };
        const ideas = p.cards.filter((c) => !c.pid).filter((c) => match(c, null));
        const lane = h('div.ideas-lane', h('div.section-title', { style: { marginTop: 0 } }, `Ideas not in the ${DRAFT_NOUN[formatOf(p)]} yet (${ideas.length})`));
        const ig = h('div.cards-grid');
        for (const c of ideas) ig.append(cardEl(c, null, null, cast, flagN));
        const newIdea = h('button.icard', { style: { borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center', color: 'var(--ink-3)', minHeight: '110px', background: 'transparent', boxShadow: 'none' }, html: icon('plus') + '<span>New idea card</span>' });
        newIdea.addEventListener('click', () => addI.click());
        ig.append(newIdea);
        lane.append(ig);
        wrap.append(lane);
        wrap.append(h('div.section-title', `In the ${DRAFT_NOUN[formatOf(p)]} (${scenes.length})`));
        if (!scenes.length) { wrap.append(h('p.muted', isScript(p) ? 'Scene cards appear here for every scene heading in the script. Drag to reorder: the script moves with them.' : `Cards appear here for every ${UNIT_LABEL[formatOf(p)][0]} of the ${DRAFT_NOUN[formatOf(p)]}. Drag to reorder: the ${DRAFT_NOUN[formatOf(p)]} moves with them.`)); return; }
        const grid = h('div.cards-grid');
        for (const s of scenes) { const c = cardForScene(p, s.id); if (c && match(c, s)) grid.append(cardEl(c, s, lay.scenes.get(s.id), cast, flagN)); }
        wrap.append(grid, h('p.small.faint', { style: { marginTop: '14px' } }, isTouch ? 'Touch and hold a card, then drag to move it.' : `Drag a card to move it in the ${DRAFT_NOUN[formatOf(p)]}.`));
      };
      drawGrid();
    }
    function cardEl(c, s, st, cast, flagN) {
      const people = [];
      if (s && cast.get(s.id)) for (const v of cast.get(s.id).values()) people.push(v);
      for (const id of c.chars || []) { const ch = p.characters.find((x) => x.id === id); if (ch && !people.includes(ch)) people.push(ch); }
      const beat = c.beat ? p.beats.items.find((b) => b.id === c.beat) : null;
      const el = h('div.icard', { tabindex: 0, dataset: { cid: c.id, sid: s ? s.id : '' } },
        h('div.top', h('span', s ? String(s.no) : h('span', { html: icon('lightbulb', 'sm') })), h('span.grow', st ? (isScript(p) ? `p. ${st.page} · ${eighthsLabel(st.eighths)}` : `${(st.words || 0).toLocaleString('en-GB')} words`) : beat ? beat.name : ''), c.flashback ? h('span', { title: 'Out of order', html: icon('history', 'sm') }) : null, s && flagN.get(s.id) ? h('span', { title: 'Continuity flags in this scene', style: { color: 'var(--warn)', display: 'inline-flex', alignItems: 'center', gap: '2px' }, html: icon('circle-alert', 'sm') + flagN.get(s.id) }) : null, h(`span.status.st-${c.status || 'idea'}`, (STATUSES.find((x) => x.id === c.status) || STATUSES[0]).label)),
        s && isScript(p) ? h('div.hd', s.heading || 'Untitled scene') : null,
        c.title || (s && !isScript(p)) ? h('div.tt', c.title || s.title) : null,
        h('div.sm', c.summary || (s ? '' : 'No summary yet.')),
        h('div.ft', h('div.stack-av', ...people.slice(0, 5).map((x) => avatar(x, 'sm'))), people.length > 5 ? h('span.small.faint', `+${people.length - 5}`) : null, h('span.grow'), beat && st ? h('span.small.faint', beat.name) : null));
      if (c.color) el.style.setProperty('--cc', `var(--c-${c.color})`);
      if (app.focus) el.classList.toggle(inFocus(app, 'card', c) ? 'lens-on' : 'lens-dim', true);
      el.addEventListener('click', () => { if (el._dragged) return; editCard(app, c, draw); });
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') editCard(app, c, draw); });
      el.addEventListener('contextmenu', (e) => { e.preventDefault(); cardMenu(c, s, { x: e.clientX, y: e.clientY }); });
      if (s) enableDrag(el, s);
      return el;
    }
    function cardMenu(c, s, at) {
      menu(at, [
        { label: 'Edit card', icon: 'pencil', onClick: () => editCard(app, c, draw) },
        s ? { label: isScript(p) ? 'Open in script' : `Open in ${DRAFT_NOUN[formatOf(p)]}`, icon: isScript(p) ? 'clapperboard' : 'scroll-text', onClick: () => app.reveal({ k: isScript(p) ? 'para' : 'section', id: s.id }) } : { label: isScript(p) ? 'Put in the script…' : `Put in the ${DRAFT_NOUN[formatOf(p)]}…`, icon: 'clapperboard', onClick: () => insertCard(app, c, draw) },
        { heading: 'Status' },
        ...STATUSES.map((st) => ({ label: st.label, on: c.status === st.id, onClick: () => { c.status = st.id; app.touch('cards'); draw(); } })),
        ...(s ? [] : [{ sep: true }, { label: 'Delete idea', icon: 'trash-2', danger: true, onClick: () => { const i = p.cards.indexOf(c); p.cards.splice(i, 1); app.touch('cards'); draw(); toast('Idea deleted', { action: 'Undo', onAction: () => { p.cards.splice(i, 0, c); app.touch('cards'); draw(); } }); } }]),
      ]);
    }
    function enableDrag(el, s) {
      let timer = null, dragging = false, ghost = null, sx = 0, sy = 0, over = null, after = false;
      const start = (e) => {
        dragging = true; el._dragged = true;
        ghost = el.cloneNode(true); ghost.classList.add('ghost');
        ghost.style.left = (e.clientX - 40) + 'px'; ghost.style.top = (e.clientY - 30) + 'px';
        document.body.append(ghost); el.classList.add('dragging');
        try { el.setPointerCapture(e.pointerId); } catch {}
      };
      el.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        el._dragged = false; sx = e.clientX; sy = e.clientY;
        if (e.pointerType === 'touch') timer = setTimeout(() => { start(e); navigator.vibrate?.(10); }, 380);
      });
      el.addEventListener('pointermove', (e) => {
        if (!dragging && e.pointerType !== 'touch' && e.buttons === 1 && Math.hypot(e.clientX - sx, e.clientY - sy) > 6) start(e);
        if (!dragging) { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) { clearTimeout(timer); timer = null; } return; }
        e.preventDefault();
        ghost.style.left = (e.clientX - 40) + 'px'; ghost.style.top = (e.clientY - 30) + 'px';
        const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('.icard[data-sid]:not(.ghost)');
        body.querySelectorAll('.drop-mark').forEach((x) => x.classList.remove('drop-mark'));
        over = t && t !== el && t.dataset.sid ? t : null;
        if (over) { const r = over.getBoundingClientRect(); after = e.clientX > r.left + r.width / 2; over.classList.add('drop-mark'); }
        // auto-scroll
        const br = body.getBoundingClientRect();
        if (e.clientY < br.top + 40) body.scrollTop -= 14; else if (e.clientY > br.bottom - 40) body.scrollTop += 14;
      }, { passive: false });
      const end = () => {
        clearTimeout(timer); timer = null;
        if (!dragging) return;
        dragging = false; ghost.remove(); el.classList.remove('dragging');
        body.querySelectorAll('.drop-mark').forEach((x) => x.classList.remove('drop-mark'));
        if (over) {
          let beforeId = over.dataset.sid;
          if (after) { const scenes = unitList(p); const i = scenes.findIndex((x) => x.id === beforeId); beforeId = scenes[i + 1] ? scenes[i + 1].id : null; }
          if (beforeId !== s.id) {
            const undo = isScript(p) ? moveSceneBlock(app, s.id, beforeId) : moveSection(app, s.id, beforeId);
            if (undo) { draw(); toast('Scene moved in the script', { action: 'Undo', onAction: () => { undo(); draw(); } }); }
          }
        }
        over = null;
        setTimeout(() => { el._dragged = false; }, 0);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
    }

    /* ---------------- timeline ---------------- */
    function drawTimeline() {
      const start = h('input.input', { type: 'date', value: p.settings.startDate || '', style: { height: '30px', width: 'auto' }, title: 'Day one of the story' });
      start.addEventListener('change', () => { p.settings.startDate = start.value; app.touch('settings'); draw(); });
      head.append(h('label.row.small.muted', h('span.hide-phone', 'Day one'), start));
      const tl = h('div.timeline');
      body.append(tl);
      const scenes = unitList(p);
      const rows = scenes.map((s) => ({ s, c: cardForScene(p, s.id) })).filter((x) => x.c);
      const ideas = p.cards.filter((c) => !c.pid && c.date);
      const dated = [...rows.filter((x) => x.c.date), ...ideas.map((c) => ({ s: null, c }))].sort((a, b) => (a.c.date + (a.c.time || '99')).localeCompare(b.c.date + (b.c.time || '99')) || (a.s ? a.s.no : 1e9) - (b.s ? b.s.no : 1e9));
      const undated = rows.filter((x) => !x.c.date);
      if (!dated.length) tl.append(h('div.card-box', { style: { marginBottom: '18px' } }, h('b', 'Story time, not page order'), h('p.muted', { style: { margin: '6px 0 0' } }, 'Give scenes a story date and time (on a card, or in the script’s Scene inspector) to see the chronology here. Type Fool flags a scene that says NIGHT at 2pm, a weekday that doesn’t match its date, and scenes that run backwards in time unless marked as a flashback.')));
      const day1 = parseISODate(p.settings.startDate) || (dated[0] ? parseISODate(dated[0].c.date) : null);
      let curDay = null, items = null;
      for (const x of dated) {
        if (x.c.date !== curDay) {
          curDay = x.c.date;
          const d = parseISODate(curDay);
          const dn = d && day1 ? Math.round((d - day1) / 86400000) + 1 : null;
          items = h('div.tl-items');
          tl.append(h('div.tl-day', h('div.d', h('b', d ? `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}` : curDay), h('span', dn !== null ? (dn >= 1 ? `Day ${dn}` : `${1 - dn} day${1 - dn === 1 ? '' : 's'} before`) : (d ? String(d.getFullYear()) : ''))), items));
        }
        items.append(tlItem(x));
      }
      if (undated.length) {
        tl.append(h('div.section-title', `No story date yet (${undated.length})`));
        const box = h('div.tl-items');
        for (const x of undated) box.append(tlItem(x, true));
        tl.append(box);
      }
    }
    function tlItem({ s, c }, editable = false) {
      const row = h('div.tl-item', { tabindex: 0 },
        h('span.time', c.time || (s ? String(s.no) : '')),
        h('span.grow', s ? (isScript(p) ? h('div.hd', s.heading || 'Untitled scene') : h('div', { style: { fontWeight: 650 } }, s.title)) : h('div.hd', { html: icon('lightbulb', 'sm') + ' Idea' }), (c.title || c.summary) ? h('div.small.muted', c.title || c.summary) : null),
        c.flashback ? h('span.chip.info', 'Out of order') : null,
        s ? h('span.chip', isScript(p) ? `Sc ${s.no}` : `#${s.no}`) : null);
      if (c.color) row.style.boxShadow = `inset 3px 0 0 var(--c-${c.color})`;
      if (editable) {
        const d = h('input.input', { type: 'date', style: { width: 'auto', height: '30px' } });
        d.addEventListener('click', (e) => e.stopPropagation());
        d.addEventListener('change', () => { c.date = d.value; app.touch('cards'); draw(); });
        row.append(d);
      }
      row.addEventListener('click', () => editCard(app, c, draw));
      return row;
    }

    const offFlags = app.bus.on('flags', () => { if (mode === 'cards' && !document.querySelector('.icard.dragging')) draw(); });
    draw();
    autoAsk(app, 'structure', { onDone: () => draw() });
    if (app.pendingFocus && app.pendingFocus.k === 'card') { const c = p.cards.find((x) => x.id === app.pendingFocus.id); app.pendingFocus = null; if (c) setTimeout(() => editCard(app, c, draw), 60); }
    if (app.pendingFocus && app.pendingFocus.k === 'beat') { const id = app.pendingFocus.id; app.pendingFocus = null; setTimeout(() => { const el = body.querySelector(`.beat[data-bid="${CSS.escape(id)}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.classList.add('drop'); setTimeout(() => el.classList.remove('drop'), 1400); } }, 60); }
    return {
      update(r) {
        if (r.sub && r.sub !== mode && ['beats', 'cards', 'timeline'].includes(r.sub)) { mode = r.sub; draw(); }
        if (app.pendingFocus && app.pendingFocus.k === 'card') { const c = p.cards.find((x) => x.id === app.pendingFocus.id); app.pendingFocus = null; if (c) editCard(app, c, draw); }
      },
      destroy() { offFlags(); },
    };
  },
};
