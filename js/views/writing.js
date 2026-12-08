// Your writing: the week at a glance, targets, streaks, the time of day you write best, personal bests,
// stories and every session, like the activity page of a running app. Opened from the Library's
// "Your writing" card. Sessions come from the timer; writing done away from the app can be logged by hand.
import { h, uid, localISO } from '../core/util.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast, segmented, emptyState } from '../ui/ui.js';
import * as log from '../core/writinglog.js';
import * as st from '../core/writingstats.js';
import { summary, sessionSheet } from './session.js';
import { INBOX_ID } from '../core/model.js';

const fmtN = st.fmtN;
const minsText = (have, want) => (want < 60 && have < 60 ? `${Math.round(have)} of ${want} min` : `${st.dur(have * 60000)} of ${st.dur(want * 60000)}`);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pagesText = (x) => `script ${x > 0 ? '+' : ''}${st.fmtPages(x)} ${Math.abs(x) > 1 ? 'pages' : 'page'}`;

export default {
  mount(app, host) {
    const root = h('div.writing-view');
    host.append(root);
    let shown = 30;
    const render = async () => {
      const l = await log.load();
      const keep = root.scrollTop;
      root.replaceChildren(page(app, l, { shown, more: () => { shown += 30; render(); } }));
      root.scrollTop = keep;
    };
    render();
    const offs = [app.bus.on('writing', render), app.bus.on('library', render)];
    const wake = () => { if (document.visibilityState === 'visible') render(); }; // a new day, or a save from another window
    document.addEventListener('visibilitychange', wake);
    return { destroy() { offs.forEach((off) => off && off()); document.removeEventListener('visibilitychange', wake); } };
  },
};

function page(app, l, { shown, more }) {
  const today = localISO(), monday = st.mondayOf(today);
  const T = st.targetsOf(l), idx = st.dayIndex(l);
  const sessions = l.sessions || [];
  const week = st.weekOf(idx, monday), usual = st.usualWeek(idx, monday);
  const anything = sessions.length || [...idx.values()].some((d) => d.written || d.cut);
  const a = h('div.wv-col.wv-a'), b = h('div.wv-col.wv-b');
  const wrap = h('div.wv', a, b);
  a.append(h('header.wv-head', h('h2', 'This week', h('span.dot', '.')), h('p', st.weekLabel(monday))), targetsCard(app, T, idx, today, week));
  if (!anything) {
    wrap.classList.add('solo');
    a.append(h('section.wv-card.wv-empty', emptyState({
      icon: 'timer', title: 'Nothing here yet',
      text: 'Start a session from the timer at the top of any story, write, and stop when you’re done. Writing you did somewhere else can be logged by hand. Your weeks, streaks and best times show up here.',
      actions: [h('button.btn.primary', { onclick: () => sessionSheet(), html: icon('timer') + 'Start a session' }), h('button.btn', { onclick: () => logSheet(app), html: icon('plus') + 'Log by hand' })],
    })));
    return wrap;
  }
  // the week in four numbers, against a usual week
  const tile = (v, k, u) => h('div.wv-tile', h('div.v', v), h('div.k', k), u != null ? h('div.u', `usual ${u}`) : null);
  a.append(h('div.wv-tiles',
    tile(st.durShort(week.ms), 'Time writing', usual && st.durShort(usual.ms)),
    tile(fmtN(week.written), 'Words written', usual && fmtN(usual.written)),
    tile(fmtN(week.cut), 'Words cut', usual && fmtN(usual.cut)),
    tile(fmtN(week.sessions), 'Sessions', usual && fmtN(usual.sessions))));
  if (usual) a.append(h('p.wv-note', 'Usual is your typical week over the last four.'));
  a.append(chart(T, week, today));
  // streaks
  const n = st.streakNow(idx, T), best = st.streakBest(idx, T);
  const upTo = week.days.findIndex((d) => d.iso === today) + 1;
  const onTarget = T.day.on ? week.days.slice(0, upTo).filter((d) => st.metDay(d, T.day)).length : week.days.slice(0, upTo).filter(st.wroteOn).length;
  a.append(h('div.wv-tiles.two',
    tile(n === 1 ? '1 day' : `${n} days`, 'Streak', best.n > n ? `best ${best.n}` : null),
    h('div.wv-tile', h('div.v', `${onTarget} of ${upTo}`), h('div.k', T.day.on ? 'Days on target' : 'Writing days'), h('div.u', 'so far this week'))));
  a.append(bestTimeCard(sessions));
  // records and stories, then every session
  const bests = st.bests(l, idx, T);
  if (bests.length) b.append(h('section.wv-card.wv-list', h('h3.wv-k', 'Personal bests'),
    ...bests.map((x) => h('div.wv-li', h('span.l', x.label), h('span.v', x.ms != null ? st.dur(x.ms) : x.words != null ? `${fmtN(x.words)} words` : x.pace != null ? `${fmtN(x.pace)} an hour` : `${x.days} days`), h('span.d', st.shortDate(x.at))))));
  const from = new Date(); from.setDate(1); from.setHours(0, 0, 0, 0);
  const to = new Date(from); to.setMonth(to.getMonth() + 1);
  const stories = st.storiesIn(sessions, from.getTime(), to.getTime());
  if (stories.length) {
    const metas = new Map((app.projects || []).map((m) => [m.id, m]));
    b.append(h('section.wv-card.wv-list', h('h3.wv-k', 'Stories this month'), ...stories.map((s) => {
      const m = s.id && metas.get(s.id);
      const title = s.id === INBOX_ID ? 'Ideas' : (m && m.title) || s.title || 'No story';
      const bits = [st.dur(s.ms), `${fmtN(s.written)} written`, `${fmtN(s.cut)} cut`];
      if (s.script && s.pages) bits.push(pagesText(s.pages));
      return h('div.wv-story', h('i.dot', { style: { background: `var(--c-${(m && m.color) || 'blue'})` } }), h('div', h('div.t', title), h('div.s', bits.join(' · '))));
    })));
  }
  b.append(sessionsList(app, sessions, shown, more));
  return wrap;
}

