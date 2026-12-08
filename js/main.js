// Type Fool — app shell: state, routing, autosave, continuity, rail and top bar.
import { refreshStatusBar } from './ui/frame.js';
import { endIntro } from './ui/intro.js';
import { noteEdit, editArea } from './core/activity.js';
import { h, $, emitter, debounce, writeDebounce, flushWrites, uid, isIOS, isStandalone, modKey, MOD, fmtDate, relTime, localISO, idle } from './core/util.js';
import * as db from './core/db.js';
import { newProject, newInbox, migrate, INBOX_ID, syncCards, KINDS, COLORS, formatOf, DRAFT_LABEL, manuscriptWords, sectionLabel } from './core/model.js';
import { analyze } from './core/continuity.js';
import { syncAnswers, syncFlags } from './core/sync.js';
import * as wlog from './core/writinglog.js';
import { onWords, onFlow, sessionChip } from './views/session.js';
import * as flow from './core/wordflow.js';
import { layoutScript, mergeSpecs } from './script/layout.js';
import { DEFAULT_PAGE, A4_PAGE } from './script/elements.js';
import { icon } from './ui/icons.js';
import { modal, foot, toast, menu, confirm, prompt, closeTop } from './ui/ui.js';

export const APP_NAME = 'Type Fool';
export const VERSION = '1.0.0';

const DEFAULT_SETTINGS = {
  theme: 'system', paper: 'auto', proseFont: 'serif', proseSize: 19, scriptZoom: 1, typewriter: false, focusMode: false,
  spellcheck: true, smartQuotes: true, sortNotes: 'updated', showPageBreaks: true, elementLabel: true, sceneNumbersInEditor: false,
  backupDays: 7, goal: 500, author: '', seenWelcome: false, librarySort: 'updated',
  partner: true, partnerAuto: true, deviceName: '', seenStorage: false, callMe: '', playfulGreetings: true,
};

export const app = {
  bus: emitter(),
  settings: { ...DEFAULT_SETTINGS },
  projects: [],
  project: null,
  route: { name: 'library' },
  flags: [],
  _layout: null,
  _view: null,
  dirty: false,
  saving: false,
  lastSaved: 0,
};

/* ---------------- settings & theme ---------------- */
async function loadSettings() {
  try { const s = await db.getKV('settings'); if (s) Object.assign(app.settings, s); } catch (e) { console.warn(e); }
  applyTheme();
}
export function saveSettings() { db.setKV('settings', app.settings).catch(console.warn); applyTheme(); app.bus.emit('settings'); }
const mq = matchMedia('(prefers-color-scheme: dark)');
export function applyTheme() {
  const s = app.settings;
  const theme = s.theme === 'system' ? (mq.matches ? 'dark' : 'light') : s.theme;
  document.documentElement.dataset.theme = theme;
  document.documentElement.dataset.paper = s.paper === 'white' ? 'white' : 'auto';
  document.documentElement.style.setProperty('--prose-size', s.proseSize + 'px');
  document.documentElement.style.setProperty('--prose-font', s.proseFont === 'sans' ? 'var(--ui)' : s.proseFont === 'mono' ? 'var(--mono)' : 'var(--serif)');
  refreshStatusBar(); // the status bar and theme-color follow the top bar
  try { localStorage.setItem('tf-theme', theme); } catch {}
}
mq.addEventListener?.('change', () => app.settings.theme === 'system' && applyTheme());

