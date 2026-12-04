// Offline proofreading. Action and prose get grammar and style checks; dialogue gets typo
// checks only, so a character's voice is never "corrected".

const CONFUSIONS = [
  [/\b(could|should|would|must|might) of\b/gi, (m) => m.replace(/ of$/i, ' have'), '“of” after a modal verb should be “have”.'],
  [/\balot\b/gi, () => 'a lot', '“alot” is two words.'],
  [/\bir+egardless\b/gi, () => 'regardless', '“Irregardless” is non-standard.'],
  [/\b(more|less|rather|better|worse|other|bigger|smaller|older|younger|faster|slower) then\b/gi, (m) => m.replace(/then$/i, 'than'), 'Comparisons use “than”.'],
  [/\bit'?s own\b/gi, () => 'its own', 'Possessive “its” has no apostrophe.'],
  [/\b(your|you) welcome\b/gi, () => "you're welcome", '“You’re welcome” (you are).'],
  [/\bthere (own|car|house|home|way|friend|friends|parents|mother|father|son|daughter|eyes|hands|faces)\b/gi, (m) => m.replace(/^there/i, 'their'), 'Possessive is “their”.'],
  [/\bto (much|many|late|early|soon|far|big|small|little|young|old|hot|cold|loud)\b/gi, (m) => m.replace(/^to/i, 'too'), '“Too” means excessively.'],
  [/\bwhose (going|coming|there|here|that|this|not|been)\b/gi, (m) => m.replace(/^whose/i, "who's"), '“Who’s” = who is.'],
  [/\bloose (weight|track|control|sleep|faith|hope|interest)\b/gi, (m) => m.replace(/^loose/i, 'lose'), '“Lose” is the verb; “loose” means not tight.'],
  [/\bsneak peak\b/gi, () => 'sneak peek', '“Peek” is a quick look.'],
  [/\bfor all intensive purposes\b/gi, () => 'for all intents and purposes', 'The phrase is “intents and purposes”.'],
  [/\bfree reign\b/gi, () => 'free rein', 'The phrase is “free rein”.'],
  [/\b(?:a|an) (?:lot|lots) of\b/gi, null, null],
];
const AN_EXCEPT = /^(uni|use|usu|uti|ure|eu|one|once|ewe|u[bcdfgklmnprstvz][aeiou])/i;
const A_EXCEPT = /^(hour|honest|honou?r|heir|herb)/i;
const FILTER = /\b(begins to|starts to|seems to|suddenly|very|really|just|slowly)\b/gi;
const PASSIVE = /\b(is|are|was|were|been|being|be)\s+(\w+ed)\b/gi;
const ADVERB = /\b(\w{3,}ly)\b/g;
const NOT_ADVERB = new Set(['only', 'family', 'early', 'daily', 'likely', 'reply', 'apply', 'supply', 'holy', 'belly', 'jelly', 'ugly', 'silly', 'friendly', 'lonely', 'lovely', 'elderly', 'rely', 'italy', 'ally', 'bully', 'fly', 'july', 'lily', 'sally', 'molly', 'emily', 'kelly', 'holly', 'jolly', 'hilly', 'chilly', 'curly', 'wobbly', 'nearly', 'rally', 'tally', 'anomaly', 'assembly', 'monopoly', 'homily', 'butterfly', 'dragonfly']);

/**
 * @param {string} text
 * @param {{kind?: 'action'|'dialogue'|'prose', style?: boolean, isWord?: (w:string)=>boolean, dict?: Set<string>, suggest?: (w)=>string[]}} o
 * @returns {Array<{s:number,e:number,rule:string,msg:string,sugg:string[],sev:'fix'|'style'|'spell'}>}
 */
export function proofread(text, o = {}) {
  const kind = o.kind || 'prose';
  const out = [];
  const add = (s, e, rule, msg, sugg = [], sev = 'fix') => { if (!out.some((x) => x.s === s && x.e === e)) out.push({ s, e, rule, msg, sugg, sev }); };
  let m;

  // doubled words
  const dbl = /\b([\p{L}']+)\s+\1\b/giu;
  while ((m = dbl.exec(text))) {
    if (/^(ha|no|so|bye|very|that|had|knock|go|yeah|yes|now|wait|run|please|hello|hey|oh|well)$/i.test(m[1]) && kind === 'dialogue') continue;
    add(m.index, m.index + m[0].length, 'double', `Repeated word “${m[1]}”.`, [m[1]]);
  }
  // spacing
  const sp = /( {2,})(?=\S)/g;
  while ((m = sp.exec(text))) if (m.index > 0 && text[m.index - 1] !== '\n') add(m.index, m.index + m[1].length, 'space', 'Extra spaces.', [' ']);
  const before = / ([,.;:!?])(?=\s|$)/g;
  while ((m = before.exec(text))) if (!(m[1] === '.' && /\.\.$/.test(text.slice(m.index, m.index + 3)))) add(m.index, m.index + 2, 'space', 'Space before punctuation.', [m[1]]);
  const after = /([a-z])([.!?,;])([A-Z][a-z])/g;
  while ((m = after.exec(text))) if (!/(e\.g|i\.e|etc|Mr|Mrs|Ms|Dr|St|vs)$/.test(text.slice(Math.max(0, m.index - 3), m.index + 1))) add(m.index + 1, m.index + 2, 'space', 'Missing space after punctuation.', [m[2] + ' ']);
  // unbalanced parens / quotes
  const opens = (text.match(/\(/g) || []).length, closes = (text.match(/\)/g) || []).length;
  if (opens !== closes) add(0, Math.min(text.length, 1), 'balance', 'Unbalanced parentheses.', []);
  const dq = (text.match(/"/g) || []).length;
  const lq = (text.match(/“/g) || []).length, rq = (text.match(/”/g) || []).length;
  if (dq % 2 === 1 || lq !== rq) add(0, Math.min(text.length, 1), 'balance', 'Unbalanced quotation marks.', []);

  if (kind !== 'dialogue' || o.dialogueGrammar) {
    for (const [re, fix, msg] of CONFUSIONS) {
      if (!fix) continue;
      re.lastIndex = 0;
      while ((m = re.exec(text))) add(m.index, m.index + m[0].length, 'grammar', msg, [keepCase(m[0], fix(m[0]))]);
    }
    const art = /\b(a|an)\s+([\p{L}]+)/giu;
    while ((m = art.exec(text))) {
      const w = m[2];
      if (/^[A-Z]{2,}$/.test(w)) continue;
      const vowel = /^[aeiou]/i.test(w);
      const wantAn = (vowel && !AN_EXCEPT.test(w)) || A_EXCEPT.test(w);
      const isAn = m[1].toLowerCase() === 'an';
      if (wantAn !== isAn) add(m.index, m.index + m[1].length, 'grammar', `Use “${wantAn ? 'an' : 'a'}” before “${w}”.`, [keepCase(m[1], wantAn ? 'an' : 'a')]);
    }
    const iLow = /(^|[^\p{L}'’])i(?=[\s,.!?;:'’]|$)/gu;
    while ((m = iLow.exec(text))) { const s = m.index + m[1].length; add(s, s + 1, 'grammar', 'Capitalise “I”.', ['I']); }
    if (kind === 'action' || kind === 'prose') {
      const sent = /(^|[.!?]\s+)([a-z])/g;
      while ((m = sent.exec(text))) { const s = m.index + m[1].length; if (kind === 'action' || s === 0 || m[1]) add(s, s + 1, 'grammar', 'Sentence should start with a capital.', [m[2].toUpperCase()]); }
    }
  }
  if (o.style && kind !== 'dialogue') {
    FILTER.lastIndex = 0;
    while ((m = FILTER.exec(text))) add(m.index, m.index + m[0].length, 'style', `“${m[0]}” often weakens a line.`, [], 'style');
    PASSIVE.lastIndex = 0;
    while ((m = PASSIVE.exec(text))) add(m.index, m.index + m[0].length, 'style', 'Possible passive voice.', [], 'style');
    if (o.adverbs) { ADVERB.lastIndex = 0; while ((m = ADVERB.exec(text))) if (!NOT_ADVERB.has(m[1].toLowerCase())) add(m.index, m.index + m[0].length, 'style', 'Adverb: is there a stronger verb?', [], 'style'); }
  }
  // spelling
  if (o.isWord) {
    const word = /[\p{L}][\p{L}'’]*[\p{L}]|[\p{L}]/gu;
    while ((m = word.exec(text))) {
      const w = m[0];
      if (w.length < 3) continue;
      if (/[0-9]/.test(w)) continue;
      if (w === w.toUpperCase()) continue; // sound cues, names, acronyms
      const lower = w.toLowerCase().replace(/[’]/g, "'");
      if (o.dict && (o.dict.has(lower) || o.dict.has(w.toLowerCase()))) continue;
      const startOfSentence = m.index === 0 || /[.!?]\s*$/.test(text.slice(Math.max(0, m.index - 3), m.index)) || text[m.index - 1] === '\n';
      if (/^\p{Lu}/u.test(w) && !startOfSentence) continue; // proper noun
      if (/^\p{Lu}\p{Ll}+\p{Lu}/u.test(w)) continue;
      if (o.isWord(lower)) continue;
      add(m.index, m.index + w.length, 'spell', `“${w}” may be misspelt.`, o.suggest ? o.suggest(lower).slice(0, 5).map((s) => keepCase(w, s)) : [], 'spell');
    }
  }
  return out.sort((a, b) => a.s - b.s);
}

export function keepCase(src, rep) {
  if (src === src.toUpperCase() && src.length > 1) return rep.toUpperCase();
  if (/^\p{Lu}/u.test(src)) return rep[0].toUpperCase() + rep.slice(1);
  return rep;
}
