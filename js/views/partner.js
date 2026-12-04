// Writing partner, on screen: one question at a time, grounded in what you wrote. Answers go into
// the section and, dated, back into the note they came from. Also the Questions button for each
// section, and the focus filter that keeps a section to what came from one note.
import { introBanner, firstTime, TIPS } from '../ui/tips.js';
import { h, esc, uid, fmtDate } from '../core/util.js';
import { noteTitle, placesLabel, sectionLabel } from '../core/model.js';
import { questions, composeLogline, sitting, SITTING } from '../core/partner.js';
import { appendDevLog, fieldAppend, fieldText, targetName } from '../core/sync.js';
import { charNames, placeNames, countOf } from '../core/names.js';
import { saveVersion } from '../core/history.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast } from '../ui/ui.js';
import { renameDialog, placeRenameDialog } from './people.js';
import { termRegex } from '../core/text.js';
import { plain, wordCount } from '../core/util.js';

export const partnerOn = (app) => app.settings.partner !== false;

/* ---------------- answering ---------------- */
function mark(p, q, s) { p.partner = p.partner || {}; p.partner.done = p.partner.done || {}; p.partner.done[q.id] = { s, at: Date.now() }; }

/**
 * Apply one answer. Creates people and places, fills fields, links the answer back to its note.
 * @returns {label, text, where} for the summary, or null when nothing was written
 */
export async function applyAnswer(app, q, value) {
  const p = app.project;
  const v = typeof value === 'string' ? value.trim() : value;
  if (v === '' || v == null) return null;
  const log = [];
  let result = null;
  const record = (label, text, where, target = null) => {
    const ans = { id: uid('a'), qid: q.id, kind: target ? 'field' : 'record', noteId: q.noteId || app.focus?.noteId || null, target, label, text, at: Date.now() };
    p.answers = [...(p.answers || []), ans];
    if (ans.noteId) log.push({ ansId: target ? ans.id : '', label, text });
    result = { label, text, where };
  };
  const PL = placesLabel(p);
  if (q.kind === 'new-name') {
    if (v === 'character') { const c = app.newCharacter({ name: q.name, fromNote: q.noteId }); record('New character', c.name, 'Characters'); }
    else if (v === 'place') { const pl = app.newPlace({ name: q.name, fromNote: q.noteId }); record(`New ${PL.one}`, pl.name, PL.many); }
    else { p.partner = p.partner || {}; p.partner.notNames = [...new Set([...(p.partner.notNames || []), q.name])]; }
  } else if (q.kind === 'name-role' || q.kind === 'name-pronoun') {
    const role = q.role;
    const c = app.newCharacter({ name: v, occupation: role && role.occupation ? role.noun : '', aliases: role ? [role.phrase] : [], fromNote: q.noteId });
    record('New character', role ? `${c.name}, ${role.phrase}` : `${c.name} (“${q.key}” in this note)`, 'Characters');
  } else if (q.kind === 'new-place') {
    if (v === 'add') { const pl = app.newPlace({ name: q.name, fromNote: q.noteId }); record(`New ${PL.one}`, pl.name, PL.many); }
    else { p.partner = p.partner || {}; p.partner.notPlaces = [...new Set([...(p.partner.notPlaces || []), q.key])]; }
  } else if (q.kind === 'protagonist') {
    if (v === 'ensemble') { p.partner = p.partner || {}; p.partner.ensemble = true; }
    else { const c = p.characters.find((x) => x.id === v); if (c) { c.role = 'Protagonist'; record('Protagonist', c.name || c.cue, 'Characters'); } }
  } else if (q.kind === 'card-beat') {
    const c = p.cards.find((x) => x.id === q.target.id);
    if (c && v !== 'no') { c.beat = v; const b = p.beats.items.find((x) => x.id === v); record(`${c.title || 'Idea card'} · beat`, b ? b.name : v, 'Structure'); }
  } else if (q.kind === 'own' && !q.target) {
    // a question you left yourself: the answer goes under it, dated, in that note
    const n = p.notes.find((x) => x.id === q.noteId);
    record(q.label, v, n ? `“${noteTitle(n)}”` : 'your note');
  } else if (q.target && q.target.kind === 'newcard') {
    const c = { id: uid('c'), pid: null, title: q.label, summary: v, color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [], tags: [q.target.slot] };
    p.cards.push(c);
    record(`${q.label}`, v, 'Structure', { kind: 'card', id: c.id, field: 'summary' });
  } else if (q.target) {
    if (q.target.kind === 'story' && q.target.field === 'logline' && fieldText(p, q.target)?.trim()) return null;
    if (!fieldAppend(p, q.target, v)) return null;
    const where = { story: 'Story', character: 'Characters', place: PL.many, beat: 'Structure', rel: 'Characters', card: 'Structure' }[q.target.kind] || '';
    record(q.label || targetName(p, q.target), v, where, q.target);
  }
  mark(p, q, 'answered');
  // write the dated line into the note, after keeping a version of it as it was
  const noteId = q.noteId || app.focus?.noteId || null;
  const note = noteId ? p.notes.find((n) => n.id === noteId) : null;
  if (note && log.length) {
    await saveVersion(p.id, note, { why: 'Before the writing partner added to it' }).catch(() => {});
    appendDevLog(note, log);
    app.bus.emit('note:external', note.id);
  }
  app.touch('any');
  return result;
}