/* ---------------- saving ---------------- */
const saveSoon = debounce(() => app.save(), 700);
app.touch = function (scope = 'any', opts = {}) {
  const p = app.project;
  if (!p || app._swapping) return;
  p.updated = Date.now();
  const ea = editArea(scope, app.route || {}); if (ea) noteEdit(p, ea.area, ea.id); // for Review → Activity
  app.dirty = true; app._loud = true; // real writing waits to be saved (not just bookkeeping like "opened")
  if (scope === 'script' || scope === 'cards' || scope === 'any') app._layout = null;
  setSaveState('dirty');
  saveSoon();
  if (!opts.silent) app.bus.emit('change', scope);
  analyzeSoon();
  snapshotSoon(); // the day's automatic snapshot waits for a pause in the writing
};
/** Something worth keeping changed, but not the writing itself (a note was opened): save without marking the story edited. */
app.touchQuiet = function () { if (!app.project || app._swapping) return; app.dirty = true; saveSoon(); };
app.save = async function () {
  flushWrites(); // whatever an editor is still holding goes in first
  const p = app.project;
  if (!p || !app.dirty || app._held) return;
  app.dirty = false;
  const loud = app._loud; app._loud = false;
  app.saving = true;
  setSaveState('saving');
  try {
    if (p.id !== INBOX_ID) p.stats = { pages: formatOf(p) === 'screenplay' ? (app.layoutIfReady()?.pages.length ?? p.stats?.pages ?? 0) : 0, scenes: p.script.filter((x) => x.t === 'scene').length, words: manuscriptWords(p), sections: (p.manuscript?.sections || []).length, notes: p.notes.length, chars: p.characters.length };
    const res = await db.saveProject(p, { loud });
    if (res && res.conflict) {
      // only bookkeeping was waiting (a note opened, cards re-synced): quietly take the other window's version
      if (!loud && !app._loud) { const fresh = await db.loadProject(p.id); if (fresh) { swapIn(fresh); return; } }
      app.dirty = true; app._loud = app._loud || loud; setSaveState('error'); heldByOtherWindow(p); return;
    }
    app.lastSaved = Date.now();
    // the writing log: how many words this save added (or took away), for today and any running session
    const total = wlog.projectWords(p);
    if (app._wordsBase !== undefined && app._wordsPid === p.id) { const d = total - app._wordsBase; if (d) { wlog.addWords(d); onWords(d); } }
    app._wordsBase = total; app._wordsPid = p.id;
    // words written and cut, and where: a replaced word changes nothing net, but it was written
    try { const f = flow.take(p); if (f && (f.written || f.cut)) { wlog.addFlow(f.written, f.cut); onFlow(f, p); } } catch (e) { console.warn('word flow', e); }
    const i = app.projects.findIndex((x) => x.id === p.id);
    const meta = db.metaOf(p);
    if (i >= 0) app.projects[i] = meta; else app.projects.push(meta);
    setSaveState('saved');
  } catch (e) {
    console.error(e);
    app.dirty = true; app._loud = app._loud || loud;
    setSaveState('error');
    toast('Could not save to this device. ' + (e && e.message ? e.message : ''), { kind: 'bad', timeout: 8000 });
  } finally { app.saving = false; }
};
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { saveSoon.cancel(); app.save(); } });
// moving to another window (Split View, Stage Manager, another Mac window) saves straight away
window.addEventListener('blur', () => { if (!app.project) return; saveSoon.cancel(); app.save(); });

