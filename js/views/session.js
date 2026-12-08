// Writing sessions, like a run: press Start, write anywhere in the story, stop (or let the time run out) and
// see how it went. A session is one sprint, or a set of sprints with short breaks between, like intervals.
// While the clock runs, words count across the whole story, written and cut, sprint by sprint and place by
// place. Quiet by default: a small timer in the corner (or just a ring), a soft chime, a toast at the end.
// "Hold me to it" is the only thing that hides the rest of the app.
import { h, uid, localISO, fmtDate } from '../core/util.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast, confirm, segmented } from '../ui/ui.js';
import { introBanner } from '../ui/tips.js';
import * as log from '../core/writinglog.js';
import * as flow from '../core/wordflow.js';
import * as st from '../core/writingstats.js';
import { formatOf, INBOX_ID } from '../core/model.js';

export const LENGTHS = [15, 25, 45, 60];
const KEY = 'tf-session';
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60; return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
const fmtN = st.fmtN;

let app = null, timer = null, wake = null, breakEl = null;

/* ---------------- state ---------------- */
function save() { try { if (app.session) localStorage.setItem(KEY, JSON.stringify(app.session)); else localStorage.removeItem(KEY); } catch {} }
const blankSprint = () => ({ ms: 0, written: 0, cut: 0 });
const sprintOf = (s) => s.sprints[Math.max(0, Math.min(s.sprints.length - 1, s.burst - 1))];
// a session that was running when the app was updated: give it what newer sessions keep
function tidy(s) {
  s.written = s.written || 0; s.cut = s.cut || 0; s.places = s.places || []; s.saved = s.saved || 0;
  if (!Array.isArray(s.sprints) || !s.sprints.length) s.sprints = Array.from({ length: s.plan.bursts || 1 }, blankSprint);
  return s;
}
const storyName = (p) => (!p ? '' : p.id === INBOX_ID ? 'Ideas' : p.title || 'Untitled');
/** Script length in pages, to the line: whole pages plus how far down the last one goes. */
function pagesNow() {
  try {
    const L = app.project && formatOf(app.project) === 'screenplay' && app.getLayout ? app.getLayout() : null;
    if (!L || !L.pages || !L.pages.length) return null;
    const last = L.pages[L.pages.length - 1];
    const used = last.lines.length ? last.lines[last.lines.length - 1].y + 1 : 0;
    return L.pages.length - 1 + Math.min(1, used / (L.lpp || 55));
  } catch { return null; }
}

/** Words written so far in this session: what's been saved, plus what's typed since. */
export function liveWritten() {
  const s = app && app.session;
  if (!s) return 0;
  let pending = 0;
  if (app.project && app.dirty) { try { const f = flow.take(app.project, { peek: true }); if (f) pending = f.written; } catch {} }
  return s.written + pending;
}
/** Called by the app on every save with the net change in words (older records keep it). */
export function onWords(delta) { if (app && app.session) { app.session.saved += delta; save(); } }
/** Called by the app on every save with the words it added and took away, and where. */
export function onFlow(f, p) {
  const s = app && app.session;
  if (!s || !f || (!f.written && !f.cut)) return;
  // started from the Library: the session belongs to the first story you write in
  if (!s.projectId && p) { s.projectId = p.id; s.projectTitle = storyName(p); s.format = formatOf(p); }
  const other = p && p.id !== s.projectId ? p : null;
  const tag = (x) => { if (other) { x.story = storyName(other); x.pid = other.id; } if (p && p.id === INBOX_ID) x.inbox = true; return x; };
  s.written += f.written; s.cut += f.cut;
  const sp = sprintOf(s);
  sp.written += f.written; sp.cut += f.cut;
  for (const w of f.where) {
    const key = (other ? other.id + ':' : '') + w.key;
    let pl = s.places.find((x) => x.key === key);
    if (!pl) s.places.push((pl = tag({ key, k: w.k, id: w.id, title: w.title, written: 0, cut: 0 })));
    if (w.title) pl.title = w.title;
    pl.written += w.written; pl.cut += w.cut;
  }
  if (f.last) s.last = tag({ ...f.last });
  save();
}

