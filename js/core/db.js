// On-device storage (IndexedDB). Everything stays on this device; nothing is sent anywhere.

const DB_NAME = 'typefool';
const DB_VERSION = 3;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('index')) db.createObjectStore('index', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('snapshots')) { const s = db.createObjectStore('snapshots', { keyPath: 'id' }); s.createIndex('project', 'projectId'); }
      if (!db.objectStoreNames.contains('files')) { const f = db.createObjectStore('files', { keyPath: 'id' }); f.createIndex('project', 'projectId'); }
      // earlier versions of each note, kept apart from the project so saving stays quick
      if (!db.objectStoreNames.contains('notehist')) { const n = db.createObjectStore('notehist', { keyPath: 'id' }); n.createIndex('note', 'noteId'); n.createIndex('project', 'projectId'); }
    };
    req.onsuccess = () => { const db = req.result; db.onversionchange = () => db.close(); resolve(db); };
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Storage is busy. Close other Type Fool windows and try again.'));
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Storage transaction aborted'));
    const r = fn(t);
    if (r && typeof r.then === 'function') r.then((v) => { result = v; }); else result = r;
  }));
}
const req2p = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export function metaOf(p) {
  return {
    id: p.id, title: p.title, kind: p.kind, color: p.color, logline: p.story?.logline || '', created: p.created, updated: p.updated,
    deleted: p.deleted || null, stats: p.stats || {}, special: p.special || null, cover: p.cover || null, lastBackup: p.lastBackup || 0, opened: p.opened || 0,
  };
}

export async function listProjects() {
  return tx(['index'], 'readonly', (t) => req2p(t.objectStore('index').getAll()));
}
export async function loadProject(id) { return tx(['projects'], 'readonly', (t) => req2p(t.objectStore('projects').get(id))); }
/**
 * Save a story. Every save bumps its revision, and a save of real writing (loud) also marks loudRev.
 * If another window on this device saved real writing after this copy was loaded, the save is refused
 * (unless forced), so two windows can't silently overwrite each other. Bookkeeping saved elsewhere
 * (a note opened, a backup date) never blocks a save. Resolves to { ok, rev } or { conflict, theirs }.
 */