/* ---------------- targets ---------------- */
function targetsCard(app, T, idx, today, week) {
  const box = h('section.wv-card.wv-targets', h('div.wv-row', h('h3.wv-k', 'Targets'), h('button.btn.link.sm', { type: 'button', onclick: () => targetsSheet(app) }, T.day.on || T.week.on ? 'Change' : 'Set one')));
  if (!T.day.on && !T.week.on) { box.append(h('p.wv-quiet', 'A daily or weekly target, in time or words written, if you want one. They’re only for you.')); return box; }
  const row = (label, have, t) => {
    const met = have >= t.value;
    // once it's met, say so plainly: "1 h 21 min, past 45 min" reads better than "1 h 21 min of 45 min"
    const text = t.kind === 'words' ? (met ? `${fmtN(have)} words written, past ${fmtN(t.value)}` : `${fmtN(have)} of ${fmtN(t.value)} words written`) : met ? `${st.dur(have * 60000)}, past ${st.dur(t.value * 60000)}` : minsText(have, t.value);
    return h('div.wv-target', h('div.wv-row', h('span.l', label), h('span.v', text)),
      h('div.wv-bar', { role: 'progressbar', 'aria-label': `${label}: ${text}`, 'aria-valuemin': '0', 'aria-valuemax': String(t.value), 'aria-valuenow': String(Math.min(t.value, Math.round(have))) },
        h(`i${met ? '.met' : ''}`, { style: { width: Math.min(100, (have / t.value) * 100) + '%' } })));
  };
  if (T.day.on) box.append(row('Today', st.amountOf(st.dayOf(idx, today), T.day.kind), T.day));
  if (T.week.on) box.append(row('This week', T.week.kind === 'words' ? week.written : week.ms / 60000, T.week));
  return box;
}