/* ---------------- the same story open in two windows ---------------- */
// Every save carries a revision. If another window saved the story after this one loaded it, this window stops
// saving and asks which version to keep; the other one is kept as a snapshot either way, so nothing is lost.
let heldModal = null;
function snapshotOf(p, name) {
  const data = JSON.parse(JSON.stringify(p)); delete data.fdx;
  return db.saveSnapshot({ id: uid('s'), projectId: p.id, name, auto: false, day: localISO(), created: Date.now(), pages: (p.stats && p.stats.pages) || 0, scenes: (p.script || []).filter((x) => x.t === 'scene').length, data });
}
function heldByOtherWindow(p) {
  app._held = true;
  if (heldModal) return;
  heldModal = modal({
    title: 'This story changed in another window', dismissable: false,
    body: h('div.col', { style: { gap: '10px' } },
      h('p', { style: { margin: 0 } }, `“${p.title}” is also open in another Type Fool window on this device, and it was saved there after you opened it here. So that neither copy overwrites the other, this window has paused saving.`),
      h('p.small.muted', { style: { margin: 0 } }, 'Whichever you pick, the other version is kept as a snapshot, under Drafts & snapshots.')),
    foot: (api) => foot(
      h('button.btn', { onclick: () => settle('mine', api) }, 'Keep this window’s version'),
      h('button.btn.primary', { onclick: () => settle('theirs', api) }, 'Use the latest')),
  });
  async function settle(which, api) {
    const stamp = fmtDate(Date.now(), true);
    try {
      if (which === 'theirs') {
        await snapshotOf(p, `This window’s version, set aside · ${stamp}`);
        const fresh = await db.loadProject(p.id);
        api.close(); heldModal = null;
        if (fresh) swapIn(fresh); else { app._held = false; }
        toast('Now showing the latest. This window’s version is kept as a snapshot.');
      } else {
        const theirs = await db.loadProject(p.id);
        if (theirs) await snapshotOf(theirs, `The other window’s version, set aside · ${stamp}`);
        await db.saveProject(p, { force: true });
        api.close(); heldModal = null; app._held = false; app.dirty = false; setSaveState('saved');
        toast('Kept this window’s version. The other one is kept as a snapshot.');
      }
    } catch (e) { console.error(e); toast('Could not settle the two versions: ' + (e && e.message), { kind: 'bad' }); }
  }
}
/** Leaving a story that's paused: what this window had is kept as a snapshot, never dropped. */
async function setAsideIfHeld() {
  if (!app._held || !app.project) return;
  try { await snapshotOf(app.project, `This window’s version, set aside · ${fmtDate(Date.now(), true)}`); } catch (e) { console.warn(e); }
  app._held = false; app.dirty = false;
  if (heldModal) { heldModal.close(); heldModal = null; }
}
/** Put a fresher copy of the open story in place, keeping the reader where they were. */
function swapIn(fresh) {
  migrate(fresh);
  const root = $('#view'), kept = [];
  const walk = (el, path) => { if (el.scrollTop || el.scrollLeft) kept.push([path, el.scrollTop, el.scrollLeft]); for (let i = 0; i < el.children.length; i++) walk(el.children[i], path.concat(i)); };
  if (root) walk(root, []);
  app._swapping = true;
  try { if (app._view && app._view.destroy) app._view.destroy(); } catch (e) { console.warn(e); }
  app._view = null;
  app.project = fresh; app.dirty = false; app._loud = false; app._held = false; app._layout = null;
  app._wordsBase = wlog.projectWords(fresh); app._wordsPid = fresh.id; flow.reset(fresh);
  app._swapping = false;
  renderNow(app.route);
  requestAnimationFrame(() => { for (const [path, t, l] of kept) { let el = root; for (const i of path) el = el && el.children[i]; if (el) { el.scrollTop = t; el.scrollLeft = l; } } });
  setSaveState('saved');
  idle(runAnalysis);
}
db.onOtherWindow(async (m) => {
  if (!m || m.k !== 'saved') return;
  const p = app.project;
  if (p && !m.loud) return; // bookkeeping elsewhere (a note opened there) doesn't need this window to catch up
  flushWrites(); // typing still on its way into the story counts as unsaved writing here
  if (!p) { if (app.route.name === 'library') { await refreshProjects(); app.bus.emit('library'); } return; }
  if (p.id !== m.pid || (p.rev || 0) >= m.rev) return;
  // with changes of its own still to save, this window's next save will notice and ask; otherwise it quietly catches up
  if ((app.dirty && app._loud) || app.saving || app._held || document.querySelector('.scrim')) return;
  const fresh = await db.loadProject(m.pid);
  flushWrites(); // and anything typed while that loaded
  if (!fresh || app.project !== p || (app.dirty && app._loud) || (fresh.rev || 0) <= (p.rev || 0)) return;
  swapIn(fresh);
});
window.addEventListener('pagehide', () => { saveSoon.cancel(); app.save(); });

let saveStateEl = null;
function setSaveState(s) {
  if (!saveStateEl) return;
  const map = { dirty: ['pen-line', 'Editing'], saving: ['refresh-cw', 'Saving…'], saved: ['circle-check', 'Saved on this device'], error: ['triangle-alert', 'Not saved'] };
  const [ic, txt] = map[s] || map.saved;
  saveStateEl.innerHTML = icon(ic) + `<span class="txt">${txt}</span>`;
  saveStateEl.style.color = s === 'error' ? 'var(--bad)' : '';
}

/* ---------------- a gentle reminder that this is an offline app ---------------- */
function nudgeBackup(p) {
  const s = app.settings;
  // never for the sample, and not on a story's first day: that day is for writing
  if (!p || p.id === INBOX_ID || p.sample || !s.backupDays) return;
  if (Date.now() - (p.created || 0) < 864e5) return;
  const last = Math.max(p.lastBackup || 0, s.lastFullBackup || 0);
  if ((p.updated || 0) <= last + 60000) return;
  if (Date.now() - last < s.backupDays * 864e5) return;
  const today = localISO();
  if (s.lastNudge === today) return;
  s.lastNudge = today; saveSettings();
  toast(`“${p.title}” is only on this device. Back it up to carry on elsewhere.`, { action: 'Back up', timeout: 9000, onAction: () => app.dialogs.backupProject(p) });
}

