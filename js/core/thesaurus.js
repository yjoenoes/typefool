// Offline thesaurus and dictionary built from WordNet 3.1 (Princeton University).
// Loaded on first use from the app's own files; works without a connection.

const POS = { n: 'noun', v: 'verb', a: 'adjective', r: 'adverb' };
let state = null, loading = null;

const FUNCTION_WORDS = ('a an the and or but nor so yet if then else than as of to in on at by for with from into onto upon about above below over under between among through during before after since until till against without within across along around behind beside besides beyond near off out up down via per ' +
  'is am are was were be been being do does did done doing have has had having will would shall should can could may might must ought ' +
  'i you he she it we they me him her us them my your his its our their mine yours hers ours theirs myself yourself himself herself itself ourselves yourselves themselves ' +
  'this that these those there here what which who whom whose when where why how not no yes all any some each every both either neither none one ones another other others such own same ' +
  'very too also just only even still already again ever never always often sometimes once twice ' +
  "don't doesn't didn't can't couldn't won't wouldn't shouldn't isn't aren't wasn't weren't hasn't haven't hadn't mustn't needn't shan't mightn't ain't " +
  "i'm you're he's she's it's we're they're i've you've we've they've i'll you'll he'll she'll we'll they'll i'd you'd he'd she'd we'd they'd let's that's there's what's who's here's where's how's " +
  'okay ok hey oh ah um uh hmm huh yeah yep nope wow gonna wanna gotta kinda sorta dunno ' +
  'mum mom dad mama papa ma pa kiddo').split(/\s+/);

const IRREGULAR = { was: 'be', were: 'be', been: 'be', am: 'be', is: 'be', are: 'be', went: 'go', gone: 'go', saw: 'see', seen: 'see', took: 'take', taken: 'take', came: 'come', made: 'make', said: 'say', got: 'get', gotten: 'get', knew: 'know', known: 'know', thought: 'think', told: 'tell', found: 'find', gave: 'give', given: 'give', left: 'leave', felt: 'feel', kept: 'keep', held: 'hold', stood: 'stand', sat: 'sit', ran: 'run', brought: 'bring', bought: 'buy', caught: 'catch', taught: 'teach', fought: 'fight', sought: 'seek', began: 'begin', begun: 'begin', wrote: 'write', written: 'write', spoke: 'speak', spoken: 'speak', broke: 'break', broken: 'break', chose: 'choose', chosen: 'choose', drove: 'drive', driven: 'drive', ate: 'eat', eaten: 'eat', fell: 'fall', fallen: 'fall', flew: 'fly', flown: 'fly', grew: 'grow', grown: 'grow', threw: 'throw', thrown: 'throw', drew: 'draw', drawn: 'draw', wore: 'wear', worn: 'wear', woke: 'wake', woken: 'wake', sang: 'sing', sung: 'sing', swam: 'swim', drank: 'drink', drunk: 'drink', rang: 'ring', rung: 'ring', shook: 'shake', shaken: 'shake', hid: 'hide', hidden: 'hide', lay: 'lie', lain: 'lie', led: 'lead', met: 'meet', paid: 'pay', sent: 'send', spent: 'spend', built: 'build', lost: 'lose', meant: 'mean', heard: 'hear', slept: 'sleep', swept: 'sweep', wept: 'weep', crept: 'creep', dealt: 'deal', dug: 'dig', hung: 'hang', struck: 'strike', stuck: 'stick', swung: 'swing', won: 'win', understood: 'understand', forgot: 'forget', forgotten: 'forget', forgave: 'forgive', rose: 'rise', risen: 'rise', rode: 'ride', ridden: 'ride', shot: 'shoot', slid: 'slide', spun: 'spin', stole: 'steal', stolen: 'steal', tore: 'tear', torn: 'tear', bit: 'bite', bitten: 'bite', blew: 'blow', blown: 'blow', children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth', mice: 'mouse', geese: 'goose', people: 'person', better: 'good', best: 'good', worse: 'bad', worst: 'bad', further: 'far', farther: 'far' };

export function isLoaded() { return !!state; }

export async function loadThesaurus(url = 'assets/thesaurus.dat') {
  if (state) return state;
  if (loading) return loading;
  loading = (async () => {
    const res = await fetch(url);
    if (!res.ok) throw new Error('Thesaurus data could not be loaded.');
    const buf = new Uint8Array(await res.arrayBuffer());
    let text;
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      // gzip, unpacked here (a server may already have unpacked it, hence the check)
      if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot unpack the thesaurus.');
      text = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } else text = new TextDecoder().decode(buf);
    const lines = text.split('\n');
    const [, nSyn, nLem] = lines[0].split('|').map(Number);
    const syn = lines.slice(1, 1 + nSyn);
    const idx = new Map();
    const words = new Set(FUNCTION_WORDS);
    for (let i = 1 + nSyn; i < lines.length; i++) {
      const l = lines[i];
      const tab = l.indexOf('\t');
      if (tab < 0) continue;
      const lemma = l.slice(0, tab);
      idx.set(lemma, l.slice(tab + 1));
      if (!lemma.includes(' ')) words.add(lemma.toLowerCase());
    }
    state = { syn, idx, words, nLem };
    return state;
  })();
  try { return await loading; } finally { loading = null; }
}

function parseSyn(i) {
  const [pos, gloss, w, ants, sims] = state.syn[i].split('|');
  return { pos, gloss, words: w ? w.split(';') : [], ants: ants ? ants.split(';') : [], sims: sims ? sims.split(',').map(Number) : [] };
}