export function installSessions(a) {
  app = a;
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.end > Date.now() - 6 * 3600e3) { app.session = tidy(s); run(); } } catch {}
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && app.session) { keepAwake(); tick(); } });
}

/* ---------------- the sheet to start one ---------------- */
const mins = (n) => (n >= 60 && n % 60 === 0 ? `${n / 60} h` : n > 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);
export function planLabel(p) {
  const total = p.bursts * p.mins + (p.bursts - 1) * p.brk;
  return p.bursts > 1 ? `${p.bursts} sprints of ${mins(p.mins)}, ${p.brk}-minute breaks · about ${mins(total)}` : `One sprint of ${mins(p.mins)}`;
}
export function sessionSheet() {
  if (app.session) { sessionMenu(); return; }
  const S = app.settings;
  const plan = { mins: S.sessionMins || 25, bursts: S.sessionBursts || 1, brk: S.sessionBreak || 5, goal: S.sessionGoal || '', hold: !!S.sessionHold };
  const chips = h('div.row.session-lengths', { style: { gap: '6px', flexWrap: 'wrap', alignItems: 'center' } });
  const minsIn = h('input.input', { type: 'number', inputmode: 'numeric', min: 1, max: 600, value: String(plan.mins), 'aria-label': 'Minutes in each sprint', style: { width: '72px' } });
  const count = segmented([1, 2, 3, 4].map((n) => ({ id: n, label: String(n) })), plan.bursts, (v) => { plan.bursts = v; draw(); });
  count.classList.add('sprint-count');
  count.setAttribute('aria-label', 'How many sprints');
  const brkIn = h('input.input', { type: 'number', inputmode: 'numeric', min: 1, max: 60, value: String(plan.brk), 'aria-label': 'Minutes in each break', style: { width: '64px' } });
  const brkRow = h('label.row.small', { style: { gap: '8px' } }, 'Breaks of', brkIn, 'minutes');
  const goalIn = h('input.input', { type: 'number', inputmode: 'numeric', min: 0, step: 50, placeholder: 'None', value: plan.goal ? String(plan.goal) : '', 'aria-label': 'Word goal', style: { width: '110px' } });
  const hold = h('input.switch', { type: 'checkbox', checked: plan.hold || null, 'aria-label': 'Hold me to it' });
  const sum = h('div.small.muted.session-plan');
  const draw = () => {
    chips.innerHTML = '';
    for (const n of LENGTHS) chips.append(h(`button.chip${plan.mins === n ? '.on' : ''}`, { type: 'button', 'aria-pressed': String(plan.mins === n), onclick: () => { plan.mins = n; minsIn.value = String(n); draw(); } }, mins(n)));
    chips.append(h('label.row.small', { style: { gap: '6px' } }, minsIn, 'min'));
    brkRow.style.display = plan.bursts > 1 ? '' : 'none';
    // the plan only says something new with a set of sprints, or a goal
    sum.textContent = plan.bursts > 1 || plan.goal ? planLabel(plan) + (plan.goal ? ` · goal ${fmtN(plan.goal)} words written` : '') : '';
    sum.style.display = sum.textContent ? '' : 'none';
  };
  minsIn.addEventListener('input', () => { plan.mins = Math.max(1, Math.min(600, Math.round(+minsIn.value || 0))) || plan.mins; draw(); });
  brkIn.addEventListener('input', () => { plan.brk = Math.max(1, Math.min(60, Math.round(+brkIn.value || 0))) || plan.brk; draw(); });
  goalIn.addEventListener('input', () => { plan.goal = Math.max(0, Math.round(+goalIn.value || 0)) || ''; draw(); });
  hold.addEventListener('change', () => { plan.hold = hold.checked; });
  draw();
  const field = (label, ...kids) => h('div.field', h('label', label), ...kids);
  const p = app.project;
  modal({
    title: 'Writing session', size: 'narrow', cls: 'session-modal',
    sub: `Press Start, then ${p ? `write anywhere in ${storyName(p)}` : 'open a story and write'}. Like a run, the app keeps count and shows how it went at the end.`,
    body: h('div.col', { style: { gap: '14px' } }, introBanner(app, 'session'),
      field('How long is each sprint', chips),
      field('How many sprints', count, h('p.small.muted.sprint-why', 'A sprint is one timed stretch of writing. Pick more than one for a set, with short breaks between, like intervals on a run.'), brkRow),
      field('Word goal (optional)', h('label.row.small', { style: { gap: '8px' } }, goalIn, 'words written')),
      h('label.check-row', { style: { gap: '10px', padding: 0 } }, h('div.grow', h('div', { style: { fontWeight: 650 } }, 'Hold me to it'), h('div.small.muted', 'Hides everything but the page while each sprint runs.')), hold),
      sum),
    foot: (api) => foot(h('div.left.small.muted', streakLine()), h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { html: icon('play') + 'Start', onclick: () => {
      Object.assign(S, { sessionMins: plan.mins, sessionBursts: plan.bursts, sessionBreak: plan.brk, sessionGoal: plan.goal || '', sessionHold: plan.hold }); app.saveSettings();
      api.close();
      start({ bursts: plan.bursts, mins: plan.mins, brk: plan.bursts > 1 ? plan.brk : 0, goal: +plan.goal || 0, hold: plan.hold });
    } })),
  });
}
function streakLine() {
  const el = h('span');
  log.load().then((l) => {
    const idx = st.dayIndex(l), n = st.streakNow(idx, st.targetsOf(l));
    el.textContent = `Today ${fmtN(st.dayOf(idx, localISO()).written)} written${n > 1 ? ` · ${n}-day streak` : ''}`;
  });
  return el;
}

