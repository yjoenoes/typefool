// "File to…": send a passage from the notebook to the right place in the story,
// keeping a link back to its source note and date.
import { h, esc, uid, fuzzy, fmtDate, titleCase } from '../core/util.js';
import { scenesOf, cardForScene, noteTitle, paraText, unitsOf, formatOf, placesLabel } from '../core/model.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast, prompt } from '../ui/ui.js';

export const STORY_FIELDS = [
  ['logline', 'Logline'], ['premise', 'Premise'], ['theme', 'Theme'], ['synopsis', 'Synopsis'], ['onePage', 'One-page synopsis'],
  ['treatment', 'Treatment'], ['world', 'World & research'], ['tone', 'Tone & references'], ['questions', 'Open questions'],
];
export const CHAR_FIELDS = [['notes', 'Notes'], ['want', 'Want'], ['need', 'Need'], ['wound', 'Wound'], ['backstory', 'Backstory'], ['voice', 'Voice'], ['look', 'Look & behaviour'], ['lines', 'Line bank']];

const toHTML = (text) => text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');

function wrapRange(range, clipId) {
  const root = range.commonAncestorContainer.nodeType === 1 ? range.commonAncestorContainer : range.commonAncestorContainer.parentNode;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let n;
  while ((n = walker.nextNode())) if (range.intersectsNode(n)) nodes.push(n);
  for (const t of nodes) {
    let s = 0, e = t.nodeValue.length;
    if (t === range.startContainer) s = range.startOffset;
    if (t === range.endContainer) e = range.endOffset;
    if (s >= e || !t.nodeValue.slice(s, e).trim()) continue;
    let target = t;
    if (e < target.nodeValue.length) target.splitText(e);
    if (s > 0) target = target.splitText(s);
    const m = document.createElement('mark');
    m.className = 'clip'; m.dataset.clip = clipId;
    target.replaceWith(m); m.append(target);
  }
}

/** Append text to a destination and record the clip. */
export function applyClip(app, to, text, note) {
  const p = app.project;
  const append = (obj, key, html = false) => { obj[key] = (obj[key] ? obj[key] + (html ? '' : '\n\n') : '') + (html ? toHTML(text) : text); };
  if (to.kind === 'story') {
    if (to.field === 'questions') p.story.questions.push({ id: uid('q'), text, done: false, from: note ? note.id : null });
    else append(p.story, to.field, to.field !== 'logline');
  } else if (to.kind === 'character') {
    const c = p.characters.find((x) => x.id === to.id); if (!c) return false;
    if (to.field === 'lines') { c.lines = c.lines || []; c.lines.push({ id: uid('l'), text, from: note ? note.id : null }); }
    else append(c, to.field || 'notes', (to.field || 'notes') === 'notes');
  } else if (to.kind === 'place') { const c = p.places.find((x) => x.id === to.id); if (!c) return false; append(c, 'notes', true); }
  else if (to.kind === 'card') { const c = p.cards.find((x) => x.id === to.id); if (!c) return false; append(c, to.field || 'notes'); }
  else if (to.kind === 'beat') { const c = p.beats.items.find((x) => x.id === to.id); if (!c) return false; append(c, 'notes'); }
  else if (to.kind === 'decision') {
    const c = p.decisions.find((x) => x.id === to.id); if (!c) return false;
    if (to.field === 'option') c.options.push({ id: uid('o'), text, isDefault: !c.options.length }); else append(c, 'body', true);
  } else if (to.kind === 'motif') { const c = p.motifs.find((x) => x.id === to.id); if (!c) return false; append(c, 'desc'); }
  return true;
}