/* ---------------- the sheet ---------------- */
/**
 * Ask questions one at a time.
 * opts: { section ('all' or one), noteId, list (precomputed), onDone, intro }
 */
export function openQuestions(app, { section = 'all', noteId = null, list = null, onDone, intro = '' } = {}) {
  const p = app.project;
  const qs = sitting(list || questions(p, { section, noteId })); // a few at a time; the rest wait
  if (!qs.length) { toast(noteId ? 'No questions from this note right now. It has what it needs.' : 'No questions right now.'); onDone && onDone([]); return null; }
  const answered = [];
  let i = 0;
  const body = h('div.partner');
  const prog = h('span.partner-prog');
  const back = h('button.btn.ghost.sm', { html: icon('chevron-left') + 'Back' });
  const never = h('button.btn.ghost.sm', { title: 'Don’t ask this again' }, 'Not this one');
  const skip = h('button.btn.sm', 'Skip');
  const save = h('button.btn.primary', { html: 'Save' + icon('chevron-right') });
  let getValue = () => '';
  const where = noteId ? `From “${noteTitle(p.notes.find((n) => n.id === noteId) || {})}”` : section === 'all' ? 'Across the story' : sectionLabel(p, section);
  const banner = introBanner(app, 'questions'); // the first time, what the partner is, in its own sheet
  if (banner) banner.querySelector('button').addEventListener('click', () => { banner.dismissed = true; });
  const m = modal({
    title: 'Writing partner', sub: where, size: 'wide', cls: 'partner-modal',
    body,
    foot: (api) => foot(h('div.left', back, never), prog, skip, save),
    onClose: () => { onDone && onDone(answered); },
  });
  function draw() {
    body.innerHTML = '';
    back.style.visibility = i > 0 && i < qs.length ? 'visible' : 'hidden';
    if (i >= qs.length) return drawDone();
    never.style.display = ''; skip.style.display = ''; save.style.display = '';
    const q = qs[i];
    prog.textContent = `${i + 1} of ${qs.length}`;
    if (i === 0 && banner && !banner.dismissed) body.append(banner);
    else if (i === 0 && intro) body.append(h('p.small.muted', { style: { marginTop: 0 } }, intro));
    const src = q.noteId ? p.notes.find((n) => n.id === q.noteId) : null;
    if (q.quote) body.append(h('blockquote.partner-quote', h('div', q.quote), src ? h('button.chip', { onclick: () => { m.close(); app.reveal({ k: 'note', id: src.id, term: q.quote.replace(/^…/, '').slice(0, 40) }); }, html: icon('notebook-pen', 'sm') + esc(noteTitle(src)) }) : null));
    body.append(h('h3.partner-ask', q.ask));
    if (q.why) body.append(h('p.partner-why', q.why));
    const box = h('div.partner-input');
    body.append(box);
    if (q.input === 'choice') {
      save.style.display = 'none';
      box.append(h('div.partner-choices', ...q.options.map((o, k) => h(`button.btn${k === 0 ? '.primary' : ''}`, { onclick: () => answer(o.id) }, o.label))));
      getValue = () => '';
    } else if (q.input === 'logline') {
      const f = { when: '', who: q.parts?.who || '', want: q.parts?.want || '', but: '', stakes: '' };
      const out = h('textarea.textarea.partner-big', { rows: 3, placeholder: 'Your logline appears here. Edit it freely.' });
      let touched = false;
      out.addEventListener('input', () => { touched = true; });
      const refresh = () => { if (!touched) out.value = (f.who || f.want) ? composeLogline(f) : ''; };
      const part = (k, label, ph) => { const inp = h('input.input', { value: f[k], placeholder: ph }); inp.addEventListener('input', () => { f[k] = inp.value; refresh(); }); return h('div.field', h('label', label), inp); };
      box.append(h('div.grid2', part('who', 'Who', 'e.g. a singer who stopped singing'), part('want', 'Must', 'e.g. sell her father’s ferry'), part('but', 'But', 'e.g. an old woman on board knows his last song'), part('stakes', 'Or else', 'e.g. she’ll never sing again')),
        h('div', { style: { marginTop: '6px' } }, part('when', 'When (optional)', 'e.g. her father dies')), h('div.field', { style: { marginTop: '10px' } }, h('label', 'The logline'), out));
      refresh();
      getValue = () => out.value;
    } else {
      const multi = q.input === 'text';
      const inp = multi ? h('textarea.textarea.partner-big', { rows: 3, placeholder: q.placeholder || '' }) : h('input.input.partner-big', { placeholder: q.placeholder || '' });
      if (q.prefill) inp.value = q.prefill;
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (!multi || e.metaKey || e.ctrlKey)) { e.preventDefault(); answer(inp.value); } });
      box.append(inp);
      if (q.chips && q.chips.length) box.append(h('div.tags', { style: { marginTop: '8px' } }, ...q.chips.map((w) => h('button.chip', { onclick: () => { const s = inp.selectionStart ?? inp.value.length; inp.value = inp.value.slice(0, s) + w + inp.value.slice(s); inp.focus(); } }, w))));
      getValue = () => inp.value;
      setTimeout(() => inp.focus(), 40);
    }
  }
  function drawDone() {
    prog.textContent = '';
    const more = questions(p, { section, noteId }).length; // what's still open after this sitting
    never.style.display = 'none'; skip.style.display = 'none'; save.style.display = 'none';
    back.style.visibility = 'hidden';
    const note = noteId ? p.notes.find((n) => n.id === noteId) : null;
    body.append(h('div.empty', { style: { height: 'auto', padding: '26px 10px' } }, h('div.art', { style: { background: 'var(--spark-soft)', color: 'var(--spark-ink)' }, html: icon('sparkles') }),
      h('h3', answered.length ? `${answered.length} answer${answered.length === 1 ? '' : 's'} saved` : 'That’s all for now'),
      h('p', answered.length ? `In ${[...new Set(answered.map((a) => a.where).filter(Boolean))].join(', ') || 'the story'}${note ? `, and in “${noteTitle(note)}” under Developed · ${fmtDate(Date.now())}` : ''}. Change either one and the other follows.` : 'Come back when you’ve written more; the questions change with your notes.'),
      h('div.row', note ? h('button.btn', { onclick: () => { m.close(); app.reveal({ k: 'note', id: note.id, term: 'Developed' }); }, html: icon('notebook-pen') + 'Open the note' }) : null,
        more ? h('button.btn', { onclick: () => { m.close(); setTimeout(() => openQuestions(app, { section, noteId, onDone }), 220); } }, 'A few more') : null,
        h('button.btn.primary', { onclick: () => m.close() }, 'Done'))));
  }
  async function answer(v) {
    const q = qs[i];
    try {
      const r = await applyAnswer(app, q, v);
      if (r) answered.push(r);
    } catch (e) { console.error(e); toast('Couldn’t save that answer: ' + (e.message || e), { kind: 'bad' }); return; }
    i++; draw();
  }
  save.addEventListener('click', () => answer(getValue()));
  skip.addEventListener('click', () => { mark(p, qs[i], 'skipped'); app.touch('any', { silent: true }); i++; draw(); });
  never.addEventListener('click', () => { mark(p, qs[i], 'never'); app.touch('any', { silent: true }); i++; draw(); });
  back.addEventListener('click', () => { if (i > 0) { i--; draw(); } });
  draw();
  return m;
}