/* ---------------- running ---------------- */
async function start(plan) {
  // words typed before Start belong to the day, not to the session
  if (app.dirty) { try { await app.save(); } catch {} }
  const now = Date.now(), p = app.project;
  const format = p ? formatOf(p) : '';
  app.session = {
    id: uid('w'), start: now, plan, burst: 1, phase: 'write', phaseStart: now, phaseEnd: now + plan.mins * 60000,
    end: now + (plan.bursts * plan.mins + (plan.bursts - 1) * plan.brk) * 60000,
    saved: 0, written: 0, cut: 0, writeMs: 0, sprints: Array.from({ length: plan.bursts }, blankSprint), places: [], last: null,
    projectId: p?.id || null, projectTitle: storyName(p), format, pagesFrom: format === 'screenplay' ? pagesNow() : null,
  };
  save();
  run();
  chime(1);
  toast(plan.bursts > 1 ? `Sprint 1 of ${plan.bursts}: ${plan.mins} minutes. The timer’s in the corner.` : `${plan.mins} minutes. The timer’s in the corner.`, { timeout: 2600 });
}
function run() {
  clearInterval(timer);
  timer = setInterval(tick, 1000);
  keepAwake();
  applyHold();
  tick();
}
function tick() {
  const s = app.session;
  if (!s) return;
  const now = Date.now();
  if (s.paused) { app.bus.emit('session', s); return; }
  while (s && now >= s.phaseEnd) {
    if (s.phase === 'write') {
      const ms = s.phaseEnd - s.phaseStart;
      s.writeMs += ms; sprintOf(s).ms += ms;
      if (s.burst >= s.plan.bursts) { finish(false); return; }
      if (s.plan.brk) { s.phase = 'break'; s.phaseStart = s.phaseEnd; s.phaseEnd = s.phaseStart + s.plan.brk * 60000; chime(2); if (!s.plan.hold) toast(`Break, ${s.plan.brk} min. ${RESTS[(s.burst - 1) % RESTS.length]}`, { timeout: 8000 }); }
      else { s.burst++; s.phaseStart = s.phaseEnd; s.phaseEnd = s.phaseStart + s.plan.mins * 60000; chime(1); }
    } else { s.burst++; s.phase = 'write'; s.phaseStart = s.phaseEnd; s.phaseEnd = s.phaseStart + s.plan.mins * 60000; chime(1); }
    save();
  }
  applyHold();
  drawBreak();
  app.bus.emit('session', s);
}
function applyHold() {
  const s = app.session;
  document.body.classList.toggle('deep', !!(s && s.plan.hold && s.phase === 'write' && !s.paused));
  document.body.classList.toggle('in-session', !!s);
}
async function finish(early) {
  const s = app.session;
  if (!s) return;
  clearInterval(timer); timer = null;
  // the sprint you were in, up to now (or up to the pause)
  if (s.phase === 'write') { const until = s.paused || Math.min(Date.now(), s.phaseEnd); const ms = Math.max(0, until - s.phaseStart); s.writeMs += ms; sprintOf(s).ms += ms; }
  if (app.dirty) await app.save();
  let pages = null;
  if (s.format === 'screenplay' && s.pagesFrom != null && app.project && app.project.id === s.projectId) { const now = pagesNow(); if (now != null) pages = Math.round((now - s.pagesFrom) * 8) / 8; }
  const n = Math.max(1, s.burst);
  const rec = {
    id: s.id, kind: 'timer', start: s.start, end: Date.now(), plan: s.plan, words: Math.max(0, s.saved), written: s.written, cut: s.cut,
    writeMs: s.writeMs, bursts: n, early, projectId: s.projectId, projectTitle: s.projectTitle, format: s.format || '',
    sprints: s.sprints.slice(0, n), places: s.places.map(({ key, ...x }) => x), last: s.last || null, pages, note: '',
  };
  app.session = null; save();
  releaseWake();
  applyHold();
  if (breakEl) { breakEl.remove(); breakEl = null; }
  app.bus.emit('session', null);
  // started by mistake and stopped straight away: nothing worth keeping
  if (rec.writeMs < 60000 && !rec.written && !rec.cut) { toast('Session stopped. Nothing written yet, so nothing kept.', { timeout: 3600 }); return; }
  await log.addSession(rec);
  app.bus.emit('writing');
  if (!early) chime(3);
  // you pressed stop: here's how it went. When the time runs out you may be mid-sentence, so it waits for you.
  if (early) summary(rec);
  else toast(`Session done: ${fmtN(rec.written)} words written in ${st.dur(rec.writeMs)}.`, { timeout: 10000, action: 'See it', onAction: () => summary(rec) });
}