/** Every place a passage can be filed to, grouped, for pickers. */
export function destinations(p) {
  {
    const out = [];
    for (const [f, l] of STORY_FIELDS) out.push({ grp: 'Story', icon: 'book-open', label: l, to: { kind: 'story', field: f } });
    for (const c of p.characters) for (const [f, l] of CHAR_FIELDS) out.push({ grp: 'Characters', icon: 'user', label: `${c.name || c.cue} · ${l}`, to: { kind: 'character', id: c.id, field: f }, primary: f === 'notes' });
    out.push({ grp: 'Characters', icon: 'user-plus', label: 'New character…', create: 'character' });
    const PL = placesLabel(p);
    for (const pl of p.places) out.push({ grp: PL.many, icon: 'map-pin', label: pl.name || pl.heading, to: { kind: 'place', id: pl.id } });
    out.push({ grp: PL.many, icon: 'map-pin', label: `New ${PL.one}…`, create: 'place' });
    const scenes = unitsOf(p);
    for (const s of scenes) { const c = cardForScene(p, s.id); if (c) { out.push({ grp: 'Scenes', icon: 'clapperboard', label: `${s.no}. ${c.title || s.title || 'Untitled'} · Summary`, to: { kind: 'card', id: c.id, field: 'summary' } }); out.push({ grp: 'Scenes', icon: 'clapperboard', label: `${s.no}. ${c.title || s.title || 'Untitled'} · Notes`, to: { kind: 'card', id: c.id, field: 'notes' } }); } }
    for (const c of p.cards.filter((x) => !x.pid)) out.push({ grp: 'Scenes', icon: 'sticky-note', label: `Idea card: ${c.title || 'Untitled'}`, to: { kind: 'card', id: c.id, field: 'notes' } });
    out.push({ grp: 'Scenes', icon: 'plus', label: 'New scene idea card…', create: 'card' });
    for (const b of p.beats.items) out.push({ grp: 'Beats', icon: 'milestone', label: b.name, to: { kind: 'beat', id: b.id } });
    for (const d of p.decisions) { out.push({ grp: 'Decisions', icon: 'lock', label: `${d.title} · Notes`, to: { kind: 'decision', id: d.id } }); if (d.state === 'open') out.push({ grp: 'Decisions', icon: 'circle-dot', label: `${d.title} · Add as an option`, to: { kind: 'decision', id: d.id, field: 'option' } }); }
    out.push({ grp: 'Decisions', icon: 'plus', label: 'New decision…', create: 'decision' });
    for (const m of p.motifs) out.push({ grp: 'Motifs', icon: 'feather', label: m.name, to: { kind: 'motif', id: m.id } });
    out.push({ grp: 'Motifs', icon: 'plus', label: 'New motif…', create: 'motif' });
    return out;
  }
}

