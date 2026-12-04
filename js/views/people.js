// Characters and places: profiles linked to the script, voice view, line bank, renaming everywhere.
import { h, esc, uid, fmtDate, debounce, fuzzy, pickFiles, resizeImage, titleCase, plain, escapeRegExp } from '../core/util.js';
import { termRegex, normalize } from '../core/text.js';
import { paraText, cueIndex, characterForCue, cueResolver, headingPlaces, placeForHeading, ROLES, COLORS, scenesOf, cardForScene, entities as projectEntities, formatOf, placesLabel } from '../core/model.js';
import { baseCue, parseHeading } from '../script/elements.js';
import { icon } from '../ui/icons.js';
import { richText } from '../ui/richtext.js';
import { menu, confirm, toast, emptyState, autoGrow, avatar, modal, foot } from '../ui/ui.js';
import { clipsPanel } from './filing.js';
import { pageOfPara } from './inspector.js';
import { questionsButton, autoAsk, inFocus, focusChip } from './partner.js';

const TITLES = /^(mr|mrs|ms|miss|dr|prof|uncle|aunt|auntie|pak|bu|ibu|bapak|mbak|mas|sister|brother|father|mother|grandma|grandpa|old|young|little|big)\.?$/i;
export function defaultCue(name) {
  const words = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '';
  if (words.length === 1 || TITLES.test(words[0])) return words.slice(0, TITLES.test(words[0]) ? 2 : 1).join(' ').toUpperCase();
  return words[0].toUpperCase();
}

export function newCharacter(app, fields = {}) {
  const p = app.project;
  const used = new Set(p.characters.map((c) => c.color));
  const color = Object.keys(COLORS).find((c) => !used.has(c) && c !== 'grey') || 'grey';
  const c = { id: uid('ch'), name: '', cue: '', role: '', color, age: '', occupation: '', aliases: [], retired: [], want: '', need: '', wound: '', arc: '', backstory: '', voice: '', look: '', notes: '', lines: [], rels: [], photo: '', created: Date.now(), ...fields };
  if (!c.cue && c.name) c.cue = defaultCue(c.name);
  p.characters.push(c);
  app.touch('any');
  return c;
}
export function newPlace(app, fields = {}) {
  const p = app.project;
  const pl = { id: uid('pl'), name: '', heading: '', aliases: [], ie: '', desc: '', senses: '', history: '', notes: '', photo: '', created: Date.now(), ...fields };
  if (!pl.heading && pl.name) pl.heading = pl.name.toUpperCase();
  p.places.push(pl);
  app.touch('any');
  return pl;
}

const STOP = new Set('a an the and or but if then so of to in on at by for with from as is are was were be been being am i you he she it we they me him her us them my your his its our their this that these those there here what who whom which when where why how not no yes do does did don’t dont can can’t cant will won’t wont just so very too all any some one two up down out over into about than then now oh ok okay yeah yes no well like get got go going know think want really thing things im i’m it’s its you’re youre that’s thats let’s lets would could should have has had been ll re ve d s t'.split(/\s+/));
const listOf = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

/* ---------- speeches of one character ---------- */
function speechesOf(p, c) {
  const out = [];
  let sceneNo = 0, cur = null;
  for (const para of p.script) {
    if (para.t === 'scene') { sceneNo++; cur = null; continue; }
    if (para.t === 'character') {
      const base = baseCue(paraText(para));
      const who = characterForCue(p, base);
      cur = who && who.id === c.id ? { id: para.id, cue: paraText(para), scene: sceneNo, parts: [] } : null;
      if (cur) out.push(cur);
      continue;
    }
    if (cur && ['dialogue', 'paren', 'lyrics'].includes(para.t)) { cur.parts.push({ t: para.t, text: paraText(para), id: para.id }); continue; }
    cur = null;
  }
  return out;
}