export async function saveProject(p, { force = false, loud = true } = {}) {
  const r = await tx(['projects', 'index'], 'readwrite', (t) => new Promise((resolve, reject) => {
    const store = t.objectStore('projects');
    const g = store.get(p.id);
    g.onerror = () => reject(g.error);
    g.onsuccess = () => {
      const cur = g.result, have = p.rev || 0, stored = (cur && cur.rev) || 0;
      const theirLoud = cur ? (cur.loudRev ?? stored) : 0;
      if (!force && theirLoud > have) { resolve({ conflict: true, theirs: cur }); return; }
      p.rev = Math.max(have, stored) + 1;
      p.loudRev = loud ? p.rev : Math.max(p.loudRev || 0, theirLoud);
      store.put(p); t.objectStore('index').put(metaOf(p));
      resolve({ ok: true, rev: p.rev });
    };
  }));
  if (r && r.ok) announce({ k: 'saved', pid: p.id, rev: r.rev, loud });
  return r;
}
/* other windows of Type Fool on this device hear about each save, so they never work from a stale copy */
const chan = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('typefool') : null;
const listeners = new Set();
function announce(m) { try { chan && chan.postMessage(m); } catch {} }
if (chan) chan.onmessage = (e) => { for (const f of listeners) { try { f(e.data); } catch (err) { console.warn(err); } } };
/** Hear saves made in other windows: fn({ k: 'saved', pid, rev }). */
export function onOtherWindow(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export async function purgeProject(id) {
  const snaps = await listSnapshots(id);
  const files = await listFiles(id);
  const hist = await listNoteVersions({ projectId: id });
  return tx(['projects', 'index', 'snapshots', 'files', 'notehist'], 'readwrite', (t) => {
    t.objectStore('projects').delete(id); t.objectStore('index').delete(id);
    for (const s of snaps) t.objectStore('snapshots').delete(s.id);
    for (const f of files) t.objectStore('files').delete(f.id);
    for (const v of hist) t.objectStore('notehist').delete(v.id);
  });
}
export async function getKV(key) { return tx(['kv'], 'readonly', (t) => req2p(t.objectStore('kv').get(key))); }
export async function setKV(key, value) { return tx(['kv'], 'readwrite', (t) => { t.objectStore('kv').put(value, key); }); }

export async function saveSnapshot(s) { return tx(['snapshots'], 'readwrite', (t) => { t.objectStore('snapshots').put(s); }); }
export async function listSnapshots(projectId) {
  return tx(['snapshots'], 'readonly', (t) => req2p(t.objectStore('snapshots').index('project').getAll(projectId))).then((a) => (a || []).sort((x, y) => y.created - x.created));
}
export async function getSnapshot(id) { return tx(['snapshots'], 'readonly', (t) => req2p(t.objectStore('snapshots').get(id))); }
export async function deleteSnapshot(id) { return tx(['snapshots'], 'readwrite', (t) => { t.objectStore('snapshots').delete(id); }); }

export async function allProjects() { return tx(['projects'], 'readonly', (t) => req2p(t.objectStore('projects').getAll())); }

export async function persistStatus() {
  const s = { persisted: false, usage: 0, quota: 0, supported: !!(navigator.storage && navigator.storage.persist) };
  try { if (navigator.storage?.persisted) s.persisted = await navigator.storage.persisted(); } catch {}
  try { if (navigator.storage?.estimate) { const e = await navigator.storage.estimate(); s.usage = e.usage || 0; s.quota = e.quota || 0; } } catch {}
  return s;
}
export async function requestPersist() { try { return navigator.storage?.persist ? await navigator.storage.persist() : false; } catch { return false; } }

/* ---------- attachments: images, audio, PDFs and documents kept as blobs ---------- */
// Some browsers can't keep a Blob in IndexedDB (private windows, some WebKit builds): the bytes are kept
// instead, and turned back into a Blob on the way out, so callers always get rec.blob.
export async function putFile(rec) {
  try { return await tx(['files'], 'readwrite', (t) => { t.objectStore('files').put(rec); return rec.id; }); }
  catch (e) {
    if (!(rec.blob instanceof Blob)) throw e || new Error('Couldn’t store the file.');
    const bytes = await rec.blob.arrayBuffer();
    const { blob, ...meta } = rec;
    return tx(['files'], 'readwrite', (t) => { t.objectStore('files').put({ ...meta, bytes, btype: blob.type || rec.type || '' }); return rec.id; });
  }
}
const withBlob = (r) => { if (r && !r.blob && r.bytes) r.blob = new Blob([r.bytes], { type: r.btype || r.type || '' }); return r; };
export async function getFile(id) { return tx(['files'], 'readonly', (t) => req2p(t.objectStore('files').get(id))).then(withBlob); }
export async function deleteFile(id) { return tx(['files'], 'readwrite', (t) => { t.objectStore('files').delete(id); }); }
export async function listFiles(projectId) { return tx(['files'], 'readonly', (t) => req2p(t.objectStore('files').index('project').getAll(projectId))).then((a) => (a || []).map(withBlob)); }

/* note history */
export async function putNoteVersion(v) { return tx(['notehist'], 'readwrite', (t) => { t.objectStore('notehist').put(v); }); }
export async function deleteNoteVersion(id) { return tx(['notehist'], 'readwrite', (t) => { t.objectStore('notehist').delete(id); }); }
export async function listNoteVersions({ noteId, projectId } = {}) {
  return tx(['notehist'], 'readonly', (t) => req2p(noteId ? t.objectStore('notehist').index('note').getAll(noteId) : t.objectStore('notehist').index('project').getAll(projectId)))
    .then((a) => (a || []).sort((x, y) => y.at - x.at));
}