/* ---------------- the Questions button and the first-visit prompt ---------------- */
export function questionsButton(app, section, { onDone, compact = false } = {}) {
  const b = h(`button.btn.sm.partner-btn${compact ? '.icon-only' : ''}`, { 'aria-label': 'Questions from the writing partner', 'data-tip': 'questions' });
  const refresh = () => {
    if (!partnerOn(app) || !app.project) { b.style.display = 'none'; return; }
    const n = questions(app.project, { section, noteId: app.focus?.noteId || null }).length;
    b.style.display = n ? '' : 'none';
    b.innerHTML = icon('message-circle-question') + (compact ? '' : '<span class="hide-phone">Questions</span>') + `<span class="badge">${Math.min(n, SITTING)}</span>`; // the next few, not the whole backlog
  };
  b.addEventListener('click', () => openQuestions(app, { section, noteId: app.focus?.noteId || null, onDone: () => { refresh(); onDone && onDone(); } }));
  // the section paints first; the count follows a moment later (reading every note can take a beat in a big story)
  let queued = false;
  const later = () => { if (queued) return; queued = true; (window.requestIdleCallback || ((f) => setTimeout(f, 60)))(() => { queued = false; if (b.isConnected) refresh(); }, { timeout: 600 }); };
  b.style.display = 'none';
  later();
  b.refresh = later;
  return b;
}
/** Open the sheet by itself the first time a section has something new to ask. */
export function autoAsk(app, section, { onDone } = {}) {
  if (!partnerOn(app) || app.settings.partnerAuto === false || !app.project) return;
  const p = app.project;
  // worked out after the section has appeared, never in the way of opening it
  setTimeout(() => {
    if (app.project !== p || document.querySelector('.scrim') || app.route.section !== section) return;
    const qs = questions(p, { section, noteId: app.focus?.noteId || null });
    p.partner = p.partner || {};
    const shown = p.partner.shown = p.partner.shown || {};
    const fresh = qs.filter((q) => !shown[q.id]);
    if (!fresh.length) return;
    for (const q of qs) shown[q.id] = Date.now();
    app.touchQuiet(); // remembering what was shown is bookkeeping, not an edit to the story
    openQuestions(app, { section, noteId: app.focus?.noteId || null, list: qs, onDone, intro: 'New in your notes since you were last here. Skip anything, and switch these pop-ups off in Settings → Writing.' });
  }, 450);
}

