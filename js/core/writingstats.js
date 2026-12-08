// Your writing, worked out from the writing log: days, weeks, targets, streaks, a usual week, the time of
// day you write best, personal bests and stories. Pure arithmetic: no screen, no storage. Weeks start on Monday.
import { localISO } from './util.js';

export const DEFAULT_TARGETS = { day: { on: false, kind: 'time', value: 30 }, week: { on: false, kind: 'words', value: 5000 }, streak: 'write', restDay: true };
export function targetsOf(log) {
  const t = log.targets || {};
  return { ...DEFAULT_TARGETS, ...t, day: { ...DEFAULT_TARGETS.day, ...(t.day || {}) }, week: { ...DEFAULT_TARGETS.week, ...(t.week || {}) } };
}

/* ---------------- one session ---------------- */
// sessions from before words were counted both ways have only the net change
export const written = (s) => Math.max(0, s.written ?? s.words ?? 0) || 0;
export const cutOf = (s) => Math.max(0, s.cut || 0);
export const isHand = (s) => s.kind === 'hand';
export const paceOf = (s) => (s.writeMs >= 10 * 60000 && written(s) ? Math.round(written(s) / (s.writeMs / 3600000)) : 0);

/* ---------------- days ---------------- */
export const dayKey = (ts) => localISO(new Date(ts));
export function addDays(iso, n) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return localISO(d); }
export function mondayOf(iso) { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return localISO(d); }

/**
 * Every day with anything in it: { written, cut, ms, sessions, hand }. Words come from each install's day counts
 * (this one's, and any brought in from other devices), added together. Sessions logged by hand bring their own
 * words, and so do timed sessions from a device whose day counts never came here (a single story's backup).
 */
export function dayIndex(log) {
  const map = new Map();
  const get = (k) => { let v = map.get(k); if (!v) map.set(k, (v = { written: 0, cut: 0, ms: 0, sessions: 0, hand: false })); return v; };
  const others = log.others && typeof log.others === 'object' ? log.others : {};
  for (const blk of [log, ...Object.values(others)]) {
    for (const [k, v] of Object.entries((blk && blk.wr) || {})) if (v > 0) get(k).written += v;
    for (const [k, v] of Object.entries((blk && blk.ct) || {})) if (v > 0) get(k).cut += v;
  }
  for (const s of log.sessions || []) {
    const d = get(dayKey(s.start));
    d.ms += s.writeMs || 0; d.sessions++;
    const counted = !s.dev || s.dev === log.me || others[s.dev];
    if (isHand(s)) d.hand = true;
    if (isHand(s) || !counted) { d.written += written(s); d.cut += cutOf(s); }
  }
  return map;
}
const EMPTY = { written: 0, cut: 0, ms: 0, sessions: 0, hand: false };
export const dayOf = (idx, iso) => idx.get(iso) || EMPTY;
/** A day you wrote at all: fifty words either way, ten minutes in a session, or something logged by hand. */
export const wroteOn = (d) => !!d && (d.written + d.cut >= 50 || d.ms >= 10 * 60000 || d.hand);
export function metDay(d, day) { if (!d || !day) return false; return day.kind === 'words' ? d.written >= day.value : d.ms >= day.value * 60000; }
export const amountOf = (d, kind) => (kind === 'words' ? d.written : d.ms / 60000);

/* ---------------- weeks ---------------- */
export function weekOf(idx, monday) {
  const w = { written: 0, cut: 0, ms: 0, sessions: 0, days: [] };
  for (let i = 0; i < 7; i++) { const k = addDays(monday, i); const d = dayOf(idx, k); w.days.push({ iso: k, ...d }); w.written += d.written; w.cut += d.cut; w.ms += d.ms; w.sessions += d.sessions; }
  return w;
}
/** Your typical week over the last four: the middle of them, once there are two weeks behind you. */
export function usualWeek(idx, monday) {
  const keys = [...idx.keys()].filter((k) => { const d = idx.get(k); return d.written || d.cut || d.ms; }).sort();
  if (!keys.length || keys[0] > addDays(monday, -14)) return null;
  const weeks = [];
  for (let i = 1; i <= 4; i++) { const m = addDays(monday, -7 * i); if (addDays(m, 6) < keys[0]) break; weeks.push(weekOf(idx, m)); }
  if (weeks.length < 2) return null;
  const mid = (f) => { const v = weeks.map(f).sort((a, b) => a - b); const n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; };
  return { written: mid((w) => w.written), cut: mid((w) => w.cut), ms: mid((w) => w.ms), sessions: mid((w) => w.sessions) };
}

