// Develop: read a note, propose where each passage belongs, file the ones you tick (with a link back
// to the note), then let the writing partner ask what the note leaves open. Developing again later
// only offers passages that are new or changed. It never overwrites a section and never touches the script.
import { introBanner } from '../ui/tips.js';
import { h, esc, uid, fmtDate, plain, wordCount } from '../core/util.js';
import { termRegex, normalize, hash } from '../core/text.js';
import { noteTitle, formatOf, placesLabel } from '../core/model.js';
import { findNames, findPlaces, charNames, placeNames } from '../core/names.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast } from '../ui/ui.js';
import { applyClip, destinations } from './filing.js';
import { openQuestions, partnerOn, setFocus } from './partner.js';
import { questions, noteBody } from '../core/partner.js';

const STORY_LABELS = { logline: 'logline', premise: 'premise', theme: 'theme', synopsis: 'synopsis', tone: 'tone', world: 'world', setting: 'world', research: 'world', question: 'questions', questions: 'questions', treatment: 'treatment' };
const CHAR_FIELDS = [
  ['want', /\b(wants?|wanted|desires?|dreams? of|longs? for|is after|goal|hopes? to)\b/i],
  ['need', /\b(needs? to|must learn|has to learn|really needs|needs)\b/i],
  ['wound', /\b(wound|trauma|lost (?:her|his|their)|death of|never forgave|scar|regret|haunted|abandon(?:ed)?)\b/i],
  ['voice', /\b(voice|speaks?|talks?|accent|says things|never says|way (?:she|he|they) talk|vocabulary|stammer|whispers?)\b/i],
  ['look', /\b(wears?|looks? like|hair|eyes|tall|moves|walks|gesture|hands)\b/i],
  ['backstory', /\b(grew up|childhood|used to|years ago|was born|raised|before the story|as a (?:girl|boy|child))\b/i],
  ['arc', /\b(by the end|changes?|learns?|becomes|turns into|arc)\b/i],
];
const DECIDE = /\b(i(?:'|’)?ve decided|decided|definitely|for sure|locked|final answer|from now on|rule:|always|never)\b/i;
const QUESTION = /\?\s*$|^(what if|why|how|should|does|do|is|are|who|where|when|could|would)\b/i;
const SCENE = /^\s*(INT|EXT|INT\.?\/EXT|I\/E)[.\s]/i;

/** Top-level blocks of a note's HTML; the dated Developed log is the partner's, not material to develop. */
function blocksOf(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const out = [];
  const walk = (root) => {
    for (const el of root.children) {
      if (el.matches('h3[data-devday], ul[data-devlog]')) continue;
      if (/^(UL|OL)$/.test(el.tagName)) { for (const li of el.children) out.push(li); continue; }
      if (el.tagName === 'DIV') { walk(el); continue; }
      if (/^(P|H1|H2|H3|BLOCKQUOTE|LI|PRE)$/.test(el.tagName)) out.push(el);
    }
  };
  walk(tpl.content);
  return { tpl, blocks: out };
}
const blockKey = (text) => hash(normalize(text).replace(/\s+/g, ' ').trim());

function mentioned(list, text, names) { return list.filter((x) => names(x).some((n) => termRegex(n, true, 'iu').test(text))); }

/** Propose a destination for one passage. */
export function classify(p, text) {
  const t = text.trim();
  if (wordCount(t) < 3) return null;
  const chars = mentioned(p.characters, t, charNames);
  const places = mentioned(p.places, t, (x) => placeNames(x).filter((n) => n.length > 2));
  const label = /^([A-Za-z][\w’' -]{1,28})\s*[:—–-]\s+(.+)$/s.exec(t);
  if (label) {
    const key = label[1].trim().toLowerCase();
    if (STORY_LABELS[key]) return { to: { kind: 'story', field: STORY_LABELS[key] }, text: label[2].trim(), why: `Labelled “${label[1].trim()}”` };
    const who = p.characters.find((c) => charNames(c).some((n) => normalize(n) === normalize(label[1].trim())));
    if (who && /^[“"']/.test(label[2].trim())) return { to: { kind: 'character', id: who.id, field: 'lines' }, text: label[2].trim(), why: `A line for ${who.name || who.cue}` };
    if (who) return { to: { kind: 'character', id: who.id, field: fieldFor(label[2]) }, text: label[2].trim(), why: `About ${who.name || who.cue}` };
  }
  if (SCENE.test(t)) return { to: { kind: 'newcard' }, text: t, why: 'Reads like a scene' };
  if (QUESTION.test(t) && t.length < 260) return { to: { kind: 'story', field: 'questions' }, text: t, why: 'An open question' };
  if (/^[“"]/.test(t) && chars.length === 1) return { to: { kind: 'character', id: chars[0].id, field: 'lines' }, text: t, why: `Sounds like ${chars[0].name || chars[0].cue}` };
  if (DECIDE.test(t)) {
    const words = new Set(normalize(t).split(/\W+/).filter((w) => w.length > 3));
    const dec = p.decisions.find((d) => normalize(d.title).split(/\W+/).filter((w) => w.length > 3 && words.has(w)).length >= 2);
    if (dec) return { to: { kind: 'decision', id: dec.id }, text: t, why: `Relates to “${dec.title}”` };
    return { to: { kind: 'newdecision' }, text: t, why: 'Sounds like a decision' };
  }
  if (chars.length === 1) return { to: { kind: 'character', id: chars[0].id, field: fieldFor(t) }, text: t, why: `About ${chars[0].name || chars[0].cue}` };
  if (places.length === 1 && chars.length === 0) return { to: { kind: 'place', id: places[0].id }, text: t, why: `About ${places[0].name || places[0].heading}` };
  for (const b of p.beats.items) if (b.name.length > 3 && termRegex(b.name, true, 'iu').test(t)) return { to: { kind: 'beat', id: b.id }, text: t, why: `Mentions the ${b.name}` };
  for (const m of p.motifs) if ([m.name, ...(m.terms || [])].filter(Boolean).some((x) => termRegex(x, true, 'iu').test(t))) return { to: { kind: 'motif', id: m.id }, text: t, why: `Motif “${m.name}”` };
  if (chars.length >= 2 && wordCount(t) > 25) return { to: { kind: 'story', field: 'treatment' }, text: t, why: `${chars.map((c) => c.name || c.cue).slice(0, 3).join(', ')} together: story material`, low: true };
  return null;
}
function fieldFor(t) { for (const [f, re] of CHAR_FIELDS) if (re.test(t)) return f; return 'notes'; }

function describe(p, to) {
  if (to.kind === 'newcard') return 'New scene idea card';
  if (to.kind === 'newdecision') return 'New open decision';
  if (to.kind === 'newcharacter') return `New character: ${to.name}`;
  if (to.kind === 'newplace') return `New ${placesLabel(p).one}: ${to.name}`;
  const d = destinations(p).find((x) => x.to && JSON.stringify(x.to) === JSON.stringify(to));
  if (d) return `${d.grp} · ${d.label}`;
  if (to.kind === 'character') { const c = p.characters.find((x) => x.id === to.id); return c ? `${c.name || c.cue} · ${to.field}` : 'Character'; }
  return to.kind;
}

/** Has this note anything left to develop: never developed, or changed since. */
export function needsDeveloping(p, n) {
  if (n.deleted || (n.words || 0) < 25) return false;
  if (!n.dev) return !(p.clips || []).some((c) => c.from && c.from.noteId === n.id);
  return (n.updated || 0) > (n.dev.at || 0) + 2000 && changedBlocks(n) > 0;
}
function changedBlocks(n) { const seen = n.dev?.seen || {}; return blocksOf(n.html).blocks.filter((el) => !el.querySelector('mark.clip') && wordCount(el.textContent) >= 3 && !seen[blockKey(el.textContent)]).length; }
export const undevelopedNotes = (p) => p.notes.filter((n) => needsDeveloping(p, n));

/**
 * The Develop sheet for one or more notes.
 * opts: { all: offer every passage again, onDone }
 */
export function developNotes(app, notes, { all = false, onDone } = {}) {
  const p = app.project;
  const rows = [];
  const offered = new Map(); // note -> keys of passages shown
  const known = [...p.characters.flatMap(charNames), ...p.places.flatMap(placeNames), ...(p.partner?.notNames || [])];
  for (const note of notes) {
    const { blocks } = blocksOf(note.html);
    const seen = all ? {} : (note.dev?.seen || {});
    const keys = [];
    blocks.forEach((el, bi) => {
      if (el.querySelector('mark.clip')) return;
      const text = (el.innerText || el.textContent || '').trim();
      const k = blockKey(text);
      if (seen[k]) return;
      keys.push(k);
      const c = classify(p, text);
      if (c) rows.push({ note, bi, ...c, on: !c.low });
    });
    offered.set(note, keys);
    const t = noteBody(note);
    const places = new Set(findPlaces(t, { known, people: p.characters.flatMap(charNames) }).filter((x) => x.proper).map((x) => normalize(x.name)));
    for (const nm of findNames(t, { known }).slice(0, 5)) {
      if (places.has(normalize(nm.name)) || rows.some((r) => r.to.kind === 'newcharacter' && r.to.name === nm.name)) continue;
      const bi = blocks.findIndex((el) => termRegex(nm.name, true, 'u').test(el.textContent || ''));
      rows.push({ note, bi, to: { kind: 'newcharacter', name: nm.name }, text: (blocks[bi]?.textContent || nm.name).trim(), why: `“${nm.name}” comes up ${nm.count} times`, on: false });
    }
  }
  const single = notes.length === 1 ? notes[0] : null;
  const askAfter = partnerOn(app);
  const afterwards = (filedCount) => {
    for (const [note, keys] of offered) { note.dev = { at: Date.now(), seen: { ...(all ? {} : note.dev?.seen || {}), ...Object.fromEntries(keys.map((k) => [k, 1])) } }; }
    app.touch('notes', { silent: true });
    if (single) setFocus(app, single.id);
    const qs = askAfter && single ? questions(p, { noteId: single.id }) : [];
    if (qs.length) openQuestions(app, { noteId: single.id, list: qs, intro: filedCount ? `Filed ${filedCount} passage${filedCount === 1 ? '' : 's'}. Now, what this note leaves open:` : 'Nothing new to file, but this note leaves a few things open:', onDone });
    else onDone && onDone();
  };
  if (!rows.length) {
    if (askAfter && single && questions(p, { noteId: single.id }).length) { afterwards(0); return; }
    toast(single ? (all ? 'Nothing in this note looks ready to file yet. Select a passage and use File to… when it is.' : 'Nothing new in this note since you last developed it.') : 'Nothing new to develop. Everything is filed or still in progress.', { timeout: 6000 });
    if (offered.size) for (const [note, keys] of offered) note.dev = { at: Date.now(), seen: { ...(note.dev?.seen || {}), ...Object.fromEntries(keys.map((k) => [k, 1])) } };
    return;
  }
  const dests = destinations(p).filter((d) => d.to);
  const list = h('div.col', { style: { gap: '8px' } });
  const count = h('span');
  const fileBtn = h('button.btn.primary');
  const refresh = () => { const n = rows.filter((r) => r.on).length; fileBtn.textContent = n ? `File ${n} passage${n === 1 ? '' : 's'}` : (askAfter && single ? 'Skip to questions' : 'Done'); count.textContent = `${rows.length} suggestion${rows.length === 1 ? '' : 's'} from ${single ? 'this note' : notes.length + ' notes'}`; };
  rows.forEach((r) => {
    const cb = h('input', { type: 'checkbox', checked: r.on || null, style: { width: '20px', height: '20px', accentColor: 'var(--accent)', flex: 'none', marginTop: '2px' } });
    cb.addEventListener('change', () => { r.on = cb.checked; refresh(); });
    const sel = h('select.select', { style: { height: '30px', fontSize: '12.5px' } });
    const cur = JSON.stringify(r.to);
    sel.append(h('option', { value: cur, selected: true }, describe(p, r.to)));
    for (const d of dests) { const v = JSON.stringify(d.to); if (v !== cur) sel.append(h('option', { value: v }, `${d.grp} · ${d.label}`)); }
    sel.addEventListener('change', () => { r.to = JSON.parse(sel.value); r.on = true; cb.checked = true; refresh(); });
    list.append(h('label.card-box', { style: { display: 'flex', gap: '12px', alignItems: 'flex-start', padding: '10px 12px', cursor: 'pointer' } }, cb,
      h('div.grow', { style: { minWidth: 0 } },
        h('div', { style: { font: '15px/1.5 var(--serif)', display: '-webkit-box', WebkitLineClamp: '3', WebkitBoxOrient: 'vertical', overflow: 'hidden' } }, r.text),
        h('div.small.muted', { style: { margin: '4px 0 6px' } }, h('span', { html: icon('aperture', 'sm') }), ` ${r.why}`, notes.length > 1 ? ` · ${noteTitle(r.note)}` : ''),
        sel)));
  });
  refresh();
  const again = single && single.dev ? h('button.btn.ghost.sm', { onclick: () => { m.close(); developNotes(app, notes, { all: true, onDone }); } }, 'Show every passage again') : null;
  const sub = single && single.dev && !all ? `New and changed passages since ${fmtDate(single.dev.at)}. Already-filed passages and what you left before aren’t offered again.` : 'Suggestions, not decisions: tick what belongs, change where it goes, leave the rest in your notes. Nothing is overwritten, and the script is never touched.';
  const m = modal({
    title: single ? `Develop “${noteTitle(single)}”` : `Develop ${notes.length} notes`, sub, size: 'wide',
    body: h('div', introBanner(app, 'develop'), h('div.small.muted', { style: { marginBottom: '10px' } }, count), list),
    foot: (api) => foot(h('div.left', h('button.btn.ghost.sm', { onclick: () => { rows.forEach((r) => { r.on = true; }); list.querySelectorAll('input[type=checkbox]').forEach((c) => { c.checked = true; }); refresh(); } }, 'Tick all'), again), h('button.btn', { onclick: () => api.close() }, 'Cancel'), fileBtn),
  });
  fileBtn.addEventListener('click', () => {
    const before = app.flags.filter((f) => f.sev !== 'info').length;
    const byNote = new Map();
    let n = 0;
    for (const r of rows.filter((x) => x.on)) {
      let to = r.to;
      if (to.kind === 'newcharacter') { const c = app.newCharacter({ name: to.name, fromNote: r.note.id }); to = { kind: 'character', id: c.id, field: 'notes' }; }
      else if (to.kind === 'newcard') { const c = { id: uid('c'), pid: null, title: (r.text.split('\n')[0] || '').slice(0, 60), summary: '', color: '', status: 'idea', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [], fromNote: r.note.id }; p.cards.push(c); to = { kind: 'card', id: c.id, field: 'summary' }; }
      else if (to.kind === 'newdecision') { const d = { id: uid('d'), title: r.text.split(/(?<=[.!?])\s/)[0].slice(0, 90), state: 'open', body: '', options: [], created: Date.now(), updated: Date.now() }; p.decisions.push(d); to = { kind: 'decision', id: d.id }; }
      if (!applyClip(app, to, r.text, r.note)) continue;
      const clip = { id: uid('k'), text: r.text, from: { noteId: r.note.id, title: noteTitle(r.note) }, noteDate: r.note.updated, at: Date.now(), to, sorted: true };
      p.clips.push(clip);
      if (!byNote.has(r.note)) byNote.set(r.note, []);
      byNote.get(r.note).push({ bi: r.bi, clip });
      n++;
    }
    // mark filed passages in their notes, so the link shows both ways
    for (const [note, marks] of byNote) {
      const { tpl, blocks } = blocksOf(note.html);
      for (const { bi, clip } of marks) {
        const el = blocks[bi];
        if (!el || el.querySelector('mark.clip')) continue;
        const mk = document.createElement('mark'); mk.className = 'clip'; mk.dataset.clip = clip.id;
        mk.append(...el.childNodes); el.append(mk);
      }
      note.html = tpl.innerHTML;
      app.bus.emit('note:external', note.id);
    }
    m.close();
    app.touch('any');
    app.runAnalysis();
    const extra = app.flags.filter((f) => f.sev !== 'info').length - before;
    if (n) toast(`Filed ${n} passage${n === 1 ? '' : 's'}${extra > 0 ? ` · ${extra} new thing${extra === 1 ? '' : 's'} to check` : ''}`, extra > 0 ? { action: 'Review', onAction: () => app.open('review'), timeout: 8000 } : {});
    afterwards(n);
  });
}

// kept for older callers
export const sortNotes = developNotes;
export const unsortedNotes = undevelopedNotes;