/* ---------------- snapshots ---------------- */
const snapshotSoon = debounce(() => idle(autoSnapshot), 2500);
let snapDay = '';
async function autoSnapshot() {
  const p = app.project;
  if (!p || p.id === INBOX_ID) return;
  const today = localISO();
  if (snapDay === p.id + today) return;
  snapDay = p.id + today;
  try {
    const list = await db.listSnapshots(p.id);
    if (list.some((s) => s.auto && s.day === today)) return;
    await takeSnapshot(`Auto · ${fmtDate(Date.now())}`, true);
    const autos = list.filter((s) => s.auto).slice(14);
    for (const s of autos) await db.deleteSnapshot(s.id);
  } catch (e) { console.warn('snapshot', e); }
}
export async function takeSnapshot(name, auto = false) {
  const p = app.project;
  const data = JSON.parse(JSON.stringify(p));
  delete data.fdx;
  const layout = app.getLayout();
  await db.saveSnapshot({ id: uid('s'), projectId: p.id, name, auto, day: localISO(), created: Date.now(), pages: layout.pages.length, scenes: p.script.filter((x) => x.t === 'scene').length, data });
}

/* ---------------- layout & analysis ---------------- */
app.layoutOpts = function (p = app.project) {
  const ps = p.settings?.page || {};
  const base = { ...DEFAULT_PAGE, ...(p.fdxPage || {}) };
  if (ps.size === 'a4') Object.assign(base, A4_PAGE);
  else if (ps.size === 'letter' && !p.fdxPage) Object.assign(base, { w: 8.5, h: 11 });
  base.sceneNumbers = !!ps.sceneNumbers;
  base.autoContd = ps.autoContd !== false;
  base.more = ps.more !== false;
  base.smartQuotes = ps.smartQuotes !== false;
  return { page: base, specs: p.specs || null };
};
app.getLayout = function () {
  if (!app.project) return null;
  if (!app._layout) app._layout = layoutScript(app.project.script, app.layoutOpts());
  return app._layout;
};
app.layoutIfReady = () => app._layout;
app.specs = () => mergeSpecs(app.project?.specs);
const analyzeSoon = debounce(() => idle(runAnalysis), 900);
function runAnalysis() {
  const p = app.project;
  if (!p || p.id === INBOX_ID) { app.flags = []; updateRailBadges(); return; }
  // keep writing-partner answers in step with their notes before checking anything
  try {
    const changes = syncAnswers(p);
    if (changes.length) {
      app.touch('any', { silent: true });
      for (const n of new Set(changes.filter((c) => c.dir === 'section→note' && c.note).map((c) => c.note.id))) app.bus.emit('note:external', n);
      const c = changes[0];
      toast(changes.length === 1 ? `Kept in step: ${c.answer.label}, ${c.dir === 'note→section' ? 'from your note' : 'in your note too'}` : `Kept ${changes.length} answers in step between notes and sections`);
    }
  } catch (e) { console.error('sync', e); }
  try {
    const ignored = new Set(p.ignored || []);
    app.flags = [...analyze(p), ...syncFlags(p).filter((f) => !ignored.has(f.id))];
  } catch (e) { console.error('analysis', e); app.flags = []; }
  updateRailBadges();
  app.bus.emit('flags', app.flags);
}
app.runAnalysis = runAnalysis;

/* ---------------- projects ---------------- */
export async function refreshProjects() { app.projects = (await db.listProjects()).filter((p) => p.id !== INBOX_ID); }
app.refreshProjects = refreshProjects;
export async function loadInbox() {
  let p = await db.loadProject(INBOX_ID);
  if (!p) { p = newInbox(); await db.saveProject(p); }
  return migrate(p);
}
async function openProject(pid) {
  if (app.project && app.project.id === pid) return app.project;
  if (app.project && app.dirty) await app.save();
  await setAsideIfHeld();
  const p = pid === INBOX_ID ? await loadInbox() : await db.loadProject(pid);
  if (!p) return null;
  migrate(p);
  if (p.id !== INBOX_ID && syncCards(p)) app.dirty = true;
  app.project = p; app._loud = false;
  app.focus = null;
  p.opened = Date.now(); if (p.id !== INBOX_ID) app.dirty = true;
  app._wordsBase = wlog.projectWords(p); app._wordsPid = p.id; flow.reset(p);
  app._layout = null;
  app.flags = [];
  app.bus.emit('project:open', p);
  idle(runAnalysis);
  return p;
}
app.openProject = openProject;

export async function createProject(opts) {
  const p = newProject({ author: app.settings.author, ...opts });
  await db.saveProject(p);
  await refreshProjects();
  db.requestPersist();
  return p;
}
export async function addProject(p) {
  migrate(p);
  syncCards(p);
  await db.saveProject(p);
  await refreshProjects();
  db.requestPersist();
  return p;
}
app.createProject = createProject;
app.addProject = addProject;

