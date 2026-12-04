// The writing partner: questions that sharpen the story, worked out on the device from your notes
// and what each section is still missing. It asks; it never writes for you.
import { formatOf, cueIndex, characterForCue, cueResolver, headingPlaces, placeForHeading, noteTitle, placesLabel } from './model.js';
import { hash, stripTags, normalize, wordCount, escapeRegExp } from './text.js';
import { charNames, placeNames, countOf, namesRegex, findRoles, roleIsKnown, findNames, findPlaces, pronounLead, quoteAround, recurringWords, PLACE_NOUNS } from './names.js';

export const SECTIONS_ASKED = ['characters', 'places', 'structure', 'story'];
const DAY = 864e5;

/** Plain text of a note (title on its own line, so quotes never run into it). */
const DEVLOG = /<h3[^>]*data-devday[^>]*>[\s\S]*?<\/h3>|<ul[^>]*data-devlog[^>]*>[\s\S]*?<\/ul>/gi;
/** What you wrote in a note, without the partner's dated log (its own words aren't material). */
// worked out once per version of a note, not on every look (a story can hold hundreds of notes)
const bodies = new WeakMap();
function cached(n) {
  let c = bodies.get(n);
  if (!c || c.html !== n.html || c.text !== n.text || c.title !== n.title) {
    const body = n.html && /data-dev(day|log)/.test(n.html) ? stripTags(n.html.replace(DEVLOG, '\n')) : (n.text || stripTags(n.html || ''));
    c = { html: n.html, text: n.text, title: n.title, body, full: (n.title ? n.title + '.\n' : '') + body };
    bodies.set(n, c);
  }
  return c;
}
export const noteBody = (n) => cached(n).body;
const bodyOf = noteBody;
const textOf = (n) => cached(n).full;
const pick = (id, list) => list[parseInt(hash(id), 36) % list.length];
/** "the upper deck" for a common place, "Port Ellery" for a proper one. */
function placePhrase(pl) {
  const name = (pl.name || '').trim() || (pl.heading || '').trim().toLowerCase().replace(/\b\p{L}/gu, (m) => m.toUpperCase());
  if (!name) return 'this place';
  const words = name.split(/[\s-]+/).filter(Boolean);
  const last = (words[words.length - 1] || '').toLowerCase();
  if (PLACE_NOUNS.has(last) && words.length <= 3) return 'the ' + words.map((w) => w.toLowerCase()).join(' ');
  return name;
}
const firstName = (c) => (c.name || '').split(/\s+/)[0] || c.cue || 'them';
/** A note of research or sources: the names and places in it are facts about the world, not the cast. */
const RESEARCH = /\b(research|sources?|references?|interview|fact[- ]?check|background)\b/i;
function isResearch(p, n) {
  if (RESEARCH.test(n.title || '') || (n.tags || []).some((t) => RESEARCH.test(t))) return true;
  const f = n.folder && (p.folders || []).find((x) => x.id === n.folder);
  if (f && RESEARCH.test(f.name || '')) return true;
  const b = bodyOf(n);
  return /\b(?:source|sources|ref|refs|via|cf)\s*[:.]/i.test(b) || /https?:\/\//.test(b) || (b.match(/\(\d{4}\)/g) || []).length >= 2;
}
/**
 * The questions you left yourself in a note: one that ends a line or a paragraph (if you answered it
 * straight after, "Theo? Teo.", it isn't open), or a list item that starts like a question.
 */