/* ---------------- focus on one note ---------------- */
export function setFocus(app, noteId) {
  const n = noteId ? app.project?.notes.find((x) => x.id === noteId) : null;
  app.focus = n ? { noteId: n.id } : null;
  app.bus.emit('focus', app.focus);
  if (n && firstTime(app, 'focus')) setTimeout(() => toast(TIPS.focus.text, { timeout: 9000 }), 700);
}
/** Whether an entity belongs to the note in focus: mentioned in it, filed from it, or answered from it. */
export function inFocus(app, kind, ent) {
  const f = app.focus; const p = app.project;
  if (!f || !p) return true;
  const note = p.notes.find((n) => n.id === f.noteId);
  if (!note) return true;
  if (ent.fromNote === note.id) return true;
  const names = kind === 'character' ? charNames(ent) : kind === 'place' ? placeNames(ent) : [];
  if (names.length && countOf((note.title || '') + '\n' + (note.text || ''), names)) return true;
  const linked = (to) => to && ((to.kind === kind && to.id === ent.id) || (kind === 'character' && to.kind === 'rel' && (to.a === ent.id || to.b === ent.id)) || (kind === 'card' && to.kind === 'card' && to.id === ent.id) || (kind === 'beat' && to.kind === 'beat' && to.id === ent.id));
  if ((p.clips || []).some((c) => c.from?.noteId === note.id && linked(c.to))) return true;
  if ((p.answers || []).some((a) => a.noteId === note.id && linked(a.target))) return true;
  return false;
}
/** "Showing what came from ‘note’ ✕" */
export function focusChip(app, { onClear, what = 'what came from' } = {}) {
  const p = app.project;
  const n = app.focus ? p.notes.find((x) => x.id === app.focus.noteId) : null;
  if (!n) return null;
  const chip = h('div.focus-chip', { title: `Showing ${what} “${noteTitle(n)}”. The script is never filtered.` }, h('span', { html: icon('focus', 'sm') }), h('span.grow', `From “${noteTitle(n)}”`),
    h('button.btn.ghost.sm', { onclick: () => { setFocus(app, null); onClear && onClear(); } }, 'Show all'));
  return chip;
}

