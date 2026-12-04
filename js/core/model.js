// Project data model: schema, defaults, beat templates and cross-section helpers.
import { uid, normalize, plain } from './util.js';
import { baseCue, parseHeading } from '../script/elements.js';
import { titleFromFields } from '../script/layout.js';

export const SCHEMA = 1;
export const INBOX_ID = '__ideas__';

export const KINDS = { feature: 'Feature film', short: 'Short film', pilot: 'TV pilot', episode: 'TV episode', story: 'Short story', novel: 'Novel', poetry: 'Poetry', prose: 'Other prose', other: 'Other screen' };
export const KIND_GROUPS = [['For the screen', ['feature', 'short', 'pilot', 'episode', 'other']], ['For the page', ['story', 'novel', 'poetry', 'prose']]];
/** What the draft is: a screenplay, prose (chapters or sections) or poetry (one poem per section). */
export const formatOf = (p) => (['story', 'novel', 'prose'].includes(p && p.kind) ? 'prose' : p && p.kind === 'poetry' ? 'poetry' : 'screenplay');
export const DRAFT_LABEL = { screenplay: 'Script', prose: 'Manuscript', poetry: 'Poems' };
/** The draft as a noun in a sentence: "open in the script", "put in the manuscript", "add to the collection". */
export const DRAFT_NOUN = { screenplay: 'script', prose: 'manuscript', poetry: 'collection' };
/** Screen projects speak the trade's language (Locations); prose and poetry keep Places. */
export const PLACES_LABEL = { screenplay: { many: 'Locations', one: 'location' }, prose: { many: 'Places', one: 'place' }, poetry: { many: 'Places', one: 'place' } };
export const placesLabel = (p) => PLACES_LABEL[formatOf(p)] || PLACES_LABEL.prose;
const SECTION_NAMES = { notebook: 'Notebook', story: 'Story', characters: 'Characters', structure: 'Structure', review: 'Review' };
/** The name of a section of the app as this project shows it in the rail. */
export function sectionLabel(p, id) {
  if (id === 'script') return DRAFT_LABEL[formatOf(p)];
  if (id === 'places') return placesLabel(p).many;
  return SECTION_NAMES[id] || id;
}
export const UNIT_LABEL = { screenplay: ['scene', 'scenes'], prose: ['section', 'sections'], poetry: ['poem', 'poems'] };
export const TARGET_WORDS = { story: 5000, novel: 80000, prose: 3000, poetry: 0 };
export const targetWords = (p) => +p.settings?.targetWords || TARGET_WORDS[p.kind] || 0;
export function newSection(kind, fields = {}) {
  const now = Date.now();
  return { id: uid('s'), title: kind === 'poetry' ? 'Untitled poem' : kind === 'novel' ? 'Chapter one' : '', html: '<p><br></p>', text: '', words: 0, status: 'draft', summary: '', created: now, updated: now, ...fields };
}
export const COLORS = { red: '#DF5A48', orange: '#E58A3C', yellow: '#D8A933', green: '#4E9F6A', teal: '#2C969A', blue: '#4A72D6', purple: '#8662C4', pink: '#D0618F', grey: '#8A90A0' };
export const STATUSES = [
  { id: 'idea', label: 'Idea' }, { id: 'outline', label: 'Outlined' }, { id: 'draft', label: 'Drafted' },
  { id: 'revised', label: 'Revised' }, { id: 'final', label: 'Final' },
];
export const DECISION_STATES = [
  { id: 'locked', label: 'Locked', hint: 'Settled. Changing it should be deliberate.' },
  { id: 'open', label: 'Open', hint: 'Undecided: options with a default.' },
  { id: 'horizon', label: 'On the horizon', hint: 'Flagged for later development.' },
  { id: 'dropped', label: 'Dropped', hint: 'Considered and set aside.' },
];
export const ROLES = ['Protagonist', 'Deuteragonist', 'Antagonist', 'Love interest', 'Mentor', 'Supporting', 'Minor', 'Heightened / surreal'];