/* ---------------- how it went ---------------- */
function placeLabel(pl, rec) {
  if (pl.story) return pl.story;
  if (pl.inbox) return 'Ideas';
  return pl.k === 'scene' ? 'Script' : pl.k === 'note' ? 'Notebook' : rec.format === 'poetry' ? 'Poem' : 'Chapter';
}
const placeTitle = (pl) => pl.title || (pl.k === 'scene' ? 'Before the first scene' : pl.k === 'note' ? 'Untitled note' : 'Untitled');
const fontOf = (k) => (k === 'scene' ? 'mono' : k === 'section' ? 'serif' : 'ui');
const rangeOf = (a, b) => `${st.clockOf(a)} to ${st.clockOf(b)}`;
function targetName(day) {
  if (day.kind === 'words') return `${fmtN(day.value)}-word`;
  return day.value < 60 ? `${day.value}-minute` : day.value % 60 ? st.dur(day.value * 60000) : `${day.value / 60}-hour`;
}
export function todayLine(idx, T) {
  const d = st.dayOf(idx, localISO()), n = st.streakNow(idx, T);
  let t;
  if (T.day.on && T.day.kind === 'words') t = d.written >= T.day.value ? `Today ${fmtN(d.written)} words written, past your ${targetName(T.day)} target` : `Today ${fmtN(d.written)} of ${fmtN(T.day.value)} words written`;
  else if (T.day.on) t = d.ms >= T.day.value * 60000 ? `Today ${st.dur(d.ms)}, past your ${targetName(T.day)} target` : `Today ${st.dur(d.ms)} of ${st.dur(T.day.value * 60000)}`;
  else t = `Today ${fmtN(d.written)} words written${d.ms >= 60000 ? ` in ${st.dur(d.ms)}` : ''}`;
  return t + (n > 1 ? ` · ${n}-day streak` : '');
}
function canGo(pid) { return pid === INBOX_ID || (app.projects || []).some((m) => m.id === pid && !m.deleted); }
function pickUp(rec) {
  const L = rec.last;
  const pid = L.pid || rec.projectId;
  if (!L || !pid) return;
  if (pid === INBOX_ID || L.inbox) { app.go(`#/ideas${L.id ? '/' + encodeURIComponent(L.id) : ''}`); return; }
  if (L.id) app.pendingFocus = { k: L.k === 'note' ? 'note' : L.k === 'scene' ? 'para' : 'section', id: L.id };
  app.go(`#/p/${pid}/${L.k === 'note' ? 'notebook' : 'script'}${L.id ? '/' + encodeURIComponent(L.id) : ''}`);
}
/** Session done: the numbers, sprint by sprint, where you wrote and where you stopped. Past sessions too. */
export function summary(rec, { past = false } = {}) {
  return log.load().then((l) => {
    const T = st.targetsOf(l), idx = st.dayIndex(l);
    const W = st.written(rec), C = st.cutOf(rec), hand = st.isHand(rec), pace = st.paceOf(rec);
    let api = null;
    const body = h('div.sess-done');
    // the headline: words written, then what that did to the page
    if (W || !hand) {
      const net = W - C;
      body.append(h('div.sd-big', h('div.n', fmtN(W)), h('div.l', W === 1 ? 'word written' : 'words written'),
        C ? h('div.sub', `${fmtN(C)} cut · ${net > 0 ? `${fmtN(net)} more on the page` : net < 0 ? `${fmtN(-net)} fewer on the page` : 'the page is the same length'}`) : null));
    } else body.append(h('div.sd-big', h('div.n', st.dur(rec.writeMs)), h('div.l', 'of writing, logged by hand')));
    const tiles = [[st.durShort(rec.writeMs), 'Writing'], [pace ? fmtN(pace) : '–', 'Words an hour']];
    if (Number.isFinite(rec.pages) && rec.pages) tiles.push([(rec.pages > 0 ? '+' : '') + st.fmtPages(rec.pages), Math.abs(rec.pages) > 1 ? 'Script pages' : 'Script page']);
    body.append(h(`div.sd-tiles.n${tiles.length}`, tiles.map(([v, k]) => h('div.sd-tile', h('div.v', v), h('div.k', k)))));
    // sprint by sprint, like splits
    const sp = (rec.sprints || []).filter(Boolean);
    if (sp.length > 1) {
      const top = Math.max(1, ...sp.map((x) => x.written || 0));
      const planned = rec.plan ? rec.plan.mins : 0;
      body.append(h('section.sd-sec', h('h4', 'Each sprint'), ...sp.map((x, i) => {
        const m = Math.round((x.ms || 0) / 60000);
        return h('div.sd-sprint', h('span.no', String(i + 1)),
          h('span.t', `${planned && m < planned ? `${m} of ${planned}` : m} min · ${fmtN(x.written)} written${x.cut ? ` · ${fmtN(x.cut)} cut` : ''}`),
          h('div.bar', { 'aria-hidden': 'true' }, h(`i${x.written && x.written === top ? '.top' : ''}`, { style: { width: Math.round(((x.written || 0) / top) * 100) + '%' } })));
      })));
    }
    // where you went, in the order you went there
    const places = (rec.places || []).filter((x) => x.written || x.cut);
    if (places.length) {
      body.append(h('section.sd-sec', h('h4', 'Where you wrote'),
        ...places.slice(0, 6).map((pl) => h('div.sd-place', h('span.w', placeLabel(pl, rec)), h(`span.t.${fontOf(pl.k)}`, placeTitle(pl)), h('span.n', pl.written ? `${fmtN(pl.written)} written` : `${fmtN(pl.cut)} cut`))),
        places.length > 6 ? h('div.small.muted', `and ${places.length - 6} more`) : null));
    }
    // where you stopped: the next session starts from here
    if (rec.last && rec.last.text) {
      const L = rec.last, pid = L.pid || rec.projectId;
      body.append(h('figure.sd-stop',
        h('figcaption', h('span.cap', 'Where you stopped', L.title ? ' · ' : '', L.title ? h(`span.${fontOf(L.k)}`, L.title) : null),
          canGo(pid) ? h('button.btn.ghost.sm.sd-go', { type: 'button', onclick: () => { api && api.close(); pickUp(rec); } }, 'Pick up here') : null),
        h(`blockquote.${fontOf(L.k)}`, L.cue ? h('span.cue', L.cue) : null, L.text)));
    }
    const lines = h('div.sd-lines');
    if (rec.plan && rec.plan.goal) lines.append(W >= rec.plan.goal ? h('p.ok', { html: icon('check', 'sm') }, `Goal of ${fmtN(rec.plan.goal)} words written: done.`) : h('p.muted', `${fmtN(rec.plan.goal - W)} words short of your goal. It all still counts.`));
    const record = st.recordFor(l, rec);
    if (record) lines.append(h('p.spark', { html: icon('star', 'sm') }, record));
    if (!past) lines.append(h('p.small.muted', todayLine(idx, T)));
    if (lines.childNodes.length) body.append(lines);
    // a note, for you
    const note = h('textarea.textarea.sd-note', { rows: 2, placeholder: 'A note: what you worked on, how it went', 'aria-label': 'Note' });
    note.value = rec.note || '';
    let wait = 0;
    const keepNote = () => { clearTimeout(wait); wait = 0; if ((rec.note || '') === note.value) return; rec.note = note.value; log.updateSession(rec.id, { note: note.value }).then(() => app.bus.emit('writing')); };
    note.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(keepNote, 500); });
    body.append(note);
    const when = rangeOf(rec.start, hand ? rec.start + (rec.writeMs || 0) : rec.end || rec.start);
    const sub = [rec.projectTitle || 'No story', hand ? 'logged by hand' : st.kindLabel(rec).toLowerCase(), past ? `${st.dayLabel(st.dayKey(rec.start))}, ${when}` : when].join(' · ');
    api = modal({
      title: past ? (hand ? 'Logged session' : 'Session') : 'Session done', sub, size: 'narrow', cls: 'session-modal.sess-done-modal', onClose: keepNote,
      body,
      foot: (a) => past
        ? foot(h('button.btn.ghost.danger', { html: icon('trash-2', 'sm') + 'Delete', onclick: async () => {
          const ok = await confirm({ title: 'Delete this session?', text: hand ? 'Its time and words come off your week.' : 'Its time comes off your week. The words you wrote that day still count.', ok: 'Delete', danger: true });
          if (!ok) return;
          await log.removeSession(rec.id); a.close(); app.bus.emit('writing'); toast('Session deleted.');
        } }), h('div.grow'), h('button.btn.primary', { onclick: () => a.close() }, 'Done'))
        : foot(h('button.btn', { onclick: () => { a.close(); sessionSheet(); } }, 'Another session'), h('button.btn.primary', { onclick: () => a.close() }, 'Done')),
    });
    return api;
  });
}

