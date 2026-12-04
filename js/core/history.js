// Earlier versions of notes, kept on the device in their own store. A version is saved when you
// leave a note you changed, every few minutes while you keep writing, and before anything else
// (a writing-partner answer, a restore) changes it. Old versions thin out to one a day.
import * as db from './db.js';
import { uid } from './util.js';

const KEEP_RECENT = 7 * 864e5;
const MAX = 60;

/** Save a version of a note as it is now (or as `html` if given). */
export async function saveVersion(projectId, note, { html = note.html, text = note.text, words = note.words, at = Date.now(), why = '' } = {}) {
  if (!note || !projectId) return;
  const list = await db.listNoteVersions({ noteId: note.id });
  if (list[0] && list[0].html === html) return; // nothing new
  await db.putNoteVersion({ id: uid('v'), projectId, noteId: note.id, at, html, text, words: words || 0, why });
  await thin(note.id);
}
/** Keep everything from the last week; before that, the last version of each day; never more than MAX. */
async function thin(noteId) {
  const list = await db.listNoteVersions({ noteId });
  const now = Date.now();
  const keep = new Set();
  const days = new Set();
  for (const v of list) {
    if (now - v.at < KEEP_RECENT) { keep.add(v.id); continue; }
    const d = new Date(v.at); const k = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!days.has(k)) { days.add(k); keep.add(v.id); }
  }
  let kept = list.filter((v) => keep.has(v.id));
  const drop = list.filter((v) => !keep.has(v.id)).concat(kept.slice(MAX));
  for (const v of drop) await db.deleteNoteVersion(v.id);
}
export const versions = (noteId) => db.listNoteVersions({ noteId });
export const projectVersions = (projectId) => db.listNoteVersions({ projectId });