function voiceStats(p, c, speeches) {
  const words = (s) => (s.toLowerCase().replace(/[’']/g, '’').match(/[\p{L}’]+/gu) || []);
  const all = new Map(); let allTotal = 0;
  for (const para of p.script) {
    if (para.t === 'dialogue' || para.t === 'lyrics') for (const w of words(paraText(para))) { all.set(w, (all.get(w) || 0) + 1); allTotal++; }
  }
  const mine = new Map(); let total = 0, questions = 0, cut = 0, trail = 0, longest = 0;
  for (const s of speeches) {
    const text = s.parts.filter((x) => x.t !== 'paren').map((x) => x.text).join(' ').trim();
    const ws = words(text);
    total += ws.length; longest = Math.max(longest, ws.length);
    for (const w of ws) mine.set(w, (mine.get(w) || 0) + 1);
    if (/\?["”’)]*$/.test(text)) questions++;
    if (/(—|--|–)["”’]*$/.test(text)) cut++;
    if (/(…|\.\.\.)["”’]*$/.test(text)) trail++;
  }
  const sig = [...mine.entries()].filter(([w, n]) => !STOP.has(w) && w.length > 2 && n >= 2)
    .map(([w, n]) => { const lift = (n / Math.max(1, total)) / ((all.get(w) || n) / Math.max(1, allTotal)); return { w, n, s: n * Math.log2(1 + lift) }; })
    .sort((a, b) => b.s - a.s).slice(0, 14);
  return { speeches: speeches.length, words: total, avg: speeches.length ? Math.round(total / speeches.length * 10) / 10 : 0, longest, questions, cut, trail, sig };
}

/* ---------- rename everywhere ---------- */
export function renameDialog(app, c, onDone, { name: initial = null, notes: notesOn = false, fromName = null, fromCue = null } = {}) {
  const p = app.project;
  const name = h('input.input', { value: initial ?? c.name ?? '' });
  const cue = h('input.input', { value: initial ? defaultCue(initial) : c.cue || defaultCue(c.name), style: { textTransform: 'uppercase', fontFamily: 'var(--mono)' } });
  name.addEventListener('input', () => { if (!cueTouched) cue.value = defaultCue(name.value); });
  let cueTouched = false;
  cue.addEventListener('input', () => { cueTouched = true; });
  const inScript = h('input.switch', { type: 'checkbox', checked: true });
  const inNotes = h('input.switch', { type: 'checkbox', checked: notesOn || null });

  modal({
    title: `Rename ${fromName || c.name || c.cue || 'character'}`, size: 'narrow',
    body: h('div.col', { style: { gap: '14px' } },
      h('div.field', h('label', 'New name'), name),
      h('div.field', h('label', 'Name in character cues'), cue, h('div.hint', 'What appears above their dialogue.')),
      h('label.check-row', h('div.grow', h('div', 'Change it in the script'), h('div.small.muted', 'Cues and action lines, matching capitals.')), inScript),
      h('label.check-row', h('div.grow', h('div', 'Change it in notes and the story bible too'), h('div.small.muted', 'Leave this off to keep your notebook as you wrote it. Old names there are flagged, not changed.')), inNotes),
      h('p.small.muted', { style: { margin: 0 } }, 'The old name is added to Retired names, so any mention left behind is flagged in Review.')),
    foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: () => {
      const nn = name.value.trim(), nc = cue.value.trim().toUpperCase();
      if (!nn && !nc) return;
      api.close();
      // when the profile was edited first, rename from what the script and notes still say
      if (fromName) c.name = fromName;
      if (fromCue) c.cue = fromCue;
      doRename(app, c, nn || titleCase(nc), nc || defaultCue(nn), { script: inScript.checked, notes: inNotes.checked });
      onDone && onDone(true);
    } }, 'Rename')),
  });
}
function doRename(app, c, newName, newCue, { script, notes }) {
  const p = app.project;
  const before = { script: JSON.parse(JSON.stringify(p.script)), notes: notes ? JSON.parse(JSON.stringify(p.notes)) : null, story: notes ? JSON.parse(JSON.stringify(p.story)) : null, c: JSON.parse(JSON.stringify(c)) };
  const oldCue = (c.cue || defaultCue(c.name)).toUpperCase();
  const pairs = [];
  if (c.name && normalize(c.name) !== normalize(newName)) pairs.push([c.name, newName]);
  if (oldCue && normalize(oldCue) !== normalize(newCue)) pairs.push([oldCue, newCue]);
  pairs.sort((a, b) => b[0].length - a[0].length);
  const prose = (old, rep) => (m) => (m === m.toUpperCase() && /\p{L}/u.test(m) ? rep.toUpperCase() : (rep === rep.toUpperCase() ? titleCase(rep) : rep));
  let n = 0;
  if (script) {
    for (const para of p.script) {
      if (para.t === 'character') {
        const t = paraText(para);
        if (baseCue(t) === oldCue) { const rest = t.trim().slice(baseCue(t).length); para.r = [{ ...(para.r[0] || {}), t: newCue + rest }]; n++; }
        continue;
      }
      for (const [o, r] of pairs) for (const run of para.r) { const re = termRegex(o, true); run.t = run.t.replace(re, (m) => { n++; return prose(o, r)(m); }); }
    }
  }
  if (notes) {
    for (const note of p.notes) for (const [o, r] of pairs) { const re = termRegex(o, true); if (re.test(note.text || '')) { note.html = replaceInHTML(note.html, o, prose(o, r)); note.text = plain(note.html); n++; } }
    for (const k of ['logline', 'premise', 'theme', 'synopsis', 'onePage', 'treatment', 'world', 'tone']) for (const [o, r] of pairs) { if (typeof p.story[k] === 'string' && termRegex(o, true).test(p.story[k])) { p.story[k] = k === 'logline' ? p.story[k].replace(termRegex(o, true), prose(o, r)) : replaceInHTML(p.story[k], o, prose(o, r)); n++; } }
  }
  const retired = new Set(c.retired || []);
  for (const [o] of pairs) if (!(c.aliases || []).some((a) => normalize(a) === normalize(o))) retired.add(o === o.toUpperCase() ? titleCase(o) : o);
  c.retired = [...retired].filter((x) => normalize(x) !== normalize(newName) && normalize(x) !== normalize(newCue));
  c.name = newName; c.cue = newCue;
  app.touch('script'); app.runAnalysis();
  toast(`Renamed to ${newName}${n ? ` · ${n} change${n === 1 ? '' : 's'}` : ''}`, { action: 'Undo', timeout: 9000, onAction: () => {
    p.script.splice(0, p.script.length, ...before.script);
    if (before.notes) p.notes.splice(0, p.notes.length, ...before.notes);
    if (before.story) Object.assign(p.story, before.story);
    Object.assign(c, before.c);
    app.touch('script'); app.rerender(); app.runAnalysis();
  } });
}
function replaceInHTML(html, term, fn) {
  const d = document.createElement('div'); d.innerHTML = html || '';
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  let t; const re = termRegex(term, true);
  while ((t = w.nextNode())) t.nodeValue = t.nodeValue.replace(re, fn);
  return d.innerHTML;
}

/* ---------- renaming a place ---------- */
export function placeRenameDialog(app, pl, onDone, { name: initial = null, notes: notesOn = false, from = null } = {}) {
  const p = app.project;
  const PL = placesLabel(p);
  const oldName = from || pl.name || titleCase(pl.heading || '');
  const name = h('input.input', { value: initial ?? pl.name ?? '' });
  const heading = h('input.input', { value: (initial ?? pl.name ?? pl.heading ?? '').toUpperCase(), style: { textTransform: 'uppercase', fontFamily: 'var(--mono)' } });
  let headTouched = false;
  heading.addEventListener('input', () => { headTouched = true; });
  name.addEventListener('input', () => { if (!headTouched) heading.value = name.value.toUpperCase(); });
  const inScript = h('input.switch', { type: 'checkbox', checked: formatOf(p) === 'screenplay' || null });
  const inNotes = h('input.switch', { type: 'checkbox', checked: notesOn || null });
  modal({
    title: `Rename ${oldName || PL.one}`, size: 'narrow',
    body: h('div.col', { style: { gap: '14px' } },
      h('div.field', h('label', 'New name'), name),
      formatOf(p) === 'screenplay' ? h('div.field', h('label', 'In scene headings as'), heading) : null,
      h('label.check-row', h('div.grow', h('div', formatOf(p) === 'screenplay' ? 'Change it in the script' : 'Change it in the manuscript'), h('div.small.muted', formatOf(p) === 'screenplay' ? 'Scene headings and action lines.' : 'Every mention, matching capitals.')), inScript),
      h('label.check-row', h('div.grow', h('div', 'Change it in notes and the story bible too'), h('div.small.muted', 'Leave this off to keep your notebook as you wrote it.')), inNotes),
      h('p.small.muted', { style: { margin: 0 } }, 'The old name stays as “Also written as”, so anything left behind still links here.')),
    foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: () => {
      const nn = name.value.trim(); if (!nn) return;
      api.close();
      doPlaceRename(app, pl, oldName, nn, heading.value.trim().toUpperCase() || nn.toUpperCase(), { script: inScript.checked, notes: inNotes.checked });
      onDone && onDone(true);
    } }, 'Rename')),
  });
}
function doPlaceRename(app, pl, oldName, newName, newHeading, { script, notes }) {
  const p = app.project;
  const before = { script: JSON.parse(JSON.stringify(p.script)), notes: notes ? JSON.parse(JSON.stringify(p.notes)) : null, story: notes ? JSON.parse(JSON.stringify(p.story)) : null, sections: JSON.parse(JSON.stringify(p.manuscript?.sections || [])), pl: JSON.parse(JSON.stringify(pl)) };
  const oldHead = (pl.heading || oldName || '').toUpperCase();
  const pairs = [];
  if (oldName && normalize(oldName) !== normalize(newName)) pairs.push([oldName, newName]);
  if (oldHead && normalize(oldHead) !== normalize(newHeading) && normalize(oldHead) !== normalize(oldName)) pairs.push([oldHead, newHeading]);
  pairs.sort((a, b) => b[0].length - a[0].length);
  const cased = (rep) => (m) => (m === m.toUpperCase() && /\p{L}/u.test(m) ? rep.toUpperCase() : m[0] === m[0].toLowerCase() ? rep.toLowerCase() : rep);
  let n = 0;
  if (script) {
    for (const para of p.script) {
      if (para.t === 'scene') {
        const t = paraText(para); const hd = parseHeading(t);
        if (hd.place && [oldHead, oldName.toUpperCase(), ...(pl.aliases || []).map((a) => a.toUpperCase())].includes(hd.place.toUpperCase())) { para.r = [{ ...(para.r[0] || {}), t: t.replace(hd.place, newHeading) }]; n++; }
        continue;
      }
      if (para.t !== 'action') continue;
      for (const [o, r] of pairs) for (const run of para.r) run.t = run.t.replace(termRegex(o, true), (m) => { n++; return cased(r)(m); });
    }
    for (const sec of p.manuscript?.sections || []) for (const [o, r] of pairs) { if (termRegex(o, true).test(sec.text || '')) { sec.html = replaceInHTML(sec.html, o, cased(r)); sec.text = plain(sec.html); n++; } }
  }
  if (notes) {
    for (const note of p.notes) for (const [o, r] of pairs) { if (termRegex(o, true).test(note.text || '')) { note.html = replaceInHTML(note.html, o, cased(r)); note.text = plain(note.html); n++; } }
    for (const k of ['logline', 'premise', 'theme', 'synopsis', 'onePage', 'treatment', 'world', 'tone']) for (const [o, r] of pairs) { if (typeof p.story[k] === 'string' && termRegex(o, true).test(p.story[k])) { p.story[k] = k === 'logline' ? p.story[k].replace(termRegex(o, true), cased(r)) : replaceInHTML(p.story[k], o, cased(r)); n++; } }
  }
  pl.aliases = [...new Set([...(pl.aliases || []), oldName].filter((x) => x && normalize(x) !== normalize(newName)))];
  pl.name = newName; pl.heading = newHeading;
  app.touch('script'); app.runAnalysis();
  toast(`Renamed to ${newName}${n ? ` · ${n} change${n === 1 ? '' : 's'}` : ''}`, { action: 'Undo', timeout: 9000, onAction: () => {
    p.script.splice(0, p.script.length, ...before.script);
    if (before.notes) p.notes.splice(0, p.notes.length, ...before.notes);
    if (before.story) Object.assign(p.story, before.story);
    if (p.manuscript) p.manuscript.sections = before.sections;
    Object.assign(pl, before.pl);
    app.touch('script'); app.rerender(); app.runAnalysis();
  } });
}

/* ---------- shared list/detail scaffold ---------- */
function scaffold(app, host, { title, addLabel, onAdd, moreItems, extra = null }) {
  const view = h('div.view');
  host.append(view);
  const listPane = h('div.pane-list');
  const main = h('div.pane-main');
  view.append(listPane, main);
  const search = h('input.input', { type: 'search', placeholder: `Search ${title.toLowerCase()}` });
  const add = h('button.btn.primary.icon.sm', { title: addLabel, 'aria-label': addLabel, html: icon('plus') });
  add.addEventListener('click', onAdd);
  const more = h('button.btn.ghost.icon.sm', { 'aria-label': `${title} options`, html: icon('ellipsis') });
  more.addEventListener('click', () => menu(more, moreItems(), { align: 'end' }));
  const count = h('span.count');
  const list = h('div.list');
  const chipSlot = h('div');
  listPane.append(h('div.pane-head', h('h2', title), count, extra, more, add), h('div', { style: { padding: '0 14px 10px' } }, h('div.search', { html: icon('search') }, search)), chipSlot, h('div.pane-body', list));
  return { view, listPane, main, search, list, count, chipSlot };
}

function field(label, value, onInput, { rows = 0, ph = '', hint = '', mono = false } = {}) {
  const ctl = rows ? h('textarea.textarea.auto-grow', { rows, placeholder: ph }) : h('input.input', { placeholder: ph });
  ctl.value = value || '';
  if (mono) { ctl.style.fontFamily = 'var(--mono)'; ctl.style.textTransform = 'uppercase'; }
  ctl.addEventListener('input', () => onInput(ctl.value));
  if (rows) autoGrow(ctl);
  return h('div.field', h('label', label), ctl, hint ? h('div.hint', hint) : null);
}

/* ================= CHARACTERS ================= */
export const characters = {
  mount(app, host, route) {
    const p = app.project;
    let cur = p.characters.find((c) => c.id === route.sub) || null;
    let tab = 'profile';
    let q = '';
    let notesEditor = null;
    const sortKey = () => app.settings.charSort || 'appearance';
    const qBtn = questionsButton(app, 'characters', { compact: true, onDone: () => { drawList(); drawMain(); } });
    const S = scaffold(app, host, {
      title: 'Characters', addLabel: 'New character', extra: qBtn,
      onAdd: () => { const c = newCharacter(app, { name: '' }); select(c.id); setTimeout(() => S.main.querySelector('.profile-head .name')?.focus(), 40); },
      moreItems: () => [
        { heading: 'Sort by' },
        ...[['appearance', 'First appearance'], ['speeches', 'Most dialogue'], ['name', 'Name']].map(([k, l]) => ({ label: l, on: sortKey() === k, onClick: () => { app.settings.charSort = k; app.saveSettings(); drawList(); } })),
        { sep: true },
        { label: 'Add everyone who speaks', icon: 'users', disabled: !unprofiled().length, onClick: () => { for (const u of unprofiled()) newCharacter(app, { name: titleCase(u.base), cue: u.base }); drawList(); drawMain(); toast('Added every speaking character'); } },
      ],
    });
    const { view, main, list, search, count } = S;
    search.addEventListener('input', debounce(() => { q = search.value; drawList(); }, 120));

    const stats = () => cueIndex(p);
    function unprofiled() { const idx = stats(); const who = cueResolver(p); return [...idx.values()].filter((s) => !who(s.base)).sort((a, b) => a.firstIdx - b.firstIdx); }
    // the list asks this for every character: read the cues and the action once, not once per character
    function statFor(c, idx = stats(), who = cueResolver(p), actions = null) {
      const out = { speeches: 0, words: 0, scenes: new Set(), firstIdx: 1e9, first: null, seenIdx: 1e9 };
      for (const s of idx.values()) if (who(s.base) === c) { out.speeches += s.speeches; out.words += s.words; s.scenes.forEach((x) => out.scenes.add(x)); if (s.firstIdx < out.firstIdx) { out.firstIdx = s.firstIdx; out.first = s.first; } }
      // first appearance: first line of dialogue, or first mention in action, whichever comes first
      const names = [c.cue, (c.name || '').split(/\s+/)[0], ...(c.aliases || [])].filter((n) => n && n.length > 1);
      if (names.length) {
        const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map(escapeRegExp).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
        const i = actions ? actions.findIndex((t) => t !== null && re.test(t)) : p.script.findIndex((x) => x.t === 'action' && re.test(paraText(x)));
        if (i >= 0) out.seenIdx = i;
      }
      out.seenIdx = Math.min(out.seenIdx, out.firstIdx);
      return out;
    }

    function drawList() {
      const idx = stats();
      S.chipSlot.innerHTML = '';
      const chip = focusChip(app, { onClear: () => { drawList(); qBtn.refresh(); } });
      if (chip) S.chipSlot.append(chip);
      qBtn.refresh();
      const who = cueResolver(p), actions = p.script.map((x) => (x.t === 'action' ? paraText(x) : null));
      let cs = p.characters.filter((c) => inFocus(app, 'character', c)).map((c) => ({ c, s: statFor(c, idx, who, actions) }));
      if (q) cs = cs.map((x) => ({ ...x, f: fuzzy(q, [x.c.name, x.c.cue, x.c.role, ...(x.c.aliases || [])].join(' ')) })).filter((x) => x.f > 0).sort((a, b) => b.f - a.f);
      else if (sortKey() === 'name') cs.sort((a, b) => (a.c.name || a.c.cue || '').localeCompare(b.c.name || b.c.cue || ''));
      else if (sortKey() === 'speeches') cs.sort((a, b) => b.s.speeches - a.s.speeches);
      else cs.sort((a, b) => a.s.seenIdx - b.s.seenIdx || (a.c.created || 0) - (b.c.created || 0));
      count.textContent = p.characters.length || '';
      list.innerHTML = '';
      for (const { c, s } of cs) {
        const li = h(`div.li${cur && cur.id === c.id ? '.on' : ''}`, { tabindex: 0 }, avatar(c),
          h('div.grow', h('div.t', c.name || c.cue || 'Unnamed'), h('div.m', c.role ? h('span', c.role) : null, s.speeches ? h('span', `${s.speeches} speech${s.speeches === 1 ? '' : 'es'}`) : formatOf(p) === 'screenplay' ? h('span', 'No dialogue yet') : null, s.scenes.size ? h('span', `${s.scenes.size} scene${s.scenes.size === 1 ? '' : 's'}`) : null)));
        li.addEventListener('click', () => select(c.id));
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter') select(c.id); });
        li.addEventListener('contextmenu', (e) => { e.preventDefault(); charMenu(c, { x: e.clientX, y: e.clientY }); });
        list.append(li);
      }
      const un = q ? [] : unprofiled();
      if (un.length) {
        list.append(h('div.group-label', 'Speaking in the script'));
        for (const u of un) {
          const li = h('div.li', { title: 'Add a profile for this character' }, h('div.avatar', { style: { background: 'var(--surface-4)', color: 'var(--ink-3)' }, html: icon('user-plus', 'sm') }),
            h('div.grow', h('div.t', { style: { fontFamily: 'var(--mono)', fontSize: '13px' } }, u.base), h('div.m', h('span', `${u.speeches} speech${u.speeches === 1 ? '' : 'es'}`), h('span', 'Tap to add'))));
          li.addEventListener('click', () => { const c = newCharacter(app, { name: titleCase(u.base), cue: u.base }); select(c.id); });
          list.append(li);
        }
      }
      if (!cs.length && !un.length) list.append(h('p.small.muted', { style: { padding: '12px' } }, q ? 'No one matches.' : 'Characters you add, and everyone who speaks in the script, appear here.'));
    }

    function select(id) {
      cur = p.characters.find((c) => c.id === id) || null;
      history.replaceState(null, '', `#/p/${p.id}/characters/${encodeURIComponent(id || '')}`);
      route.sub = id;
      view.classList.toggle('detail', !!cur);
      drawList(); drawMain();
    }

    function charMenu(c, at) {
      menu(at, [
        { label: 'Rename everywhere…', icon: 'pencil', onClick: () => renameDialog(app, c, () => { drawList(); drawMain(); }) },
        { label: 'Show in Review', icon: 'shield-check', onClick: () => app.open('review') },
        { sep: true },
        { label: 'Delete profile…', icon: 'trash-2', danger: true, onClick: async () => {
          if (!(await confirm({ title: `Delete ${c.name || c.cue || 'this character'}?`, text: 'The profile, line bank and relationships are removed. Their dialogue in the script stays.', ok: 'Delete', danger: true }))) return;
          const i = p.characters.indexOf(c); p.characters.splice(i, 1);
          for (const o of p.characters) o.rels = (o.rels || []).filter((r) => r.who !== c.id);
          for (const card of p.cards) card.chars = (card.chars || []).filter((x) => x !== c.id);
          app.touch('any'); if (cur === c) cur = null; view.classList.remove('detail'); drawList(); drawMain();
          toast('Profile deleted', { action: 'Undo', onAction: () => { p.characters.splice(i, 0, c); app.touch('any'); select(c.id); } });
        } },
      ]);
    }

    function drawMain() {
      if (notesEditor) { notesEditor.destroy(); notesEditor = null; }
      main.innerHTML = '';
      if (!cur) {
        const un = unprofiled();
        main.append(emptyState({ icon: 'users', title: 'Who’s in this story?', text: 'Profiles hold what drives each person: want, need, wound and voice. They’re linked to the script, so you can read anyone’s lines on their own, and a retired name is flagged wherever it still appears.', actions: [h('button.btn.primary', { onclick: () => { const c = newCharacter(app, { name: '' }); select(c.id); }, html: icon('plus') + 'New character' }), un.length ? h('button.btn', { onclick: () => { for (const u of un) newCharacter(app, { name: titleCase(u.base), cue: u.base }); drawList(); toast(`Added ${un.length} character${un.length > 1 ? 's' : ''} from the script`); }, html: icon('users') + `Add ${un.length} from the script` }) : null].filter(Boolean) }));
        app.setTopbar({ crumb: '' });
        return;
      }
      const c = cur;
      app.setTopbar({ crumb: c.name || c.cue || 'Character' });
      const st = statFor(c);
      const tabs = h('div.tabs');
      const screen = formatOf(p) === 'screenplay';
      if (!screen && tab === 'voice') tab = 'profile';
      for (const [id, l] of [['profile', 'Profile'], ...(screen ? [['voice', 'Voice']] : []), ['lines', 'Line bank']]) {
        const b = h(`button.tab${tab === id ? '.on' : ''}`, l, id === 'lines' && (c.lines || []).length ? h('span.badge', String(c.lines.length)) : null, id === 'voice' && st.speeches ? h('span.badge', String(st.speeches)) : null);
        b.addEventListener('click', () => { tab = id; drawMain(); });
        tabs.append(b);
      }
      const moreB = h('button.btn.ghost.icon.sm', { 'aria-label': 'Character options', html: icon('ellipsis'), style: { marginLeft: 'auto', alignSelf: 'center' } });
      moreB.addEventListener('click', () => charMenu(c, moreB));
      tabs.append(moreB);
      const body = h('div.pane-body');
      main.append(tabs, body);
      const form = h('div.form');
      body.append(form);
      // head
      const av = avatar(c, 'lg');
      av.style.cursor = 'pointer';
      av.title = 'Photo and colour';
      av.addEventListener('click', () => menu(av, [
        { label: 'Choose photo…', icon: 'image', onClick: async () => { const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return; c.photo = await resizeImage(f, 320, 0.8); app.touch('any'); drawMain(); drawList(); } },
        c.photo ? { label: 'Remove photo', icon: 'x', onClick: () => { c.photo = ''; app.touch('any'); drawMain(); drawList(); } } : null,
        { heading: 'Colour' },
        ...Object.keys(COLORS).map((k) => ({ label: k[0].toUpperCase() + k.slice(1), on: c.color === k, onClick: () => { c.color = k; app.touch('any'); drawMain(); drawList(); } })),
      ]));
      const nameIn = h('input.name', { value: c.name || '', placeholder: 'Name', 'aria-label': 'Name' });
      const listSoon = debounce(drawList, 300);
      let was = null;
      nameIn.addEventListener('focus', () => { was = { name: c.name || '', cue: c.cue || '' }; });
      nameIn.addEventListener('change', () => offerRename(c, was));
      nameIn.addEventListener('input', () => { const wasDefault = !c.cue || c.cue === defaultCue(c.name); c.name = nameIn.value; if (wasDefault) { c.cue = defaultCue(c.name); const ci = form.querySelector('[data-k="cue"] input'); if (ci) ci.value = c.cue; } app.touch('any', { silent: true }); listSoon(); app.setTopbar({ crumb: c.name || 'Character' }); });
      const role = h('select.select', { style: { width: 'auto', height: '28px', fontSize: '12.5px' } }, h('option', { value: '' }, 'Role'), ...ROLES.map((r) => h('option', { value: r, selected: c.role === r || null }, r)));
      role.addEventListener('change', () => { c.role = role.value; app.touch('any'); drawList(); });
      const firstPage = st.first ? pageOfPara(app, st.first) : null;
      form.append(h('div.profile-head', av, h('div.grow', nameIn, h('div.sub', role,
        st.speeches ? h('span.chip', `${st.speeches} speeches · ${st.words} words`) : h('span.chip', 'No dialogue yet'),
        st.scenes.size ? h('span.chip', `${st.scenes.size} scene${st.scenes.size === 1 ? '' : 's'}`) : null,
        st.first ? h('button.chip', { onclick: () => app.reveal({ k: 'para', id: st.first }), html: icon('clapperboard') + `First speaks${firstPage ? ' p. ' + firstPage : ''}` }) : null))));
      if (tab === 'profile') drawProfile(c, form);
      else if (tab === 'voice') drawVoice(c, form);
      else drawLines(c, form);
    }

    function drawProfile(c, form) {
      const touch = () => app.touch('any', { silent: true });
      const set = (k) => (v) => { c[k] = v; touch(); };
      const cueField = field('Name in cues', c.cue, (v) => { c.cue = v.toUpperCase(); touch(); drawListSoon(); }, { mono: true, hint: 'Exactly as it appears above their dialogue.' });
      cueField.dataset.k = 'cue';
      form.append(h('div.grid2',
        cueField,
        field('Age', c.age, set('age'), { ph: 'e.g. 34', hint: 'Checked against “NAME (34)” introductions.' }),
        field('Also called', (c.aliases || []).join(', '), (v) => { c.aliases = listOf(v); touch(); }, { ph: 'Nicknames, titles', hint: 'Recognised as the same person.' }),
        field('Retired names', (c.retired || []).join(', '), (v) => { c.retired = listOf(v); touch(); }, { ph: 'Old names', hint: 'Flagged anywhere they still appear.' }),
        field('Occupation', c.occupation, set('occupation')),
        field('In one line', c.logline, set('logline'), { ph: 'Who they are when we meet them' })));
      form.append(h('div.section-title', 'What drives them'));
      form.append(h('div.grid2',
        field('Want', c.want, set('want'), { rows: 2, ph: 'What they’re after, consciously' }),
        field('Need', c.need, set('need'), { rows: 2, ph: 'What they actually need' }),
        field('Wound', c.wound, set('wound'), { rows: 2, ph: 'What happened to them' }),
        field('Arc', c.arc, set('arc'), { rows: 2, ph: 'How they change, or refuse to' })));
      form.append(h('div.section-title', 'Voice and presence'));
      form.append(h('div.grid2',
        field('Voice', c.voice, set('voice'), { rows: 3, ph: 'Rhythm, vocabulary, what they never say, how they go quiet', hint: 'Use the Voice tab to read all their lines on their own.' }),
        field('Look and behaviour', c.look, set('look'), { rows: 3, ph: 'How they move, what they do with their hands' })));
      form.append(h('div', { style: { marginTop: '14px' } }, field('Backstory', c.backstory, set('backstory'), { rows: 3 })));
      // relationships
      form.append(h('div.section-title', 'Relationships'));
      const rels = h('div.col', { style: { gap: '8px' } });
      const drawRels = () => {
        rels.innerHTML = '';
        for (const r of c.rels || []) {
          const who = h('select.select', { style: { maxWidth: '220px' } }, h('option', { value: '' }, 'Choose…'), ...p.characters.filter((o) => o !== c).map((o) => h('option', { value: o.id, selected: r.who === o.id || null }, o.name || o.cue)));
          who.addEventListener('change', () => { r.who = who.value; touch(); });
          const t = h('input.input', { value: r.text || '', placeholder: 'e.g. Estranged sister; owes her money' });
          t.addEventListener('input', () => { r.text = t.value; touch(); });
          rels.append(h('div.row', who, t, h('button.btn.ghost.icon.sm', { 'aria-label': 'Remove relationship', html: icon('x'), onclick: () => { c.rels = c.rels.filter((x) => x !== r); touch(); drawRels(); } })));
        }
        rels.append(h('button.btn.sm', { style: { alignSelf: 'flex-start' }, html: icon('plus') + 'Add relationship', disabled: p.characters.length < 2 || null, onclick: () => { c.rels = [...(c.rels || []), { id: uid('r'), who: '', text: '' }]; drawRels(); } }));
      };
      drawRels();
      form.append(rels);
      // notes
      form.append(h('div.section-title', 'Notes'));
      notesEditor = richText({ html: c.notes || '', placeholder: 'Anything else: research, images, contradictions to keep.', entities: () => projectEntities(p), onChange(html) { c.notes = html; touch(); }, onMention: (ref) => app.reveal({ k: ref.kind === 'scene' ? 'para' : ref.kind, id: ref.id }), onLookup: (w) => app.lookup(w) });
      notesEditor.editor.classList.add('prose-sm');
      notesEditor.editor.style.minHeight = '120px';
      form.append(h('div.card-box', { style: { padding: '12px 16px' } }, notesEditor.editor));
      form.append(clipsPanel(app, (to) => to.kind === 'character' && to.id === c.id, { onChange: drawMain }));
      // scenes
      const scenes = scenesOf(p).filter((s) => !s.opening);
      const st = statFor(c);
      const inCards = new Set(p.cards.filter((x) => (x.chars || []).includes(c.id)).map((x) => x.pid).filter(Boolean));
      const mine = scenes.filter((s) => st.scenes.has(s.id) || inCards.has(s.id));
      if (mine.length) {
        form.append(h('div.section-title', `In ${mine.length} scene${mine.length === 1 ? '' : 's'}`));
        form.append(h('div.tags', ...mine.map((s) => { const card = cardForScene(p, s.id); return h('button.chip', { title: s.heading, onclick: () => app.reveal({ k: 'para', id: s.id }) }, `${s.no}. ${card && card.title ? card.title : s.heading.slice(0, 34)}`); })));
      }
    }
    const drawListSoon = debounce(() => drawList(), 300);
    /** The name changed on the profile: offer to carry it into the script and notes. */
    function offerRename(c, was) {
      if (!was || !was.name.trim() || !c.name.trim() || normalize(was.name) === normalize(c.name)) return;
      const re = termRegex(was.name.split(/\s+/)[0], true);
      const oldCue = (was.cue || defaultCue(was.name)).toUpperCase();
      const inScript = p.script.some((x) => (x.t === 'character' ? baseCue(paraText(x)) === oldCue : re.test(paraText(x))));
      const inNotes = p.notes.some((n) => re.test(n.text || ''));
      if (!inScript && !inNotes) { c.retired = [...new Set([...(c.retired || []), was.name])].filter((x) => normalize(x) !== normalize(c.name)); app.touch('any'); return; }
      const newName = c.name;
      toast(`${was.name} is still ${was.name} in the ${inScript ? 'script' : 'notes'}.`, { action: 'Rename everywhere…', timeout: 10000, onAction: () => renameDialog(app, c, () => { drawList(); drawMain(); }, { name: newName, fromName: was.name, fromCue: oldCue, notes: true }) });
      // until then the old name counts as retired, so anything left behind is flagged
      c.retired = [...new Set([...(c.retired || []), was.name])].filter((x) => normalize(x) !== normalize(c.name));
      app.touch('any');
    }

    function drawVoice(c, form) {
      const sp = speechesOf(p, c);
      if (!sp.length) { form.append(h('p.muted', 'No dialogue for this character yet. Lines appear here as you write them in the script, matched by their cue name and aliases.')); return; }
      const v = voiceStats(p, c, sp);
      form.append(h('div.stat-row', ...[[v.speeches, 'Speeches'], [v.words, 'Words'], [v.avg, 'Words per speech'], [v.longest, 'Longest speech'], [Math.round(v.questions / v.speeches * 100) + '%', 'Questions'], [v.cut + v.trail, 'Cut off or trailing']].map(([n, l]) => h('div.stat', h('div.v', String(n)), h('div.l', l)))));
      if (v.sig.length) form.append(h('div.section-title', 'Words they lean on'), h('div.tags', ...v.sig.map((x) => h('span.chip', { title: `${x.n} times` }, `${x.w} · ${x.n}`))), h('p.small.faint', { style: { marginTop: '6px' } }, 'Words this character uses more than everyone else, compared with all the dialogue in the script.'));
      form.append(h('div.section-title', 'Every line, in order'));
      const lv = h('div.lines-view');
      for (const s of sp) {
        const pg = pageOfPara(app, s.id);
        const body = h('div');
        for (const part of s.parts) body.append(part.t === 'paren' ? h('div.p', part.text) : h('div', { style: part.t === 'lyrics' ? { fontStyle: 'italic' } : null }, part.text));
        const ext = s.cue.replace(baseCue(s.cue), '').trim();
        const row = h('div.ln', { style: { cursor: 'pointer' }, title: 'Open in the script' }, h('div.w', `Sc ${s.scene || '–'}${pg ? ' · p' + pg : ''}`, ext ? h('div', { style: { marginTop: '3px' } }, ext) : null), body);
        row.addEventListener('click', () => app.reveal({ k: 'para', id: s.id }));
        lv.append(row);
      }
      form.append(lv);
    }

    function drawLines(c, form) {
      c.lines = c.lines || [];
      const ta = h('textarea.textarea.auto-grow', { rows: 2, placeholder: 'A line they might say. Keep it as you hear it.' });
      autoGrow(ta);
      const add = h('button.btn.primary.sm', { html: icon('plus') + 'Add to line bank' });
      const doAdd = () => { const t = ta.value.trim(); if (!t) return; c.lines.unshift({ id: uid('l'), text: t, at: Date.now() }); app.touch('any'); drawMain(); setTimeout(() => main.querySelector('textarea')?.focus(), 20); };
      add.addEventListener('click', doAdd);
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); doAdd(); } });
      form.append(h('p.muted', { style: { marginTop: 0 } }, 'Lines you’ve heard in your head, overheard, or filed from the notebook. Mark them used once they’re in the script.'), ta, h('div.row', { style: { margin: '8px 0 14px' } }, add, h('span.small.faint', '⌘↩')));
      const open = c.lines.filter((l) => !l.used), used = c.lines.filter((l) => l.used);
      for (const [ls, label] of [[open, 'Unused'], [used, 'Used']]) {
        if (!ls.length) continue;
        form.append(h('div.section-title', `${label} (${ls.length})`));
        for (const l of ls) {
          const note = l.from ? p.notes.find((n) => n.id === l.from) : null;
          const txt = h('div', { contenteditable: 'true', style: { outline: 'none', fontFamily: 'var(--mono)', fontSize: '15px' } }, l.text);
          txt.addEventListener('input', () => { l.text = txt.textContent; app.touch('any', { silent: true }); });
          form.append(h(`div.clip-card${l.used ? '.superseded' : ''}`, { style: { marginBottom: '8px' } }, txt,
            h('div.src', note ? h('button.chip', { onclick: () => app.reveal({ k: 'note', id: note.id }), html: icon('notebook-pen') + esc(note.title || 'Note') }) : null, l.at ? h('span', fmtDate(l.at)) : null, h('span.grow'),
              h('button.btn.ghost.sm', { onclick: () => { navigator.clipboard?.writeText(l.text).then(() => toast('Copied')); } }, 'Copy'),
              h('button.btn.ghost.sm', { onclick: () => { l.used = !l.used; app.touch('any'); drawMain(); } }, l.used ? 'Not used' : 'Mark used'),
              h('button.btn.ghost.icon.sm', { 'aria-label': 'Delete line', html: icon('trash-2'), onclick: () => { c.lines = c.lines.filter((x) => x !== l); app.touch('any'); drawMain(); } }))));
        }
      }
    }

    const offBack = app.bus.on('back', () => { view.classList.remove('detail'); });
    const offFlags = app.bus.on('change', (scope) => { if (scope === 'script') drawListSoon(); });
    drawList(); drawMain();
    if (cur) view.classList.add('detail');
    autoAsk(app, 'characters', { onDone: () => { drawList(); drawMain(); } });
    return {
      update(r) { if (r.sub && (!cur || r.sub !== cur.id)) { route = r; select(r.sub); } },
      destroy() { offBack(); offFlags(); if (notesEditor) notesEditor.destroy(); },
    };
  },
};