/* ---------------- the week, day by day ---------------- */
function chart(T, week, today) {
  const words = T.day.on && T.day.kind === 'words';
  const vals = week.days.map((d) => (words ? d.written : d.ms / 60000));
  const target = T.day.on ? T.day.value : 0;
  const top = Math.max(target * 1.3, ...vals, words ? 300 : 30) * 1.06;
  const fmt = (v) => (words ? `${fmtN(v)} words` : st.dur(v * 60000));
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const plot = h('div.wv-plot', { role: 'img', 'aria-label': `${words ? 'Words written' : 'Time writing'} each day this week: ${week.days.map((d, i) => `${names[i]} ${fmt(vals[i])}`).join(', ')}.` });
  if (target) plot.append(h('div.wv-line', { style: { bottom: (target / top) * 100 + '%' } }));
  week.days.forEach((d, i) => {
    const v = vals[i], met = target && v >= target;
    plot.append(h(`div.wv-colm${d.iso === today ? '.today' : ''}${d.iso > today ? '.later' : ''}`, { title: `${names[i]}: ${fmt(v)}` },
      h(`i${!v ? '.zero' : met ? '.met' : ''}`, { style: { height: v ? Math.max(3, (v / top) * 100) + '%' : '' } })));
  });
  return h('section.wv-card.wv-chart',
    h('div.wv-row', h('h3.wv-k', words ? 'Words written' : 'Time writing'), target ? h('span.wv-legend', h('i'), words ? `${fmtN(target)} a day` : `${st.dur(target * 60000)} a day`) : null),
    plot,
    h('div.wv-days', { 'aria-hidden': 'true' }, ...'MTWTFSS'.split('').map((x, i) => h(`span${week.days[i].iso === today ? '.today' : ''}`, x))));
}

/* ---------------- the time of day you write best ---------------- */
function bestTimeCard(sessions) {
  const bt = st.bestTime(sessions);
  const box = h('section.wv-card.wv-best', h('h3.wv-k', 'Your best time'));
  if (!bt) { box.append(h('p.wv-quiet', 'After a few timed sessions, this shows the time of day you write fastest.')); return box; }
  const top = Math.max(...bt.rows.map((r) => r.pace || 0), 1);
  box.append(h('p.wv-say', `You write fastest ${bt.best.name}.`),
    h('div.wv-hours', { style: { '--n': bt.rows.length }, 'aria-hidden': 'true' }, ...bt.rows.map((r) => h('div.wv-colm', h(`i${r === bt.best ? '.met' : !r.pace ? '.zero' : ''}`, { style: { height: r.pace ? Math.max(4, (r.pace / top) * 100) + '%' : '' } })))),
    h('div.wv-hlabels', { style: { '--n': bt.rows.length }, 'aria-hidden': 'true' }, ...bt.rows.map((r) => h(`span${r === bt.best ? '.on' : ''}`, r.label))),
    h('p.wv-quiet', `${cap(bt.best.span)} you average ${fmtN(bt.best.pace)} words written an hour${bt.slow ? `, against ${fmtN(bt.slow.pace)} ${bt.slow.name}` : ''}.`));
  return box;
}

/* ---------------- every session ---------------- */
function lineOf(s) {
  const bits = [st.dur(s.writeMs)], W = st.written(s), C = st.cutOf(s), pace = st.paceOf(s);
  if (W || !st.isHand(s)) bits.push(`${fmtN(W)} written`);
  if (C) bits.push(`${fmtN(C)} cut`);
  if (Number.isFinite(s.pages) && s.pages) bits.push(pagesText(s.pages));
  else if (pace) bits.push(`${fmtN(pace)} an hour`);
  return bits.join(' · ');
}
function sessionsList(app, sessions, shown, more) {
  const box = h('section.wv-sessions', h('div.wv-row', h('h3.wv-k', 'Sessions'), h('button.btn.sm', { type: 'button', onclick: () => logSheet(app), html: icon('plus', 'sm') + 'Log by hand' })));
  if (!sessions.length) { box.append(h('p.wv-quiet', 'No sessions yet. The timer at the top of any story starts one.')); return box; }
  const metas = new Map((app.projects || []).map((m) => [m.id, m]));
  let day = '', group = null;
  for (const s of sessions.slice(0, shown)) {
    const k = st.dayKey(s.start);
    if (k !== day) { day = k; group = h('div.wv-day', h('h4', st.dayLabel(k))); box.append(group); }
    const m = s.projectId && metas.get(s.projectId);
    const title = s.projectId === INBOX_ID ? 'Ideas' : (m && m.title) || s.projectTitle || 'No story';
    group.append(h('button.wv-sess', { type: 'button', onclick: () => summary(s, { past: true }) },
      h('div.top', h('span.t', title), h('span.kind', st.kindLabel(s)), h('span.at', st.clockOf(s.start))),
      h('div.s', lineOf(s)),
      s.note ? h('div.n', s.note) : null));
  }
  if (sessions.length > shown) box.append(h('button.btn.wv-more', { type: 'button', onclick: more }, `Show ${Math.min(30, sessions.length - shown)} more`));
  return box;
}