export const BEAT_TEMPLATES = {
  stc: { name: 'Save the Cat! (15 beats)', beats: [
    ['Opening Image', 0, 'A snapshot of the world and the hero before the story changes them.'],
    ['Theme Stated', 5, 'Someone voices the lesson the hero has not learned yet, usually without knowing it.'],
    ['Set-Up', 1, 'Home, work and play: what is missing, what needs fixing, who matters.'],
    ['Catalyst', 10, 'The event that knocks life off its axis.'],
    ['Debate', 12, 'Should I go? The hero hesitates and weighs the cost.'],
    ['Break into Two', 20, 'A choice is made and the hero steps into the new world.'],
    ['B Story', 22, 'A new relationship that carries the theme.'],
    ['Fun and Games', 25, 'The promise of the premise: the trailer moments.'],
    ['Midpoint', 50, 'A false victory or false defeat; the stakes are raised.'],
    ['Bad Guys Close In', 55, 'Doubt, jealousy and outside pressure tighten.'],
    ['All Is Lost', 75, 'The low point; something or someone dies, literally or not.'],
    ['Dark Night of the Soul', 77, 'The hero sits with the loss and finally sees the truth.'],
    ['Break into Three', 80, 'The solution arrives, joining the A and B stories.'],
    ['Finale', 85, 'The hero proves they have changed; the old world is remade.'],
    ['Final Image', 99, 'The opposite of the opening image: proof of change.'],
  ] },
  three: { name: 'Three-act structure', beats: [
    ['Setup', 0, 'Who, where, what they want and what stands in the way.'],
    ['Inciting Incident', 10, 'The disturbance that starts the story.'],
    ['Plot Point One', 25, 'A commitment that locks the protagonist into the conflict.'],
    ['Rising Action', 30, 'Attempts, complications, escalating stakes.'],
    ['Midpoint', 50, 'A reversal or revelation that changes the goal or the approach.'],
    ['Plot Point Two', 75, 'The crisis that forces the final confrontation.'],
    ['Climax', 88, 'The decisive confrontation.'],
    ['Resolution', 96, 'The new normal.'],
  ] },
  seq: { name: 'Eight sequences', beats: [
    ['Sequence A · Status quo', 0, 'The world as it is, ending on the inciting incident.'],
    ['Sequence B · Predicament', 12.5, 'The problem crystallises; ends on the first act turn.'],
    ['Sequence C · First obstacle', 25, 'The first attempt to solve the problem.'],
    ['Sequence D · Midpoint run', 37.5, 'Building to the midpoint.'],
    ['Sequence E · Complication', 50, 'Consequences of the midpoint.'],
    ['Sequence F · Low point', 62.5, 'Ends on the second act turn.'],
    ['Sequence G · New tension', 75, 'Final push towards the climax.'],
    ['Sequence H · Resolution', 87.5, 'Climax and resolution.'],
  ] },
  circle: { name: 'Story Circle (8 steps)', beats: [
    ['You', 0, 'A character in a zone of comfort.'], ['Need', 12.5, 'But they want something.'],
    ['Go', 25, 'They enter an unfamiliar situation.'], ['Search', 37.5, 'Adapt to it.'],
    ['Find', 50, 'Get what they wanted.'], ['Take', 62.5, 'Pay a heavy price for it.'],
    ['Return', 75, 'Return to their familiar situation.'], ['Change', 87.5, 'Having changed.'],
  ] },
  hero: { name: "Hero's Journey (12 stages)", beats: [
    ['Ordinary World', 0, ''], ['Call to Adventure', 8, ''], ['Refusal of the Call', 12, ''], ['Meeting the Mentor', 17, ''],
    ['Crossing the Threshold', 25, ''], ['Tests, Allies, Enemies', 30, ''], ['Approach to the Inmost Cave', 42, ''], ['The Ordeal', 50, ''],
    ['Reward', 60, ''], ['The Road Back', 75, ''], ['Resurrection', 88, ''], ['Return with the Elixir', 96, ''],
  ] },
  kish: { name: 'Kishōtenketsu (4 parts)', beats: [
    ['Ki · Introduction', 0, 'Characters and world, without conflict as the engine.'],
    ['Shō · Development', 25, 'Deepening what was introduced.'],
    ['Ten · Twist', 50, 'An unexpected turn that recasts everything.'],
    ['Ketsu · Reconciliation', 75, 'The parts are brought into a new harmony.'],
  ] },
  short: { name: 'Short film (5 movements)', beats: [
    ['Hook', 0, 'A striking image or situation in the first minute.'], ['Want', 15, 'What the character is after.'],
    ['Pressure', 40, 'The obstacle tightens.'], ['Turn', 70, 'A choice or revelation.'], ['Resonance', 90, 'The final image that lingers.'],
  ] },
  blank: { name: 'Blank (your own)', beats: [] },
};