export function fileTo(app, { note, range, text, onDone }) {
  const p = app.project;
  let q = '';
  const input = h('input.input', { placeholder: 'Where should this go? Type to search…', autofocus: true });
  const list = h('div', { style: { marginTop: '10px' } });
  const quote = h('div.clip-card', { style: { marginBottom: '12px', maxHeight: '120px', overflow: 'auto' } }, text.length > 400 ? text.slice(0, 400) + '…' : text);
  const dests = () => destinations(p);
  const m = modal({ title: 'File to…', sub: `From “${noteTitle(note)}”, ${fmtDate(note.updated)}`, size: 'wide', body: h('div', quote, input, list) });
  const draw = () => {
    list.innerHTML = '';
    let items = dests();
    if (q) items = items.map((d) => ({ d, s: fuzzy(q, d.grp + ' ' + d.label) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.d).slice(0, 40);
    else items = items.filter((d) => d.grp !== 'Characters' || d.primary || d.create);
    let grp = '';
    for (const d of items) {
      if (d.grp !== grp && !q) { grp = d.grp; list.append(h('div.menu-label', grp)); }
      const b = h('button.menu-item', { html: icon(d.icon) + `<span>${esc(d.label)}</span>` + (q ? `<span class="key">${esc(d.grp)}</span>` : '') });
      b.addEventListener('click', () => choose(d));
      list.append(b);
    }
    if (!q && p.characters.length) list.append(h('p.small.muted', { style: { padding: '6px 10px' } }, 'Type a character’s name to file to their Want, Need, Wound, Voice or line bank.'));
  };
  input.addEventListener('input', () => { q = input.value; draw(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const b = list.querySelector('.menu-item'); if (b) b.click(); } });
  draw();

  async function choose(d) {
    let to = d.to;
    if (d.create) {
      const guess = text.split(/\s+/).length <= 4 ? titleCase(text.replace(/[^\p{L}\p{N}' -]/gu, '')) : '';
      if (d.create === 'character') {
        const name = await prompt({ title: 'New character', value: guess, label: 'Name' }); if (!name) return;
        const c = app.newCharacter({ name: name.trim() }); to = { kind: 'character', id: c.id, field: 'notes' };
      } else if (d.create === 'place') {
        const name = await prompt({ title: `New ${placesLabel(p).one}`, value: guess, label: 'Name' }); if (!name) return;
        const c = app.newPlace({ name: name.trim() }); to = { kind: 'place', id: c.id };
      } else if (d.create === 'card') {
        const title = await prompt({ title: 'New scene idea', value: guess, label: 'Card title' }); if (title === null) return;
        const c = { id: uid('c'), pid: null, title: title.trim(), summary: '', color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [] };
        p.cards.push(c); to = { kind: 'card', id: c.id, field: 'summary' };
      } else if (d.create === 'decision') {
        const title = await prompt({ title: 'New decision', value: guess, label: 'What is being decided?' }); if (!title) return;
        const c = { id: uid('d'), title: title.trim(), state: 'open', body: '', options: [], created: Date.now(), updated: Date.now(), refs: [] };
        p.decisions.push(c); to = { kind: 'decision', id: c.id };
      } else if (d.create === 'motif') {
        const name = await prompt({ title: 'New motif', value: guess, label: 'Motif' }); if (!name) return;
        const c = { id: uid('m'), name: name.trim(), desc: '', terms: [], target: '', color: 'purple' };
        p.motifs.push(c); to = { kind: 'motif', id: c.id };
      }
    }
    if (!applyClip(app, to, text, note)) { toast('That destination no longer exists.'); return; }
    const clip = { id: uid('k'), text, from: { noteId: note.id, title: noteTitle(note) }, noteDate: note.updated, at: Date.now(), to };
    p.clips.push(clip);
    if (range) { try { wrapRange(range, clip.id); } catch (e) { console.warn(e); } }
    m.close();
    app.touch('any');
    onDone && onDone(clip);
    const { describeTarget, targetRef } = await import('./notebook.js');
    toast(`Filed to ${describeTarget(app, to)}`, { action: 'Go there', onAction: () => app.reveal(targetRef(to)) });
  }
}

/** Show filed passages for a destination, newest first, with provenance and superseding. */
export function clipsPanel(app, match, { title = 'Filed from your notebook', onChange } = {}) {
  const p = app.project;
  const clips = (p.clips || []).filter((c) => c.to && match(c.to)).sort((a, b) => (b.noteDate || b.at) - (a.noteDate || a.at));
  const box = h('div.col', { style: { gap: '10px' } });
  if (!clips.length) return box;
  box.append(h('div.section-title', title));
  clips.forEach((c, i) => {
    const note = p.notes.find((n) => n.id === c.from.noteId);
    const card = h(`div.clip-card${c.superseded ? '.superseded' : ''}`, h('div', c.text),
      h('div.src', h('span', { html: icon('notebook-pen', 'sm') }), note ? h('button.chip', { onclick: () => app.reveal({ k: 'note', id: note.id, term: c.text.slice(0, 40) }) }, noteTitle(note)) : h('span', '(note deleted)'),
        h('span', fmtDate(c.noteDate || c.at)), i === 0 && clips.length > 1 && !c.superseded ? h('span.chip.ok', 'Newest') : null,
        h('span.grow'),
        h('button.btn.ghost.sm', { onclick: () => { c.superseded = !c.superseded; app.touch('any'); onChange && onChange(); } }, c.superseded ? 'Restore' : 'Superseded')));
    box.append(card);
  });
  return box;
}
