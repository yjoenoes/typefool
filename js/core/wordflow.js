// Words written and words cut. Each save is compared with the text as it was at the last save, so
// rewriting counts as work, not as a loss. A story is read as a few streams (the script, the manuscript,
// each note): the totals come from the stream as a whole, so splitting or joining scenes counts only the
// heading you typed, and the places you wrote in (a scene, a chapter or poem, a note) share those totals.
// Only counts and one short line leave this file; the text it compares stays in memory.
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
export const tokens = (s) => (s ? s.match(WORD) || [] : []);

/** Words added and removed between two lists of words: the fewest that turn one into the other. */
export function diffWords(a, b) {
  const n = a.length, m = b.length;
  let i = 0;
  while (i < n && i < m && a[i] === b[i]) i++;
  let j = 0;
  while (j < n - i && j < m - i && a[n - 1 - j] === b[m - 1 - j]) j++;
  const A = n - i - j, B = m - i - j;
  if (!A || !B) return { added: B, removed: A };
  const d = editDistance(a, i, n - j, b, i, m - j, 800);
  if (d < 0) return { added: B, removed: A }; // a rewrite too big to untangle: all of it counts
  const same = (A + B - d) / 2;
  return { added: B - same, removed: A - same };
}
// Myers' shortest edit (insertions plus deletions) between a[a0, a1) and b[b0, b1); -1 past max
function editDistance(a, a0, a1, b, b0, b1, max) {
  const n = a1 - a0, m = b1 - b0;
  max = Math.min(max, n + m);
  const off = max + 1, v = new Int32Array(2 * max + 3);
  for (let d = 0; d <= max; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[a0 + x] === b[b0 + y]) { x++; y++; }
      v[off + k] = x;
      if (x >= n && y >= m) return d;
    }
  }
  return -1;
}

const runText = (para) => (para.r || []).map((r) => r.t || '').join('');
const firstLine = (s) => String(s || '').split('\n').map((x) => x.trim()).find(Boolean) || '';
const short = (s, n = 60) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : s);

/** Where words live in a story, stream by stream, in order: [{ stream, key, k, id, title, text, types? }]. */
export function placesOf(p) {
  const out = [];
  let cur = null;
  const flush = () => { if (cur) { cur.text = cur.lines.join('\n'); out.push(cur); } };
  for (const para of p.script || []) {
    const t = runText(para);
    if (para.t === 'scene' || !cur) {
      flush();
      const head = para.t === 'scene';
      cur = { stream: 'script', key: 's' + (head ? para.id : 'top'), k: 'scene', id: head ? para.id : '', title: head ? t.trim() : '', lines: [], types: [] };
    }
    cur.lines.push(t); cur.types.push(para.t);
  }
  flush();
  for (const s of p.manuscript?.sections || []) out.push({ stream: 'manuscript', key: 'm' + s.id, k: 'section', id: s.id, title: (s.title || '').trim(), text: s.text || '' });
  for (const n of p.notes || []) if (!n.deleted) out.push({ stream: 'n' + n.id, key: 'n' + n.id, k: 'note', id: n.id, title: short((n.title || '').trim() || firstLine(n.text)), text: n.text || '' });
  return out;
}

/* ---------------- the last line you wrote ---------------- */
/** The sentence around the end of what changed between two texts, for "where you stopped". */
export function lineAt(was, now, types) {
  let pre = 0;
  const lim = Math.min(was.length, now.length);
  while (pre < lim && was[pre] === now[pre]) pre++;
  let suf = 0;
  while (suf < lim - pre && was[was.length - 1 - suf] === now[now.length - 1 - suf]) suf++;
  const end = Math.max(pre, now.length - suf); // where the new text stops
  const at = Math.max(0, end - 1);
  const start = now.lastIndexOf('\n', at - 1) + 1;
  let stop = now.indexOf('\n', at); if (stop < 0) stop = now.length;
  if (now[at] === '\n') stop = at;
  const para = now.slice(start, stop);
  const lineNo = now.slice(0, start).split('\n').length - 1;
  // the sentence the change ends in, with the one before it when it's very short
  const off = Math.min(para.length, Math.max(0, end - start));
  const bits = para.match(/[^.!?…]+(?:[.!?…]+["'”’)]*\s*|$)/g) || [para];
  let pos = 0, idx = 0;
  for (let i = 0; i < bits.length; i++) { if (off <= pos + bits[i].length) { idx = i; break; } pos += bits[i].length; idx = i; }
  let text = bits[idx] || '';
  if (text.trim().length < 24 && idx > 0) text = bits[idx - 1] + text;
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) text = para.replace(/\s+/g, ' ').trim();
  if (text.length > 180) text = '…' + text.slice(-178).replace(/^\S*\s/, '');
  let cue = '';
  // dialogue: who's speaking
  if (types && /^(dialogue|paren)$/.test(types[lineNo] || '')) {
    const lines = now.split('\n');
    for (let i = lineNo - 1; i >= 0; i--) { if (types[i] === 'character') { cue = lines[i].replace(/\s*\(.*\)\s*$/, '').trim(); break; } if (!/^(dialogue|paren)$/.test(types[i] || '')) break; }
  }
  return { text, cue };
}

/* ---------------- the tracker: what each save added and took away ---------------- */
let base = null, pid = null, lastAt = 0;
const keep = (list) => new Map(list.map((u) => [u.key, u]));

/** Start counting from the story as it is now (opening it, or another window's copy taking over). */
export function reset(p) { pid = p ? p.id : null; base = p ? keep(placesOf(p)) : null; lastAt = Date.now(); }

// Faster than anyone types or dictates (six words a second, with room for a burst): more than this in one
// save is a paste, an import or a replace-all, which isn't writing. If it also took away a lot, the text was
// swapped wholesale (a restored version), so neither side counts.
const typedAtMost = (secs) => 60 + 6 * secs;

// largest-remainder rounding, so the places add up to the stream's totals exactly
function share(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!sum || !total) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - Math.floor(r), i]).sort((x, y) => y[0] - x[0]).forEach(([, i]) => { if (left > 0) { out[i]++; left--; } });
  return out;
}