export async function stop() {
  const s = app.session; if (!s) return;
  const left = s.end - Date.now();
  if (s.plan.hold && left > 60000 && !(await confirm({ title: 'Stop early?', text: `${clock(left)} left in this session. Your words so far still count.`, ok: 'Stop', cancel: 'Keep writing' }))) return;
  finish(true);
}
function pause() {
  const s = app.session; if (!s) return;
  if (s.paused) { const d = Date.now() - s.paused; s.phaseEnd += d; s.end += d; s.phaseStart += d; s.paused = 0; keepAwake(); }
  else { s.paused = Date.now(); releaseWake(); }
  save(); tick();
}
function sessionMenu(anchor) {
  const s = app.session;
  const el = anchor || document.querySelector('.session-chip');
  const left = (s.paused || Date.now()) < s.phaseEnd ? s.phaseEnd - (s.paused || Date.now()) : 0;
  const head = s.phase === 'break' ? `Break · ${clock(left)} left` : `${clock(left)} left${s.plan.bursts > 1 ? ` · sprint ${s.burst} of ${s.plan.bursts}` : ''} · ${fmtN(liveWritten())} written${s.plan.goal ? ` of ${fmtN(s.plan.goal)}` : ''}`;
  const ringOnly = app.settings.sessionShow === 'ring';
  import('../ui/ui.js').then(({ menu }) => menu(el, [
    { heading: head },
    { label: s.paused ? 'Carry on' : 'Pause', icon: s.paused ? 'play' : 'pause', onClick: pause },
    s.phase === 'write' ? { label: 'Five more minutes', icon: 'plus', onClick: () => extend(5) } : { label: 'Skip the break', icon: 'chevron-right', onClick: skipBreak },
    { label: ringOnly ? 'Show the time' : 'Just the ring', icon: ringOnly ? 'eye' : 'eye-off', onClick: () => { app.settings.sessionShow = ringOnly ? 'minutes' : 'ring'; app.saveSettings(); app.bus.emit('session', app.session); } },
    { label: 'Stop the session', icon: 'square', danger: true, onClick: stop },
  ].filter(Boolean), { align: 'end' }));
}
function extend(n) { const s = app.session; if (!s) return; s.phaseEnd += n * 60000; s.end += n * 60000; save(); tick(); toast(`${n} more minutes.`, { timeout: 1800 }); }
function skipBreak() { const s = app.session; if (!s || s.phase !== 'break') return; s.phaseEnd = Date.now(); tick(); }