export function beatsFrom(tpl) {
  const t = BEAT_TEMPLATES[tpl] || BEAT_TEMPLATES.blank;
  return t.beats.map(([name, pct, desc]) => ({ id: uid('b'), name, pct, desc, notes: '', cards: [] }));
}

export const HOUSE_RULES_DEFAULT = {
  actionLines: 4, parenPerScene: 3, speechLines: 10, weSee: true, camera: true, pastTense: true, cutTo: false, introCaps: true,
  adverbs: false, dialogueGrammar: false,
};

export function blankPara(t = 'action', text = '') { return { id: uid('p'), t, r: [{ t: text }] }; }

export function newProject({ title = 'Untitled story', kind = 'feature', author = '', template = 'stc' } = {}) {
  const now = Date.now();
  const fields = { title, credit: 'Written by', author, source: '', draft: 'First draft', date: '', contact: '' };
  const p = {
    id: uid('pr'), v: SCHEMA, title, kind, color: 'blue', created: now, updated: now,
    settings: { page: { size: 'letter', sceneNumbers: false, autoContd: true, more: true, smartQuotes: true }, rules: { ...HOUSE_RULES_DEFAULT }, startDate: '', dictionary: [] },
    titlePage: { mode: 'fields', fields, fieldsParas: titleFromFields(fields), paras: [] },
    script: ['story', 'novel', 'prose', 'poetry'].includes(kind) ? [] : [blankPara('scene', ''), blankPara('action', '')],
    manuscript: { sections: ['story', 'novel', 'prose', 'poetry'].includes(kind) ? [newSection(kind)] : [] },
    folders: [{ id: 'f_ideas', name: 'Ideas' }, { id: 'f_research', name: 'Research' }],
    notes: [],
    story: { logline: '', premise: '', theme: '', synopsis: '', onePage: '', treatment: '', world: '', tone: '', refs: [], questions: [] },
    decisions: [], characters: [], places: [], motifs: [], rules: [], clips: [],
    beats: { tpl: template, items: beatsFrom(template) },
    cards: [],
    ignored: [],
    stats: {},
    lastBackup: 0,
  };
  return p;
}

export function newInbox() {
  const p = newProject({ title: 'Ideas', kind: 'other', template: 'blank' });
  p.id = INBOX_ID; p.special = 'inbox'; p.script = []; p.folders = [{ id: 'f_later', name: 'Someday' }];
  return p;
}

/** Bring older data up to date and fill gaps. */
export function migrate(p) {
  p.v = p.v || 1;
  p.settings = p.settings || {};
  p.settings.page = { size: 'letter', sceneNumbers: false, autoContd: true, more: true, smartQuotes: true, ...(p.settings.page || {}) };
  p.settings.rules = { ...HOUSE_RULES_DEFAULT, ...(p.settings.rules || {}) };
  p.settings.dictionary = p.settings.dictionary || [];
  // a damaged file or backup must never be able to break a screen: lists are lists, of things, with ids
  for (const k of ['notes', 'decisions', 'characters', 'places', 'motifs', 'rules', 'clips', 'cards', 'ignored', 'folders', 'script']) p[k] = Array.isArray(p[k]) ? p[k].filter((x) => x !== null && x !== undefined) : [];
  for (const k of ['notes', 'decisions', 'characters', 'places', 'motifs', 'rules', 'clips', 'cards', 'script']) p[k] = p[k].filter((x) => typeof x === 'object').map((x) => (x.id ? x : { ...x, id: uid(k.slice(0, 2)) }));
  for (const x of p.script) { if (!Array.isArray(x.r)) x.r = [{ t: typeof x.r === 'string' ? x.r : '' }]; if (typeof x.t !== 'string') x.t = 'action'; }
  for (const n of p.notes) { if (typeof n.html !== 'string') n.html = typeof n.text === 'string' ? n.text : ''; if (typeof n.text !== 'string') n.text = ''; }
  if (typeof p.title !== 'string' || !p.title.trim()) p.title = 'Untitled';
  p.story = { logline: '', premise: '', theme: '', synopsis: '', onePage: '', treatment: '', world: '', tone: '', refs: [], questions: [], ...(p.story || {}) };
  p.beats = p.beats || { tpl: 'blank', items: [] };
  p.manuscript = p.manuscript || { sections: [] };
  p.manuscript.sections = p.manuscript.sections || [];
  p.titlePage = p.titlePage || { mode: 'fields', fields: { title: p.title, credit: 'Written by' }, paras: [] };
  if (p.titlePage.mode === 'fields') p.titlePage.fieldsParas = titleFromFields(p.titlePage.fields || {});
  for (const para of p.script) { if (!para.r || !para.r.length) para.r = [{ t: '' }]; }
  return p;
}

