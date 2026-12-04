// The companion: gaps and next steps across the whole story, worked out on the device.
// Checks (continuity.js) catch contradictions; this notices what is missing, thin or waiting.
import { formatOf, unitsOf, cueIndex, characterForCue, personOfCue, headingPlaces, placeForHeading, cardForScene, manuscriptWords, targetWords, UNIT_LABEL, placesLabel, DRAFT_LABEL } from './model.js';
import { wordCount, stripTags } from './text.js';

const DAY = 864e5;

/**
 * @returns [{id, area, title, detail, ask?, go: {k,id}|{section,sub}, weight}]
 *   ask: a question to write into, in the spirit of a writing partner.
 */
export function nextSteps(p, { pages = 0 } = {}) {
  const out = [];
  const add = (id, area, weight, title, detail, go, ask) => out.push({ id, area, weight, title, detail, go, ask });
  const fmt = formatOf(p);
  const units = unitsOf(p);
  const U = UNIT_LABEL[fmt];
  const name = (c) => c.name || c.cue || 'this character';

  // ---- story
  const logWords = wordCount(p.story.logline || '');
  if (!logWords) add('logline', 'Story', 9, 'Write a logline', 'One sentence: who wants what, what stands in the way, and what it costs.', { section: 'story', sub: 'logline' }, 'If you had one breath to pitch this, what would you say?');
  else if (logWords > 35) add('logline-long', 'Story', 5, `Tighten the logline (${logWords} words)`, 'Aim for under 35 words. Cut what a stranger wouldn’t need to want to read it.', { section: 'story', sub: 'logline' });
  if (!stripTags(p.story.theme || '').trim()) add('theme', 'Story', 5, 'Name the theme', 'Write it as a question the story keeps asking, not a lesson.', { section: 'story', sub: 'theme' }, 'What does this story argue with itself about?');
  if (units.length >= 4 && !stripTags(p.story.synopsis || '').trim()) add('synopsis', 'Story', 6, 'Draft a synopsis', `You have ${units.length} ${U[1]}. A paragraph from beginning to end will show you what’s missing.`, { section: 'story', sub: 'synopsis' });

  // ---- characters
  const idx = fmt === 'screenplay' ? cueIndex(p) : new Map();
  // the same rule as Review's checks: two speeches or more, and a voicemail or phone cue is the person behind it
  const unprofiled = [...idx.values()].filter((s) => !characterForCue(p, s.base) && s.speeches >= 2 && !(personOfCue(s.base) !== s.base && (idx.has(personOfCue(s.base)) || characterForCue(p, personOfCue(s.base)))));
  if (unprofiled.length) add('unprofiled', 'Characters', 6, `${unprofiled.length} speaking part${unprofiled.length === 1 ? '' : 's'} without a profile`, unprofiled.slice(0, 4).map((s) => s.base).join(', ') + (unprofiled.length > 4 ? '…' : ''), { section: 'characters' });
  const main = p.characters.filter((c) => /protagonist|deuteragonist|antagonist|love interest/i.test(c.role || '') || (idx.size && [...idx.values()].some((s) => characterForCue(p, s.base) === c && s.speeches >= 5)));
  for (const c of (main.length ? main : p.characters.slice(0, 3)).slice(0, 4)) {
    if (!(c.want || '').trim()) add('want-' + c.id, 'Characters', 7, `What does ${name(c)} want?`, 'The thing they’re consciously after. It drives every scene they’re in.', { k: 'character', id: c.id }, `What would ${name(c)} say they want, if you asked them straight?`);
    else if (!(c.need || '').trim()) add('need-' + c.id, 'Characters', 6, `What does ${name(c)} need?`, 'What they actually need, often the opposite of what they want.', { k: 'character', id: c.id }, `What does ${name(c)} not know about themselves yet?`);
    if (!(c.wound || '').trim() && /protagonist/i.test(c.role || '')) add('wound-' + c.id, 'Characters', 5, `Give ${name(c)} a wound`, 'What happened before page one that still shapes what they do?', { k: 'character', id: c.id }, `What does ${name(c)} still not talk about?`);
    if (!(c.voice || '').trim() && fmt === 'screenplay' && [...idx.values()].some((s) => characterForCue(p, s.base) === c && s.speeches >= 4)) add('voice-' + c.id, 'Characters', 3, `Describe how ${name(c)} talks`, 'Rhythm, vocabulary, what they avoid saying. Then read their lines alone in the Voice tab.', { k: 'character', id: c.id });
  }
  if (p.characters.length >= 2 && !p.characters.some((c) => /protagonist/i.test(c.role || ''))) add('protagonist', 'Characters', 4, 'Whose story is it?', 'Mark a protagonist. It sharpens every other choice.', { section: 'characters' });

  // ---- places
  if (fmt === 'screenplay') {
    const bare = [...headingPlaces(p).values()].filter((x) => !placeForHeading(p, x.name) && x.count >= 2);
    if (bare.length) add('places', placesLabel(p).many, 3, `Describe ${bare.length} recurring ${bare.length === 1 ? placesLabel(p).one : placesLabel(p).many.toLowerCase()}`, bare.slice(0, 4).map((x) => x.name).join(', '), { section: 'places' });
  }

  // ---- structure
  const placed = units.map((u) => cardForScene(p, u.id)).filter(Boolean);
  const noSummary = placed.filter((c) => !(c.summary || '').trim() && !(c.title || '').trim());
  if (units.length >= 4 && noSummary.length / units.length >= 0.5) add('summaries', 'Structure', 4, `${noSummary.length} ${U[1]} without a one-line summary`, 'A line each makes the cards readable and shows the shape of the story at a glance.', { section: 'structure', sub: 'cards' });
  if (units.length >= 5 && p.beats.items.length) {
    const used = new Set(p.cards.map((c) => c.beat).filter(Boolean));
    const empty = p.beats.items.filter((b) => !used.has(b.id));
    if (empty.length && empty.length < p.beats.items.length) add('beats', 'Structure', 4, `${empty.length} beat${empty.length === 1 ? '' : 's'} with nothing assigned`, empty.slice(0, 3).map((b) => b.name).join(', ') + (empty.length > 3 ? '…' : ''), { section: 'structure', sub: 'beats' });
  }
  const ideas = p.cards.filter((c) => !c.pid);
  if (ideas.length) add('ideas', 'Structure', 2, `${ideas.length} idea card${ideas.length === 1 ? '' : 's'} waiting`, 'Put them in, or let them go.', { section: 'structure', sub: 'cards' });
  const dated = placed.filter((c) => c.date).length;
  if (dated && dated < placed.length) add('dates', 'Structure', 2, `${placed.length - dated} ${U[1]} without a story date`, 'Dates let Review check the timeline: weekdays, night and day, flashbacks.', { section: 'structure', sub: 'timeline' });

  // ---- decisions & questions
  for (const d of p.decisions.filter((x) => x.state === 'open' && (x.options || []).length && !(x.options || []).some((o) => o.isDefault)).slice(0, 3)) add('default-' + d.id, 'Decisions', 4, `Pick a default: ${d.title}`, 'Write on with a default; you can still change your mind.', { k: 'decision', id: d.id });
  const openQ = (p.story.questions || []).filter((q) => !q.done);
  if (openQ.length) add('questions', 'Story', 2, `${openQ.length} open question${openQ.length === 1 ? '' : 's'}`, openQ[0].text, { section: 'story', sub: 'questions' });

  // ---- notebook
  const filed = new Set((p.clips || []).map((c) => c.from && c.from.noteId));
  const unsorted = p.notes.filter((n) => !n.deleted && (n.words || 0) >= 25 && Date.now() - (n.updated || 0) > DAY / 2 && (n.dev ? (n.updated || 0) > (n.dev.at || 0) + 2000 : !filed.has(n.id)));
  if (unsorted.length) add('unsorted', 'Notebook', 7, `${unsorted.length} note${unsorted.length === 1 ? '' : 's'} with something new to develop`, 'Develop reads them and suggests where each new passage belongs, then the writing partner asks what they leave open.', { section: 'notebook', sort: true });

  // ---- the draft
  if (fmt === 'screenplay') {
    if (!units.length && p.cards.some((c) => c.title || c.summary)) add('start', DRAFT_LABEL[fmt], 6, 'Start the script from your cards', 'Each idea card can go in as a scene: open a card and choose Put in the script.', { section: 'structure', sub: 'cards' });
  } else {
    const T = targetWords(p), w = manuscriptWords(p);
    if (T && w && w < T) add('words', DRAFT_LABEL[fmt], 1, `${w.toLocaleString('en-GB')} of ${T.toLocaleString('en-GB')} words`, `${Math.round(w / T * 100)}% of the way. Keep going.`, { section: 'script' });
  }
  return out.sort((a, b) => b.weight - a.weight);
}
