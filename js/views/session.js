// Writing sessions: write for a set time, in one go or in bursts with breaks. Words count across the
// whole story while the clock runs. Quiet by default: a small timer in the corner (or just a ring), a soft
// chime, a toast at the end. "Hold me to it" is the only thing that hides the rest of the app.
import { h, uid, localISO, fmtDate } from '../core/util.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast, confirm } from '../ui/ui.js';
import { introBanner } from '../ui/tips.js';
import * as log from '../core/writinglog.js';

export const LENGTHS = [15, 25, 45, 60];
const KEY = 'tf-session';
const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60; return hh ? `${hh}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
const fmtN = (n) => Math.max(0, Math.round(n)).toLocaleString('en-GB');

let app = null, timer = null, wake = null, breakEl = null;

/* ---------------- state ---------------- */
function save() { try { if (app.session) localStorage.setItem(KEY, JSON.stringify(app.session)); else localStorage.removeItem(KEY); } catch {} }
/** Words written in this session so far: what's been saved, plus what's typed since the last save. */
export function liveWords() {
  const s = app && app.session;
  if (!s) return 0;
  const pending = app.project && app._wordsBase !== undefined ? log.projectWords(app.project) - app._wordsBase : 0;
  return s.saved + pending;
}
/** Called by the app on every save with the change in words. */
export function onWords(delta) { if (app && app.session) { app.session.saved += delta; save(); } }

export function installSessions(a) {
  app = a;
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && s.end > Date.now() - 6 * 3600e3) { app.session = s; run(); } } catch {}
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && app.session) { keepAwake(); tick(); } });
}

/* ---------------- the sheet to start one ---------------- */
const mins = (n) => (n >= 60 && n % 60 === 0 ? `${n / 60} h` : n > 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n} min`);
export function planLabel(p) {
  const total = p.bursts * p.mins + (p.bursts - 1) * p.brk;
  return p.bursts > 1 ? `${p.bursts} × ${p.mins} min, ${p.brk}-min breaks · about ${mins(total)}` : mins(p.mins);
}
export function sessionSheet() {
  if (app.session) { sessionMenu(); return; }
  const S = app.settings;
  const st = { mins: S.sessionMins || 25, bursts: S.sessionBursts || 1, brk: S.sessionBreak || 5, goal: S.sessionGoal || '', hold: !!S.sessionHold };
  const chips = h('div.row.session-lengths', { style: { gap: '6px', flexWrap: 'wrap' } });
  const minsIn = h('input.input', { type: 'number', min: 1, max: 600, value: String(st.mins), 'aria-label': 'Minutes', style: { width: '76px' } });
  const burstsRow = h('div.row', { style: { gap: '6px', flexWrap: 'wrap' } });
  const brkIn = h('input.input', { type: 'number', min: 1, max: 60, value: String(st.brk), 'aria-label': 'Break minutes', style: { width: '64px' } });
  const brkRow = h('label.row.small', { style: { gap: '8px' } }, 'with', brkIn, 'minute breaks');
  const goalIn = h('input.input', { type: 'number', min: 0, step: 50, placeholder: 'None', value: st.goal ? String(st.goal) : '', style: { width: '110px' } });
  const hold = h('input.switch', { type: 'checkbox', checked: st.hold || null });
  const summary = h('div.small.muted');
  const draw = () => {
    chips.innerHTML = '';
    for (const n of LENGTHS) chips.append(h(`button.chip${st.mins === n ? '.on' : ''}`, { onclick: () => { st.mins = n; minsIn.value = String(n); draw(); } }, mins(n)));
    chips.append(h('label.row.small', { style: { gap: '6px', marginLeft: '4px' } }, minsIn, 'min'));
    burstsRow.innerHTML = '';
    for (const n of [1, 2, 3, 4]) burstsRow.append(h(`button.chip${st.bursts === n ? '.on' : ''}`, { onclick: () => { st.bursts = n; draw(); } }, n === 1 ? 'Once' : `${n} times`));
    brkRow.style.display = st.bursts > 1 ? '' : 'none';
    // the total only says something when there's more than one burst or a goal
    summary.textContent = st.bursts > 1 || st.goal ? planLabel(st) + (st.goal ? ` · goal ${fmtN(st.goal)} words` : '') : '';
    summary.style.display = summary.textContent ? '' : 'none';
  };
  minsIn.addEventListener('input', () => { st.mins = Math.max(1, Math.min(600, Math.round(+minsIn.value || 0))) || st.mins; draw(); });
  brkIn.addEventListener('input', () => { st.brk = Math.max(1, Math.min(60, Math.round(+brkIn.value || 0))) || st.brk; draw(); });
  goalIn.addEventListener('input', () => { st.goal = Math.max(0, Math.round(+goalIn.value || 0)) || ''; draw(); });
  hold.addEventListener('change', () => { st.hold = hold.checked; });
  draw();
  const field = (label, ...kids) => h('div.field', h('label', label), ...kids);
  modal({
    title: 'Writing session', size: 'narrow', cls: 'session-modal',
    body: h('div.col', { style: { gap: '14px' } }, introBanner(app, 'session'),
      field('How long', chips),
      field('Repeat', burstsRow, brkRow),
      field('Word goal (optional)', goalIn),
      h('label.check-row', { style: { gap: '10px', padding: 0 } }, h('div.grow', h('div', { style: { fontWeight: 650 } }, 'Hold me to it'), h('div.small.muted', 'Hides everything but the page while each burst runs.')), hold),
      summary),
    foot: (api) => foot(h('div.left.small.muted', streakLine()), h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { html: icon('play') + 'Start', onclick: () => {
      Object.assign(S, { sessionMins: st.mins, sessionBursts: st.bursts, sessionBreak: st.brk, sessionGoal: st.goal || '', sessionHold: st.hold }); app.saveSettings();
      api.close();
      start({ bursts: st.bursts, mins: st.mins, brk: st.bursts > 1 ? st.brk : 0, goal: +st.goal || 0, hold: st.hold });
    } })),
  });
}
let logCache = null;
function streakLine() {
  const el = h('span');
  log.load().then((l) => { logCache = l; const n = log.streak(l, app.settings.goal); const today = log.wordsOn(l, localISO()); el.textContent = `Today ${fmtN(today)} words${n ? ` · ${n}-day streak` : ''}`; });
  return el;
}

