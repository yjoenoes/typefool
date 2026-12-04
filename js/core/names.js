// Reading free-writing for people and places: unnamed roles ("the singer"), recurring names,
// places ("on the ferry", "in Reykjavík"), who goes unnamed ("she"), and renames between two
// versions of a note. Pure functions over plain text; no DOM, so they also run in tests.
import { normalize, escapeRegExp } from './text.js';

export const charNames = (c) => [...new Set([c.name, c.cue, (c.name || '').split(/\s+/)[0], ...(c.aliases || [])].filter((n) => n && n.trim().length > 1).map((n) => n.trim()))];
export const placeNames = (pl) => [...new Set([pl.name, pl.heading, ...(pl.aliases || [])].filter((n) => n && n.trim().length > 1).map((n) => n.trim()))];

/** One regex for several names, longest first, whole words, any case. */
// the same names are looked for again and again (every note, every check): build each pattern once
const reCache = new Map();
export function namesRegex(names, flags = 'giu') {
  const list = [...new Set(names.filter(Boolean))];
  const key = flags + '\u0001' + list.join('\u0001');
  if (reCache.has(key)) { const re = reCache.get(key); if (re) re.lastIndex = 0; return re; }
  const body = list.sort((a, b) => b.length - a.length).map((n) => escapeRegExp(n).replace(/\s+/g, '\\s+')).join('|');
  const re = body ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`, flags) : null;
  if (reCache.size > 400) reCache.clear();
  reCache.set(key, re);
  return re;
}
export function countOf(text, names) {
  const re = namesRegex(names);
  return re ? (String(text || '').match(re) || []).length : 0;
}

/* ---------------- roles ---------------- */
const FAMILY = 'mother mum mom mama father dad papa sister brother daughter son wife husband grandmother grandfather grandma grandpa granny aunt auntie uncle cousin niece nephew girlfriend boyfriend fiancé fiancée lover twin stepmother stepfather stepsister stepbrother';
const WORK = 'singer musician dancer painter writer poet novelist priest priestess monk nun teacher doctor nurse driver captain sailor fisherman farmer cook chef waiter waitress bartender boss manager landlord landlady neighbour neighbor stranger guide guard soldier officer detective policeman policewoman journalist photographer director producer actor actress student professor healer shaman witch king queen prince princess ghost spirit drummer guitarist pianist composer conductor engineer mechanic ferryman fisherwoman shopkeeper tourist backpacker translator interpreter therapist lawyer judge mayor';
const PEOPLE = 'girl boy woman man child kid baby friend rival mentor villain hero heroine narrator visitor traveller traveler newcomer';
export const ROLE_NOUNS = new Set(`${FAMILY} ${WORK} ${PEOPLE}`.split(/\s+/));
const OCCUPATION = new Set(WORK.split(/\s+/));
const ROLE_RE = new RegExp(`(?<![\\p{L}])(the|her|his|their|my|our|your|a|an)\\s+((?:old|young|little|elder|older|younger|eldest|youngest|new|dead|late|other|mysterious|famous|local|blind|deaf|lonely|foreign)\\s+)?(${[...ROLE_NOUNS].map(escapeRegExp).join('|')})(?![\\p{L}])`, 'giu');

/**
 * Roles people play in the text without a name yet: "the singer", "her father".
 * @returns [{noun, phrase, count, at}] most mentioned first. `phrase` is the commonest wording.
 */
export function findRoles(text) {
  const t = String(text || '');
  const by = new Map();
  ROLE_RE.lastIndex = 0;
  let m;
  while ((m = ROLE_RE.exec(t))) {
    const noun = m[3].toLowerCase();
    const det = m[1].toLowerCase();
    const adj = (m[2] || '').trim().toLowerCase();
    const phrase = `${det === 'a' || det === 'an' ? 'the' : det} ${adj ? adj + ' ' : ''}${noun}`;
    if (!by.has(noun)) by.set(noun, { noun, phrases: new Map(), count: 0, at: m.index, occupation: OCCUPATION.has(noun) });
    const e = by.get(noun);
    e.count++;
    e.phrases.set(phrase, (e.phrases.get(phrase) || 0) + 1);
  }
  return [...by.values()].map((e) => ({ noun: e.noun, phrase: [...e.phrases.entries()].sort((a, b) => b[1] - a[1])[0][0], count: e.count, at: e.at, occupation: e.occupation }))
    .sort((a, b) => b.count - a.count || a.at - b.at);
}

/** Is this role already somebody in the story (by occupation, alias or a line about them)? */
export function roleIsKnown(project, role) {
  const noun = role.noun;
  const re = new RegExp(`(?<![\\p{L}])${escapeRegExp(noun)}s?(?![\\p{L}])`, 'iu');
  return (project.characters || []).some((c) => re.test(c.occupation || '') || (c.aliases || []).some((a) => re.test(a)) || re.test(c.logline || ''));
}

/* ---------------- names ---------------- */
const COMMON = new Set(('I A The An And But Or So If Then When While After Before Because Maybe Perhaps Also Still Just Only Even Yes No Not This That These Those There Here What Why How Who Where Which ' +
  'Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December ' +
  'Mr Mrs Ms Dr God INT EXT Act Scene Chapter Note Idea Ok Okay Oh Hmm Hey Hello Thanks Please Sorry Christmas Easter English French German Spanish Italian ' +
  'She He They We You It Her His Their Our My Me Him Them Its Your One Two Three First Last Next Every Each Some Any All Both Most Much Many Few ' +
  'Something Nothing Everything Anything Someone Nobody Everyone Somewhere Nowhere Today Tomorrow Yesterday Tonight Morning Night Day Later Soon Now Never Always ' +
  'INT. EXT. CUT FADE DISSOLVE Draft Logline Theme Synopsis Ending Opening Act Beat Midpoint Climax Plot Story Notes TODO').split(/\s+/));
const NAME_RE = /(\p{Lu}[\p{Ll}’'-]+(?:[ \t\u00a0]+\p{Lu}[\p{Ll}’'-]+){0,2})/gu; // a name never runs across a line break
// words that start a line in notes ("Ask Pak Made about…", "Call Sigrún") and are never part of the name
const LEAD_VERBS = new Set('Ask Call Tell Meet See Find Check Visit Email Text Message Read Watch Listen Remember Try Write Look Get Go Make Let Give Bring Take Show Play Keep Put Use Have Do Say Note Research Google Look Thank Invite'.split(/\s+/));

/**
 * Capitalised names that keep coming up. A word only counts when it also appears mid-sentence,
 * so "Because" or "Later" at the start of a line never looks like a person.
 * @returns [{name, count, mid}] at least `min` mentions, most first.
 */
// a list of names is usually the same array for every note being read: normalise it once
const setsByList = new WeakMap();
function nameSet(list, kind, make) {
  let byKind = setsByList.get(list);
  if (!byKind) { byKind = {}; setsByList.set(list, byKind); }
  return byKind[kind] || (byKind[kind] = make(list));
}
export function findNames(text, { known = [], min = 2 } = {}) {
  const t = String(text || '');
  const knownSet = nameSet(known, 'words', (l) => new Set(l.filter(Boolean).flatMap((n) => [normalize(n), ...normalize(n).split(/\s+/)])));
  const by = new Map();
  NAME_RE.lastIndex = 0;
  let m;
  while ((m = NAME_RE.exec(t))) {
    let parts = m[1].split(/\s+/);
    let start = m.index;
    // "Ask Pak Made": a verb at the start of a line isn't part of the name
    while (parts.length > 1 && (LEAD_VERBS.has(parts[0]) || COMMON.has(parts[0]))) { start += t.slice(start + parts[0].length).indexOf(parts[1]) + parts[0].length; parts = parts.slice(1); }
    // a common or known word after the name ("Margit Then", "Wayan Sigrún") ends it
    const cut = parts.findIndex((x, i) => i > 0 && (COMMON.has(x) || knownSet.has(normalize(x.replace(/[’']s$/u, '')))));
    if (cut > 0) parts = parts.slice(0, cut);
    let w = parts.join(' ').replace(/[’']s$/u, '');
    if (COMMON.has(w) || COMMON.has(parts[0]) || LEAD_VERBS.has(w) || knownSet.has(normalize(w)) || w.length < 3) continue;
    // somebody already in the story, with a surname or a word after ("Sigrún Þórisdóttir", "Ubud Palace")
    if (parts.length > 1 && knownSet.has(normalize(parts[0]))) continue;
    const end = start + parts.join(' ').length;
    const before = t.slice(Math.max(0, start - 3), start);
    const after = t.slice(end, end + 16);
    // mid-sentence, after a linking word, or the subject of a verb ("Aune runs the café")
    const mid = /[\p{Ll},;:)\]”"]\s+$|[\p{Ll}]\s+[“"]?$/u.test(before) || /\b(and|with|to|for|by|at|of|from|meets|tells|asks)\s+$/i.test(t.slice(Math.max(0, start - 8), start))
      || /^\s+(?:\p{Ll}+(?:s|ed)|is|was|has|had|can|will|would|never|always|doesn[’']t|didn[’']t|isn[’']t|wasn[’']t)\b/u.test(after);
    if (!by.has(w)) by.set(w, { name: w, count: 0, mid: 0, at: start });
    const e = by.get(w); e.count++; if (mid) e.mid++;
  }
  // a single word that is also the first half of a counted two-word name merges into it
  for (const e of [...by.values()]) if (e.name.includes(' ')) { const first = by.get(e.name.split(' ')[0]); if (first) { e.count += first.count; e.mid += first.mid; by.delete(first.name); } }
  return [...by.values()].filter((e) => e.count >= min && e.mid >= 1).sort((a, b) => b.count - a.count || a.at - b.at);
}

/* ---------------- places ---------------- */
export const PLACE_NOUNS = new Set(('house home flat apartment room bedroom kitchen bathroom garden yard street road alley lane square market shop store café cafe bar pub restaurant hotel hostel motel office studio school classroom church temple mosque shrine cemetery graveyard hospital clinic station airport platform train bus car taxi ferry boat ship harbour harbor port dock pier beach shore sea ocean lake river forest woods jungle field farm village town city mountain hill cliff cave island bridge tunnel roof rooftop balcony garage basement attic hallway corridor stage theatre theater club gym prison cell court courtroom museum gallery library park playground highway motorway desert glacier fjord volcano lighthouse warehouse factory plane cabin tent camp hut cottage villa palace castle tower terrace veranda porch deck cafeteria canteen lobby rice-field ricefield paddy').split(/\s+/));
const PREP = '(?:in|at|on|inside|outside|into|onto|from|to|near|by|across|through|under|over|behind|toward|towards|around|off|aboard|past|beside)';
const PLACE_RE = new RegExp(`(?<![\\p{L}])${PREP}\\s+(the|a|an|her|his|their|my|our)\\s+((?:[\\p{Ll}-]+\\s+){0,2}?)(${[...PLACE_NOUNS].map(escapeRegExp).join('|')})(?![\\p{L}])`, 'giu');
const PROPER_PLACE_RE = new RegExp(`(?<![\\p{L}])(?:in|at|to|from|near|outside|around|across)\\s+(\\p{Lu}[\\p{Ll}’'-]+(?:\\s+\\p{Lu}[\\p{Ll}’'-]+)?)`, 'gu');
const LOOSE = new RegExp(`(?<![\\p{L}])(?:the|a|an|her|his|their)\\s+(?:[\\p{Ll}-]+\\s+){0,2}?(${[...PLACE_NOUNS].map(escapeRegExp).join('|')})(?![\\p{L}])`, 'giu');
const PERSON_AFTER = /^\s+(says|said|asks|asked|tells|told|walks|walked|looks|looked|is|was|has|had|wants|wanted|doesn['’]t|didn['’]t|can['’]t|won['’]t|smiles|laughs|sings|cries|thinks|knows|feels|turns|runs|sits|stands)\b/i;

/**
 * Places the text keeps going to.
 * @returns [{name, phrase, count, proper}] e.g. {name:'Ferry', phrase:'the ferry'} or {name:'Reykjavík', proper:true}
 */
export function findPlaces(text, { known = [], people = [] } = {}) {
  const t = String(text || '');
  const knownSet = nameSet(known, 'whole', (l) => new Set(l.filter(Boolean).map((n) => normalize(n))));
  const peopleSet = nameSet(people, 'whole', (l) => new Set(l.filter(Boolean).map((n) => normalize(n))));
  const by = new Map();
  const bump = (key, name, phrase, proper, at) => {
    if (!by.has(key)) by.set(key, { name, phrase, count: 0, proper, at });
    by.get(key).count++;
  };
  PLACE_RE.lastIndex = 0;
  let m;
  while ((m = PLACE_RE.exec(t))) {
    const mods = (m[2] || '').trim().toLowerCase().split(/\s+/).filter((w) => w && !/^(very|really|same|whole|only|next|last|first|other)$/.test(w));
    const noun = m[3].toLowerCase();
    const words = [...mods.slice(-1), noun];
    const name = words.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    if (knownSet.has(normalize(name)) || knownSet.has(normalize(noun))) continue;
    bump(normalize(noun), name, `the ${words.join(' ')}`, false, m.index);
  }
  PROPER_PLACE_RE.lastIndex = 0;
  while ((m = PROPER_PLACE_RE.exec(t))) {
    const w = m[1].replace(/[’']s$/u, '');
    const first = w.split(/\s+/)[0];
    if (COMMON.has(w) || COMMON.has(first) || knownSet.has(normalize(w)) || peopleSet.has(normalize(w)) || peopleSet.has(normalize(first))) continue;
    if (PERSON_AFTER.test(t.slice(m.index + m[0].length, m.index + m[0].length + 14))) continue;
    // a name used as a person anywhere in the text is not a place
    if (new RegExp(`${escapeRegExp(w)}\\s+(says|said|asks|tells|walks|looks|wants|smiles|laughs|sings|is|was)\\b`, 'u').test(t)) continue;
    bump('P:' + normalize(w), w, w, true, m.index);
  }
  // other mentions of the same place nouns ("takes the night ferry") count too
  LOOSE.lastIndex = 0;
  const loose = new Map();
  while ((m = LOOSE.exec(t))) { const k = normalize(m[1]); loose.set(k, (loose.get(k) || 0) + 1); }
  for (const [k, e] of by) if (!e.proper && loose.has(k)) e.count = Math.max(e.count, loose.get(k));
  return [...by.values()].sort((a, b) => b.count - a.count || a.at - b.at);
}

/* ---------------- pronouns ---------------- */
export function pronounLead(text) {
  const t = String(text || '').toLowerCase();
  const n = (re) => (t.match(re) || []).length;
  const she = n(/\b(she|her|hers|herself)\b/g), he = n(/\b(he|him|his|himself)\b/g);
  if (she >= 5 && she >= he * 2) return { word: 'she', count: she };
  if (he >= 5 && he >= she * 2) return { word: 'he', count: he };
  return null;
}

/* ---------------- quoting ---------------- */
/** The sentence that mentions a term, trimmed to about `max` characters around it. */
export function quoteAround(text, term, max = 170) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const re = term instanceof RegExp ? term : new RegExp(`(?<![\\p{L}])${escapeRegExp(String(term))}(?![\\p{L}])`, 'iu');
  const m = re.exec(t);
  if (!m) return '';
  let s = t.lastIndexOf('. ', m.index); s = s < 0 ? 0 : s + 2;
  const q = Math.max(t.lastIndexOf('? ', m.index), t.lastIndexOf('! ', m.index)); if (q >= 0 && q + 2 > s) s = q + 2;
  let e = t.slice(m.index).search(/[.!?](\s|$)/); e = e < 0 ? t.length : m.index + e + 1;
  let out = t.slice(s, e);
  if (out.length > max) {
    const at = m.index - s;
    const from = Math.max(0, at - Math.floor(max / 2));
    out = (from > 0 ? '…' : '') + out.slice(from, from + max).trim() + (from + max < out.length ? '…' : '');
  }
  return out.trim();
}

/* ---------------- renames between two versions ---------------- */
const tokens = (t) => (String(t || '').match(/\p{L}[\p{L}’'-]*/gu) || []).map((w) => w.replace(/[’']s$/u, ''));
/**
 * A name that disappeared from a note while a new capitalised word took its place.
 * entities: [{kind, id, names:[...]}]
 * @returns [{kind, id, from, to}]
 */
export function detectRenames(before, after, entities) {
  const a = tokens(before), b = tokens(after);
  const count = (arr) => { const m = new Map(); for (const w of arr) m.set(w, (m.get(w) || 0) + 1); return m; };
  const ca = count(a), cb = count(b);
  const knownWords = new Set(entities.flatMap((e) => e.names.flatMap((n) => n.split(/\s+/))));
  const grown = [...cb.entries()].filter(([w, n]) => /^\p{Lu}/u.test(w) && n > (ca.get(w) || 0) && !knownWords.has(w) && !COMMON.has(w) && w.length > 2).map(([w, n]) => ({ w, gain: n - (ca.get(w) || 0) }));
  const out = [];
  for (const e of entities) {
    for (const name of e.names) {
      if (name.includes(' ') || !/^\p{Lu}/u.test(name)) continue;
      const loss = (ca.get(name) || 0) - (cb.get(name) || 0);
      if (loss <= 0) continue;
      const gone = !(cb.get(name) || 0);
      // the replacement grew by the same number of mentions; prefer the closest spelling when several did
      const fits = grown.filter((g) => g.gain === loss || (loss > 2 && Math.abs(g.gain - loss) <= 1));
      if (!fits.length) continue;
      fits.sort((x, y) => similarity(name, y.w) - similarity(name, x.w));
      // when the old name is still there, the new word must sit where the old one was
      if (!gone && !fits.some((f) => sameSpot(a, b, name, f.w))) continue;
      out.push({ kind: e.kind, id: e.id, from: name, to: (fits.find((f) => gone || sameSpot(a, b, name, f.w)) || fits[0]).w });
      break;
    }
  }
  return out;
}
function sameSpot(a, b, from, to) {
  const ctx = (arr, w) => { const s = new Set(); arr.forEach((x, i) => { if (x === w) s.add(`${arr[i - 1] || ''}|${arr[i + 1] || ''}`); }); return s; };
  const A = ctx(a, from), B = ctx(b, to);
  for (const c of B) if (A.has(c)) return true;
  return false;
}
function similarity(a, b) {
  const A = normalize(a), B = normalize(b);
  let same = 0; for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] === B[i]) same++; else break;
  return same / Math.max(A.length, B.length);
}

/* ---------------- recurring words, for theme prompts ---------------- */
const STOP = new Set(('a an the and or but if then so of to in on at by for with from as is are was were be been being am i you he she it we they me him her us them my your his its our their this that these those there here what who whom which when where why how not no yes do does did can will would could should have has had just very too all any some one two up down out over into about than now oh ok like get got go going know think want really thing things also only even still back again much more most other another such each every own same see seen says said say tell told make made take took come came way well never always maybe perhaps something nothing everything someone anyone because while after before until since though although through around between under without within upon once ever yet already off away let lets let’s it’s i’m don’t can’t won’t didn’t doesn’t isn’t wasn’t she’s he’s they’re we’re you’re that’s there’s what’s who’s i’ll i’ve i’d day days night time times year years first last next new old little big long good bad right left look looks looking went goes going gets made makes being getting').split(/\s+/));
export function recurringWords(text, { exclude = [], min = 3, limit = 8 } = {}) {
  const t = String(text || '');
  const ex = new Set(exclude.map((x) => normalize(x)));
  // "recording", "records", "recorder" are one idea; show whichever form you used most
  const stem = (w) => (w.length > 5 ? w.replace(/(?:ings?|ers?|ed|es|s)$/, '') : w.replace(/s$/, ''));
  const groups = new Map();
  const RE = /\p{L}[\p{L}’'-]{3,}/gu;
  let m;
  while ((m = RE.exec(t))) {
    const raw = m[0];
    const w = raw.toLowerCase().replace(/[’']s$/, '');
    if (STOP.has(w) || ex.has(normalize(w))) continue;
    const k = stem(w);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = { n: 0, lower: 0, forms: new Map() }));
    g.n++;
    if (raw[0] !== raw[0].toUpperCase()) g.lower++;
    g.forms.set(w, (g.forms.get(w) || 0) + 1);
  }
  // a word only ever written with a capital is a name (Wayan, Reykjavík, December), not a theme
  return [...groups.values()].filter((g) => g.n >= min && g.lower > 0)
    .sort((a, b) => b.n - a.n).slice(0, limit)
    .map((g) => ({ w: [...g.forms.entries()].sort((a, b) => b[1] - a[1])[0][0], n: g.n }));
}