/* ================= PLACES ================= */
export const places = {
  mount(app, host, route) {
    const p = app.project;
    let cur = p.places.find((x) => x.id === route.sub) || null;
    let q = '';
    let notesEditor = null;
    const PL = placesLabel(p);
    const qBtn = questionsButton(app, 'places', { compact: true, onDone: () => { drawList(); drawMain(); } });
    const S = scaffold(app, host, {
      title: PL.many, addLabel: `New ${PL.one}`, extra: qBtn,
      onAdd: () => { const pl = newPlace(app, { name: '' }); select(pl.id); setTimeout(() => S.main.querySelector('.profile-head .name')?.focus(), 40); },
      moreItems: () => [{ label: `Add every ${PL.one} in the script`, icon: 'map-pin', disabled: !undescribed().length, onClick: () => { for (const u of undescribed()) newPlace(app, { name: titleCase(u.name), heading: u.name.toUpperCase(), ie: [...u.ie][0] || '' }); drawList(); drawMain(); toast(`Added every ${PL.one} from the scene headings`); } }],
    });
    const { view, main, list, search, count } = S;
    search.addEventListener('input', debounce(() => { q = search.value; drawList(); }, 120));
    const undescribed = () => [...headingPlaces(p).values()].filter((x) => !placeForHeading(p, x.name));
    const usesOf = (pl) => [...headingPlaces(p).values()].filter((x) => placeForHeading(p, x.name) === pl);

    function drawList() {
      S.chipSlot.innerHTML = '';
      const chip = focusChip(app, { onClear: () => { drawList(); qBtn.refresh(); } });
      if (chip) S.chipSlot.append(chip);
      qBtn.refresh();
      let ps = p.places.filter((pl) => inFocus(app, 'place', pl)).map((pl) => ({ pl, u: usesOf(pl) }));
      if (q) ps = ps.map((x) => ({ ...x, f: fuzzy(q, [x.pl.name, x.pl.heading, ...(x.pl.aliases || [])].join(' ')) })).filter((x) => x.f > 0).sort((a, b) => b.f - a.f);
      else ps.sort((a, b) => b.u.reduce((s, x) => s + x.count, 0) - a.u.reduce((s, x) => s + x.count, 0) || (a.pl.name || '').localeCompare(b.pl.name || ''));
      count.textContent = p.places.length || '';
      list.innerHTML = '';
      for (const { pl, u } of ps) {
        const n = u.reduce((s, x) => s + x.count, 0);
        const li = h(`div.li${cur === pl ? '.on' : ''}`, { tabindex: 0 },
          pl.photo ? h('div.avatar', h('img', { src: pl.photo, alt: '' })) : h('div.avatar', { style: { background: 'var(--surface-4)', color: 'var(--ink-3)' }, html: icon('map-pin', 'sm') }),
          h('div.grow', h('div.t', pl.name || pl.heading || `Unnamed ${PL.one}`), h('div.m', pl.heading ? h('span', { style: { fontFamily: 'var(--mono)' } }, pl.heading) : null, h('span', n ? `${n} scene${n === 1 ? '' : 's'}` : 'Not in the script yet'))));
        li.addEventListener('click', () => select(pl.id));
        li.addEventListener('contextmenu', (e) => { e.preventDefault(); placeMenu(pl, { x: e.clientX, y: e.clientY }); });
        list.append(li);
      }
      const un = q ? [] : undescribed();
      if (un.length) {
        list.append(h('div.group-label', 'In scene headings'));
        for (const u of un) {
          const li = h('div.li', h('div.avatar', { style: { background: 'var(--surface-4)', color: 'var(--ink-3)' }, html: icon('plus', 'sm') }), h('div.grow', h('div.t', { style: { fontFamily: 'var(--mono)', fontSize: '13px' } }, u.name), h('div.m', h('span', `${u.count} scene${u.count === 1 ? '' : 's'}`), h('span', 'Tap to describe'))));
          li.addEventListener('click', () => { const pl = newPlace(app, { name: titleCase(u.name), heading: u.name.toUpperCase(), ie: [...u.ie][0] || '' }); select(pl.id); });
          list.append(li);
        }
      }
      if (!ps.length && !un.length) list.append(h('p.small.muted', { style: { padding: '12px' } }, q ? `No ${PL.many.toLowerCase()} match.` : `${PL.many} you add, and every location in your scene headings, appear here.`));
    }
    function select(id) {
      cur = p.places.find((x) => x.id === id) || null;
      history.replaceState(null, '', `#/p/${p.id}/places/${encodeURIComponent(id || '')}`);
      view.classList.toggle('detail', !!cur);
      drawList(); drawMain();
    }
    function placeMenu(pl, at) {
      menu(at, [{ label: 'Rename everywhere…', icon: 'pencil', onClick: () => placeRenameDialog(app, pl, () => { drawList(); drawMain(); }) }, { sep: true }, { label: `Delete ${PL.one}…`, icon: 'trash-2', danger: true, onClick: async () => {
        if (!(await confirm({ title: `Delete ${pl.name || 'this ' + PL.one}?`, text: 'Scene headings in the script are not changed.', ok: 'Delete', danger: true }))) return;
        const i = p.places.indexOf(pl); p.places.splice(i, 1); app.touch('any'); if (cur === pl) cur = null; view.classList.remove('detail'); drawList(); drawMain();
        toast(`${PL.one[0].toUpperCase() + PL.one.slice(1)} deleted`, { action: 'Undo', onAction: () => { p.places.splice(i, 0, pl); app.touch('any'); select(pl.id); } });
      } }]);
    }
    function drawMain() {
      if (notesEditor) { notesEditor.destroy(); notesEditor = null; }
      main.innerHTML = '';
      if (!cur) {
        const un = undescribed();
        main.append(emptyState({ icon: 'map-pin', title: 'Where does it happen?', text: 'Describe each location once: what it looks, sounds and smells like, and what it means. Every scene set there is linked, and spelling variants in headings are flagged.', actions: [h('button.btn.primary', { onclick: () => { const pl = newPlace(app, { name: '' }); select(pl.id); }, html: icon('plus') + `New ${PL.one}` }), un.length ? h('button.btn', { onclick: () => { for (const u of un) newPlace(app, { name: titleCase(u.name), heading: u.name.toUpperCase(), ie: [...u.ie][0] || '' }); drawList(); toast(`Added ${un.length} ${un.length > 1 ? PL.many.toLowerCase() : PL.one}`); }, html: icon('map-pin') + `Add ${un.length} from the script` }) : null].filter(Boolean) }));
        app.setTopbar({ crumb: '' });
        return;
      }
      const pl = cur;
      app.setTopbar({ crumb: pl.name || PL.one[0].toUpperCase() + PL.one.slice(1) });
      const touch = () => app.touch('any', { silent: true });
      const set = (k) => (v) => { pl[k] = v; touch(); };
      const head = h('div.pane-head', h('h2', ''), h('button.btn.ghost.icon.sm', { 'aria-label': `${PL.one} options`, html: icon('ellipsis'), onclick: (e) => placeMenu(pl, e.currentTarget) }));
      const body = h('div.pane-body');
      main.append(head, body);
      const form = h('div.form', { style: { paddingTop: '6px' } });
      body.append(form);
      const pic = pl.photo ? h('div.avatar.lg', { style: { borderRadius: '16px', cursor: 'pointer' } }, h('img', { src: pl.photo, alt: '' })) : h('div.avatar.lg', { style: { borderRadius: '16px', background: 'var(--surface-3)', color: 'var(--ink-3)', cursor: 'pointer' }, html: icon('image', 'lg') });
      pic.title = 'Photo';
      pic.addEventListener('click', () => menu(pic, [
        { label: 'Choose photo…', icon: 'image', onClick: async () => { const [f] = await pickFiles({ accept: 'image/*' }); if (!f) return; pl.photo = await resizeImage(f, 900, 0.8); app.touch('any'); drawMain(); drawList(); } },
        pl.photo ? { label: 'Remove photo', icon: 'x', onClick: () => { pl.photo = ''; app.touch('any'); drawMain(); drawList(); } } : null,
      ]));
      const nameIn = h('input.name', { value: pl.name || '', placeholder: `${PL.one[0].toUpperCase() + PL.one.slice(1)} name` });
      const listSoon = debounce(drawList, 300);
      nameIn.addEventListener('input', () => { pl.name = nameIn.value; touch(); listSoon(); });
      let was = null;
      nameIn.addEventListener('focus', () => { was = pl.name || ''; });
      nameIn.addEventListener('change', () => {
        if (!was || !pl.name.trim() || normalize(was) === normalize(pl.name)) return;
        const re = termRegex(was, true);
        const used = p.script.some((x) => re.test(paraText(x))) || p.notes.some((n) => re.test(n.text || '')) || (p.manuscript?.sections || []).some((s) => re.test(s.text || ''));
        pl.aliases = [...new Set([...(pl.aliases || []), was])];
        touch();
        if (used) { const nn = pl.name; toast(`${was} still appears elsewhere.`, { action: 'Rename everywhere…', timeout: 10000, onAction: () => placeRenameDialog(app, pl, () => { drawList(); drawMain(); }, { name: nn, from: was, notes: true }) }); }
      });
      const u = usesOf(pl);
      const n = u.reduce((s, x) => s + x.count, 0);
      const times = [...new Set(u.flatMap((x) => [...x.times]))].filter(Boolean);
      form.append(h('div.profile-head', pic, h('div.grow', nameIn, h('div.sub', h('span.chip', n ? `${n} scene${n === 1 ? '' : 's'}` : 'Not in the script yet'), ...times.slice(0, 5).map((t) => h('span.chip', t))))));
      form.append(h('div.grid2',
        field('In scene headings as', pl.heading, (v) => { pl.heading = v.toUpperCase(); touch(); listSoon(); }, { mono: true, hint: 'e.g. TEMPLE COURTYARD. Headings that match are linked here.' }),
        field('Also written as', (pl.aliases || []).join(', '), (v) => { pl.aliases = listOf(v); touch(); listSoon(); }, { ph: 'Other spellings or sub-locations' }),
        field('What we see', pl.desc, set('desc'), { rows: 3, ph: 'The first impression, in a line or two of action' }),
        field('Sound, light, smell', pl.senses, set('senses'), { rows: 3, ph: 'What makes it feel real' }),
        h('div.span2', field('What it means', pl.history, set('history'), { rows: 2, ph: 'History, significance, what changes here' }))));
      form.append(h('div.section-title', 'Research and notes'));
      notesEditor = richText({ html: pl.notes || '', placeholder: 'References, facts to check, photos…', entities: () => projectEntities(p), onChange(html) { pl.notes = html; touch(); }, onMention: (ref) => app.reveal({ k: ref.kind === 'scene' ? 'para' : ref.kind, id: ref.id }), onLookup: (w) => app.lookup(w) });
      notesEditor.editor.classList.add('prose-sm');
      notesEditor.editor.style.minHeight = '110px';
      form.append(h('div.card-box', { style: { padding: '12px 16px' } }, notesEditor.editor));
      form.append(clipsPanel(app, (to) => to.kind === 'place' && to.id === pl.id, { onChange: drawMain }));
      if (n) {
        form.append(h('div.section-title', 'Scenes set here'));
        const scenes = scenesOf(p);
        const ids = new Set(u.flatMap((x) => x.scenes));
        form.append(h('div.col', { style: { gap: '6px' } }, ...scenes.filter((s) => ids.has(s.id)).map((s) => {
          const card = cardForScene(p, s.id);
          const pg = pageOfPara(app, s.id);
          return h('button.tl-item', { onclick: () => app.reveal({ k: 'para', id: s.id }) }, h('span.time', String(s.no)), h('span.grow', h('div.hd', s.heading), card && (card.title || card.summary) ? h('div.small.muted', card.title || card.summary) : null), pg ? h('span.small.faint', 'p. ' + pg) : null);
        })));
      }
    }
    const offBack = app.bus.on('back', () => { view.classList.remove('detail'); });
    drawList(); drawMain();
    if (cur) view.classList.add('detail');
    autoAsk(app, 'places', { onDone: () => { drawList(); drawMain(); } });
    return {
      update(r) { if (r.sub && (!cur || r.sub !== cur.id)) select(r.sub); },
      destroy() { offBack(); if (notesEditor) notesEditor.destroy(); },
    };
  },
};
