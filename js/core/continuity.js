// Continuity engine: finds conflicts across the notebook, story bible, characters, places,
// outline and script. Pure function over the project; runs offline in a few milliseconds.

import { normalize, levenshtein, termRegex, escapeRegExp, stripTags, WEEKDAYS, parseISODate, hash } from './text.js';
import { baseCue, parseHeading } from '../script/elements.js';
import { personOfCue } from './model.js';

const ptext = (p) => (p.r || []).map((r) => r.t).join('');
const PAST = /\b(was|were|had|walked|looked|turned|said|went|came|took|saw|felt|knew|thought|stood|sat|ran|grabbed|opened|closed|smiled|nodded|stared|picked|pulled|pushed|threw|entered|asked|replied|whispered|shouted|sighed|laughed|cried|watched|waited|noticed|realized|realised|decided|began|started|tried|wanted|moved|stepped|reached|glanced|paused|leaned|shrugged|headed)\b/gi;
// "hasn't said", "is closed", "gets picked": participles after these words are still present tense
const PERFECT = /\b(has|have|hasn[’']t|haven[’']t|having|is|are|isn[’']t|aren[’']t|be|been|being|get|gets|getting|it[’']s|he[’']s|she[’']s|that[’']s|who[’']s|they[’']ve|we[’']ve|you[’']ve|i[’']ve|never|just|already|not|freshly|newly|half|un)\s+$/i;
function pastTenseHit(text) {
  PAST.lastIndex = 0;
  let m;
  while ((m = PAST.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 24), m.index);
    if (/^(was|were|had)$/i.test(m[1]) || !PERFECT.test(before)) return m[0];
  }
  return null;
}
const CAMERA = /\b(CAMERA|PAN(S|NING)?|ZOOM(S|ING)?|DOLLY|TRACKING|ANGLE ON|CLOSE ON|WE SEE|WE HEAR|WE FOLLOW|WE CUT)\b/;
const TOD_RANGES = { MORNING: [5, 12], DAWN: [4, 8], SUNRISE: [4, 8], AFTERNOON: [12, 18], EVENING: [17, 22], DUSK: [16, 21], SUNSET: [16, 21], NIGHT: [19, 30], MIDNIGHT: [23, 26], DAY: [6, 19] };

function stableId(...parts) { return hash(parts.join('|')); }
/** One regex for several terms, longest first, so overlapping terms ("the hum", "hum") count once. */
function anyTerm(terms, whole = true) {
  const body = [...new Set(terms.map((t) => String(t).trim()).filter(Boolean))].sort((a, b) => b.length - a.length).map((t) => escapeRegExp(t).replace(/\s+/g, '\\s+')).join('|');
  return new RegExp(whole ? `(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])` : `(?:${body})`, 'giu');
}

/**
 * @returns {Array<{id, sev:'conflict'|'warn'|'info', cat, title, detail, refs:[{k,id,term?}], fix?}>}
 */
export function analyze(project, opts = {}) {
  const flags = [];
  const add = (sev, cat, title, detail, refs = [], fix = null, key = '') => {
    const id = stableId(cat, title, key || refs.map((r) => r.k + r.id + (r.term || '')).join(','));
    flags.push({ id, sev, cat, title, detail, refs, fix });
  };
  const rules = { ...(project.settings?.rules || {}) };
  const script = project.script || [];
  const chars = project.characters || [];

  // ---------- text sources
  const sources = [];
  script.forEach((p) => sources.push({ k: 'para', id: p.id, t: p.t, text: ptext(p), where: 'script' }));
  for (const sec of project.manuscript?.sections || []) sources.push({ k: 'section', id: sec.id, text: (sec.title ? sec.title + '\n' : '') + (sec.text || stripTags(sec.html)), where: 'script' });
  for (const n of project.notes || []) sources.push({ k: 'note', id: n.id, text: (n.title ? n.title + '\n' : '') + (n.text || stripTags(n.html)), where: 'notes', date: n.updated });
  for (const [f, v] of Object.entries(project.story || {})) if (typeof v === 'string' && v) sources.push({ k: 'story', id: f, text: stripTags(v), where: 'story' });
  for (const c of project.cards || []) sources.push({ k: 'card', id: c.id, text: [c.title, c.summary, c.notes].filter(Boolean).join('\n'), where: 'outline' });
  for (const b of project.beats?.items || []) if (b.notes) sources.push({ k: 'beat', id: b.id, text: stripTags(b.notes), where: 'outline' });

  // ---------- 1. retired names
  for (const c of chars) {
    for (const old of (c.retired || []).filter(Boolean)) {
      const re = termRegex(old, true);
      for (const s of sources) {
        re.lastIndex = 0;
        if (!re.test(s.text)) continue;
        const inScript = s.where === 'script';
        add(inScript ? 'conflict' : 'warn', 'names', `Retired name “${old}” used`, `${c.name || c.cue} was renamed. “${old}” still appears in the ${labelOf(s)}.`, [{ k: s.k, id: s.id, term: old }, { k: 'character', id: c.id }], { kind: 'replace', from: old, to: c.name || c.cue, k: s.k, id: s.id });
      }
    }
  }

  // ---------- 2. character cues
  const cues = new Map();
  let lastBase = null, lastWasCue = false, prevPara = null;
  script.forEach((p, i) => {
    if (p.t === 'character') {
      const text = ptext(p).trim();
      const base = baseCue(text);
      if (!base) { add('warn', 'format', 'Empty character cue', 'A character element has no name.', [{ k: 'para', id: p.id }]); return; }
      if (!cues.has(base)) cues.set(base, { base, first: p.id, count: 0 });
      cues.get(base).count++;
      if (/CONT['’]?D/i.test(text) && project.settings?.page?.autoContd !== false) add('info', 'format', 'Typed (CONT’D)', 'Automatic continueds are on, so a typed (CONT’D) can double up on export.', [{ k: 'para', id: p.id }], { kind: 'stripContd', id: p.id });
      // same speaker twice in a row
      const prevSpeech = findPrevSpeaker(script, i);
      if (prevSpeech && prevSpeech.base === base && prevSpeech.adjacent && p.dual !== 'R') add('warn', 'format', `${base} speaks twice in a row`, 'Two consecutive speeches by the same character with nothing between. Merge them or add action.', [{ k: 'para', id: p.id }]);
    }
    if (p.t === 'dialogue' && prevPara && !['character', 'paren', 'dialogue', 'lyrics'].includes(prevPara.t)) add('conflict', 'format', 'Dialogue without a character', 'This dialogue does not follow a character cue, so it will print without a speaker.', [{ k: 'para', id: p.id }]);
    if (p.t === 'paren') {
      const next = script[i + 1];
      if (!next || !['dialogue', 'lyrics'].includes(next.t)) add('warn', 'format', 'Parenthetical not followed by dialogue', 'A parenthetical should sit inside a speech.', [{ k: 'para', id: p.id }]);
    }
    prevPara = p;
  });
  const charByName = (base) => chars.find((c) => [c.cue, c.name, ...(c.aliases || [])].filter(Boolean).some((n) => normalize(n).toUpperCase() === normalize(base).toUpperCase()));
  for (const { base, first, count } of cues.values()) {
    const c = charByName(base);
    if (!c) {
      // "BO’S VOICEMAIL" is Bo through a device, not somebody new; one line from a walk-on needs no profile
      const person = personOfCue(base);
      if (person !== base && (cues.has(person) || charByName(person))) continue;
      if (count < 2) continue;
      if (chars.length || cues.size > 1) add('info', 'names', `${base} isn’t in Characters`, `${count} speech${count > 1 ? 'es' : ''} by ${base}. Add a profile to track voice, arc and continuity.`, [{ k: 'para', id: first }], { kind: 'addCharacter', name: base, count });
      continue;
    }
    const main = (c.cue || c.name || '').toUpperCase();
    if (main && normalize(main) !== normalize(base) && (c.aliases || []).some((a) => normalize(a).toUpperCase() === normalize(base).toUpperCase())) {
      add('warn', 'names', `Cue “${base}” differs from “${main}”`, `${c.name || main} speaks under two cue names. Pick one so reports and Final Draft treat them as one character.`, [{ k: 'para', id: first }, { k: 'character', id: c.id }], { kind: 'replaceCue', from: base, to: main });
    }
  }
  const bases = [...cues.keys()];
  for (let i = 0; i < bases.length; i++) for (let j = i + 1; j < bases.length; j++) {
    const a = bases[i], b = bases[j];
    if (a.length < 4 || b.length < 4) continue;
    const na = normalize(a), nb = normalize(b);
    if (na === nb || (levenshtein(na, nb) === 1 && Math.min(a.length, b.length) >= 5)) {
      const ca = cues.get(a), cb = cues.get(b);
      const [rare, common] = ca.count <= cb.count ? [ca, cb] : [cb, ca];
      add('warn', 'names', `“${rare.base}” looks like “${common.base}”`, `Possible misspelt cue (${rare.count} vs ${common.count} speeches).`, [{ k: 'para', id: rare.first }], { kind: 'replaceCue', from: rare.base, to: common.base });
    }
  }

  // ---------- 3. places spelled differently
  const placeSpell = new Map();
  for (const p of script) if (p.t === 'scene') {
    const pl = parseHeading(ptext(p)).place;
    if (!pl) continue;
    const key = normalize(pl).replace(/[^a-z0-9]/g, '');
    if (!placeSpell.has(key)) placeSpell.set(key, new Map());
    const m = placeSpell.get(key);
    const k2 = pl.toUpperCase();
    if (!m.has(k2)) m.set(k2, []);
    m.get(k2).push(p.id);
  }
  for (const m of placeSpell.values()) if (m.size > 1) {
    const variants = [...m.entries()].sort((a, b) => b[1].length - a[1].length);
    const [main] = variants[0];
    for (const [v, ids] of variants.slice(1)) add('warn', 'places', `“${v}” vs “${main}”`, 'The same place is spelt two ways in scene headings, which splits it in reports and SmartType.', ids.map((id) => ({ k: 'para', id })), { kind: 'replace', from: v, to: main, scope: 'headings' });
  }
  const placeNames = new Map();
  for (const p of script) if (p.t === 'scene') { const pl = parseHeading(ptext(p)).place.toUpperCase(); if (pl) placeNames.set(pl, (placeNames.get(pl) || 0) + 1); }

  // ---------- 4. character introductions: age and caps
  const introRe = /\b([A-Z][A-Z'’.\- ]{1,40}[A-Z])\s*\((\d{1,3})(s?)\)/g;
  const seenIntro = new Set();
  for (const p of script) {
    if (p.t !== 'action') continue;
    const text = ptext(p);
    let m; introRe.lastIndex = 0;
    while ((m = introRe.exec(text))) {
      const name = m[1].trim(); const age = +m[2];
      const c = charByName(name) || chars.find((ch) => (ch.name || '').toUpperCase().split(/\s+/).includes(name));
      if (!c || !c.age) continue;
      const pa = parseInt(c.age, 10);
      const decade = !!m[3];
      const fits = decade ? pa >= age && pa <= age + 9 : pa === age;
      if (Number.isFinite(pa) && /^\d+$/.test(String(c.age).trim()) && !fits) add('conflict', 'characters', decade ? `${name} is in their ${age}s here, ${pa} in the profile` : `${name} is ${age} here, ${pa} in the profile`, 'Character introduction and profile disagree on age.', [{ k: 'para', id: p.id, term: m[0] }, { k: 'character', id: c.id }]);
    }
  }
  if (rules.introCaps) {
    for (const c of chars) {
      const names = [c.cue, (c.name || '').split(/\s+/)[0]].filter((n) => n && n.length > 1);
      if (!names.length) continue;
      const upper = names.map((n) => n.toUpperCase()), res = names.map((n) => termRegex(n, true, 'iu'));
      for (const p of script) {
        if (p.t === 'character' && upper.includes(baseCue(ptext(p)))) break; // spoke before being described
        if (p.t !== 'action') continue;
        const text = ptext(p);
        const hit = res.map((re) => { const mm = re.exec(text); return mm ? mm[0] : null; }).find(Boolean);
        if (!hit) continue;
        if (hit !== hit.toUpperCase() && !seenIntro.has(c.id)) add('info', 'craft', `Introduce ${c.name || c.cue} in CAPS`, 'Industry convention: a character’s name is capitalised the first time they appear in action.', [{ k: 'para', id: p.id, term: hit }]);
        seenIntro.add(c.id);
        break;
      }
    }
  }

  // ---------- 5. rules from decisions and motifs
  const allRules = [...(project.rules || [])];
  for (const r of allRules) {
    const terms = (r.terms || []).map((t) => t.trim()).filter(Boolean);
    if (!terms.length) continue;
    const scope = r.scope || 'all';
    const inScope = (s) => scope === 'all' || (scope === 'script' && s.where === 'script') || (scope === 'notes' && s.where !== 'script');
    if (r.kind === 'forbid') {
      for (const term of terms) {
        const re = termRegex(term, r.whole !== false);
        for (const s of sources) {
          if (!inScope(s)) continue;
          re.lastIndex = 0;
          if (re.test(s.text)) add(s.where === 'script' ? 'conflict' : 'warn', 'rules', `“${term}” conflicts with a decision`, r.note || 'This term is ruled out.', [{ k: s.k, id: s.id, term }, ...(r.decision ? [{ k: 'decision', id: r.decision }] : [])], null, r.id + s.id + term);
        }
      }
    } else if (r.kind === 'speaker' && r.who) {
      const c = chars.find((x) => x.id === r.who);
      if (!c) continue;
      const cueNames = [c.cue, c.name, ...(c.aliases || [])].filter(Boolean).map((n) => n.toUpperCase());
      let speaking = false;
      for (const p of script) {
        if (p.t === 'character') { speaking = cueNames.includes(baseCue(ptext(p))); continue; }
        if (!['dialogue', 'paren', 'lyrics'].includes(p.t)) { speaking = false; continue; }
        if (!speaking) continue;
        for (const term of terms) {
          const re = termRegex(term, true);
          if (re.test(ptext(p))) add('conflict', 'rules', `${c.name || c.cue} says “${term}”`, r.note || `By your decision, ${c.name || c.cue} doesn’t say this.`, [{ k: 'para', id: p.id, term }, ...(r.decision ? [{ k: 'decision', id: r.decision }] : [])], null, r.id + p.id + term);
        }
      }
    } else if (r.kind === 'count' || r.kind === 'require') {
      let count = 0; const hits = [];
      const re = anyTerm(terms, r.whole !== false);
      for (const s of sources) {
        if (!inScope(s)) continue;
        const mm = s.text.match(re); if (mm) { count += mm.length; hits.push({ k: s.k, id: s.id, term: mm[0] }); }
      }
      const min = r.kind === 'require' ? Math.max(1, r.min || 1) : r.min, max = r.max;
      if ((min != null && min !== '' && count < +min) || (max != null && max !== '' && count > +max)) {
        add('warn', 'rules', `“${terms[0]}” appears ${count}×`, r.note || `Planned: ${min != null && min !== '' ? 'at least ' + min : ''}${min != null && min !== '' && max != null && max !== '' ? ', ' : ''}${max != null && max !== '' ? 'at most ' + max : ''}.`, hits.slice(0, 12), null, r.id);
      }
    }
  }
  for (const mo of project.motifs || []) {
    const terms = [mo.name, ...(mo.terms || [])].filter(Boolean);
    if (!mo.target) continue;
    let count = 0; const hits = [];
    const re = anyTerm(terms);
    for (const p of script) { const mm = ptext(p).match(re); if (mm) { count += mm.length; hits.push({ k: 'para', id: p.id, term: mm[0] }); } }
    if (count !== +mo.target) add('info', 'motifs', `Motif “${mo.name}”: ${count} of ${mo.target} planned uses`, count < mo.target ? 'Fewer appearances in the script than planned.' : 'More appearances in the script than planned; it may lose its weight.', hits.slice(0, 12), null, mo.id);
  }

  // ---------- 6. timeline
  const cards = project.cards || [];
  const cardBy = new Map(cards.filter((c) => c.pid).map((c) => [c.pid, c]));
  let prevDate = null, prevCard = null;
  for (const p of script) {
    if (p.t !== 'scene') continue;
    const c = cardBy.get(p.id);
    const h = parseHeading(ptext(p));
    if (!c) continue;
    const d = parseISODate(c.date);
    if (d && !c.flashback) {
      if (prevDate && d < prevDate && !prevCard?.flashback) add('warn', 'timeline', 'Scene dated earlier than the one before', `${c.date} comes after ${prevCard.date} in the script. Mark it as a flashback if that’s intended.`, [{ k: 'para', id: p.id }, { k: 'card', id: c.id }]);
      prevDate = d; prevCard = c;
    }
    const headingText = ptext(p).toUpperCase() + ' ' + (c.title || '').toUpperCase();
    if (d) {
      const wd = WEEKDAYS[d.getDay()];
      for (const w of WEEKDAYS) if (w !== wd && new RegExp(`\\b${w.toUpperCase()}\\b`).test(headingText)) add('conflict', 'timeline', `${w} doesn’t match ${c.date}`, `${c.date} is a ${wd}.`, [{ k: 'para', id: p.id }, { k: 'card', id: c.id }]);
    }
    if (c.time && h.time) {
      const hh = parseInt(c.time, 10);
      const range = TOD_RANGES[h.time.split(/[ -]/)[0]];
      if (Number.isFinite(hh) && range) {
        const x = hh < range[0] && range[1] > 24 ? hh + 24 : hh;
        if (x < range[0] || x >= range[1]) add('warn', 'timeline', `${h.time} at ${c.time}?`, `The heading says ${h.time} but the card’s time is ${c.time}.`, [{ k: 'para', id: p.id }, { k: 'card', id: c.id }]);
      }
    }
  }

  // ---------- 7. outline vs script
  const sceneSpeakers = new Map();
  let curScene = null;
  for (const p of script) {
    if (p.t === 'scene') { curScene = p.id; sceneSpeakers.set(curScene, { cues: new Set(), text: '' }); continue; }
    if (!curScene) continue;
    const ss = sceneSpeakers.get(curScene);
    if (p.t === 'character') ss.cues.add(baseCue(ptext(p)));
    ss.text += '\n' + ptext(p);
  }
  for (const c of cards) {
    if (!c.pid || !(c.chars || []).length) continue;
    const ss = sceneSpeakers.get(c.pid);
    if (!ss) continue;
    for (const cid of c.chars) {
      const ch = chars.find((x) => x.id === cid);
      if (!ch) continue;
      const names = [ch.cue, ch.name, ...(ch.aliases || [])].filter(Boolean);
      const present = names.some((n) => ss.cues.has(n.toUpperCase()) || termRegex(n, true, 'iu').test(ss.text));
      if (!present) add('info', 'outline', `${ch.name || ch.cue} is on the card but not in the scene`, 'The scene card lists this character, but they don’t appear in the written scene.', [{ k: 'card', id: c.id }, { k: 'para', id: c.pid }]);
    }
  }

  // ---------- 8. superseded clips
  const byTarget = new Map();
  for (const cl of project.clips || []) {
    if (!cl.to) continue;
    const key = cl.to.kind + ':' + cl.to.id + ':' + (cl.to.field || '');
    if (!byTarget.has(key)) byTarget.set(key, []);
    byTarget.get(key).push(cl);
  }
  for (const list of byTarget.values()) {
    if (list.length < 2) continue;
    const live = list.filter((c) => !c.superseded && !c.resolved);
    if (live.length < 2) continue;
    live.sort((a, b) => (b.noteDate || b.at) - (a.noteDate || a.at));
    add('info', 'notes', 'Newer note on the same topic', `${live.length} notes were filed to the same place. The newest (${new Date(live[0].noteDate || live[0].at).toLocaleDateString()}) may supersede the others: review and mark the old ones superseded.`, live.map((c) => ({ k: 'clip', id: c.id })), null, live.map((c) => c.id).join(','));
  }

  // ---------- 9. craft house rules (script)
  const speechLinesMax = +rules.speechLines || 0;
  let parenInScene = 0, sceneStart = null;
  const flushScene = () => { if (sceneStart && rules.parenPerScene && parenInScene > rules.parenPerScene) add('info', 'craft', `${parenInScene} parentheticals in one scene`, `More than your limit of ${rules.parenPerScene}. Let behaviour and subtext carry it where you can.`, [{ k: 'para', id: sceneStart }], null, 'paren' + sceneStart); };
  let speechStart = null, speechLen = 0, speechName = '';
  // an insert (an email, a letter, a text on a screen) is quoted writing: its tense and length are the sender's
  const INSERT = /^(?:INSERT|ON (?:THE )?(?:SCREEN|PHONE|LAPTOP|COMPUTER|MONITOR|LETTER|EMAIL|NOTE|PAGE)|E-?MAIL|TEXT MESSAGE|THE (?:EMAIL|LETTER|NOTE|TEXT) READS|SUPER|TITLE CARD|CHYRON)\b/i;
  let inInsert = false;
  for (let i = 0; i < script.length; i++) {
    const p = script[i];
    const text = ptext(p);
    if (p.t === 'scene' || p.t === 'transition' || /^BACK TO (?:SCENE|PRESENT|NORMAL)/i.test(text.trim())) inInsert = false;
    if ((p.t === 'shot' || p.t === 'action') && INSERT.test(text.trim())) inInsert = true;
    if (p.t === 'scene') {
      flushScene(); parenInScene = 0; sceneStart = p.id;
      if (text.trim() && !/ - /.test(text)) add('info', 'format', 'Scene heading without time of day', 'Add “- DAY”, “- NIGHT” or similar.', [{ k: 'para', id: p.id }]);
    }
    if (p.t === 'paren') parenInScene++;
    if (p.t === 'character') { speechStart = p.id; speechLen = 0; speechName = baseCue(text); }
    if ((p.t === 'dialogue' || p.t === 'lyrics') && speechStart) { speechLen += Math.ceil(Math.max(1, text.length) / 35); if (speechLinesMax && speechLen > speechLinesMax) { add('info', 'craft', `Long speech by ${speechName}`, `About ${speechLen} lines. Long speeches are hard to sustain; consider a break or a beat.`, [{ k: 'para', id: speechStart }], null, 'speech' + speechStart); speechStart = null; } }
    if (p.t !== 'action') continue;
    // written in the first person ("I met…", "Dear Nik"): somebody's message, not the action
    const quoted = inInsert || /(?:^|[.!?:]\s+)(?:I|I[’']m|I[’']ve|I[’']d|I[’']ll|Dear|Hi|Hey|Hello)\b/.test(text);
    const lines = Math.ceil(Math.max(1, text.length) / 60) + (text.match(/\n/g) || []).length;
    if (rules.actionLines && lines > rules.actionLines && !quoted) add('info', 'craft', `Action block of about ${lines} lines`, `Longer than your ${rules.actionLines}-line limit. Splitting it helps the read.`, [{ k: 'para', id: p.id }]);
    if (rules.weSee && /\bwe (see|hear|watch|follow)\b/i.test(text)) add('info', 'craft', '“We see / we hear”', 'Often redundant: describe what is seen or heard directly.', [{ k: 'para', id: p.id, term: (text.match(/\bwe (see|hear|watch|follow)\b/i) || [])[0] }]);
    if (rules.camera && CAMERA.test(text) && !/\bwe (see|hear)/i.test(text)) add('info', 'craft', 'Camera direction in action', 'Directing the camera on the page is usually best left to the director.', [{ k: 'para', id: p.id, term: (text.match(CAMERA) || [])[0] }]);
    const past = rules.pastTense && !quoted ? pastTenseHit(text) : null;
    if (past) add('info', 'craft', 'Past tense in action?', 'Action lines read best in the present tense.', [{ k: 'para', id: p.id, term: past }]);
  }
  flushScene();
  if (rules.cutTo) for (const p of script) if (p.t === 'transition' && /^CUT TO:?$/i.test(ptext(p).trim())) add('info', 'craft', 'CUT TO:', 'A plain cut is implied by the next scene heading. Keep transitions for when they mean something.', [{ k: 'para', id: p.id }]);

  // ignored flags
  const ignored = new Set(project.ignored || []);
  const order = { conflict: 0, warn: 1, info: 2 };
  return flags.filter((f) => !ignored.has(f.id)).sort((a, b) => order[a.sev] - order[b.sev]);
}

function findPrevSpeaker(script, i) {
  let adjacent = true;
  for (let j = i - 1; j >= 0; j--) {
    const t = script[j].t;
    if (t === 'dialogue' || t === 'paren' || t === 'lyrics') continue;
    if (t === 'character') return { base: baseCue(ptext(script[j])), adjacent };
    return null;
  }
  return null;
}

function labelOf(s) { if (s.k === 'section') return 'draft'; return { script: 'script', notes: 'notebook', story: 'story bible', outline: 'outline' }[s.where] || s.where; }

/** Category label, with Locations for screen projects. */
export const catLabel = (project, cat) => (cat === 'places' && project && !['story', 'novel', 'prose', 'poetry'].includes(project.kind) ? 'Locations' : CAT_LABELS[cat] || cat);
export const CAT_LABELS = { gaps: 'Next steps', sync: 'Notes in sync', names: 'Names', places: 'Places', characters: 'Characters', rules: 'Decisions', motifs: 'Motifs', timeline: 'Timeline', outline: 'Outline', notes: 'Notebook', craft: 'House rules', format: 'Formatting' };