/* ---------------- running ---------------- */
function start(plan) {
  const now = Date.now();
  app.session = { id: uid('w'), start: now, plan, burst: 1, phase: 'write', phaseStart: now, phaseEnd: now + plan.mins * 60000, end: now + (plan.bursts * plan.mins + (plan.bursts - 1) * plan.brk) * 60000, saved: 0, writeMs: 0, projectId: app.project?.id || null, projectTitle: app.project?.title || '' };
  save();
  run();
  chime(1);
  toast(plan.bursts > 1 ? `Burst 1 of ${plan.bursts}: ${plan.mins} minutes. The timer’s in the corner.` : `${plan.mins} minutes. The timer’s in the corner.`, { timeout: 2600 });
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
      s.writeMs += s.phaseEnd - s.phaseStart;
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
  if (s.phase === 'write' && !s.paused) s.writeMs += Math.min(Date.now(), s.phaseEnd) - s.phaseStart;
  if (app.dirty) await app.save();
  const words = Math.max(0, liveWords());
  const rec = { id: s.id, start: s.start, end: Date.now(), plan: s.plan, words, writeMs: s.writeMs, bursts: s.phase === 'write' ? s.burst : s.burst, early, projectId: s.projectId, projectTitle: s.projectTitle };
  app.session = null; save();
  releaseWake();
  applyHold();
  if (breakEl) { breakEl.remove(); breakEl = null; }
  app.bus.emit('session', null);
  await log.addSession(rec);
  if (!early) chime(3);
  toast(`${early ? 'Session stopped' : 'Session done'}: ${fmtN(words)} words in ${Math.max(1, Math.round(rec.writeMs / 60000))} min.`, { timeout: 8000, action: 'Summary', onAction: () => summary(rec) });
}
function summary(rec) {
  log.load().then((l) => {
    const mins = Math.max(1, Math.round(rec.writeMs / 60000));
    const pace = Math.round(rec.words / (rec.writeMs / 3600000 || 1));
    const today = log.wordsOn(l, localISO());
    const streak = log.streak(l, app.settings.goal);
    const met = rec.plan.goal && rec.words >= rec.plan.goal;
    modal({
      title: rec.early ? 'Session stopped' : 'Session done', size: 'narrow', cls: 'session-modal',
      body: h('div.session-sum',
        h('div.big', fmtN(rec.words), h('span', ' words')),
        h('div.stat-row', ...[[`${mins} min`, 'Writing'], [rec.writeMs > 120000 ? `${fmtN(pace)}/h` : '–', 'Pace'], [`${rec.bursts} of ${rec.plan.bursts}`, rec.plan.bursts > 1 ? 'Bursts' : 'Sprint']].map(([v, l2]) => h('div.stat', h('div.v', v), h('div.l', l2)))),
        rec.plan.goal ? h('p', { style: { textAlign: 'center', margin: '6px 0 0', color: met ? 'var(--ok)' : 'var(--ink-3)' } }, met ? `Goal of ${fmtN(rec.plan.goal)} words: done.` : `${fmtN(rec.plan.goal - rec.words)} words short of your goal. It still counts.`) : null,
        h('p.small.muted', { style: { textAlign: 'center', margin: '10px 0 0' } }, `Today: ${fmtN(today)} words${streak ? ` · ${streak}-day streak` : ''}`)),
      foot: (api) => foot(h('button.btn', { onclick: () => { api.close(); sessionSheet(); } }, 'Another'), h('button.btn.primary', { onclick: () => api.close() }, 'Done')),
    });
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
  const head = s.phase === 'break' ? `Break · ${clock(left)} left` : `${clock(left)} left${s.plan.bursts > 1 ? ` · burst ${s.burst} of ${s.plan.bursts}` : ''} · ${fmtN(liveWords())} words${s.plan.goal ? ` of ${fmtN(s.plan.goal)}` : ''}`;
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
    if (!s) { b.className = 'btn ghost icon sm session-chip'; b.removeAttribute('title'); b.dataset.tip = 'session'; b.innerHTML = icon('timer'); return; }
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
      h('div.k', `Break · burst ${s.burst} of ${s.plan.bursts} done`),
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
  log.load().then((l) => {
    const today = log.wordsOn(l, localISO());
    const week = log.weekWords(l);
    const streak = log.streak(l, app.settings.goal);
    const cells = h('div.heat', { role: 'img', 'aria-label': `Words written each day. ${fmtN(week)} this week.` });
    const max = Math.max(200, ...Object.values(l.days).map((v) => v || 0));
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
        const w = log.wordsOn(l, localISO(day));
        const lv = !w ? 0 : w < max * 0.15 ? 1 : w < max * 0.4 ? 2 : w < max * 0.7 ? 3 : 4;
        cells.append(h(`i.l${lv}`, { title: `${fmtDate(day.getTime())}: ${fmtN(w)} words` }));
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
    box.append(
      h('div.wc-head', h('div', h('div.k', 'Your writing'), h('div.v', `${fmtN(today)}`, h('span', ' words today'))),
        h('button.btn.sm', { onclick: () => sessionSheet(), html: icon('timer') + 'Session' })),
      wrap,
      h('div.wc-foot', h('span', `${fmtN(week)} this week`), streak ? h('span', `${streak}-day streak`) : null, last ? h('span', `Last session ${fmtN(last.words)} words`) : null));
  });
  return box;
}