/* ---------------- streaks ---------------- */
function counter(idx, T) { return T.streak === 'target' && T.day.on ? (k) => metDay(idx.get(k), T.day) : (k) => wroteOn(idx.get(k)); }
/** Days in a row up to today (today counts once it does; until then the streak runs to yesterday). */
export function streakNow(idx, T, today = localISO()) {
  const counts = counter(idx, T);
  let day = counts(today) ? today : addDays(today, -1), n = 0;
  const rested = new Set();
  for (let i = 0; i < 20000; i++) {
    if (counts(day)) n++;
    else if (T.restDay && n > 0 && !rested.has(mondayOf(day))) rested.add(mondayOf(day));
    else if (T.restDay && n === 0 && day === addDays(today, -1) && !rested.has(mondayOf(day))) rested.add(mondayOf(day)); // yesterday off
    else break;
    day = addDays(day, -1);
  }
  return n;
}
export function streakBest(idx, T, today = localISO()) {
  const keys = [...idx.keys()].sort();
  if (!keys.length) return { n: 0, end: '' };
  const counts = counter(idx, T);
  let best = { n: 0, end: '' }, run = 0, rested = new Set();
  for (let day = keys[0]; day <= today; day = addDays(day, 1)) {
    if (counts(day)) { run++; if (run > best.n) best = { n: run, end: day }; }
    else if (day === today) break; // today isn't over
    else if (T.restDay && run > 0 && !rested.has(mondayOf(day))) rested.add(mondayOf(day));
    else { run = 0; rested = new Set(); }
  }
  return best;
}

/* ---------------- the time of day you write best ---------------- */
export const BUCKETS = [
  // 24-hour, like every time in the app
  { label: '6–9', name: 'early in the morning', span: 'between 06:00 and 09:00' },
  { label: '9–12', name: 'in the morning', span: 'between 09:00 and noon' },
  { label: '12–15', name: 'at lunchtime', span: 'between noon and 15:00' },
  { label: '15–18', name: 'in the afternoon', span: 'between 15:00 and 18:00' },
  { label: '18–21', name: 'in the evening', span: 'between 18:00 and 21:00' },
  { label: '21–24', name: 'late at night', span: 'between 21:00 and midnight' },
  { label: '0–6', name: 'after midnight', span: 'between midnight and 06:00' },
];
const bucketOf = (ts) => { const hr = new Date(ts).getHours(); return hr < 6 ? 6 : Math.floor((hr - 6) / 3); };
/** Words written an hour in each part of the day, once there's enough to say: { rows, best, slow } or null. */
export function bestTime(sessions) {
  const rows = BUCKETS.map((b) => ({ ...b, ms: 0, written: 0, n: 0 }));
  for (const s of sessions) { if (!(s.writeMs >= 5 * 60000) || !written(s)) continue; const r = rows[bucketOf(s.start)]; r.ms += s.writeMs; r.written += written(s); r.n++; }
  const enough = rows.filter((r) => r.ms >= 20 * 60000);
  if (rows.reduce((a, r) => a + r.n, 0) < 3 || rows.reduce((a, r) => a + r.ms, 0) < 60 * 60000 || !enough.length) return null;
  for (const r of rows) r.pace = r.ms >= 20 * 60000 ? Math.round(r.written / (r.ms / 3600000)) : 0;
  const best = enough.reduce((a, r) => (r.pace > a.pace ? r : a));
  const slow = enough.length > 1 ? enough.reduce((a, r) => (r.pace < a.pace ? r : a)) : null;
  // the small hours only show once you've written in them
  return { rows: rows[6].n ? rows : rows.slice(0, 6), best, slow: slow && slow !== best ? slow : null };
}