export async function deleteProject(pid) {
  const p = await db.loadProject(pid);
  if (!p) return;
  p.deleted = Date.now();
  await db.saveProject(p);
  await refreshProjects();
  if (app.project && app.project.id === pid) { app.project = null; go('#/'); }
  app.bus.emit('library');
  toast(`“${p.title}” moved to Recently deleted`, { action: 'Undo', onAction: async () => { delete p.deleted; await db.saveProject(p); await refreshProjects(); app.bus.emit('library'); } });
}
app.deleteProject = deleteProject;

/* ---------------- routing ---------------- */
const SECTIONS = [
  { id: 'notebook', label: 'Notebook', icon: 'notebook-pen', key: '1' },
  { id: 'story', label: 'Story', icon: 'book-open', key: '2' },
  { id: 'characters', label: 'Characters', icon: 'users', key: '3' },
  { id: 'places', label: 'Places', icon: 'map-pin', key: '4' },
  { id: 'structure', label: 'Structure', icon: 'columns-3', key: '5' },
  { id: 'script', label: 'Script', icon: 'clapperboard', key: '6' },
  { id: 'review', label: 'Review', icon: 'shield-check', key: '7' },
];
app.SECTIONS = SECTIONS;

export function go(hash, replace = false) {
  if (location.hash === hash) { route(); return; }
  if (replace) history.replaceState(null, '', hash); else location.hash = hash;
  if (replace) route();
}
app.go = go;
app.open = (section, sub = '', sub2 = '') => { const p = app.project; if (!p) return; if (p.id === INBOX_ID) go(`#/ideas${sub ? '/' + sub : ''}`); else go(`#/p/${p.id}/${section}${sub ? '/' + encodeURIComponent(sub) : ''}${sub2 ? '/' + encodeURIComponent(sub2) : ''}`); };
app.reveal = (ref) => {
  // ref: {k:'para'|'note'|'card'|'character'|'place'|'decision'|'beat'|'clip'|'story', id, term?}
  if (!ref) return;
  const map = { para: ['script', ref.id], section: ['script', ref.id], note: ['notebook', ref.id], card: ['structure', 'cards', ref.id], character: ['characters', ref.id], place: ['places', ref.id], decision: ['story', 'decisions', ref.id], beat: ['structure', 'beats', ref.id], story: ['story', ref.id], motif: ['story', 'motifs', ref.id] };
  if (ref.k === 'clip') { const c = app.project.clips.find((x) => x.id === ref.id); if (c) { app.reveal({ k: 'note', id: c.from.noteId }); } return; }
  const r = map[ref.k];
  if (!r) return;
  app.pendingFocus = ref;
  app.open(...r);
};

let views = {};
export function registerView(id, mod) { views[id] = mod; }

async function route() {
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  let r;
  if (!parts[0]) r = { name: 'library' };
  else if (parts[0] === 'ideas') r = { name: 'project', pid: INBOX_ID, section: 'notebook', sub: parts[1] || '' };
  else if (parts[0] === 'p') r = { name: 'project', pid: parts[1], section: parts[2] || 'script', sub: parts[3] || '', sub2: parts[4] || '' };
  else if (parts[0] === 'writing') r = { name: 'writing' };
  else r = { name: 'library' };
  if (r.name === 'project') {
    const p = await openProject(r.pid);
    if (!p || p.deleted) { toast('That project could not be found.'); go('#/', true); return; }
    if (p.id !== INBOX_ID) db.setKV('lastProject', p.id).catch(() => {});
  } else if (app.project) {
    // leaving a story: save it and let go of it, so the library and Ideas always read fresh data
    if (app.dirty) await app.save();
    // a story paused because another window saved it: what this window had is kept as a snapshot, never dropped
    await setAsideIfHeld();
    nudgeBackup(app.project);
    app.project = null; app._layout = null; app.flags = []; app.focus = null;
  }
  const prev = app.route;
  app.route = r;
  render(prev);
}
window.addEventListener('hashchange', route);
// iPad portrait and two-thirds Split View: the list slides over a dimmed page, and a tap on the page closes it
document.addEventListener('click', (e) => {
  const w = innerWidth; if (w > 900 || w <= 700) return;
  const main = e.target.closest && e.target.closest('.pane-main'); if (!main) return;
  const v = main.closest('.view'); if (!v || !v.querySelector('.pane-list')) return;
  if (getComputedStyle(main, '::after').content === 'none') return; // nothing dimmed, nothing to close
  e.preventDefault(); e.stopPropagation();
  v.classList.remove('list-open'); v.classList.add('detail');
}, true);

