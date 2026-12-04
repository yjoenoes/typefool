// Screenplay element definitions, Final Draft mapping, default geometry and typing flow.

export const TYPES = {
  scene:      { fd: 'Scene Heading', label: 'Scene Heading', short: 'Scene',      key: '1', caps: true },
  action:     { fd: 'Action',        label: 'Action',        short: 'Action',     key: '2' },
  character:  { fd: 'Character',     label: 'Character',     short: 'Character',  key: '3', caps: true },
  paren:      { fd: 'Parenthetical', label: 'Parenthetical', short: 'Paren',      key: '4' },
  dialogue:   { fd: 'Dialogue',      label: 'Dialogue',      short: 'Dialogue',   key: '5' },
  transition: { fd: 'Transition',    label: 'Transition',    short: 'Transition', key: '6', caps: true },
  shot:       { fd: 'Shot',          label: 'Shot',          short: 'Shot',       key: '7', caps: true },
  general:    { fd: 'General',       label: 'General',       short: 'General',    key: '8' },
  lyrics:     { fd: 'Lyrics',        label: 'Lyrics',        short: 'Lyrics',     key: '9' },
  newact:     { fd: 'New Act',       label: 'New Act',       short: 'New Act',    caps: true },
  endact:     { fd: 'End of Act',    label: 'End of Act',    short: 'End Act',    caps: true },
  cast:       { fd: 'Cast List',     label: 'Cast List',     short: 'Cast',       caps: true },
  outline:    { fd: 'Outline Body',  label: 'Outline note',  short: 'Outline',    hidden: true },
};

/** Elements offered in pickers, in Final Draft order. */
export const PICKER = ['scene', 'action', 'character', 'paren', 'dialogue', 'transition', 'shot', 'general', 'lyrics', 'newact', 'endact'];

export const FD2T = Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [v.fd, k]));
FD2T['Outline 1'] = 'outline'; FD2T['Outline 2'] = 'outline'; FD2T['Outline 3'] = 'outline'; FD2T['Outline 4'] = 'outline';

/** Geometry in inches from the left page edge; sb = blank lines before. Defaults match Final Draft 12/13. */
export const DEFAULT_SPECS = {
  scene:      { l: 1.5, r: 7.5,  f: 0,    sb: 2, al: 'left',  caps: true },
  action:     { l: 1.5, r: 7.5,  f: 0,    sb: 1, al: 'left' },
  character:  { l: 3.5, r: 7.25, f: 0,    sb: 1, al: 'left',  caps: true },
  paren:      { l: 3.0, r: 5.5,  f: -0.1, sb: 0, al: 'left' },
  dialogue:   { l: 2.5, r: 6.0,  f: 0,    sb: 0, al: 'left' },
  transition: { l: 5.5, r: 7.1,  f: 0,    sb: 1, al: 'right', caps: true },
  shot:       { l: 1.5, r: 7.5,  f: 0,    sb: 2, al: 'left',  caps: true },
  general:    { l: 1.5, r: 7.5,  f: 0,    sb: 0, al: 'left' },
  lyrics:     { l: 2.5, r: 6.0,  f: 0,    sb: 0, al: 'left',  i: true },
  newact:     { l: 1.5, r: 7.5,  f: 0,    sb: 1, al: 'center', caps: true, b: true, u: true, np: true },
  endact:     { l: 1.5, r: 7.5,  f: 0,    sb: 2, al: 'center', caps: true, b: true, u: true },
  cast:       { l: 1.5, r: 7.5,  f: 0,    sb: 0, al: 'left',  caps: true },
  outline:    { l: 1.25, r: 7.5, f: 0,    sb: 0, al: 'left',  hidden: true },
};

export const DEFAULT_PAGE = {
  w: 8.5, h: 11, top: 1, bottom: 1, header: 0.5, footer: 0.5,
  moreText: '(MORE)', contdText: "(CONT'D)", autoContd: true, more: true, smartQuotes: true,
  sentences: true, sceneNumbers: false, numLeft: 0.75, numRight: 7.38, pageNumRight: 7.25, headerFirst: false,
};

export const A4_PAGE = { w: 8.27, h: 11.69 };

/** What Enter creates after each element (Final Draft behaviour). */
export const ENTER_NEXT = {
  scene: 'action', action: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'action',
  transition: 'scene', shot: 'action', general: 'general', lyrics: 'lyrics', newact: 'scene',
  endact: 'newact', cast: 'action', outline: 'outline',
};