/* ---------------- log by hand ---------------- */
const two = (n) => String(n).padStart(2, '0');
export function logSheet(app) {
  log.load().then((l) => {
    const stories = (app.projects || []).filter((m) => !m.deleted && m.id !== INBOX_ID).sort((x, y) => (y.updated || 0) - (x.updated || 0));
    const open = app.project && app.project.id !== INBOX_ID ? app.project.id : '';
    const pick = open || (l.sessions[0] && l.sessions[0].projectId) || (stories[0] && stories[0].id) || '';
    const story = h('select.select', { 'aria-label': 'Story' }, ...stories.map((m) => h('option', { value: m.id }, m.title || 'Untitled')), h('option', { value: INBOX_ID }, 'Ideas'), h('option', { value: '' }, 'No story'));
    story.value = [...story.options].some((o) => o.value === pick) ? pick : '';
    const now = new Date();
    let len = 30;
    const at = new Date(now.getTime() - len * 60000); at.setMinutes(Math.floor(at.getMinutes() / 5) * 5);
    const dayIn = h('input.input', { type: 'date', value: localISO(now), max: localISO(now), 'aria-label': 'Day' });
    const timeIn = h('input.input', { type: 'time', value: `${two(at.getHours())}:${two(at.getMinutes())}`, step: 300, 'aria-label': 'Started' });
    const lenOut = h('output.tg-val', { 'aria-live': 'polite' });
    const step = (d) => { len = Math.max(5, Math.min(600, len + d * (len + d * 5 > 120 ? 15 : 5))); lenOut.textContent = st.dur(len * 60000); };
    step(0);
    const num = (label) => h('input.input', { type: 'number', inputmode: 'numeric', min: 0, step: 10, placeholder: 'Optional', 'aria-label': label });
    const wIn = num('Words written'), cIn = num('Words cut');
    const note = h('textarea.textarea', { rows: 2, placeholder: 'Optional: where, what, how it went', 'aria-label': 'Note' });
    const field = (label, ...kids) => h('div.field', h('label', label), ...kids);
    modal({
      title: 'Log by hand', sub: 'For writing you did away from the app: on paper, on a train, in another app.', size: 'narrow', cls: 'log-modal',
      body: h('div.col', { style: { gap: '14px' } },
        field('Story', story),
        h('div.grid-2', field('Day', dayIn), field('Started', timeIn)),
        field('How long', h('div.stepper', h('button.btn.icon', { type: 'button', 'aria-label': 'Less time', onclick: () => step(-1), html: icon('minus') }), lenOut, h('button.btn.icon', { type: 'button', 'aria-label': 'More time', onclick: () => step(1), html: icon('plus') }))),
        h('div.grid-2', field('Words written', wIn), field('Words cut', cIn)),
        field('Note', note),
        h('p.small.muted', { style: { margin: 0 } }, 'Only the time is needed. Words, if you know them, count toward your day and your week.')),
      foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: async () => {
        const [y, mo, d] = (dayIn.value || localISO()).split('-').map(Number);
        const [hh, mm] = (timeIn.value || '12:00').split(':').map(Number);
        const start = new Date(y, mo - 1, d, hh || 0, mm || 0).getTime();
        if (!Number.isFinite(start)) { toast('That day or time doesn’t look right.'); return; }
        if (start > Date.now() + 60000) { toast('That’s later than now. Pick a time that’s already happened.'); return; }
        const W = Math.max(0, Math.round(+wIn.value || 0)), C = Math.max(0, Math.round(+cIn.value || 0));
        const sel = story.value, m = stories.find((x) => x.id === sel);
        await log.addSession({ id: uid('w'), kind: 'hand', start, end: start + len * 60000, writeMs: len * 60000, written: W, cut: C, words: W - C, bursts: 1, projectId: sel || null, projectTitle: sel === INBOX_ID ? 'Ideas' : m ? m.title || 'Untitled' : '', note: note.value.trim() });
        api.close();
        app.bus.emit('writing');
        toast(`Logged ${st.dur(len * 60000)}${W ? ` and ${fmtN(W)} words` : ''}.`);
      } }, 'Save')),
    });
  });
}