const calm = matchMedia('(prefers-reduced-motion: reduce)');
function render(prev) {
  const r = app.route;
  const same = prev && prev.name === r.name && prev.pid === r.pid && prev.section === r.section && app._view && app._viewProject === app.project;
  if (same && app._view.update) { renderRail(); renderTopbar(); app._view.update(r); return; }
  // moving between sections: a quick cross-fade, where the browser can (Safari 18, Chrome)
  if (prev && document.startViewTransition && !calm.matches && !document.querySelector('.scrim')) { try { document.startViewTransition(() => renderNow(prev)); return; } catch {} }
  renderNow(prev);
}
function renderNow(prev) {
  const r = app.route;
  renderRail();
  renderTopbar();
  if (app._view && app._view.destroy) { try { app._view.destroy(); } catch (e) { console.error(e); } }
  app._view = null;
  const host = $('#view');
  host.innerHTML = '';
  const key = r.name === 'project' ? r.section : r.name;
  const mod = views[key];
  if (!mod) { host.append(h('div.empty', h('h3', 'Not found'))); return; }
  app._viewProject = app.project;
  try { app._view = mod.mount(app, host, r) || null; }
  catch (e) { console.error(e); host.append(h('div.empty', h('h3', 'Something went wrong'), h('p', String(e && e.message)))); }
}
app.rerender = () => render(null);

/* ---------------- appearance ---------------- */
export const THEMES = [['system', 'Auto', 'monitor', 'Follows your device'], ['light', 'Light', 'sun', ''], ['paper', 'Paper', 'feather', 'Warm, low-glare pages'], ['dark', 'Dark', 'moon', ''], ['midnight', 'Midnight', 'lightbulb', 'Black, with warm dim text for writing in the dark']];
function appearanceItems() {
  return [{ heading: 'Appearance' }, ...THEMES.map(([id, label, ic]) => ({ label, icon: ic, on: app.settings.theme === id, onClick: () => { app.settings.theme = id; saveSettings(); renderRail(); } }))];
}
app.appearanceMenu = (anchor) => menu(anchor, appearanceItems());

/* ---------------- rail ---------------- */
function renderRail() {
  const rail = $('#rail');
  rail.innerHTML = '';
  const r = app.route;
  rail.append(h('div.rail-head', { 'aria-hidden': 'true' })); // lines up with the top bar; see app.css
  const inProject = r.name === 'project' && app.project && app.project.id !== INBOX_ID;
  if (r.name === 'library' || !inProject) {
    rail.append(navBtn('house', 'Library', r.name === 'library' || r.name === 'writing', () => go('#/')));
    rail.append(navBtn('lightbulb', 'Ideas', r.name === 'project' && r.pid === INBOX_ID, () => go('#/ideas')));
  } else {
    const fmt = formatOf(app.project);
    for (const s of SECTIONS) {
      const label = sectionLabel(app.project, s.id);
      const ic = s.id === 'script' ? { screenplay: 'clapperboard', prose: 'scroll-text', poetry: 'feather' }[fmt] : s.id === 'places' && fmt === 'screenplay' ? 'map-pinned' : s.icon;
      const b = navBtn(ic, label, r.section === s.id, () => app.open(s.id));
      b.dataset.section = s.id;
      b.title = `${label} (${MOD}⌥${s.key})`;
      rail.append(b);
    }
  }
  rail.append(h('div.spacer'));
  if (inProject) rail.append(navBtn('lightbulb', 'Ideas', false, () => go('#/ideas'), 'desk-only'));
  rail.append(navBtn('search', 'Search', false, () => openPalette(), 'desk-only.rail-search'));
  const cur = document.documentElement.dataset.theme;
  const ap = navBtn({ dark: 'moon', midnight: 'lightbulb', paper: 'feather' }[cur] || 'sun', 'Theme', false, () => app.appearanceMenu(ap), 'desk-only');
  rail.append(ap);
  rail.append(navBtn('settings', 'Settings', false, () => app.dialogs.settings(), r.name === 'library' ? '' : 'desk-only'));
  updateRailBadges();
}
function navBtn(ic, label, on, onClick, cls = '') {
  const b = h(`button.nav-btn${on ? '.on' : ''}${cls ? '.' + cls : ''}`, { 'aria-label': label, html: icon(ic) + `<span>${label}</span>` });
  b.addEventListener('click', onClick);
  return b;
}
function updateRailBadges() {
  const b = document.querySelector('.nav-btn[data-section="review"]');
  if (!b) return;
  b.querySelector('.dot')?.remove();
  const c = app.flags.filter((f) => f.sev === 'conflict').length;
  const w = app.flags.filter((f) => f.sev === 'warn').length;
  if (c || w) b.append(h(`span.dot${c ? '' : '.warn'}`, String(c || w)));
  const pill = document.querySelector('#flags-pill');
  if (pill) renderFlagsPill(pill);
}