/** Candidate base forms of a word (WordNet "morphy" rules plus British spellings). */
export function lemmas(word) {
  const w = word.toLowerCase().replace(/[’]/g, "'");
  const out = [w];
  if (IRREGULAR[w]) out.push(IRREGULAR[w]);
  const rules = [['ies', 'y'], ['ves', 'f'], ['ves', 'fe'], ['ses', 's'], ['xes', 'x'], ['zes', 'z'], ['ches', 'ch'], ['shes', 'sh'], ['men', 'man'], ['s', ''], ['ied', 'y'], ['ed', ''], ['ed', 'e'], ['ing', ''], ['ing', 'e'], ['ier', 'y'], ['iest', 'y'], ['er', ''], ['est', ''], ['er', 'e'], ['est', 'e'], ["'s", ''], ['ly', ''], ['ily', 'y'], ['ness', ''], ['iness', 'y']];
  for (const [suf, rep] of rules) if (w.endsWith(suf) && w.length > suf.length + 1) out.push(w.slice(0, -suf.length) + rep);
  // doubled consonant: running -> run, stopped -> stop
  const dbl = /([b-df-hj-np-tv-z])\1(ing|ed|er|est)$/.exec(w);
  if (dbl) out.push(w.slice(0, -(dbl[2].length + 1)));
  // British -> American
  const br = [[/our$/, 'or'], [/ours$/, 'ors'], [/ise$/, 'ize'], [/ised$/, 'ized'], [/ising$/, 'izing'], [/isation$/, 'ization'], [/yse$/, 'yze'], [/tre$/, 'ter'], [/tres$/, 'ters'], [/ogue$/, 'og'], [/ence$/, 'ense'], [/elled$/, 'eled'], [/elling$/, 'eling'], [/ae/, 'e'], [/oe/, 'e']];
  for (const v of [...out]) for (const [re, rep] of br) if (re.test(v)) out.push(v.replace(re, rep));
  return [...new Set(out)];
}

export function isWord(word) {
  if (!state) return true;
  const w = word.toLowerCase().replace(/[’]/g, "'");
  if (state.words.has(w)) return true;
  if (w.includes('-')) return w.split('-').every((p) => !p || isWord(p));
  for (const l of lemmas(w)) if (state.words.has(l)) return true;
  if (/'s$/.test(w)) return isWord(w.slice(0, -2));
  return false;
}

function freq(w) { const e = state.idx.get(w); return e ? e.split(',').length : 0; }

export function suggest(word, max = 6) {
  if (!state) return [];
  const w = word.toLowerCase();
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const cands = new Set();
  for (let i = 0; i <= w.length; i++) {
    const a = w.slice(0, i), b = w.slice(i);
    if (b) cands.add(a + b.slice(1));
    if (b.length > 1) cands.add(a + b[1] + b[0] + b.slice(2));
    for (const c of letters) { if (b) cands.add(a + c + b.slice(1)); cands.add(a + c + b); }
  }
  const found = [...cands].filter((c) => c !== w && state.words.has(c));
  found.sort((x, y) => freq(y) - freq(x));
  return found.slice(0, max);
}

/** Look a word up. Returns { query, lemma, senses:[{pos, posLabel, gloss, words, ants, similar}] } */
export function lookup(word) {
  if (!state) return null;
  const q = word.trim().toLowerCase();
  if (!q) return null;
  let lemma = null, entry = null;
  for (const l of lemmas(q)) { const e = state.idx.get(l); if (e) { lemma = l; entry = e; break; } }
  if (!entry) return { query: word, lemma: null, senses: [], suggestions: suggest(q) };
  const senses = entry.split(',').map(Number).map((i) => {
    const s = parseSyn(i);
    const similar = [];
    for (const j of s.sims.slice(0, 6)) { const t = parseSyn(j); similar.push(...t.words); }
    return { pos: s.pos, posLabel: POS[s.pos], gloss: s.gloss, words: s.words.filter((x) => x.toLowerCase() !== lemma), ants: s.ants, similar: [...new Set(similar)].filter((x) => x.toLowerCase() !== lemma).slice(0, 10) };
  });
  return { query: word, lemma, senses };
}

/** Re-inflect a synonym to match the looked-up word's form (simple cases). */
export function inflectLike(original, lemma, replacement) {
  const o = original.toLowerCase();
  if (!lemma || o === lemma || replacement.includes(' ')) return matchCase(original, replacement);
  let r = replacement;
  if (o === lemma + 's' || o === lemma + 'es') r = /(s|x|z|ch|sh)$/.test(r) ? r + 'es' : /[^aeiou]y$/.test(r) ? r.slice(0, -1) + 'ies' : r + 's';
  else if (o.endsWith('ing')) r = /e$/.test(r) && !/ee$/.test(r) ? r.slice(0, -1) + 'ing' : r + 'ing';
  else if (o.endsWith('ed')) r = /e$/.test(r) ? r + 'd' : /[^aeiou]y$/.test(r) ? r.slice(0, -1) + 'ied' : r + 'ed';
  else if (o.endsWith('ly') && !lemma.endsWith('ly')) r = /y$/.test(r) ? r.slice(0, -1) + 'ily' : r + 'ly';
  return matchCase(original, r);
}
function matchCase(src, rep) {
  if (src === src.toUpperCase() && src.length > 1) return rep.toUpperCase();
  if (/^\p{Lu}/u.test(src)) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}
