// How much you write, day by day, across every story: net words added, kept on this device.
// Fed by saves (each save adds the change in a story's word count), read by sessions, streaks and the Library.
import * as db from './db.js';
import { localISO } from './util.js';

const KEY = 'writing';
let cache = null, dirty = false, timer = null;

export async function load() {
  if (cache) return cache;
  try { cache = (await db.getKV(KEY)) || null; } catch { cache = null; }
  cache = { days: {}, sessions: [], ...(cache || {}) };
  return cache;
}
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
export async function addSession(s) {
  await load();
  cache.sessions = [s, ...(cache.sessions || [])].slice(0, 300);
  persist();
}
export function wordsOn(log, iso) { return Math.max(0, log.days[iso] || 0); }
/** Consecutive writing days up to today (today counts if you've written; otherwise from yesterday). */
export function streak(log, goal = 0) {
  const need = Math.max(50, goal || 0);
  const d = new Date();
  let n = 0;
  if (wordsOn(log, localISO(d)) < need) d.setDate(d.getDate() - 1);
  while (wordsOn(log, localISO(d)) >= need) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
export function weekWords(log) {
  const d = new Date(); let n = 0;
  for (let i = 0; i < 7; i++) { n += wordsOn(log, localISO(d)); d.setDate(d.getDate() - 1); }
  return n;
}