/* ---------------- top bar ---------------- */
let centerSlot = null, extraSlot = null;
app.setTopbar = ({ center = null, extra = null, crumb = null } = {}) => {
  if (centerSlot) { centerSlot.innerHTML = ''; if (center) centerSlot.append(center); }
  if (extraSlot) { extraSlot.innerHTML = ''; if (extra) extraSlot.append(extra); }
  const c = document.querySelector('#topbar .crumb');
  if (c && crumb !== null) c.textContent = crumb;
};
function renderFlagsPill(pill) {
  const c = app.flags.filter((f) => f.sev === 'conflict').length;
  const w = app.flags.filter((f) => f.sev === 'warn').length;
  pill.innerHTML = icon(c ? 'triangle-alert' : w ? 'circle-alert' : 'shield-check') + `<span class="hide-phone">${c ? c + ' conflict' + (c > 1 ? 's' : '') : w ? w + ' warning' + (w > 1 ? 's' : '') : 'All clear'}</span>`;
  pill.className = 'btn sm ' + (c ? 'chipbad' : w ? 'chipwarn' : 'ghost');
  pill.style.color = c ? 'var(--bad)' : w ? 'var(--warn)' : '';
  pill.style.background = c ? 'var(--bad-soft)' : w ? 'var(--warn-soft)' : '';
  pill.style.borderColor = 'transparent';
  pill.style.boxShadow = 'none';
}
let topChip = null;
function chip() { if (topChip && topChip._off) topChip._off(); topChip = sessionChip(); return topChip; }
function renderTopbar() {
  const bar = $('#topbar');
  bar.innerHTML = '';
  const r = app.route;
  centerSlot = h('div.center-slot');
  const center = h('div.center', centerSlot);
  bar.classList.toggle('lib', r.name === 'library' || r.name === 'writing');
  extraSlot = h('div.actions');
  saveStateEl = h('div.save-state');
  if (r.name === 'library') {
    // the name sits in the middle of the bar (css: #topbar.lib); the timer and search on the right
    bar.append(h('div.tb-start'),
      h('span.brandlock', h('img.mk', { src: 'assets/icons/mark-ink.svg', alt: '' }), h('span.wordmark', { role: 'img', 'aria-label': APP_NAME })),
      h('div.actions', extraSlot, chip(),
        h('button.btn.ghost.icon.sm.search-btn', { title: `Search (${MOD}K)`, onclick: () => openPalette(), html: icon('search') }),
      ));
    return;
  }
  if (r.name === 'writing') {
    // Your writing lives under the Library: the way back on the left, the title where the name sits, the timer on the right
    bar.append(h('div.tb-start', h('button.btn.ghost.sm.tb-back', { 'aria-label': 'Back to the Library', onclick: () => go('#/'), html: icon('chevron-left') + '<span>Library</span>' })),
      h('h1.brandlock.tb-title', 'Your writing'),
      h('div.actions', extraSlot, chip()));
    return;
  }
  const p = app.project;
  if (!p) return;
  const isInbox = p.id === INBOX_ID;
  const projBtn = h('button.proj', { html: `<i class="swatch" style="background:var(--c-${p.color || 'blue'})"></i><span>${isInbox ? 'Ideas' : esc2(p.title)}</span>` + icon('chevron-down', 'sm') });
  projBtn.addEventListener('click', () => projectMenu(projBtn));
  const back = h('button.btn.ghost.icon.sm.back-btn', { 'aria-label': 'Back', html: icon('chevron-left'), onclick: () => app.bus.emit('back') });
  bar.append(back, projBtn, h('span.crumb', ''), center);
  const actions = h('div.actions');
  actions.append(extraSlot, chip(), saveStateEl);
  if (!isInbox) {
    const pill = h('button#flags-pill', { onclick: () => app.open('review') });
    renderFlagsPill(pill);
    actions.append(pill);
    actions.append(h('button.btn.ghost.icon.sm.hide-phone.search-btn', { title: `Search (${MOD}K)`, onclick: () => openPalette(), html: icon('search') }));
    const ex = h('button.btn.ghost.icon.sm', { title: 'Export & share', html: icon('share') });
    ex.addEventListener('click', () => app.dialogs.exportDialog());
    actions.append(ex);
  }
  bar.append(actions);
  setSaveState(app.dirty ? 'dirty' : 'saved');
}
const esc2 = (s) => String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function projectMenu(anchor) {
  const p = app.project;
  if (p.id === INBOX_ID) {
    menu(anchor, [
      { label: 'Library', icon: 'house', onClick: () => go('#/') },
      { label: 'Import notes…', icon: 'upload', onClick: () => app.importFlow({ target: 'notes' }) },
      { label: 'Back up everything…', icon: 'archive', onClick: () => app.dialogs.backupAll() },
    ]);
    return;
  }
  menu(anchor, [
    { label: 'Story settings…', icon: 'sliders-horizontal', onClick: () => app.dialogs.projectSettings() },
    { label: 'Title page…', icon: 'file-text', onClick: () => app.dialogs.titlePage() },
    { label: 'Drafts & snapshots…', icon: 'history', key: `${MOD}⇧S`, onClick: () => app.dialogs.snapshots() },
    { sep: true },
    { label: 'Export & share…', icon: 'share', key: `${MOD}E`, onClick: () => app.dialogs.exportDialog() },
    { label: 'Import into this story…', icon: 'upload', onClick: () => app.importFlow({ into: p }) },
    { sep: true },
    { label: 'Library', icon: 'house', onClick: () => go('#/') },
    { label: 'Settings', icon: 'settings', onClick: () => app.dialogs.settings() },
    ...appearanceItems(),
  ]);
}

