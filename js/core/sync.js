// Notes and sections in step. Answers to the writing partner are written into the section and,
// as a dated line, back into the note they came from. After that:
//  · edit the line in the note and the section follows; edit the section and the note's line follows;
//  · edit both differently and it becomes a check to decide;
//  · a passage you developed into a section and later changed in the note is flagged, never pushed over;
//  · a name you change inside a note is noticed, and you choose what it means.
// Nothing here ever changes the script.
import { esc, uid, plain, localISO, fmtDate, wordCount } from './util.js';
import { normalize, hash, stripTags } from './text.js';
import { noteTitle, placesLabel } from './model.js';
import { charNames, placeNames, detectRenames } from './names.js';

// written into the note, so always the full date, never "Today"
const longDate = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const DAY_LABEL = (iso) => { const [y, m, d] = iso.split('-').map(Number); return longDate(new Date(y, m - 1, d).getTime()); };
const norm = (s) => normalize(String(s || '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim());
const tight = (s) => norm(s).replace(/\s+/g, '');
const words = (s) => new Set(norm(s).split(/[^\p{L}\p{N}']+/u).filter((w) => w.length > 2));
function similarity(a, b) { const A = words(a), B = words(b); let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(1, Math.max(A.size, B.size)); }

/* ---------------- the dated log inside a note ---------------- */
function parse(html) { const t = document.createElement('template'); t.innerHTML = html || ''; return t; }
function finishNote(note, t) {
  note.html = t.innerHTML;
  note.text = plain(note.html);
  note.words = wordCount(note.text);
  note.updated = Date.now();
}
/** Value of a log line: its text without the bold label. */
function lineValue(li) {
  const c = li.cloneNode(true);
  const b = c.firstElementChild;
  if (b && /^(B|STRONG)$/.test(b.tagName) && /:\s*$/.test(b.textContent)) b.remove();
  return c.textContent.replace(/\s*\((?:edited|changed) [^)]*\)\s*$/i, '').trim();
}
/** Answer id → current value of its line, for one note. The first copy of a line wins. */
export function devLines(note) {
  const out = new Map();
  if (!note || !/data-ans/.test(note.html || '')) return out;
  for (const li of parse(note.html).content.querySelectorAll('li[data-ans]')) { const id = li.getAttribute('data-ans'); if (!out.has(id)) out.set(id, lineValue(li)); }
  return out;
}
/**
 * Add dated lines to a note: under today's "Developed" heading, created if needed, at the end.
 * entries: [{ansId, label, text}]
 */
export function appendDevLog(note, entries) {
  if (!entries.length) return;
  const t = parse(note.html);
  const day = localISO();
  let ul = t.content.querySelector(`ul[data-devlog="${day}"]`);
  if (!ul) {
    // keep the note's last line clean: drop a trailing empty paragraph first
    const last = t.content.lastElementChild;
    if (last && last.tagName === 'P' && !last.textContent.trim() && !last.querySelector('img')) last.remove();
    const hd = document.createElement('h3'); hd.setAttribute('data-devday', day); hd.textContent = `Developed · ${DAY_LABEL(day)}`;
    ul = document.createElement('ul'); ul.setAttribute('data-devlog', day);
    t.content.append(hd, ul);
  }
  for (const e of entries) {
    const li = document.createElement('li');
    if (e.ansId) li.setAttribute('data-ans', e.ansId);
    const b = document.createElement('b'); b.textContent = `${e.label}:`;
    li.append(b, ' ' + e.text);
    ul.append(li);
  }
  finishNote(note, t);
}
/** Rewrite one line's value, keeping its label, and mark it as changed today. */
export function setDevLine(note, ansId, text, { why = 'edited' } = {}) {
  const t = parse(note.html);
  const lis = [...t.content.querySelectorAll(`li[data-ans="${CSS.escape(ansId)}"]`)];
  if (!lis.length) return false;
  const li = lis[0];
  const b = li.firstElementChild && /^(B|STRONG)$/.test(li.firstElementChild.tagName) ? li.firstElementChild.cloneNode(true) : null;
  li.textContent = '';
  if (b) li.append(b, ' ');
  li.append(`${text} (${why} ${longDate(Date.now())})`);
  for (const dup of lis.slice(1)) dup.removeAttribute('data-ans');
  finishNote(note, t);
  return true;
}

/* ---------------- section fields ---------------- */
const HTML_FIELDS = { story: new Set(['premise', 'theme', 'synopsis', 'onePage', 'treatment', 'world', 'tone']), character: new Set(['notes']), place: new Set(['notes']) };
function holder(p, target) {
  if (!target) return null;
  if (target.kind === 'story') return { obj: p.story, key: target.field, html: HTML_FIELDS.story.has(target.field) };
  if (target.kind === 'character') { const c = p.characters.find((x) => x.id === target.id); return c ? { obj: c, key: target.field, html: HTML_FIELDS.character.has(target.field) } : null; }
  if (target.kind === 'place') { const c = p.places.find((x) => x.id === target.id); return c ? { obj: c, key: target.field, html: HTML_FIELDS.place.has(target.field) } : null; }
  if (target.kind === 'beat') { const b = p.beats.items.find((x) => x.id === target.id); return b ? { obj: b, key: 'notes', html: false } : null; }
  if (target.kind === 'card') { const c = p.cards.find((x) => x.id === target.id); return c ? { obj: c, key: target.field || 'summary', html: false } : null; }
  if (target.kind === 'rel') {
    const a = p.characters.find((x) => x.id === target.a), b = p.characters.find((x) => x.id === target.b);
    if (!a || !b) return null;
    let r = (a.rels || []).find((x) => x.who === b.id);
    if (!r) { r = { id: uid('r'), who: b.id, text: '' }; a.rels = [...(a.rels || []), r]; }
    return { obj: r, key: 'text', html: false, mirror: () => { let m = (b.rels || []).find((x) => x.who === a.id); if (!m) { m = { id: uid('r'), who: a.id, text: '' }; b.rels = [...(b.rels || []), m]; } m.text = r.text; } };
  }
  return null;
}
/** Plain text of a target, or null when it no longer exists. */
export function fieldText(p, target) { const h = holder(p, target); if (!h) return null; const v = h.obj[h.key] || ''; return h.html ? plain(v) : String(v); }
/** Add text to a target: set when empty, else a new paragraph after what is there. */
export function fieldAppend(p, target, text) {
  const h = holder(p, target); if (!h) return false;
  const cur = h.obj[h.key] || '';
  if (h.html) h.obj[h.key] = (stripTags(cur).trim() ? cur : '') + text.split(/\n{2,}/).map((x) => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('');
  else h.obj[h.key] = cur.trim() ? `${cur.replace(/\s+$/, '')}\n\n${text}` : text;
  if (h.mirror) h.mirror();
  return true;
}
/** Replace one answer's text inside a target, leaving everything around it alone. */
export function fieldReplace(p, target, oldText, newText) {
  const h = holder(p, target); if (!h) return false;
  const cur = h.obj[h.key] || '';
  if (!h.html) {
    const i = cur.indexOf(oldText);
    if (i >= 0) h.obj[h.key] = cur.slice(0, i) + newText + cur.slice(i + oldText.length);
    else { const paras = cur.split(/\n{2,}/); const k = bestPara(paras, oldText); if (k < 0) return false; paras[k] = newText; h.obj[h.key] = paras.join('\n\n'); }
  } else {
    const t = parse(cur);
    const blocks = [...t.content.querySelectorAll('p,li,h1,h2,h3,blockquote')];
    const k = bestPara(blocks.map((b) => b.textContent), oldText);
    if (k < 0) return false;
    blocks[k].textContent = newText;
    h.obj[h.key] = t.innerHTML;
  }
  if (h.mirror) h.mirror();
  return true;
}
function bestPara(paras, text) {
  let best = -1, score = 0.3;
  paras.forEach((x, i) => { if (norm(x) === norm(text)) { best = i; score = 2; } else { const s = similarity(x, text); if (s > score) { best = i; score = s; } } });
  return best;
}
const contains = (hay, needle) => norm(hay).includes(norm(needle));
/** The paragraph of a target that most likely is the answer, after the writer edited it there. */
function guessEdited(cur, oldText) {
  const paras = String(cur || '').split(/\n{2,}|\n/).map((x) => x.trim()).filter(Boolean);
  if (!paras.length) return null;
  if (paras.length === 1) return paras[0];
  const k = bestPara(paras, oldText);
  return k >= 0 ? paras[k] : null;
}

/* ---------------- answers: one-sided changes follow, two-sided become checks ---------------- */
/**
 * Bring answer lines and their sections into step. Mutates the project.
 * @returns [{answer, dir:'note→section'|'section→note', note}]
 */
export function syncAnswers(p) {
  const changes = [];
  const notes = new Map((p.notes || []).map((n) => [n.id, n]));
  const linesByNote = new Map();
  for (const a of p.answers || []) {
    if (a.kind === 'record' || !a.target) continue;
    const note = notes.get(a.noteId);
    if (note && !linesByNote.has(note.id)) linesByNote.set(note.id, devLines(note));
    const line = note ? linesByNote.get(note.id).get(a.id) : undefined;
    const cur = fieldText(p, a.target);
    delete a.conflict; delete a.missing;
    if (cur === null) continue;
    const inField = contains(cur, a.text);
    const lineSame = line === undefined || norm(line) === norm(a.text);
    if (lineSame && inField) continue;
    if (!lineSame && inField) {
      if (!norm(line)) continue; // an emptied line is a deletion in the note, not an instruction
      if (fieldReplace(p, a.target, a.text, line)) { changes.push({ answer: a, dir: 'note→section', note, from: a.text, to: line }); a.text = line; a.edited = Date.now(); }
      continue;
    }
    if (lineSame && !inField) {
      const nv = guessEdited(cur, a.text);
      if (!nv) { a.missing = true; continue; }
      if (line !== undefined && note) { setDevLine(note, a.id, nv, { why: 'changed' }); linesByNote.set(note.id, devLines(note)); }
      changes.push({ answer: a, dir: 'section→note', note, from: a.text, to: nv });
      a.text = nv; a.edited = Date.now();
      continue;
    }
    a.conflict = { note: line, section: guessEdited(cur, a.text) || cur };
  }
  return changes;
}

/* ---------------- developed passages that changed in the note ---------------- */
const markCache = new Map();
/** clip id → current text of its mark in the note */
function marksOf(note) {
  const c = markCache.get(note.id);
  if (c && c.updated === note.updated && c.len === (note.html || '').length) return c.marks;
  const marks = new Map();
  if (/mark/.test(note.html || '')) for (const m of parse(note.html).content.querySelectorAll('mark.clip[data-clip]')) { const id = m.getAttribute('data-clip'); marks.set(id, (marks.get(id) ? marks.get(id) + ' ' : '') + m.textContent); }
  markCache.set(note.id, { updated: note.updated, len: (note.html || '').length, marks });
  return marks;
}
export function clipNow(p, clip) {
  const note = (p.notes || []).find((n) => n.id === clip.from?.noteId);
  if (!note) return null;
  const t = marksOf(note).get(clip.id);
  return t === undefined ? null : t;
}

/* ---------------- describing targets ---------------- */
export function targetName(p, target) {
  if (!target) return '';
  const PL = placesLabel(p);
  if (target.kind === 'story') return ({ logline: 'the logline', premise: 'the premise', theme: 'the theme', synopsis: 'the synopsis', onePage: 'the one-page synopsis', treatment: 'the treatment', world: 'World & research', tone: 'Tone & references', questions: 'Open questions' })[target.field] || 'the story';
  if (target.kind === 'character') { const c = p.characters.find((x) => x.id === target.id); return c ? `${c.name || c.cue}’s ${target.field === 'notes' ? 'notes' : target.field}` : 'a character'; }
  if (target.kind === 'place') { const c = p.places.find((x) => x.id === target.id); return c ? `${c.name || c.heading} (${({ desc: 'what we see', senses: 'sound, light, smell', history: 'what it means', notes: 'notes' })[target.field] || target.field})` : `a ${PL.one}`; }
  if (target.kind === 'beat') { const b = p.beats.items.find((x) => x.id === target.id); return b ? `the ${b.name} beat` : 'a beat'; }
  if (target.kind === 'card') { const c = p.cards.find((x) => x.id === target.id); return c ? `the card “${c.title || 'Untitled'}”` : 'a card'; }
  if (target.kind === 'rel') { const a = p.characters.find((x) => x.id === target.a), b = p.characters.find((x) => x.id === target.b); return a && b ? `${a.name || a.cue} and ${b.name || b.cue}` : 'a relationship'; }
  if (target.kind === 'decision') { const d = p.decisions.find((x) => x.id === target.id); return d ? `the decision “${d.title}”` : 'a decision'; }
  if (target.kind === 'motif') { const m = p.motifs.find((x) => x.id === target.id); return m ? `the motif “${m.name}”` : 'a motif'; }
  return target.kind;
}
export function targetRef(target) {
  if (!target) return null;
  if (target.kind === 'story') return { k: 'story', id: target.field };
  if (target.kind === 'rel') return { k: 'character', id: target.a };
  return { k: target.kind, id: target.id };
}

/* ---------------- checks ---------------- */
const short = (s, n = 90) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; };
/** Flags for Review: answers changed on both sides, developed passages edited in the note, names changed in a note. */
export function syncFlags(p) {
  const out = [];
  const add = (sev, title, detail, refs, fix, fix2, key) => out.push({ id: hash(['sync', key].join('|')), sev, cat: 'sync', title, detail, refs, fix, fix2 });
  const notes = new Map((p.notes || []).map((n) => [n.id, n]));
  for (const a of p.answers || []) {
    if (a.conflict) {
      const n = notes.get(a.noteId);
      add('warn', `${a.label || "An answer"} differs between your note and ${targetName(p, a.target)}`, `Note: “${short(a.conflict.note)}” · Section: “${short(a.conflict.section)}”`,
        [n ? { k: 'note', id: n.id, term: short(a.conflict.note, 30) } : null, targetRef(a.target)].filter(Boolean),
        { kind: 'answerUse', id: a.id, from: 'note', label: 'Use the note’s' }, { kind: 'answerUse', id: a.id, from: 'section', label: 'Use the section’s' }, 'conflict:' + a.id + ':' + hash(norm(a.conflict.note) + norm(a.conflict.section)));
    }
  }
  for (const c of p.clips || []) {
    if (!c.from?.noteId || c.superseded || typeof c.text !== 'string') continue;
    const now = clipNow(p, c);
    if (now === null || tight(now) === tight(c.text)) continue;
    const n = notes.get(c.from.noteId);
    add('info', `“${n ? noteTitle(n) : 'A note'}” changed since you developed it`, `You filed this to ${targetName(p, c.to)}. The note now says: “${short(now, 140)}”`,
      [{ k: 'note', id: c.from.noteId, term: short(now, 30) }, targetRef(c.to)].filter(Boolean),
      { kind: 'clipUpdate', id: c.id, label: `Update ${targetName(p, c.to)}` }, { kind: 'clipKeep', id: c.id, label: 'Keep it as it is' }, 'clip:' + c.id + ':' + hash(norm(now)));
  }
  for (const n of p.notes || []) for (const r of n.renames || []) {
    add('info', `“${r.to}” in “${noteTitle(n)}”, where it used to say “${r.from}”`, 'Rename everywhere, keep it to this note, or make them someone new.',
      [{ k: 'note', id: n.id, term: r.to }, r.kind === 'character' ? { k: 'character', id: r.id } : { k: 'place', id: r.id }],
      { kind: 'renameNote', noteId: n.id, from: r.from, to: r.to, entity: r.kind, id: r.id, label: 'Decide…' }, null, 'rename:' + n.id + ':' + r.from + ':' + r.to);
  }
  return out;
}

/* ---------------- renames inside a note ---------------- */
export function entityNames(p) {
  return [...(p.characters || []).map((c) => ({ kind: 'character', id: c.id, names: charNames(c).filter((n) => !/\s/.test(n)) })),
    ...(p.places || []).map((pl) => ({ kind: 'place', id: pl.id, names: placeNames(pl).filter((n) => !/\s/.test(n) && /^\p{Lu}\p{Ll}/u.test(n)) }))];
}
/** Names that changed between two versions of a note's text. */
export function noteRenames(p, before, after) { return detectRenames(before, after, entityNames(p)); }