const ASKS = /^(?:what|why|how|who|whom|whose|where|when|which|does|do|did|is|are|was|were|can|could|should|would|will|has|have)\b/i;
function ownQuestions(n) {
  const out = [];
  for (const raw of bodyOf(n).split(/\n+/)) {
    const listed = /^\s*(?:[-*•–]|\d+[.)])\s+/.test(raw);
    const line = raw.trim().replace(/^(?:[-*•–]|\d+[.)])\s+/, '');
    if (!line || /[“”"]/.test(line) || /^\p{Lu}[\p{Ll}’'-]+\s*:\s*[“"]/u.test(line)) continue; // dialogue, not a question to yourself
    let q = '';
    if (listed && (line.includes('?') || ASKS.test(line))) q = line; // a list of open questions: each item
    else if (/\?\s*$/.test(line)) { const ss = line.split(/(?<=[.!])\s+/); q = ss[ss.length - 1]; } // the question that ends the paragraph
    const w = wordCount(q);
    if (q && w >= 3 && w <= 30) out.push(q.trim());
  }
  return out;
}
const asQuestion = (q) => { const t = q.trim().replace(/^\p{Ll}/u, (m) => m.toUpperCase()); return /[?.!]$/.test(t) ? t : t + '?'; };
/** The preposition your notes use for a place ("in Ubud", "on the upper deck"), or "at". */
function prepFor(pl, notes) {
  const names = placeNames(pl).filter(Boolean);
  if (!names.length) return 'at';
  const re = new RegExp(`(?<![\\p{L}])(in|at|on|inside|into|aboard|onto)\\s+(?:the\\s+)?(?:${names.map((x) => escapeRegExp(x).replace(/\s+/g, '\\s+')).join('|')})(?![\\p{L}])`, 'giu');
  const c = { in: 0, at: 0, on: 0 };
  for (const n of notes) for (const m of textOf(n).matchAll(re)) { const w = m[1].toLowerCase(); c[w === 'inside' || w === 'into' ? 'in' : w === 'aboard' || w === 'onto' ? 'on' : w]++; }
  const best = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
  if (best[1]) return best[0];
  const last = (pl.name || pl.heading || '').trim().toLowerCase().split(/[\s-]+/).pop();
  if (ON_PLACES.has(last)) return 'on';
  if (PLACE_NOUNS.has(last)) return 'in';
  return /\p{Lu}/u.test((pl.name || '').trim()[0] || '') && !PLACE_NOUNS.has(last) ? 'in' : 'at'; // a town or a region
}
const ON_PLACES = new Set('deck roof rooftop balcony terrace stage beach shore island ship ferry boat train bus plane platform pier dock bridge street road highway motorway field hill mountain porch veranda cliff glacier'.split(' '));
const empty = (v) => !stripTags(v || '').trim();

/** Notes to read: one (after Develop or in focus) or every live note. */
function notesFor(p, noteId) {
  const live = (p.notes || []).filter((n) => !n.deleted && !n.superseded);
  return noteId ? live.filter((n) => n.id === noteId) : live;
}

/** Whether a question has been answered, skipped recently, or put away for good. */
export function questionState(p, q) {
  const st = p.partner?.done?.[q.id];
  if (!st) return 'open';
  if (st.s === 'never' || st.s === 'answered') return st.s;
  if (st.s === 'skipped') {
    const src = q.noteId ? (p.notes || []).find((n) => n.id === q.noteId) : null;
    if (src && (src.updated || 0) > st.at) return 'open';
    return Date.now() - st.at > 3 * DAY ? 'open' : 'skipped';
  }
  return 'open';
}

/**
 * Questions for one section of the story.
 * @param p project
 * @param opts.section 'characters' | 'places' | 'structure' | 'story' | 'all'
 * @param opts.noteId  keep to what one note raises (plus the story's big empty fields)
 * @returns [{id, section, kind, ask, why, quote, noteId, input, options, placeholder, target, weight, label}]
 */