/* ---------------- the chip in the top bar ---------------- */
export function sessionChip() {
  const b = h('button.session-chip', { 'aria-label': 'Writing session' });
  const draw = () => {
    const s = app.session;
    b.classList.toggle('on', !!s);
    if (!s) { b.className = 'btn ghost icon sm session-chip'; b.removeAttribute('title'); b.dataset.tip = 'session'; b.setAttribute('aria-label', 'Start a writing session'); b.innerHTML = icon('timer'); return; }
    delete b.dataset.tip;
    b.className = `session-chip on${s.phase === 'break' ? ' brk' : ''}${s.paused ? ' paused' : ''}${app.settings.sessionShow === 'ring' ? ' ring-only' : ''}`;
    const total = s.phaseEnd - s.phaseStart, left = Math.max(0, s.paused ? s.phaseEnd - s.paused : s.phaseEnd - Date.now());
    const pct = Math.max(0, Math.min(1, 1 - left / total));
    const r = 8, c = 2 * Math.PI * r;
    // minutes, not ticking seconds: calmer (seconds only in the last minute)
    const t = s.paused ? 'Paused' : s.phase === 'break' ? `Break ${Math.ceil(left / 60000)}m` : left < 60000 ? `${Math.ceil(left / 1000)}s` : `${Math.ceil(left / 60000)}m`;
    b.setAttribute('aria-label', `Writing session: ${s.phase === 'break' ? 'break' : 'writing'}, ${Math.ceil(left / 60000)} minutes left`);
    b.innerHTML = `<svg class="ring" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="${r}" class="trk"/><circle cx="10" cy="10" r="${r}" class="val" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - pct)}"/></svg>${app.settings.sessionShow === 'ring' ? '' : `<span class="t">${t}</span>`}`;
  };
  b.addEventListener('click', () => (app.session ? sessionMenu(b) : sessionSheet()));
  const off = app.bus.on('session', draw);
  draw();
  b._off = off;
  return b;
}