/* ---------------- script helpers ---------------- */
export const paraText = (p) => (p.r || []).map((r) => r.t).join('');

/** Scenes with their paragraph ranges. A leading block before the first heading is scene "opening". */
export function scenesOf(project) {
  const paras = project.script || [];
  const out = [];
  let cur = null;
  paras.forEach((p, i) => {
    if (p.t === 'scene') {
      if (cur) cur.end = i;
      cur = { id: p.id, idx: i, start: i, end: paras.length, heading: paraText(p), no: out.length + 1 };
      out.push(cur);
    } else if (!cur && paraText(p).trim()) {
      cur = { id: null, idx: -1, start: 0, end: paras.length, heading: '', no: 0, opening: true };
      out.push(cur);
    }
  });
  let n = 0;
  for (const s of out) { if (!s.opening) s.no = ++n; }
  return out;
}

export function sceneParas(project, scene) { return (project.script || []).slice(scene.start, scene.end); }

/** The draft's building blocks in order: scenes of a screenplay, or sections and poems of a manuscript. */
export function unitsOf(project) {
  if (formatOf(project) === 'screenplay') return scenesOf(project).filter((s) => !s.opening).map((s) => ({ id: s.id, no: s.no, title: s.heading || `Scene ${s.no}`, heading: s.heading, kind: 'scene' }));
  const f = formatOf(project);
  return (project.manuscript?.sections || []).map((s, i) => ({ id: s.id, no: i + 1, title: s.title || (f === 'poetry' ? `Poem ${i + 1}` : `Section ${i + 1}`), heading: s.title || '', kind: 'section', words: s.words || 0 }));
}
export const manuscriptWords = (project) => (project.manuscript?.sections || []).reduce((a, s) => a + (s.words || 0), 0);

/** Make sure every scene heading has a linked scene card; keep unplaced cards as ideas. */
export function syncCards(project) {
  const heads = formatOf(project) === 'screenplay' ? (project.script || []).filter((p) => p.t === 'scene') : (project.manuscript?.sections || []);
  const ids = new Set(heads.map((h) => h.id));
  const byPid = new Map(project.cards.filter((c) => c.pid).map((c) => [c.pid, c]));
  let changed = false;
  for (const c of project.cards) if (c.pid && !ids.has(c.pid)) { c.pid = null; c.status = c.status === 'draft' ? 'outline' : c.status; changed = true; }
  for (const h of heads) {
    if (!byPid.has(h.id)) {
      const sp = h.sp || {};
      project.cards.push({ id: uid('c'), pid: h.id, title: sp.title || '', summary: sp.summary || '', color: sp.color ? nearestColor(sp.color) : '', status: 'draft', chars: [], date: '', time: '', flashback: false, beat: '', notes: '', motifs: [] });
      changed = true;
    }
  }
  // order placed cards like the script
  const order = new Map(heads.map((h, i) => [h.id, i]));
  project.cards.sort((a, b) => (a.pid ? order.get(a.pid) ?? 1e9 : 1e9) - (b.pid ? order.get(b.pid) ?? 1e9 : 1e9));
  return changed;
}

function nearestColor(hex) {
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [r, g, b] = rgb(hex);
  let best = '', bd = 1e9;
  for (const [name, h] of Object.entries(COLORS)) { const [R, G, B] = rgb(h); const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < bd) { bd = d; best = name; } }
  return best;
}

export function cardForScene(project, pid) { return project.cards.find((c) => c.pid === pid) || null; }

/** Index of speaking characters in the script: base cue -> stats */
export function cueIndex(project) {
  const map = new Map();
  const paras = project.script || [];
  let sceneId = null, cur = null;
  paras.forEach((p, i) => {
    if (p.t === 'scene') sceneId = p.id;
    if (p.t === 'character') {
      const base = baseCue(paraText(p));
      if (!base) { cur = null; return; }
      if (!map.has(base)) map.set(base, { base, cues: new Set(), speeches: 0, words: 0, scenes: new Set(), first: p.id, firstIdx: i });
      cur = map.get(base);
      cur.cues.add(paraText(p).trim().toUpperCase());
      cur.speeches++;
      if (sceneId) cur.scenes.add(sceneId);
      return;
    }
    if ((p.t === 'dialogue' || p.t === 'lyrics') && cur) cur.words += (paraText(p).match(/\S+/g) || []).length;
    else if (p.t !== 'paren') cur = null;
  });
  return map;
}