/* ---------------- a name changed inside a note ---------------- */
/** Ask what a renamed name in a note means, and do it. r: {kind, id, from, to} */
export function renameChoice(app, note, r, { onDone } = {}) {
  const p = app.project;
  const isChar = r.kind === 'character';
  const ent = isChar ? p.characters.find((c) => c.id === r.id) : p.places.find((x) => x.id === r.id);
  const PL = placesLabel(p);
  const resolve = () => { note.renames = (note.renames || []).filter((x) => !(x.from === r.from && x.to === r.to)); app.touch('notes'); app.runAnalysis(); onDone && onDone(); };
  if (!ent) { resolve(); return; }
  const who = isChar ? (ent.name || ent.cue) : (ent.name || ent.heading);
  const opt = (ic, title, sub, fn, primary) => h('button.card-box', { style: { display: 'flex', gap: '12px', alignItems: 'center', width: '100%', textAlign: 'left', cursor: 'pointer', padding: '12px 14px', ...(primary ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-soft)' } : {}) }, onclick: () => { m.close(); fn(); } },
    h('span', { style: { color: 'var(--accent)' }, html: icon(ic) }), h('span.grow', h('div', { style: { fontWeight: 650 } }, title), h('div.small.muted', sub)));
  const m = modal({
    title: `${r.from} → ${r.to}`, sub: `You changed this name in “${noteTitle(note)}”. What does it mean?`, size: 'narrow',
    body: h('div.col', { style: { gap: '8px' } },
      opt('pencil', `Rename ${who} everywhere`, `${isChar ? 'Characters, the script' : PL.many + ', the scene headings'} and your notes. You see it before anything changes.`, () => {
        if (isChar) renameDialog(app, ent, (ok) => ok && resolve(), { name: r.to, notes: true });
        else placeRenameDialog(app, ent, (ok) => ok && resolve(), { name: r.to, notes: true });
      }, true),
      opt('link-2', 'Only in this note', `${r.to} becomes another name for ${who}, so this note still links to ${isChar ? 'them' : 'it'}.`, () => { ent.aliases = [...new Set([...(ent.aliases || []), r.to])]; app.touch('any'); toast(`${who} is now also called ${r.to}`); resolve(); }),
      opt(isChar ? 'user-plus' : 'map-pin', isChar ? `${r.to} is someone new` : `${r.to} is somewhere new`, `Add ${r.to} to ${isChar ? 'Characters' : PL.many}, and keep ${who} as ${isChar ? 'they are' : 'it is'}.`, () => {
        if (isChar) app.newCharacter({ name: r.to, fromNote: note.id }); else app.newPlace({ name: r.to, fromNote: note.id });
        toast(`Added ${r.to}`); resolve();
      }),
      opt('undo-2', `Put ${r.from} back in this note`, `Change ${r.to} back to ${r.from} in “${noteTitle(note)}”.`, () => {
        const t = document.createElement('template'); t.innerHTML = note.html || '';
        const w = document.createTreeWalker(t.content, NodeFilter.SHOW_TEXT); let x;
        while ((x = w.nextNode())) x.nodeValue = x.nodeValue.replace(termRegex(r.to, true, 'gu'), r.from);
        note.html = t.innerHTML; note.text = plain(note.html); note.words = wordCount(note.text); note.updated = Date.now();
        app.bus.emit('note:external', note.id); resolve();
      })),
  });
}