/* ---------------- breaks ---------------- */
const RESTS = ['Stand up. Look at something far away.', 'Water. Shoulders down. Don’t reread yet.', 'Walk to the window and back.', 'Let the next line come to you. Don’t write it down yet.'];
function drawBreak() {
  const s = app.session;
  if (!s || s.phase !== 'break' || !s.plan.hold) { if (breakEl) { breakEl.remove(); breakEl = null; } return; }
  if (!breakEl) {
    breakEl = h('div.session-break', h('div.card',
      h('div.k', `Break · sprint ${s.burst} of ${s.plan.bursts} done`),
      h('div.t'),
      h('p', RESTS[(s.burst - 1) % RESTS.length]),
      h('div.row', { style: { justifyContent: 'center', gap: '8px' } }, h('button.btn', { onclick: () => stop() }, 'End session'), h('button.btn.primary', { onclick: skipBreak }, 'Back to writing'))));
    document.body.append(breakEl);
  }
  breakEl.querySelector('.t').textContent = clock(s.phaseEnd - (s.paused || Date.now()));
}

/* ---------------- sound and screen ---------------- */
function chime(kind = 1) {
  if (app.settings.sessionSound === false) return;
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const notes = kind === 2 ? [784, 659] : kind === 3 ? [659, 784, 988] : [659, 988];
    notes.forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t = ac.currentTime + i * 0.2;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.75);
    });
    setTimeout(() => ac.close().catch(() => {}), 2000);
  } catch {}
}
async function keepAwake() { try { if (navigator.wakeLock && !wake && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener?.('release', () => { wake = null; }); } } catch { wake = null; } }
function releaseWake() { try { wake && wake.release(); } catch {} wake = null; }