/* ---------------- palette hook ---------------- */
let paletteFn = null;
export function setPalette(fn) { paletteFn = fn; }
export function openPalette(mode) { paletteFn && paletteFn(mode); }
app.openPalette = openPalette;

/* ---------------- global keys ---------------- */
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  const mod = modKey(e);
  if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); openPalette('search'); return; }
  if (mod && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); app.dirty = true; app.save().then(() => toast('Saved on this device')); return; }
  if (mod && e.shiftKey && e.key.toLowerCase() === 's' && app.project && app.project.id !== INBOX_ID) { e.preventDefault(); app.dialogs.snapshots(); return; }
  if (mod && !e.shiftKey && e.key.toLowerCase() === 'e' && app.project && app.project.id !== INBOX_ID) { e.preventDefault(); app.dialogs.exportDialog(); return; }
  if (mod && e.key === '/') { e.preventDefault(); app.dialogs.shortcuts(); return; }
  if (mod && e.key === ',') { e.preventDefault(); app.dialogs.settings(); return; }
  if (mod && e.altKey && /^Digit[1-7]$/.test(e.code) && app.project && app.project.id !== INBOX_ID) { e.preventDefault(); app.open(SECTIONS[+e.code.slice(5) - 1].id); return; }
});

/* ---------------- service worker ---------------- */
function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const notify = (w) => {
      toast('A new version of Type Fool is ready.', { action: 'Restart', timeout: 30000, onAction: async () => { await app.save(); w.postMessage('skipWaiting'); } });
    };
    if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting);
    // Only an update that replaces a running version gets the notice, so decide when it's found: Safari can pass
    // on the first install's 'installed' after that worker has already taken the page over, which made a brand-new
    // install announce "a new version".
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw || !navigator.serviceWorker.controller) return;
      nw.addEventListener('statechange', () => { if (nw.state === 'installed') notify(nw); });
    });
    setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
  }).catch((e) => console.warn('SW', e));
  // reload only when an update replaces a running version; the very first install just takes over quietly
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloading || !hadController) return; reloading = true; location.reload(); });
}

/* ---------------- boot ---------------- */
export async function boot(register) {
  await loadSettings();
  register(app);
  try { await refreshProjects(); }
  catch (e) {
    console.error(e);
    endIntro();
    $('#view').append(h('div.empty', h('div.art', { html: icon('hard-drive') }), h('h3', 'Storage is unavailable'), h('p', 'Type Fool keeps your work on this device, but the browser refused storage. If you are in a private window, open Type Fool in a normal window or from your Home Screen.')));
    return;
  }
  if (!location.hash || location.hash === '#') history.replaceState(null, '', '#/');
  await route();
  const shown = endIntro(); // the first page is drawn: the intro fades to it
  registerSW();
  window.addEventListener('beforeunload', (e) => { if (app.dirty) { app.save(); } });
  if (!app.settings.seenWelcome) shown.then(() => setTimeout(() => app.dialogs.welcome(), 200));
}

export { db, KINDS, COLORS };