// The same questions are asked for twice in a row (the button's count, then the sheet): remember the last answer
// until the story or the partner's own state changes.
const asked = new WeakMap();
export function questions(p, opts = {}) {
  const { section = 'all', noteId = null, includeDone = false } = opts;
  const key = `${section}|${noteId || ''}|${includeDone ? 1 : 0}`;
  const stamp = `${p.updated || 0}|${(p.notes || []).length}|${(p.characters || []).length}|${(p.places || []).length}|${JSON.stringify(p.partner || {}).length}|${(p.answers || []).length}|${Math.floor(Date.now() / 36e5)}`;
  let memo = asked.get(p);
  if (!memo) { memo = new Map(); asked.set(p, memo); }
  const hit = memo.get(key);
  if (hit && hit.stamp === stamp) return hit.out.slice();
  const out = computeQuestions(p, { section, noteId, includeDone });
  memo.set(key, { stamp, out });
  return out.slice();
}
function computeQuestions(p, { section = 'all', noteId = null, includeDone = false } = {}) {
  const out = [];
  const fmt = formatOf(p);
  const notes = notesFor(p, noteId);
  const PL = placesLabel(p);
  const add = (q) => {
    q.id = q.id || hash([q.kind, q.key || '', q.noteId || ''].join('|'));
    if (!includeDone && questionState(p, q) !== 'open') return;
    out.push(q);
  };
  const want = (s) => section === 'all' || section === s;
  const allChars = p.characters || [];
  const castNames = allChars.flatMap(charNames);
  const knownNames = [...castNames, ...(p.places || []).flatMap(placeNames), ...(p.partner?.notNames || [])];
  const mentionMemo = new Map();
  const noteMentions = (n, names) => { const k = n.id + '\u0002' + names.join('\u0001'); let v = mentionMemo.get(k); if (v === undefined) { v = countOf(textOf(n), names); mentionMemo.set(k, v); } return v; };
  // every character found in one pass over a piece of text, instead of one pass per character
  const charOfName = new Map();
  for (const c of allChars) for (const nm of charNames(c)) if (nm) charOfName.set(normalize(nm).replace(/\s+/g, ' '), c);
  const castRe = namesRegex(castNames);
  const charsIn = (text) => { const out = new Map(); const re = castRe; if (!re) return out; re.lastIndex = 0; for (const hit of String(text || '').match(re) || []) { const c = charOfName.get(normalize(hit).replace(/\s+/g, ' ')); if (c) out.set(c, (out.get(c) || 0) + 1); } return out; };
  const noteCast = new Map();
  const castOf = (n) => { let m = noteCast.get(n.id); if (!m) { m = charsIn(textOf(n)); noteCast.set(n.id, m); } return m; };
  const charMentions = (n, c) => castOf(n).get(c) || 0;
  const best = (names) => { let top = null, k = 0; for (const n of notes) { const c = noteMentions(n, names); if (c > k) { k = c; top = n; } } return top; };
  // what each note says about places, read once per note and shared below
  const placesFound = new Map();
  const placesOf = (n) => { let v = placesFound.get(n.id); if (!v) { v = findPlaces(textOf(n), { known: knownNames, people: castNames }); placesFound.set(n.id, v); } return v; };
  const proper = new Set();
  for (const n of notes) for (const pl of placesOf(n)) if (pl.proper) proper.add(normalize(pl.name));
  // every known place found in one pass over a note, like the cast
  const placeOfName = new Map();
  for (const pl of p.places || []) for (const nm of placeNames(pl)) if (nm) placeOfName.set(normalize(nm).replace(/\s+/g, ' '), pl);
  const placeRe = namesRegex((p.places || []).flatMap(placeNames));
  const notePlaces = new Map();
  const placesIn = (n) => { let m = notePlaces.get(n.id); if (!m) { m = new Map(); if (placeRe) { placeRe.lastIndex = 0; for (const hit of textOf(n).match(placeRe) || []) { const pl = placeOfName.get(normalize(hit).replace(/\s+/g, ' ')); if (pl) m.set(pl, (m.get(pl) || 0) + 1); } } notePlaces.set(n.id, m); } return m; };
  // sentences of a note, split once
  const sentenceCache = new Map();
  // the questions you left yourself, and whether one is really about somebody's want, need, past or change
  const FIELD_WORD = [['want', /\bwants?\b|\bafter\b/i], ['need', /\bneeds?\b/i], ['wound', /\b(past|wound|happened to|history)\b/i], ['arc', /\b(change|changes|arc)\b/i]];
  const yours = [];
  for (const n of notes) for (const q of isResearch(p, n) ? [] : ownQuestions(n).slice(0, 6)) {
    const who = [...charsIn(q).keys()][0] || null;
    const fw = who ? FIELD_WORD.find(([, re]) => re.test(q)) : null;
    yours.push({ n, q, who, field: fw ? fw[0] : null });
  }

  /* ================= characters ================= */
  if (want('characters')) {
    // somebody keeps coming up with no profile
    const seen = new Set();
    for (const n of notes) {
      if (isResearch(p, n)) continue; // a source or an expert in your research isn't a character
      const t = textOf(n);
      for (const nm of findNames(t, { known: knownNames, min: 2 })) {
        const k = normalize(nm.name);
        if (seen.has(k) || proper.has(k)) continue;
        seen.add(k);
        add({ section: 'characters', kind: 'new-name', key: k, noteId: n.id, weight: 9 + Math.min(3, nm.count / 3),
          ask: `Is ${nm.name} a character?`, why: `${nm.name} comes up ${nm.count} times in “${noteTitle(n)}”.`, quote: quoteAround(bodyOf(n), nm.name),
          input: 'choice', options: [{ id: 'character', label: 'Yes, add them' }, { id: 'place', label: `It’s a ${PL.one}` }, { id: 'no', label: 'Neither' }], name: nm.name });
      }
      // a role with no name: "the singer", "her father"
      for (const r of findRoles(t)) {
        if (r.count < 2 || roleIsKnown(p, r) || seen.has('role:' + r.noun)) continue;
        seen.add('role:' + r.noun);
        add({ section: 'characters', kind: 'name-role', key: r.noun, noteId: n.id, weight: 8 + Math.min(2, r.count / 3),
          ask: pick(r.noun, [`Who is ${r.phrase}? Give them a name.`, `What’s ${r.phrase}’s name?`]),
          why: `“${noteTitle(n)}” mentions ${r.phrase} ${r.count} times, but nobody in the story is ${r.phrase} yet.`, quote: quoteAround(bodyOf(n), r.phrase.split(' ').slice(-1)[0]),
          input: 'name', placeholder: 'A name, as you’d write it', role: r });
      }
      // a whole note about "she" with nobody named
      const lead = pronounLead(t);
      if (lead && !castOf(n).size && !findNames(t, { known: knownNames }).length) {
        add({ section: 'characters', kind: 'name-pronoun', key: lead.word, noteId: n.id, weight: 8,
          ask: `Who is “${lead.word}” in “${noteTitle(n)}”?`, why: `The note follows ${lead.word === 'she' ? 'her' : 'him'} the whole way through without a name.`,
          quote: quoteAround(bodyOf(n), new RegExp(`\\b${lead.word}\\b`, 'i')), input: 'name', placeholder: lead.word === 'he' ? 'His name, or what people call him' : 'Her name, or what people call her' });
      }
    }
    // what drives the people who matter here
    const idx = fmt === 'screenplay' ? cueIndex(p) : new Map();
    const whoSays = cueResolver(p);
    // whose story is it?
    if (allChars.length >= 2 && !allChars.some((c) => /protagonist/i.test(c.role || '')) && !noteId) {
      const sp = (c) => { let s = 0; for (const x of idx.values()) if (whoSays(x.base) === c) s += x.speeches; return s + notes.reduce((a, n) => a + charMentions(n, c), 0); };
      const top = allChars.map((c) => ({ c, w: sp(c) })).sort((a, b) => b.w - a.w).slice(0, 4);
      add({ section: 'characters', kind: 'protagonist', key: 'protagonist', noteId: null, weight: 7.5, ask: 'Whose story is it?', why: 'Naming a protagonist sharpens every other choice: what the catalyst knocks over, whose low point it is.', quote: '',
        input: 'choice', options: [...top.map((x) => ({ id: x.c.id, label: x.c.name || x.c.cue })), { id: 'ensemble', label: 'An ensemble' }] });
    }
    const speechCount = (c) => { let s = 0; for (const x of idx.values()) if (whoSays(x.base) === c) s += x.speeches; return s; };
    const weightOf = (c) => notes.reduce((a, n) => a + charMentions(n, c), 0) * 2 + speechCount(c) + (/protagonist/i.test(c.role || '') ? 30 : /deuteragonist|antagonist|love interest/i.test(c.role || '') ? 12 : 0);
    const tagged = (c) => notes.some((n) => (n.tags || []).some((t) => charNames(c).some((nm) => normalize(nm) === normalize(t))));
    let cast = noteId
      ? allChars.map((c) => ({ c, w: notes.reduce((a, n) => a + charMentions(n, c), 0) + (tagged(c) ? 3 : 0) })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w).slice(0, 4).map((x) => x.c)
      : allChars.map((c) => ({ c, w: weightOf(c) })).sort((a, b) => b.w - a.w).slice(0, 4).map((x) => x.c);
    const FIELDS = [
      ['want', 7, (N) => [`What does ${N} want, out loud?`, `What is ${N} chasing?`], 'One line. Something they could actually get.'],
      ['need', 6, (N) => [`What does ${N} actually need, underneath that?`, `What does ${N} need but would never ask for?`], 'Often the opposite of the want.'],
      ['wound', 5, (N) => [`What happened to ${N} before page one that still shapes everything?`, `What does ${N} never talk about?`], 'Something specific. A day, a sentence, a person.'],
      ['arc', 4, (N) => [`How has ${N} changed by the end, if at all?`], 'Or how they refuse to.'],
      ['look', 2, (N) => [`What would we notice about ${N} before a word is said?`], 'How they move, what they do with their hands.'],
    ];
    cast.forEach((c, rank) => {
      const N = firstName(c);
      const src = best(charNames(c));
      const quote = src ? quoteAround(bodyOf(src), namesRegex(charNames(c), 'iu')) : '';
      const hasLead = allChars.some((x) => /protagonist/i.test(x.role || ''));
      const lead = /protagonist/i.test(c.role || '') || (!hasLead && rank === 0);
      for (const [field, w, asks, ph] of FIELDS) {
        if (!empty(c[field])) continue;
        // the lead gets the whole set; everyone else, what they want and need
        if (!lead && !['want', 'need'].includes(field)) continue;
        if (field === 'look' && fmt !== 'screenplay') continue;
        const mine = yours.find((y) => y.who === c && y.field === field);
        add({ section: 'characters', kind: 'field', key: c.id + ':' + field, noteId: mine ? mine.n.id : src ? src.id : null, weight: w + (/protagonist/i.test(c.role || '') ? 1 : 0) + (mine ? 2 : 0),
          ask: mine ? asks(N)[0] : pick(c.id + field, asks(N)), why: mine ? `You asked this yourself in “${noteTitle(mine.n)}”.` : src ? `From “${noteTitle(src)}”.` : '', quote: mine ? mine.q : quote, input: 'text', placeholder: ph,
          target: { kind: 'character', id: c.id, field }, label: `${c.name || c.cue} · ${field}` });
      }
    });
    // people who share a page but have no relationship yet
    const pairs = new Map();
    for (const n of notes) {
      const paras = textOf(n).split(/\n+/);
      for (const para of paras) {
        const here = [...charsIn(para).keys()];
        for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
          const [a, b] = [here[i], here[j]].sort((x, y) => (x.id < y.id ? -1 : 1));
          const k = a.id + ':' + b.id;
          if (!pairs.has(k)) pairs.set(k, { a, b, n, para, count: 0 });
          pairs.get(k).count++;
        }
      }
    }
    for (const { a, b, n, para, count } of [...pairs.values()].sort((x, y) => y.count - x.count).slice(0, 4)) {
      const has = (x, y) => (x.rels || []).some((r) => r.who === y.id && (r.text || '').trim());
      const A = firstName(a), B = firstName(b);
      if (!has(a, b) && !has(b, a)) {
        add({ section: 'characters', kind: 'rel', key: a.id + ':' + b.id, noteId: n.id, weight: 6 + Math.min(2, count / 2),
          ask: `What are ${A} and ${B} to each other?`, why: `They share ${count === 1 ? 'a paragraph' : count + ' paragraphs'} in “${noteTitle(n)}”.`, quote: para.length > 200 ? quoteAround(para, A) : para,
          input: 'text', placeholder: 'e.g. Strangers at first; half-siblings who haven’t spoken in ten years', target: { kind: 'rel', a: a.id, b: b.id }, label: `${A} & ${B}` });
      } else {
        const r = (a.rels || []).find((x) => x.who === b.id) || (b.rels || []).find((x) => x.who === a.id);
        if (r && !/\b(want|wants|needs|upper hand|power|owes|afraid)\b/i.test(r.text || '')) {
          add({ section: 'characters', kind: 'rel-want', key: a.id + ':' + b.id, noteId: n.id, weight: 4,
            ask: `What does ${A} want from ${B}, and ${B} from ${A}?`, why: `They are: ${r.text}`, quote: '', input: 'text', placeholder: 'Who holds the power at the start? Does it flip?',
            target: { kind: 'rel', a: a.id, b: b.id }, label: `${A} & ${B}` });
        }
      }
    }
  }

  /* ================= places ================= */
  if (want('places')) {
    const seen = new Set();
    for (const n of notes) {
      const t = textOf(n);
      for (const pl of placesOf(n)) {
        const k = normalize(pl.name);
        if (seen.has(k) || (p.partner?.notPlaces || []).includes(k)) continue;
        if ((!pl.proper || isResearch(p, n)) && pl.count < 2) continue; // once, in passing or in research, isn't a location yet
        seen.add(k);
        add({ section: 'places', kind: 'new-place', key: k, noteId: n.id, weight: 7 + Math.min(2, pl.count / 2),
          ask: `Add ${pl.proper ? pl.name : pl.phrase} as a ${PL.one}?`, why: `“${noteTitle(n)}” goes there ${pl.count === 1 ? 'once' : pl.count + ' times'}.`, quote: quoteAround(bodyOf(n), pl.proper ? pl.name : pl.phrase.split(' ').slice(-1)[0]),
          input: 'choice', options: [{ id: 'add', label: `Add it` }, { id: 'no', label: `Not a ${PL.one}` }], name: pl.name });
      }
    }
    const heads = fmt === 'screenplay' ? headingPlaces(p) : new Map();
    const scenesAt = (pl) => [...heads.values()].filter((x) => placeForHeading(p, x.name) === pl).reduce((a, x) => a + x.count, 0);
    const inNotes = (pl) => notes.reduce((a, n) => a + (placesIn(n).get(pl) || 0), 0);
    const ranked = (p.places || []).map((pl) => { const m = inNotes(pl); return { pl, m, w: m * 2 + scenesAt(pl) }; }).filter((x) => (noteId ? x.m > 0 : true)).sort((a, b) => b.w - a.w).slice(0, noteId ? 4 : 3);
    for (const { pl } of ranked) {
      const P = placePhrase(pl);
      let src = null; { let k = 0; for (const n of notes) { const c = placesIn(n).get(pl) || 0; if (c > k) { k = c; src = n; } } }
      const quote = src ? quoteAround(bodyOf(src), namesRegex(placeNames(pl), 'iu')) : '';
      const who = src ? allChars.find((c) => charMentions(src, c)) || null : null;
      const at = prepFor(pl, notes);
      if (empty(pl.desc)) add({ section: 'places', kind: 'place-field', key: pl.id + ':desc', noteId: src?.id || null, weight: 6, ask: `What’s the first thing we see ${at} ${P}?`, why: src ? `From “${noteTitle(src)}”.` : '', quote, input: 'text', placeholder: 'A line or two, as you’d write the action', target: { kind: 'place', id: pl.id, field: 'desc' }, label: `${P} · what we see` });
      if (empty(pl.senses)) add({ section: 'places', kind: 'place-field', key: pl.id + ':senses', noteId: src?.id || null, weight: 5, ask: `What does ${P} sound and smell like? What’s the light?`, why: '', quote, input: 'text', placeholder: 'What makes it feel real', target: { kind: 'place', id: pl.id, field: 'senses' }, label: `${P} · sound, light, smell` });
      if (empty(pl.history)) add({ section: 'places', kind: 'place-field', key: pl.id + ':history', noteId: src?.id || null, weight: 4, ask: who ? `What does ${P} mean to ${firstName(who)}?` : `What happened ${at} ${P} before the story starts?`, why: '', quote, input: 'text', placeholder: 'History, significance, what changes here', target: { kind: 'place', id: pl.id, field: 'history' }, label: `${P} · what it means` });
    }
  }

  /* ================= structure ================= */
  if (want('structure')) {
    const beats = p.beats?.items || [];
    const used = new Set((p.cards || []).map((c) => c.beat).filter(Boolean));
    const lead = allChars.find((c) => /protagonist/i.test(c.role || '')) || null;
    const L = lead ? firstName(lead) : 'your lead';
    // for each slot: the beat it fills, what in a note sounds like it (strongest first), the question, and a title that hints at it
    const SLOTS = [
      ['opening', /opening|set-?up|hook|^ki\b|^you$|ordinary world|sequence a/i, [/\b(opening image|first (?:image|shot|scene))\b/i, /\b(opens? (?:on|with)|begins? (?:with|on)|starts? (?:with|on)|the opening)\b/i], `How does it open? What’s the first image?`, 'The first thing we see', /\b(open|opening|beginning|start)/i],
      ['catalyst', /catalyst|inciting|call to adventure|^want$|^go$|sequence b|predicament/i, [/\b(inciting incident|catalyst)\b/i, /\b(until one day|everything changes|the call)\b/i, /\b(one day|the letter|news)\b/i], `What knocks ${L}’s life off its axis?`, 'The event that starts the story', /\b(inciting|catalyst|trigger)/i],
      ['midpoint', /midpoint|^ten\b|^find$|the ordeal/i, [/\b(midpoint|turning point|halfway)\b/i, /\b(realis\w*|realiz\w*|discovers?|finds out)\b/i], `What changes everything halfway through?`, 'A reversal or a revelation', /\b(midpoint|middle|turn)/i],
      ['low', /all is lost|plot point two|dark night|low point|^take$/i, [/\b(all is lost|lowest (?:point|moment)|rock bottom|dark night)\b/i, /\b(loses?|lost|falls apart|gives up)\b/i], `What’s the lowest moment, and what’s lost?`, 'What it costs', /\b(low|lost|dark)/i],
      ['ending', /final image|resolution|resonance|ketsu|^change$|elixir|sequence h|finale|climax/i, [/\b(last (?:image|scene|shot)|final (?:image|scene|shot))\b/i, /\b(ends? (?:with|on)|the ending|in the end)\b/i, /\b(at the end|finally)\b/i], `How does it end? What’s the last image?`, 'The last thing we see', /\b(end|ending|finale|last)/i],
    ];
    // "Maybe that's the inciting incident." points back at the sentence before it
    const POINTS_BACK = /^(?:maybe |so |and )?(?:that|this|it)(?:[’']s| is| was| could be| might be)\b/i;
    const sentencesOf = (n) => { let v = sentenceCache.get(n.id); if (!v) { v = bodyOf(n).split(/\n+/).flatMap((line) => line.split(/(?<=[.!?])\s+/)).map((x) => x.trim().replace(/^(?:[-*•–]|\d+[.)])\s+/, '')).filter(Boolean); sentenceCache.set(n.id, v); } return v; };
    const findSlot = (pats, titleRe) => {
      let top = null;
      for (const n of notes) {
        const ss = sentencesOf(n);
        ss.forEach((sen, i) => {
          if (sen.includes('?') || /[“”"]/.test(sen)) return; // your own question, or dialogue, isn't an answer
          const k = pats.findIndex((re) => re.test(sen));
          if (k < 0) return;
          const score = (pats.length - k) * 3 + (titleRe.test(n.title || '') ? 2 : 0) + (isResearch(p, n) ? -4 : 0);
          if (top && top.score >= score) return;
          const back = POINTS_BACK.test(sen) && i > 0 && !ss[i - 1].includes('?') ? ss[i - 1] : '';
          const cut = (x) => (x.length > 220 ? x.slice(0, 219).trimEnd() + '…' : x);
          top = { score, n, quote: cut(back ? `${back} ${sen}` : sen), prefill: cut(back || sen) };
        });
      }
      return top;
    };
    for (const [slot, beatRe, pats, ask, ph, titleRe] of SLOTS) {
      const beat = beats.find((b) => beatRe.test(b.name));
      if (beat && ((beat.notes || '').trim() || used.has(beat.id))) continue;
      if (!beat && (p.cards || []).some((c) => (c.tags || []).includes(slot))) continue;
      const hit = findSlot(pats, titleRe);
      const src = hit ? hit.n : null;
      if (noteId && !src) continue; // after developing a note, only what that note actually raises
      add({ section: 'structure', kind: 'beat', key: slot, noteId: src ? src.id : null, weight: { opening: 6, catalyst: 6, midpoint: 4, low: 3, ending: 7 }[slot] + (src ? 2 : 0),
        ask: src ? `${ask} Is it this?` : ask, why: src ? `From “${noteTitle(src)}”.` : beat ? `The ${beat.name} beat is still empty.` : '', quote: hit ? hit.quote : '',
        input: 'text', placeholder: ph, prefill: hit ? hit.prefill : '',
        target: beat ? { kind: 'beat', id: beat.id } : { kind: 'newcard', slot }, label: beat ? beat.name : slot[0].toUpperCase() + slot.slice(1) });
    }
    // idea cards that float without a beat
    if (beats.length) for (const c of (p.cards || []).filter((x) => !x.pid && !x.beat && (x.title || x.summary)).slice(0, 3)) {
      add({ section: 'structure', kind: 'card-beat', key: c.id, noteId: null, weight: 2, ask: `Where does “${c.title || c.summary.slice(0, 50)}” belong?`, why: 'An idea card with no beat yet.', quote: c.summary || '',
        input: 'choice', options: beats.slice().sort((a, b) => a.pct - b.pct).map((b) => ({ id: b.id, label: b.name })).concat([{ id: 'no', label: 'Not sure yet' }]), target: { kind: 'card', id: c.id, field: 'beat' } });
    }
  }

  /* ================= story ================= */
  if (want('story')) {
    const lead = allChars.find((c) => /protagonist/i.test(c.role || '')) || allChars[0] || null;
    const src = notes.slice().sort((a, b) => (b.words || 0) - (a.words || 0))[0] || null;
    // after developing one note, the story's big empty fields wait behind what that note raises
    const big = noteId ? -5 : 0;
    if (!(p.story?.logline || '').trim()) {
      add({ section: 'story', kind: 'logline', key: 'logline', noteId: noteId || (src && src.id) || null, weight: 8 + big,
        ask: 'Let’s find the logline. Fill in the four parts; Type Fool puts them together for you to edit.', why: 'One sentence: who wants what, what stands in the way, and what it costs.', quote: '',
        input: 'logline', parts: { who: lead ? (lead.name || lead.cue) : '', want: lead ? stripTags(lead.want || '') : '' }, target: { kind: 'story', field: 'logline' }, label: 'Logline' });
    }
    if (empty(p.story?.theme)) {
      const recent = notes.length > 150 ? notes.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 150) : notes;
      const words = recurringWords(recent.map(textOf).join('\n'), { exclude: [...knownNames, ...PLACE_NOUNS], min: 3, limit: 6 });
      if (!noteId || words.length) add({ section: 'story', kind: 'theme', key: 'theme', noteId: noteId || null, weight: 5 + big,
        ask: 'What question does this story keep asking?', why: words.length ? 'Words you keep coming back to: ' + words.map((w) => `${w.w} (${w.n})`).join(', ') + '.' : 'Write it as a question or a tension, not a lesson.', quote: '',
        input: 'text', placeholder: 'e.g. Can you go home to a place that no longer exists?', chips: words.map((w) => w.w), target: { kind: 'story', field: 'theme' }, label: 'Theme' });
    }
    if (empty(p.story?.tone) && notes.length && !noteId) {
      add({ section: 'story', kind: 'tone', key: 'tone', noteId: null, weight: 3,
        ask: 'Which films, books or songs feel like this story, and what exactly are you taking from each?', why: 'Be specific: the restraint, a way of framing silence, the rhythm of the dialogue.', quote: '',
        input: 'text', placeholder: 'One per line: the work, and what you’re taking', target: { kind: 'story', field: 'tone' }, label: 'Tone & references' });
    }
    if (!empty(p.story?.logline) && empty(p.story?.premise) && wordCount(stripTags(p.story.logline)) > 6 && !noteId) {
      add({ section: 'story', kind: 'premise', key: 'premise', noteId: null, weight: 3,
        ask: 'What’s the situation that makes this story inevitable?', why: `Your logline: ${stripTags(p.story.logline)}`, quote: '', input: 'text', placeholder: 'The dramatic question, and why it has to be asked now',
        target: { kind: 'story', field: 'premise' }, label: 'Premise' });
    }
    // the questions you left yourself: asked back, and the answer goes under them in the note
    // (one about somebody's want or need is asked in Characters, as that question)
    let own = 0;
    for (const y of yours) {
      if (own >= 6) break;
      let target = null, label = asQuestion(y.q).replace(/\?+$/, '');
      if (y.who && y.field) {
        if (out.some((x) => x.kind === 'field' && x.target?.id === y.who.id && x.target.field === y.field)) continue; // asked as that question already
        if (!empty(y.who[y.field])) continue; // answered in their profile
        target = { kind: 'character', id: y.who.id, field: y.field }; label = `${y.who.name || y.who.cue} · ${y.field}`;
      }
      add({ section: 'story', kind: 'own', key: normalize(y.q).slice(0, 90), noteId: y.n.id, weight: 6.5 + (/\b(questions?|figure|to ?do|open|unsure|unknowns?)\b/i.test(y.n.title || '') ? 1 : 0),
        ask: asQuestion(y.q), why: `A question you left yourself in “${noteTitle(y.n)}”.`, quote: '', input: 'text', placeholder: target ? 'Your answer goes into their profile, and under the question in your note.' : 'Your answer, as rough as you like. It goes under the question in your note.',
        label, target });
      own++;
    }
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/**
 * The few questions worth one sitting: the best first, without asking about the same person, place
 * or part of the structure several times in a row. The rest wait for next time.
 */
export const SITTING = 7;
export function sitting(qs, max = SITTING) {
  const left = qs.slice(); const out = []; const bySubj = new Map(); const byKind = new Map();
  const subj = (q) => q.target?.id || (q.target?.a ? `${q.target.a}:${q.target.b}` : '') || (q.kind === 'beat' ? 'structure' : `${q.kind}:${q.key}`);
  while (out.length < max && left.length) {
    let bi = 0, bs = -Infinity;
    left.forEach((q, i) => { const sc = q.weight - 2.5 * (bySubj.get(subj(q)) || 0) - 0.6 * (byKind.get(q.kind) || 0); if (sc > bs) { bs = sc; bi = i; } });
    const q = left.splice(bi, 1)[0];
    out.push(q); bySubj.set(subj(q), (bySubj.get(subj(q)) || 0) + 1); byKind.set(q.kind, (byKind.get(q.kind) || 0) + 1);
  }
  return out;
}

/** How many open questions each section has, for badges. */
export function questionCounts(p, opts = {}) {
  const all = questions(p, { section: 'all', ...opts });
  const c = {};
  for (const q of all) c[q.section] = (c[q.section] || 0) + 1;
  return c;
}

/** Put the four parts of a logline together. Plain grammar, not generation: the writer edits the result. */
export function composeLogline({ when = '', who = '', want = '', but = '', stakes = '' }) {
  const clean = (s) => String(s || '').trim().replace(/[.\s]+$/, '');
  const W = clean(who), A = clean(want).replace(/^(to\s+)/i, ''), B = clean(but), S = clean(stakes);
  const pron = /\b(she|her)\b/i.test([want, but, stakes].join(' ')) ? 'she' : /\b(he|him|his)\b/i.test([want, but, stakes].join(' ')) ? 'he' : 'they';
  let s = '';
  if (clean(when)) s += `When ${clean(when).replace(/^when\s+/i, '')}, `;
  s += W ? (s ? W : W[0].toUpperCase() + W.slice(1)) : (s ? 'someone' : 'Someone');
  s += A ? ` must ${A.replace(/^(must|wants? to|needs? to|has to)\s+/i, '')}` : ' must act';
  if (B) s += `, but ${B.replace(/^but\s+/i, '')}`;
  if (S) s += `. If ${pron} fail${pron === 'they' ? '' : 's'}, ${S.replace(/^(if|or else)\s+/i, '')}`;
  return s + '.';
}