/* ---------------- your writing, at a glance (Library) ---------------- */
export function writingCard() {
  const box = h('div.writing-card');
  const open = () => app.go('#/writing');
  log.load().then((l) => {
    const idx = st.dayIndex(l), T = st.targetsOf(l);
    const todayIso = localISO();
    const today = st.dayOf(idx, todayIso).written;
    const week = st.weekOf(idx, st.mondayOf(todayIso)).written;
    const streak = st.streakNow(idx, T);
    const cells = h('div.heat', { role: 'img', 'aria-label': `Words written each day. ${fmtN(week)} this week.` });
    const max = Math.max(200, ...[...idx.values()].map((d) => d.written));
    // one column a week, today at the bottom right; as many weeks as the card has room for (up to two years)
    let shown = 0;
    const paint = (weeks) => {
      if (weeks === shown) return;
      shown = weeks;
      const days = weeks * 7;
      const start = new Date(); start.setDate(start.getDate() - (days - 1));
      cells.replaceChildren();
      for (let i = 0; i < days; i++) {
        const day = new Date(start); day.setDate(start.getDate() + i);
        const w = st.dayOf(idx, localISO(day)).written;
        const lv = !w ? 0 : w < max * 0.15 ? 1 : w < max * 0.4 ? 2 : w < max * 0.7 ? 3 : 4;
        cells.append(h(`i.l${lv}`, { title: `${fmtDate(day.getTime())}: ${fmtN(w)} words written` }));
      }
    };
    paint(53);
    const wrap = h('div.heat-wrap', cells);
    // the weeks fill the card edge to edge: the spacing between them takes up the last few pixels
    if (window.ResizeObserver) new ResizeObserver(([e]) => {
      const w = e.contentRect.width; if (!(w > 0)) return;
      const weeks = Math.max(8, Math.min(104, Math.floor((w + 3) / 12)));
      paint(weeks);
      cells.style.columnGap = weeks < 104 ? `${((w - weeks * 9) / (weeks - 1)).toFixed(2)}px` : '';
    }).observe(wrap);
    const last = (l.sessions || [])[0];
    const foot2 = h('div.wc-foot', h('span', `${fmtN(week)} written this week`), streak > 1 ? h('span', `${streak}-day streak`) : null, last ? h('span', `Last session ${fmtN(st.written(last))} written`) : null);
    // the card is the way into Your writing; the Session button starts one
    box.append(
      h('div.wc-head',
        h('button.wc-open', { type: 'button', onclick: open, 'aria-label': `Your writing: ${fmtN(today)} words written today. Open your weeks, streaks and sessions.` },
          h('div.k', 'Your writing', h('span.chev', { html: icon('chevron-right', 'sm') })), h('div.v', `${fmtN(today)}`, h('span', ' written today'))),
        h('button.btn.sm', { onclick: () => sessionSheet(), html: icon('timer') + 'Session' })),
      wrap, foot2);
    wrap.addEventListener('click', open);
    foot2.addEventListener('click', open);
  });
  return box;
}
