// What happened when, story by story, for Review → Activity.
// Most of it is read from what the story already keeps: passages filed from notes (clips), the writing
// partner's answers, when notes, characters and places were added, snapshots and writing sessions.
// This file keeps the rest, and keeps it small: a dated line for imports, restores and break-downs, and
// for each day which parts of the story were edited, from when to when.
import { localISO } from './util.js';
import { noteTitle, placesLabel, formatOf } from './model.js';
import { targetName } from './sync.js';

const MAX_EVENTS = 150; // dated lines kept per story
const MAX_DAYS = 90; // days of "edited" kept per story
const MAX_IDS = 40; // things named per area per day

/** A dated line for something that isn't recorded anywhere else (an import, a restore). */
export function logEvent(p, kind, text, ref = null) {
  if (!p) return;
  const a = Array.isArray(p.activity) ? p.activity : (p.activity = []);
  a.unshift(ref ? { at: Date.now(), kind, text, ref } : { at: Date.now(), kind, text });
  if (a.length > MAX_EVENTS) a.length = MAX_EVENTS;
}

/** Called on every edit: which part of the story changed today, and which thing if we know. Cheap. */
export function noteEdit(p, area, id = '', at = Date.now()) {
  if (!p || !area) return;
  const day = localISO(new Date(at));
  const all = p.edits && typeof p.edits === 'object' ? p.edits : (p.edits = {});
  let d = all[day];
  if (!d) {
    d = all[day] = {};
    const days = Object.keys(all).sort();
    while (days.length > MAX_DAYS) delete all[days.shift()];
  }
  const a = d[area] || (d[area] = { f: at, l: at });
  a.l = at;
  if (id) { const ids = a.ids || (a.ids = []); if (!ids.includes(id) && ids.length < MAX_IDS) ids.push(id); }
}

/** Which area (and thing) an edit belongs to, from what changed and where you are. */
const SCOPES = { notes: 'notes', script: 'script', cards: 'cards', beats: 'structure', story: 'story', manuscript: 'manuscript', titlepage: 'titlepage' };
const SECTIONS = { notebook: 'notes', characters: 'characters', places: 'places', structure: 'structure', story: 'story', script: 'script' };
export function editArea(scope, route = {}) {
  const area = SCOPES[scope] || (scope === 'any' ? SECTIONS[route.section] : null);
  if (!area) return null;
  const id = (area === 'notes' && route.section === 'notebook') || (area === 'characters' && route.section === 'characters') || (area === 'places' && route.section === 'places') ? route.sub || '' : '';
  return { area, id };
}

/* ---------------- reading it back ---------------- */
const dayOf = (t) => localISO(new Date(t));
const clip80 = (s, n = 90) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
const names = (list, more = 3) => list.length <= more ? list.join(', ') : `${list.slice(0, more).join(', ')} and ${list.length - more} more`;
const refOfTarget = (t, noteId) => {
  if (t && t.id && ['character', 'place', 'card', 'beat', 'decision'].includes(t.kind)) return { k: t.kind, id: t.id };
  if (t && (t.kind === 'story' || t.kind === 'rel')) return { k: 'story' };
  return noteId ? { k: 'note', id: noteId } : null;
};

/**
 * The story's activity, newest day first.
 * @returns [{ day, items: [{at, icon, kind, title, detail, ref}], added: [{kind, label, names, refs}], edited: [{area, label, names, refs, f, l, ref}] }]
 */