/* ---------------- personal bests ---------------- */
export function bests(log, idx, T) {
  const out = [];
  const pick = (list, f) => list.reduce((a, s) => (f(s) > (a ? f(a) : 0) ? s : a), null);
  const ss = log.sessions || [];
  const long = pick(ss, (s) => s.writeMs || 0);
  if (long && long.writeMs >= 60000) out.push({ id: 'long', label: 'Longest session', ms: long.writeMs, at: long.start });
  const most = pick(ss, written);
  if (most && written(most)) out.push({ id: 'most', label: 'Most written in a session', words: written(most), at: most.start });
  let day = null;
  for (const [k, d] of idx) if (d.written > (day ? day.written : 0)) day = { k, written: d.written };
  if (day) out.push({ id: 'day', label: 'Most written in a day', words: day.written, at: new Date(day.k + 'T12:00:00').getTime() });
  const fast = pick(ss.filter((s) => s.writeMs >= 15 * 60000), paceOf);
  if (fast && paceOf(fast)) out.push({ id: 'pace', label: 'Best pace', pace: paceOf(fast), at: fast.start });
  const st = streakBest(idx, T);
  if (st.n > 1) out.push({ id: 'streak', label: 'Longest streak', days: st.n, at: new Date(st.end + 'T12:00:00').getTime() });
  return out;
}
/** Whether a session just set a record, and which one is worth saying (one at most). */
export function recordFor(log, rec) {
  const others = (log.sessions || []).filter((s) => s.id !== rec.id);
  if (others.length < 3) return ''; // too early for records to mean anything
  if (written(rec) > Math.max(0, ...others.map(written))) return 'The most you’ve written in a session.';
  const p = rec.writeMs >= 15 * 60000 ? paceOf(rec) : 0;
  const ps = others.filter((s) => s.writeMs >= 15 * 60000).map(paceOf);
  if (p && ps.length >= 3 && p > Math.max(...ps)) return 'Your best pace yet.';
  if (rec.writeMs > Math.max(0, ...others.map((s) => s.writeMs || 0)) && rec.writeMs >= 20 * 60000) return 'Your longest session yet.';
  return '';
}

/* ---------------- stories ---------------- */
export function storiesIn(sessions, from, to) {
  const map = new Map();
  for (const s of sessions) {
    if (s.start < from || s.start >= to) continue;
    const key = s.projectId || 'none:' + (s.projectTitle || '');
    let r = map.get(key);
    if (!r) map.set(key, (r = { id: s.projectId || null, title: s.projectTitle || '', ms: 0, written: 0, cut: 0, pages: 0, script: false }));
    r.ms += s.writeMs || 0; r.written += written(s); r.cut += cutOf(s);
    if (Number.isFinite(s.pages)) { r.pages += s.pages; r.script = true; }
  }
  return [...map.values()].sort((a, b) => b.ms - a.ms || b.written - a.written);
}

/* ---------------- words for numbers ---------------- */
export const fmtN = (n) => Math.round(n || 0).toLocaleString('en-GB');
/** 52 min, 1 h 12 min, 2 h */
export function dur(ms) { const m = Math.max(0, Math.round((ms || 0) / 60000)); const hh = Math.floor(m / 60), mm = m % 60; return hh ? `${hh} h${mm ? ` ${mm} min` : ''}` : `${m} min`; }
/** 52 min, 3 h 05: for tiles */
export function durShort(ms) { const m = Math.max(0, Math.round((ms || 0) / 60000)); const hh = Math.floor(m / 60), mm = m % 60; return hh ? `${hh} h ${String(mm).padStart(2, '0')}` : `${m} min`; }
const EIGHTHS = ['', '⅛', '¼', '⅜', '½', '⅝', '¾', '⅞'];
/** Script pages in eighths: 2⅛, ⅜, −1¼ */
export function fmtPages(x) {
  const e = Math.round(Math.abs(x) * 8), whole = Math.floor(e / 8), part = EIGHTHS[e % 8];
  return (x < 0 && e ? '−' : '') + (whole || !part ? String(whole) : '') + part;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 14 Nov, or Nov 2025 for another year */
export function shortDate(ts, now = new Date()) { const d = new Date(ts); return d.getFullYear() === now.getFullYear() ? `${d.getDate()} ${MON[d.getMonth()]}` : `${MON[d.getMonth()]} ${d.getFullYear()}`; }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Today, Yesterday, Monday (this past week), or Wednesday 9 December */
export function dayLabel(iso, today = localISO()) {
  if (iso === today) return 'Today';
  if (iso === addDays(today, -1)) return 'Yesterday';
  const d = new Date(iso + 'T12:00:00');
  if (iso > addDays(today, -7)) return DAYS[d.getDay()];
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''}`;
}
/** Monday 7 to Sunday 13 December */
export function weekLabel(monday) {
  const a = new Date(monday + 'T12:00:00'), b = new Date(addDays(monday, 6) + 'T12:00:00');
  return a.getMonth() === b.getMonth() ? `Monday ${a.getDate()} to Sunday ${b.getDate()} ${MONTHS[b.getMonth()]}` : `Monday ${a.getDate()} ${MONTHS[a.getMonth()]} to Sunday ${b.getDate()} ${MONTHS[b.getMonth()]}`;
}
/** 21:45: the 24-hour clock the rest of the app uses (websites can't read the phone's own 12- or 24-hour setting) */
export const clockOf = (ts) => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** one sprint, or a set */
export const kindLabel = (s) => (isHand(s) ? 'By hand' : (s.bursts || 1) > 1 ? `${s.bursts} sprints` : 'Sprint');