/* ---------------- targets ---------------- */
const STARTS = { day: { time: 30, words: 500 }, week: { time: 300, words: 5000 } };
function stepOf(key, kind, v, dir) {
  const up = dir > 0;
  if (kind === 'time') { if (key === 'day') return v < 60 || (v === 60 && !up) ? 5 : v < 180 || (v === 180 && !up) ? 15 : 30; return v < 600 || (v === 600 && !up) ? 30 : 60; }
  if (key === 'day') return v < 1000 || (v === 1000 && !up) ? 50 : v < 3000 || (v === 3000 && !up) ? 100 : 250;
  return v < 5000 || (v === 5000 && !up) ? 250 : v < 20000 || (v === 20000 && !up) ? 500 : 1000;
}
const LIMITS = { day: { time: [5, 720], words: [50, 20000] }, week: { time: [30, 4200], words: [250, 200000] } };
export function targetsSheet(app) {
  log.load().then((l) => {
    const T = JSON.parse(JSON.stringify(st.targetsOf(l)));
    const streakOpts = h('div.col', { style: { gap: '4px' } });
    const card = (key, title) => {
      const t = T[key];
      const val = h('output.tg-val', { 'aria-live': 'polite' });
      const hint = h('p.small.muted', { style: { margin: 0 } });
      const body = h('div.tg-body');
      const sw = h('input.switch', { type: 'checkbox', checked: t.on || null, 'aria-label': `${title}: on or off` });
      const draw = () => {
        val.textContent = t.kind === 'words' ? `${fmtN(t.value)} words` : st.dur(t.value * 60000);
        hint.textContent = t.kind === 'words' ? 'Words written, not the net change, so editing counts too.' : 'Time with the timer running, or logged by hand.';
        body.classList.toggle('off', !t.on);
        body.querySelectorAll('button').forEach((x) => { x.disabled = !t.on; });
        drawStreak();
      };
      const move = (dir) => { const [lo, hi] = LIMITS[key][t.kind]; t.value = Math.max(lo, Math.min(hi, t.value + dir * stepOf(key, t.kind, t.value, dir))); draw(); };
      sw.addEventListener('change', () => { t.on = sw.checked; draw(); });
      body.append(segmented([{ id: 'time', label: 'Time' }, { id: 'words', label: 'Words written' }], t.kind, (v) => { t.kind = v; t.value = STARTS[key][v]; draw(); }),
        h('div.stepper', h('button.btn.icon', { type: 'button', 'aria-label': 'Less', onclick: () => move(-1), html: icon('minus') }), val, h('button.btn.icon', { type: 'button', 'aria-label': 'More', onclick: () => move(1), html: icon('plus') })),
        hint);
      setTimeout(draw);
      return h('section.tg-card', h('label.tg-head', h('span', title), sw), body);
    };
    const radio = (id, label) => { const r = h('input', { type: 'radio', name: 'tg-streak', value: id, checked: T.streak === id || null }); r.addEventListener('change', () => { if (r.checked) T.streak = id; }); return h('label.tg-opt', r, h('span', label)); };
    const rest = h('input', { type: 'checkbox', checked: T.restDay || null });
    rest.addEventListener('change', () => { T.restDay = rest.checked; });
    const byTarget = radio('target', 'Every day you reach the daily target');
    streakOpts.append(radio('write', 'Every day you write at all'), byTarget, h('label.tg-opt', rest, h('span', 'One day off a week doesn’t break it')));
    function drawStreak() {
      const inp = byTarget.querySelector('input');
      inp.disabled = !T.day.on;
      byTarget.classList.toggle('off', !T.day.on);
      if (!T.day.on && T.streak === 'target') { T.streak = 'write'; streakOpts.querySelector('input[value="write"]').checked = true; }
    }
    modal({
      title: 'Targets', sub: 'Set one, both or neither. They’re only for you.', size: 'narrow', cls: 'targets-modal',
      body: h('div.col', { style: { gap: '12px' } }, card('day', 'Each day'), card('week', 'Each week'),
        h('fieldset.tg-streak', h('legend', 'A streak counts'), streakOpts),
        h('p.small.muted', { style: { margin: 0 } }, 'Targets show as bars on Your writing, and as a line when a session ends. No reminders, no badges.')),
      foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: async () => { await log.setTargets(T); api.close(); app.bus.emit('writing'); } }, 'Save')),
    });
  });
}