export function buildActivity(p, { sessions = [], snapshots = [], days = 45, now = Date.now() } = {}) {
  const byDay = new Map();
  const D = (day) => { let d = byDay.get(day); if (!d) byDay.set(day, (d = { day, items: [], added: [], edited: [] })); return d; };
  const since = now - days * 864e5;

  // passages filed from notes: one line per note per sitting
  const groups = new Map();
  for (const c of p.clips || []) {
    if (!c || !c.at || c.at < since || !c.from) continue;
    const k = `${c.from.noteId}|${Math.floor(c.at / 300000)}`;
    const g = groups.get(k) || { at: c.at, noteId: c.from.noteId, title: c.from.title, to: [] };
    g.at = Math.max(g.at, c.at); g.to.push(c.to);
    groups.set(k, g);
  }
  for (const g of groups.values()) {
    const note = (p.notes || []).find((n) => n.id === g.noteId);
    const where = [...new Set(g.to.map((t) => { try { return targetName(p, t); } catch { return ''; } }).filter(Boolean))];
    D(dayOf(g.at)).items.push({ at: g.at, icon: 'aperture', kind: 'develop', title: `Developed “${clip80(note ? noteTitle(note) : g.title, 60)}”`, detail: `${g.to.length} passage${g.to.length === 1 ? '' : 's'} filed${where.length ? ': ' + names(where) : ''}`, ref: note ? { k: 'note', id: note.id } : null });
  }
  // the writing partner's answers: one line per sitting
  const asks = [...(p.answers || [])].filter((a) => a && a.at >= since).sort((a, b) => a.at - b.at);
  let run = null;
  const flush = () => { if (!run) return; const first = run.list[0]; D(dayOf(run.at)).items.push({ at: run.at, icon: 'message-circle-question', kind: 'partner', title: run.list.length === 1 ? 'Answered the writing partner' : `Answered ${run.list.length} questions`, detail: clip80(`${first.label}: ${first.text}`) + (run.list.length > 1 ? ` · and ${run.list.length - 1} more` : ''), ref: refOfTarget(first.target, first.noteId) }); run = null; };
  for (const a of asks) {
    if (run && a.at - run.at < 20 * 60000 && dayOf(a.at) === dayOf(run.at)) { run.list.push(a); run.at = a.at; continue; }
    flush(); run = { at: a.at, list: [a] };
  }
  flush();
  // imports, restores, break-downs
  const EVENT_ICON = { import: 'file-up', restore: 'rotate-ccw', breakdown: 'users', rename: 'pencil' };
  for (const e of p.activity || []) if (e && e.at >= since) D(dayOf(e.at)).items.push({ at: e.at, icon: EVENT_ICON[e.kind] || 'circle-dot', kind: e.kind, title: e.text, detail: '', ref: e.ref || null });
  // snapshots you took (and the ones kept before an import or a restore), not the daily automatic ones
  for (const s of snapshots) if (s && !s.auto && s.created >= since) D(dayOf(s.created)).items.push({ at: s.created, icon: 'archive', kind: 'snapshot', title: `Snapshot: ${clip80(s.name, 70)}`, detail: '', ref: { k: 'snapshots' } });
  // writing sessions in this story
  for (const s of sessions) {
    if (!s || s.projectId !== p.id || !(s.end >= since)) continue;
    if (!s.words && (s.writeMs || 0) < 120000) continue; // a session stopped straight away isn't news
    const mins = Math.max(1, Math.round((s.writeMs || (s.end - s.start)) / 60000));
    D(dayOf(s.end)).items.push({ at: s.end, icon: 'timer', kind: 'session', title: s.early ? 'Writing session (stopped early)' : 'Writing session', detail: `${Math.max(0, s.words || 0).toLocaleString('en-GB')} words in ${mins} min`, ref: null });
  }

  // added that day (from when each thing was made), grouped by kind like the edits
  const PL = placesLabel(p);
  const add = (t, kind, label, ref) => { if (t && t >= since) D(dayOf(t)).added.push({ kind, label, ref, at: t }); };
  for (const n of p.notes || []) add(n.created, 'notes', clip80(noteTitle(n), 48), { k: 'note', id: n.id });
  for (const c of p.characters || []) add(c.created, 'characters', c.name || c.cue || 'Unnamed', { k: 'character', id: c.id });
  for (const pl of p.places || []) add(pl.created, 'places', pl.name || pl.heading || 'Unnamed', { k: 'place', id: pl.id });
  for (const d of p.decisions || []) add(d.created, 'decisions', clip80(d.title || 'Untitled', 48), { k: 'decision', id: d.id });
  for (const c of p.cards || []) add(c.created, 'cards', clip80(c.title || 'Untitled', 48), { k: 'card', id: c.id });
  for (const s of p.manuscript?.sections || []) add(s.created, 'manuscript', clip80(s.title || 'Untitled', 48), { k: 'section', id: s.id });

  // edited that day: what the story recorded, plus things whose own "last edited" falls on it
  const LABEL = { notes: 'Notebook', script: formatOf(p) === 'screenplay' ? 'Script' : 'Manuscript', manuscript: 'Manuscript', cards: 'Scene cards', structure: 'Structure', story: 'Story', characters: 'Characters', places: PL.many, titlepage: 'Title page', decisions: 'Decisions' };
  const ADDED = { notes: 'Notes', characters: 'Characters', places: PL.many, decisions: 'Decisions', cards: 'Scene cards', manuscript: formatOf(p) === 'poetry' ? 'Poems' : p.kind === 'novel' ? 'Chapters' : 'Sections' };
  const ORDER = ['script', 'manuscript', 'notes', 'story', 'characters', 'places', 'structure', 'cards', 'titlepage'];
  const nameOf = { notes: (id) => { const n = (p.notes || []).find((x) => x.id === id); return n ? [clip80(noteTitle(n), 40), { k: 'note', id }] : null; },
    characters: (id) => { const c = (p.characters || []).find((x) => x.id === id); return c ? [c.name || c.cue || 'Unnamed', { k: 'character', id }] : null; },
    places: (id) => { const x = (p.places || []).find((y) => y.id === id); return x ? [x.name || x.heading || 'Unnamed', { k: 'place', id }] : null; } };
  const edits = p.edits && typeof p.edits === 'object' ? p.edits : {};
  const allDays = new Set([...Object.keys(edits).filter((d) => d >= dayOf(since))]);
  const lastEdited = { notes: (p.notes || []).filter((n) => n.updated >= since && n.updated - (n.created || 0) > 60000) };
  for (const n of lastEdited.notes) allDays.add(dayOf(n.updated));
  const secs = (p.manuscript?.sections || []).filter((s) => s && s.updated >= since);
  for (const s of secs) allDays.add(dayOf(s.updated));
  for (const day of allDays) {
    const rec = edits[day] || {};
    const areas = new Set(Object.keys(rec));
    if (lastEdited.notes.some((n) => dayOf(n.updated) === day)) areas.add('notes');
    const secsToday = secs.filter((s) => dayOf(s.updated) === day);
    if (secsToday.length) { areas.delete('script'); areas.add('manuscript'); }
    for (const area of ORDER.filter((a) => areas.has(a))) {
      const r = rec[area] || (area === 'manuscript' ? rec.script : null) || {};
      const ids = new Set(r.ids || []);
      if (area === 'notes') for (const n of lastEdited.notes) if (dayOf(n.updated) === day) ids.add(n.id);
      const named = area === 'manuscript' ? secsToday.map((s) => [clip80(s.title || 'Untitled', 40), { k: 'section', id: s.id }])
        : [...ids].map((id) => nameOf[area] && nameOf[area](id)).filter(Boolean);
      const f = r.f || null, l = r.l || null;
      D(day).edited.push({ area, label: LABEL[area] || area, names: named.map((x) => x[0]), refs: named.map((x) => x[1]), f, l, ref: area === 'notes' ? null : { k: 'area', area } });
    }
  }
  // newest first, and drop days with nothing to say
  const out = [...byDay.values()].filter((d) => d.items.length || d.added.length || d.edited.length);
  for (const d of out) {
    d.items.sort((a, b) => b.at - a.at);
    // Added: one line per kind ("Characters: Margit, Teo"), in the order things were made
    const kinds = new Map();
    for (const a of d.added.sort((x, y) => x.at - y.at)) { if (!kinds.has(a.kind)) kinds.set(a.kind, { kind: a.kind, label: ADDED[a.kind] || a.kind, names: [], refs: [] }); const k = kinds.get(a.kind); k.names.push(a.label); k.refs.push(a.ref); }
    d.added = [...kinds.values()];
  }
  return out.sort((a, b) => (a.day < b.day ? 1 : -1));
}
