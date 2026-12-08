// How much you write, day by day, across every story: words written and words cut (each save compared with the
// one before), the net change, writing sessions (timed, or logged by hand) and your targets. Fed by saves and
// sessions; read by Your writing, the Library and the session screens.
// Backups carry it. Each install keeps its own day counts under its own id, and counts brought in from another
// device (or from this one before it was re-added) are kept apart by theirs, so a day you wrote on both the
// iPhone and the iPad adds up, and restoring the same backup twice never counts anything twice.
import * as db from './db.js';
import { localISO } from './util.js';

const KEY = 'writing';
const KEEP = 3000; // sessions kept: years of them, a few hundred bytes each
let cache = null, dirty = false, timer = null;

export async function load() {
  if (cache) return cache;
  try { cache = (await db.getKV(KEY)) || null; } catch { cache = null; }
  cache = { days: {}, sessions: [], ...(cache || {}) };
  // words written and cut started with Your writing: until then, each day's net words stand in for what you wrote
  if (!cache.wr) { cache.wr = {}; for (const [k, v] of Object.entries(cache.days)) if (v > 0) cache.wr[k] = v; persist(); }
  if (!cache.ct) cache.ct = {};
  if (!cache.others || typeof cache.others !== 'object') cache.others = {};
  if (!cache.me) { cache.me = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); persist(); }
  return cache;
}
export const deviceId = async () => (await load()).me;
function persist() {
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(async () => { if (!dirty) return; dirty = false; try { await db.setKV(KEY, cache); } catch (e) { console.warn('writing log', e); } }, 1500);
}
export async function flush() { if (dirty && cache) { dirty = false; clearTimeout(timer); await db.setKV(KEY, cache).catch(() => {}); } }

/** Words in a story: notes, manuscript and script. */
export function projectWords(p) {
  if (!p) return 0;
  let n = 0;
  for (const x of p.notes || []) if (!x.deleted) n += x.words || 0;
  for (const s of p.manuscript?.sections || []) n += s.words || 0;
  for (const para of p.script || []) for (const r of para.r || []) n += (r.t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) || []).length;
  return n;
}
/** Add a net change in words to today. */
export async function addWords(delta) {
  if (!delta) return;
  await load();
  const k = localISO();
  cache.days[k] = (cache.days[k] || 0) + delta;
  persist();
}
/** Words written and cut today, by a save (or a quick note from the Library). */
export async function addFlow(written, cut) {
  if (!written && !cut) return;
  await load();
  const k = localISO();
  if (written) cache.wr[k] = (cache.wr[k] || 0) + written;
  if (cut) cache.ct[k] = (cache.ct[k] || 0) + cut;
  persist();
}

/* ---------------- sessions ---------------- */
const order = (list) => list.sort((a, b) => (b.start || 0) - (a.start || 0)).slice(0, KEEP);
export async function addSession(s) {
  await load();
  if (!s.dev) s.dev = cache.me; // which install it was written on: its words are in that install's day counts
  cache.sessions = order([s, ...(cache.sessions || []).filter((x) => x.id !== s.id)]);
  persist();
}
export async function updateSession(id, patch) {
  await load();
  const s = cache.sessions.find((x) => x.id === id);
  if (!s) return null;
  Object.assign(s, patch);
  if ('start' in patch) cache.sessions = order(cache.sessions);
  persist();
  return s;
}
export async function removeSession(id) {
  await load();
  const before = cache.sessions.length;
  cache.sessions = cache.sessions.filter((x) => x.id !== id);
  if (cache.sessions.length !== before) persist();
}
export async function setTargets(t) { await load(); cache.targets = t; persist(); }

/* ---------------- backups ---------------- */
/** Everything, for a full backup; one story's sessions, for that story's backup. */
export async function exportLog(projectId) {
  const l = await load();
  if (projectId) return { sessions: l.sessions.filter((s) => s.projectId === projectId) };
  return JSON.parse(JSON.stringify(l));
}
// one install's day counts into another's: each day keeps the larger count, so the same counts coming in twice
// (a backup restored again, or this install's own counts coming home in another device's backup) never double
const DAY = /^\d{4}-\d\d-\d\d$/;
function fold(into, from) {
  for (const f of ['days', 'wr', 'ct']) {
    const src = from && from[f]; if (!src || typeof src !== 'object') continue;
    const dst = (into[f] = into[f] || {});
    for (const [k, v] of Object.entries(src)) if (DAY.test(k) && Number.isFinite(v)) dst[k] = f === 'days' ? (Math.abs(v) > Math.abs(dst[k] || 0) ? v : dst[k] || 0) : Math.max(dst[k] || 0, v);
  }
}
/**
 * Bring a backup's history in. Its install's day counts are kept under that install's id, and added to the others
 * when the days are counted; sessions join by id; targets come over only if none are set here.
 */
export async function mergeLog(inc, idMap = new Map()) {
  if (!inc || typeof inc !== 'object') return 0;
  await load();
  const safeId = (id) => (typeof id === 'string' && /^[\w-]{1,40}$/.test(id) ? id : null);
  const blockFor = (id) => (id === cache.me ? cache : (cache.others[id] = cache.others[id] || { days: {}, wr: {}, ct: {} }));
  if (inc.days || inc.wr || inc.ct) fold(blockFor(safeId(inc.me) || 'earlier'), inc);
  for (const [id, blk] of Object.entries(inc.others && typeof inc.others === 'object' ? inc.others : {})) if (safeId(id)) fold(blockFor(id), blk);
  const have = new Set(cache.sessions.map((s) => s.id));
  let added = 0;
  for (const s of inc.sessions || []) {
    if (!s || typeof s !== 'object' || typeof s.id !== 'string' || !Number.isFinite(s.start) || have.has(s.id)) continue;
    // where it was written: a session from before sessions said so belongs to the install the backup came from
    cache.sessions.push({ ...s, dev: safeId(s.dev) || safeId(inc.me) || undefined, projectId: idMap.get(s.projectId) || s.projectId || null });
    have.add(s.id); added++;
  }
  cache.sessions = order(cache.sessions);
  if (inc.targets && !cache.targets) cache.targets = inc.targets;
  persist();
  return added;
}

/* ---------------- old readers (net words) ---------------- */
export function wordsOn(log, iso) { return Math.max(0, log.days[iso] || 0); }