/**
 * What changed since the last save: { written, cut, where: [{ key, k, id, title, written, cut }], last }.
 * With peek, the count is taken without moving on (a running total between saves).
 */
export function take(p, { peek = false } = {}) {
  if (!p) return null;
  if (p.id !== pid || !base) { if (!peek) reset(p); return null; }
  const now = placesOf(p);
  const was = base;
  const cap = typedAtMost(Math.max(1, (Date.now() - lastAt) / 1000));
  const streams = new Map();
  const add = (u, side) => { let s = streams.get(u.stream); if (!s) streams.set(u.stream, (s = { name: u.stream, old: [], now: [] })); s[side].push(u); };
  for (const u of was.values()) add(u, 'old');
  for (const u of now) add(u, 'now');
  let written = 0, cut = 0, last = null, lastSize = 0;
  const where = [];
  for (const s of streams.values()) {
    // a note that's gone altogether was deleted or filed elsewhere: tidying, not cutting
    if (s.name[0] === 'n' && !s.now.length) continue;
    // the stretch of places that differ: same places in the same order before and after it are skipped
    let f = 0;
    while (f < s.old.length && f < s.now.length && s.old[f].key === s.now[f].key && s.old[f].text === s.now[f].text) f++;
    let e = 0;
    while (e < s.old.length - f && e < s.now.length - f && s.old[s.old.length - 1 - e].key === s.now[s.now.length - 1 - e].key && s.old[s.old.length - 1 - e].text === s.now[s.now.length - 1 - e].text) e++;
    const oldMid = s.old.slice(f, s.old.length - e), nowMid = s.now.slice(f, s.now.length - e);
    if (!oldMid.length && !nowMid.length) continue;
    const total = diffWords(tokens(oldMid.map((u) => u.text).join('\n')), tokens(nowMid.map((u) => u.text).join('\n')));
    if (total.added > cap) { total.added = 0; if (total.removed > 200) total.removed = 0; }
    if (!total.added && !total.removed) continue; // spacing and punctuation only, or a paste
    // place by place, to say where; then scaled to the stream's totals
    const byKey = new Map(oldMid.map((u) => [u.key, u]));
    const rows = [];
    for (const u of nowMid) {
      const o = byKey.get(u.key); byKey.delete(u.key);
      const d = diffWords(tokens(o ? o.text : ''), tokens(u.text));
      if (d.added || d.removed) rows.push({ u, o, ...d });
    }
    for (const o of byKey.values()) { const n = tokens(o.text).length; if (n) rows.push({ u: o, o, added: 0, removed: n, gone: true }); }
    const wa = share(total.added, rows.map((r) => r.added)), wr = share(total.removed, rows.map((r) => r.removed));
    rows.forEach((r, i) => {
      if (!wa[i] && !wr[i]) return;
      where.push({ key: r.u.key, k: r.u.k, id: r.u.id, title: r.u.title, written: wa[i], cut: wr[i] });
      if (wa[i] && !r.gone && wa[i] >= lastSize) { lastSize = wa[i]; last = { k: r.u.k, id: r.u.id, title: r.u.title, ...lineAt(r.o ? r.o.text : '', r.u.text, r.u.types) }; }
    });
    written += total.added; cut += total.removed;
  }
  if (!peek) { base = keep(now); lastAt = Date.now(); }
  return { written, cut, where, last: last && last.text ? last : null };
}