/** "BO’S VOICEMAIL", "MA’S VOICE": the person speaking through a device ("BO"), or the cue itself. */
export const personOfCue = (base) => String(base || '').replace(/[’']S\s+(?:VOICEMAIL|VOICE|VOICE\s*MESSAGE|MESSAGE|PHONE|RECORDING|ANSWERING\s+MACHINE|RADIO|TV|VIDEO|TAPE|DIARY|LETTER|TEXT)$/, '');

/** Find a character record matching a cue base name (cue, name, first name, aliases). */
export function characterForCue(project, base) {
  const B = normalize(base).toUpperCase();
  for (const c of project.characters) {
    const names = [c.cue, c.name, ...(c.aliases || [])].filter(Boolean).map((n) => normalize(n).toUpperCase());
    if (names.includes(B)) return c;
  }
  return null;
}
/** characterForCue for many cues at once: the names are read once, then each cue is a lookup. */
export function cueResolver(project) {
  const map = new Map();
  for (const c of project.characters || []) for (const n of [c.cue, c.name, ...(c.aliases || [])].filter(Boolean)) { const k = normalize(n).toUpperCase(); if (!map.has(k)) map.set(k, c); }
  return (base) => map.get(normalize(base).toUpperCase()) || null;
}
export const charCue = (c) => (c.cue || c.name || '').toUpperCase();

/** Locations used in scene headings. */
export function headingPlaces(project) {
  const map = new Map();
  for (const p of project.script || []) {
    if (p.t !== 'scene') continue;
    const h = parseHeading(paraText(p));
    if (!h.place) continue;
    const k = h.place.toUpperCase();
    if (!map.has(k)) map.set(k, { name: h.place, count: 0, scenes: [], ie: new Set(), times: new Set() });
    const e = map.get(k); e.count++; e.scenes.push(p.id); if (h.ie) e.ie.add(h.ie); if (h.time) e.times.add(h.time);
  }
  return map;
}

export function placeForHeading(project, place) {
  const P = normalize(place).toUpperCase();
  return project.places.find((pl) => [pl.heading, pl.name, ...(pl.aliases || [])].filter(Boolean).some((n) => normalize(n).toUpperCase() === P)) || null;
}

/** Everything that can be searched or linked, as {kind, id, title, text, ref}. */
export function entities(project) {
  const out = [];
  for (const c of project.characters) out.push({ kind: 'character', id: c.id, title: c.name || c.cue || 'Unnamed', sub: c.role || '' });
  for (const p of project.places) out.push({ kind: 'place', id: p.id, title: p.name || p.heading || 'Unnamed place', sub: p.heading || '' });
  if (formatOf(project) === 'screenplay') { for (const s of scenesOf(project)) if (!s.opening) { const c = cardForScene(project, s.id); out.push({ kind: 'scene', id: s.id, title: (c && c.title) || s.heading || `Scene ${s.no}`, sub: `Scene ${s.no}` }); } }
  else for (const u of unitsOf(project)) out.push({ kind: 'section', id: u.id, title: u.title, sub: `${formatOf(project) === 'poetry' ? 'Poem' : 'Section'} ${u.no}` });
  for (const m of project.motifs) out.push({ kind: 'motif', id: m.id, title: m.name || 'Motif', sub: 'Motif' });
  for (const d of project.decisions) out.push({ kind: 'decision', id: d.id, title: d.title || 'Decision', sub: 'Decision' });
  for (const b of project.beats.items) out.push({ kind: 'beat', id: b.id, title: b.name, sub: 'Beat' });
  return out;
}

export function projectStats(project, layout) {
  const words = (project.notes || []).reduce((a, n) => a + (n.words || 0), 0);
  const scenes = (project.script || []).filter((p) => p.t === 'scene').length;
  const pages = layout ? layout.pages.length : project.stats?.pages || 0;
  return { pages, scenes, noteWords: words, notes: (project.notes || []).length, characters: project.characters.length, updated: project.updated };
}

export function noteTitle(n) {
  if (n.title && n.title.trim()) return n.title.trim();
  const t = (n.text || plain(n.html || '')).trim().split('\n')[0];
  return t ? (t.length > 60 ? t.slice(0, 60) + '…' : t) : 'Untitled note';
}