/** Tab on an empty paragraph cycles through these. */
export const TAB_EMPTY = { action: 'character', character: 'transition', transition: 'scene', scene: 'action', dialogue: 'paren', paren: 'dialogue', general: 'action', shot: 'action', lyrics: 'dialogue', newact: 'action', endact: 'action', cast: 'action', outline: 'action' };
export const SHIFT_TAB_EMPTY = { action: 'scene', scene: 'transition', transition: 'character', character: 'action', dialogue: 'character', paren: 'dialogue', general: 'action', shot: 'action', lyrics: 'dialogue', newact: 'action', endact: 'action', cast: 'action', outline: 'action' };

export const SCENE_INTROS = ['INT.', 'EXT.', 'INT./EXT.', 'EXT./INT.', 'I/E.', 'EST.'];
export const TIMES = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'LATER', 'CONTINUOUS', 'MOMENTS LATER', 'SAME TIME', 'DAWN', 'DUSK', 'SUNRISE', 'SUNSET', 'MAGIC HOUR', 'MIDNIGHT'];
export const EXTENSIONS = ['V.O.', 'O.S.', 'O.C.', "CONT'D", 'PRE-LAP', 'ON PHONE', 'INTO PHONE', 'FILTERED', 'SUBTITLED', 'SINGING', 'ON TV', 'ON RADIO', 'EMAIL', 'TEXT'];
export const TRANSITIONS = ['CUT TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'TIME CUT:', 'DISSOLVE TO:', 'FADE TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO BLACK.', 'CUT TO BLACK.', 'INTERCUT WITH:', 'BACK TO:', 'PRELAP:'];
export const SHOTS = ['CLOSE ON', 'CLOSE-UP', 'EXTREME CLOSE-UP', 'WIDE SHOT', 'ANGLE ON', 'POV', 'INSERT', 'BACK TO SCENE', 'MONTAGE', 'SERIES OF SHOTS', 'END MONTAGE', 'INTERCUT', 'FLASHBACK', 'END FLASHBACK', 'SPLIT SCREEN', 'OVERHEAD SHOT', 'TRACKING SHOT', 'AERIAL SHOT'];

const SCENE_RE = /^(INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E|E\/I)[\.\s]/i;
export function looksLikeScene(text) { return SCENE_RE.test(text.trim()); }
export function looksLikeTransition(text) {
  const t = text.trim();
  return (/^[A-Z0-9 .'’\-]+TO:$/.test(t) || /^(FADE (OUT|IN|TO BLACK)|CUT TO BLACK|TIME CUT|SMASH CUT|INTERCUT WITH)[.:]?$/.test(t)) && t.length <= 30;
}

/** Character cue without extensions: "MA (O.S.) (CONT'D)" -> "MA" */
export function baseCue(text) {
  return String(text || '').replace(/\^$/, '').replace(/\s*\([^)]*\)/g, '').replace(/[\s.:]+$/, '').trim().toUpperCase();
}

export function cueExtensions(text) {
  const out = [];
  String(text || '').replace(/\(([^)]*)\)/g, (_, x) => { out.push(x.trim()); return ''; });
  return out;
}

/** Parse a scene heading into parts. */
export function parseHeading(text) {
  const t = String(text || '').trim();
  const m = t.match(/^((?:INT|EXT|EST|INT\.?\/EXT|EXT\.?\/INT|I\/E|E\/I)\.?)\s*(.*)$/i);
  let intro = '', rest = t;
  if (m) { intro = m[1].toUpperCase(); rest = m[2]; }
  let time = '';
  const dash = rest.lastIndexOf(' - ');
  if (dash >= 0) { time = rest.slice(dash + 3).trim(); rest = rest.slice(0, dash); }
  const loc = rest.trim();
  const ie = /EXT/i.test(intro) && /INT/i.test(intro) ? 'INT/EXT' : (/EXT/i.test(intro) ? 'EXT' : (/INT/i.test(intro) ? 'INT' : (/EST/i.test(intro) ? 'EST' : '')));
  return { intro, ie, loc, place: loc.split(' - ')[0].trim(), time: time.toUpperCase() };
}

export function isSpeechType(t) { return t === 'character' || t === 'paren' || t === 'dialogue' || t === 'lyrics'; }
