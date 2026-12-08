// Getting work in and out: export & share, import, backups. Everything is produced on this device.
import { logEvent } from './core/activity.js';
import { exportLog, mergeLog } from './core/writinglog.js';
import { h, esc, uid, fmtDate, localISO, safeName, deliverFile, pickFiles, readFile, sanitize, plain, wordCount, isIOS, canShareFiles, defaultDeviceName, relTime } from './core/util.js';
import { stripTags } from './core/text.js';
import { newProject, migrate, INBOX_ID, paraText, scenesOf, cardForScene, cueIndex, characterForCue, STATUSES, DECISION_STATES, KINDS, syncCards, noteTitle, formatOf, manuscriptWords, newSection, unitsOf, placesLabel } from './core/model.js';
import { parseHeading, baseCue, looksLikeScene } from './script/elements.js';
import { layoutScript, layoutTitlePage, eighthsLabel, titleFromFields } from './script/layout.js';
import { importFDX, exportFDX } from './formats/fdx.js';
import { importFountain, exportFountain } from './formats/fountain.js';
import { makePDF, scriptToPdfPages } from './formats/pdf.js';
import { scriptToDocx, blocksToDocx, docxToHTML, manuscriptToDocx } from './formats/docx.js';
import { manuscriptPages, manuscriptText } from './formats/manuscript.js';
import { importENEX, markdownToHTML, textToHTML, htmlToMarkdown } from './formats/notes-import.js';
import * as db from './core/db.js';
import { icon } from './ui/icons.js';
import { modal, foot, toast, confirm } from './ui/ui.js';

const MIME = { pdf: 'application/pdf', fdx: 'application/octet-stream', fountain: 'text/plain', txt: 'text/plain', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', csv: 'text/csv', md: 'text/markdown', typefool: 'application/octet-stream' };

/* ---------------- helpers ---------------- */
let fontCache = null;
async function loadFonts() {
  if (fontCache) return fontCache;
  const get = async (n) => new Uint8Array(await (await fetch(`assets/fonts/CourierPrime-${n}.ttf`)).arrayBuffer());
  const [r, b, i, bi] = await Promise.all(['Regular', 'Bold', 'Italic', 'BoldItalic'].map(get));
  fontCache = { r, b, i, bi };
  return fontCache;
}
export function titleParasOf(p) {
  const tp = p.titlePage;
  if (!tp) return [];
  const paras = tp.mode === 'fields' ? (tp.fieldsParas || titleFromFields(tp.fields || {})) : (tp.paras || []);
  return paras.some((x) => (x.r || []).some((r) => r.t && r.t.trim()) || (x.pair && x.pair.trim())) ? paras : [];
}
const authorOf = (p) => (p.titlePage?.fields?.author || '').split('\n')[0] || '';
const fileBase = (p, suffix = '') => safeName(p.title || 'Untitled') + suffix;
async function gzip(text) {
  if (typeof CompressionStream === 'undefined') return new TextEncoder().encode(text);
  return new Uint8Array(await new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}
async function gunzipToText(buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0x1f && u[1] === 0x8b) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open compressed backups. Update it and try again.');
    return await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  }
  return new TextDecoder().decode(u);
}
function csvCell(v) { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
async function deliver(data, name, mime) {
  const how = await deliverFile(data, name, mime);
  if (how === 'downloaded') toast(`Saved “${name}” to Downloads`);
  else if (how === 'shared') toast(`Shared “${name}”`);
  return how;
}

/* ---------------- script exports ---------------- */
export async function exportPDF(app, { titlePage = true, project = app.project } = {}) {
  const p = project;
  const lay = project === app.project ? app.getLayout() : layoutScript(p.script, app.layoutOpts(p));
  const tparas = titlePage ? titleParasOf(p) : [];
  const tpages = tparas.length ? layoutTitlePage(tparas, lay.page) : [];
  const fonts = await loadFonts();
  const { bytes, missing } = await makePDF({ pages: scriptToPdfPages(lay, tpages), fonts, title: p.title || 'Untitled', author: authorOf(p), subject: KINDS[p.kind] || 'Screenplay' });
  await deliver(bytes, fileBase(p, '.pdf'), MIME.pdf);
  if (missing && missing.length) toast(`Some characters can’t be shown in Courier and were replaced: ${missing.slice(0, 8).join(' ')}`, { timeout: 9000 });
}
export async function exportFDXFile(app, project = app.project) {
  syncCards(project);
  const xml = exportFDX(project);
  await deliver(new TextEncoder().encode(xml), fileBase(project, '.fdx'), MIME.fdx);
}
export async function exportFountainFile(app, project = app.project) {
  const tp = project.titlePage || {};
  const fields = tp.mode === 'fields' ? (tp.fields || {}) : { title: project.title };
  const text = exportFountain({ ...project, titleFields: { ...fields, title: fields.title || project.title } });
  await deliver(text, fileBase(project, '.fountain'), MIME.fountain);
}
export async function exportScriptDocx(app, project = app.project) {
  const bytes = scriptToDocx(project, titleParasOf(project));
  await deliver(bytes, fileBase(project, '.docx'), MIME.docx);
}
export async function exportPlainText(app) {
  const p = app.project;
  const lay = app.getLayout();
  const out = [];
  for (const tp of titleParasOf(p).length ? layoutTitlePage(titleParasOf(p), lay.page) : []) {
    let y = 0;
    for (const ln of tp.lines) { const row = Math.round(ln.yPt / 12); while (y < row) { out.push(''); y++; } const text = ln.runs.map((r) => r.t).join(''); out.push(' '.repeat(Math.max(0, Math.round((ln.xPt / 72 - 1) * 10))) + text); y++; }
    out.push('', '\f');
  }
  for (const pg of lay.pages) {
    const rows = [];
    for (const ln of pg.lines) {
      let xIn = ln.x;
      if (ln.al === 'right') xIn = ln.r - ln.len / 10; else if (ln.al === 'center') xIn = (ln.x + ln.r) / 2 - ln.len / 20;
      rows[ln.y] = ' '.repeat(Math.max(0, Math.round((xIn - 1) * 10))) + ln.runs.map((r) => r.t).join('');
    }
    if (pg.no > 1) out.push(' '.repeat(62) + `${pg.no}.`, '');
    for (let i = 0; i < rows.length; i++) out.push(rows[i] || '');
    out.push('', '\f');
  }
  await deliver(out.join('\n').replace(/\n\f$/, '\n'), fileBase(p, '.txt'), MIME.txt);
}
export async function exportSceneCSV(app) {
  const p = app.project;
  const lay = app.getLayout();
  const rows = [['Scene', 'Heading', 'Int/Ext', 'Location', 'Time', 'Page', 'Length (pages)', 'Characters', 'Card title', 'Summary', 'Status', 'Story date', 'Story time', 'Beat']];
  let sid = null;
  const cast = new Map();
  for (const x of p.script) { if (x.t === 'scene') { sid = x.id; cast.set(sid, new Set()); } else if (x.t === 'character' && sid) { const b = baseCue(paraText(x)); const c = characterForCue(p, b); cast.get(sid).add(c ? (c.name || c.cue) : b); } }
  for (const s of scenesOf(p).filter((x) => !x.opening)) {
    const hd = parseHeading(s.heading); const st = lay.scenes.get(s.id); const c = cardForScene(p, s.id) || {};
    for (const id of c.chars || []) { const ch = p.characters.find((x) => x.id === id); if (ch) cast.get(s.id)?.add(ch.name || ch.cue); }
    rows.push([s.no, s.heading, hd.ie, hd.loc, hd.time, st ? st.page : '', st ? eighthsLabel(st.eighths) : '', [...(cast.get(s.id) || [])].join(', '), c.title || '', c.summary || '', (STATUSES.find((x) => x.id === c.status) || {}).label || '', c.date || '', c.time || '', (p.beats.items.find((b) => b.id === c.beat) || {}).name || '']);
  }
  await deliver('﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n'), fileBase(p, ' - scenes.csv'), MIME.csv);
}

/* ---------------- prose and poetry ---------------- */
export async function exportManuscriptPDF(app) {
  const p = app.project;
  const fonts = await loadFonts();
  const { bytes, missing } = await makePDF({ pages: manuscriptPages(p, { a4: p.settings.page?.size === 'a4' }), fonts, title: p.title || 'Untitled', author: authorOf(p), subject: KINDS[p.kind] || 'Manuscript' });
  await deliver(bytes, fileBase(p, '.pdf'), MIME.pdf);
  if (missing && missing.length) toast(`Some characters can’t be shown in Courier and were replaced: ${missing.slice(0, 8).join(' ')}`, { timeout: 9000 });
}
export async function exportManuscriptDocx(app) { const p = app.project; await deliver(manuscriptToDocx(p), fileBase(p, '.docx'), MIME.docx); }
export async function exportManuscriptText(app, markdown = false) { const p = app.project; await deliver(manuscriptText(p, { markdown }), fileBase(p, markdown ? '.md' : '.txt'), markdown ? MIME.md : MIME.txt); }

/* ---------------- story documents ---------------- */
function htmlBlocks(html) {
  const d = document.createElement('div');
  d.innerHTML = sanitize(html || '', { keepClips: false });
  const out = [];
  const walk = (node) => {
    let loose = [];
    const flush = () => { if (loose.length) { const p = document.createElement('p'); p.append(...loose); if (p.textContent.trim()) out.push({ type: 'p', el: p }); loose = []; } };
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3 || ['B', 'I', 'U', 'S', 'EM', 'STRONG', 'MARK', 'A', 'SPAN', 'BR', 'CODE'].includes(n.tagName)) { loose.push(n); continue; }
      flush();
      const tag = n.tagName;
      if (tag === 'P' || tag === 'PRE') { if (n.textContent.trim()) out.push({ type: 'p', el: n }); }
      else if (/^H[1-3]$/.test(tag)) out.push({ type: 'h3', el: n });
      else if (tag === 'BLOCKQUOTE') out.push({ type: 'quote', el: n });
      else if (tag === 'HR') out.push({ type: 'p', text: '*   *   *' });
      else if (tag === 'UL' || tag === 'OL') {
        const check = n.hasAttribute('data-check');
        for (const li of n.children) { const c = li.cloneNode(true); if (check) c.prepend(document.createTextNode(li.hasAttribute('data-checked') ? '☑ ' : '☐ ')); out.push({ type: tag === 'OL' ? 'number' : 'bullet', el: c }); }
      } else if (tag === 'IMG') out.push({ type: 'meta', text: '[image]' });
      else if (tag === 'DIV') walk(n);
    }
    flush();
  };
  walk(d);
  return out;
}
const txtBlocks = (s) => String(s || '').split(/\n{2,}/).map((t) => t.trim()).filter(Boolean).map((t) => ({ type: 'p', text: t }));
export const DOC_PARTS = [['bible', 'Logline, synopsis and treatment'], ['characters', 'Characters'], ['places', 'Places and locations'], ['decisions', 'Decisions'], ['beats', 'Beat sheet'], ['outline', 'Scene outline'], ['questions', 'Open questions']];

export function storyBlocks(p, parts) {
  const B = [];
  const has = (k) => parts.includes(k);
  B.push({ type: 'h1', text: p.title || 'Untitled' }, { type: 'meta', text: [KINDS[p.kind], authorOf(p), `Exported ${fmtDate(Date.now())}`].filter(Boolean).join(' · ') });
  let first = true;
  const section = (title) => { if (!first) B.push({ type: 'pagebreak' }); first = false; B.push({ type: 'h1', text: title }); };
  if (has('bible')) {
    section('Story');
    if (p.story.logline) B.push({ type: 'h2', text: 'Logline' }, ...txtBlocks(p.story.logline));
    for (const [k, l] of [['premise', 'Premise'], ['theme', 'Theme'], ['synopsis', 'Synopsis'], ['onePage', 'One-page synopsis'], ['treatment', 'Treatment'], ['world', 'World and research'], ['tone', 'Tone and references']]) if (stripTags(p.story[k] || '').trim()) B.push({ type: 'h2', text: l }, ...htmlBlocks(p.story[k]));
  }
  if (has('characters') && p.characters.length) {
    section('Characters');
    for (const c of p.characters) {
      B.push({ type: 'h2', text: c.name || c.cue || 'Unnamed' });
      const meta = [c.role, c.age && `Age ${c.age}`, c.occupation, c.cue && c.cue !== (c.name || '').toUpperCase() ? `Cue: ${c.cue}` : '', (c.aliases || []).length ? `Also: ${c.aliases.join(', ')}` : ''].filter(Boolean).join(' · ');
      if (meta) B.push({ type: 'meta', text: meta });
      if (c.logline) B.push({ type: 'p', text: c.logline });
      for (const [k, l] of [['want', 'Want'], ['need', 'Need'], ['wound', 'Wound'], ['arc', 'Arc'], ['voice', 'Voice'], ['look', 'Look and behaviour'], ['backstory', 'Backstory']]) if ((c[k] || '').trim()) B.push({ type: 'h3', text: l }, ...txtBlocks(c[k]));
      const rels = (c.rels || []).filter((r) => r.who && r.text);
      if (rels.length) { B.push({ type: 'h3', text: 'Relationships' }); for (const r of rels) { const o = p.characters.find((x) => x.id === r.who); if (o) B.push({ type: 'bullet', text: `${o.name || o.cue}: ${r.text}` }); } }
      if (stripTags(c.notes || '').trim()) B.push({ type: 'h3', text: 'Notes' }, ...htmlBlocks(c.notes));
      const lines = (c.lines || []).filter((l) => !l.used);
      if (lines.length) { B.push({ type: 'h3', text: 'Line bank' }); for (const l of lines) B.push({ type: 'quote', text: l.text }); }
    }
  }
  if (has('places') && p.places.length) {
    section(placesLabel(p).many);
    for (const pl of p.places) {
      B.push({ type: 'h2', text: pl.name || pl.heading || `Unnamed ${placesLabel(p).one}` });
      if (pl.heading) B.push({ type: 'meta', text: pl.heading });
      for (const [k, l] of [['desc', 'What we see'], ['senses', 'Sound, light, smell'], ['history', 'What it means']]) if ((pl[k] || '').trim()) B.push({ type: 'h3', text: l }, ...txtBlocks(pl[k]));
      if (stripTags(pl.notes || '').trim()) B.push({ type: 'h3', text: 'Research and notes' }, ...htmlBlocks(pl.notes));
    }
  }
  if (has('decisions') && p.decisions.length) {
    section('Decisions');
    for (const st of DECISION_STATES) {
      const ds = p.decisions.filter((d) => d.state === st.id);
      if (!ds.length) continue;
      B.push({ type: 'h2', text: st.label });
      for (const d of ds) {
        B.push({ type: 'h3', text: d.title || 'Untitled decision' });
        if (stripTags(d.body || '').trim()) B.push(...htmlBlocks(d.body));
        for (const o of d.options || []) B.push({ type: 'bullet', text: o.text + (o.isDefault ? ' (default)' : '') });
      }
    }
  }
  if (has('beats') && p.beats.items.length) {
    section('Beat sheet');
    const scenes = scenesOf(p);
    for (const b of [...p.beats.items].sort((a, c) => a.pct - c.pct)) {
      B.push({ type: 'h2', text: `${b.name} (${Math.round(b.pct)}%)` });
      if (b.desc) B.push({ type: 'meta', text: b.desc });
      B.push(...txtBlocks(b.notes));
      for (const c of p.cards.filter((x) => x.beat === b.id)) { const s = c.pid ? scenes.find((x) => x.id === c.pid) : null; B.push({ type: 'bullet', text: `${s ? s.no + '. ' + s.heading : 'Idea'}${c.title ? ' — ' + c.title : ''}${c.summary ? ': ' + c.summary : ''}` }); }
    }
  }
  if (has('outline')) {
    const scenes = unitsOf(p);
    if (scenes.length) {
      section(formatOf(p) === 'screenplay' ? 'Scene outline' : 'Outline');
      for (const s of scenes) {
        const c = cardForScene(p, s.id) || {};
        const sec = (p.manuscript?.sections || []).find((x) => x.id === s.id);
        B.push({ type: 'h3', text: `${s.no}. ${s.title || 'Untitled'}` });
        if (sec && sec.summary && !c.summary) B.push(...txtBlocks(sec.summary));
        if (c.title) B.push({ type: 'p', runs: [{ t: c.title, b: true }] });
        if (c.summary) B.push(...txtBlocks(c.summary));
      }
      const ideas = p.cards.filter((c) => !c.pid);
      if (ideas.length) { B.push({ type: 'h2', text: 'Ideas not yet in the script' }); for (const c of ideas) B.push({ type: 'bullet', text: (c.title || 'Untitled') + (c.summary ? ': ' + c.summary : '') }); }
    }
  }
  if (has('questions') && p.story.questions.length) {
    section('Open questions');
    for (const q of p.story.questions) B.push({ type: 'bullet', text: (q.done ? '☑ ' : '☐ ') + q.text });
  }
  return B;
}
export async function exportStoryDocx(app, parts) {
  const p = app.project;
  const bytes = blocksToDocx(storyBlocks(p, parts), { title: p.title, author: authorOf(p) });
  await deliver(bytes, fileBase(p, ' - story.docx'), MIME.docx);
}
export function storyMarkdown(p, parts) {
  const out = [];
  for (const b of storyBlocks(p, parts)) {
    let text = b.text ?? (b.runs ? b.runs.map((r) => r.t).join('') : '');
    if (b.el) { const d = document.createElement('div'); d.append(b.el.cloneNode(true)); text = htmlToMarkdown(d).trim(); if (b.type === 'bullet' || b.type === 'number') text = text.replace(/^[-*]\s+|^\d+\.\s+/, ''); }
    if (b.type === 'pagebreak') continue;
    if (b.type === 'h1') out.push(`# ${text}`, '');
    else if (b.type === 'h2') out.push(`## ${text}`, '');
    else if (b.type === 'h3') out.push(`### ${text}`, '');
    else if (b.type === 'bullet') out.push(`- ${text}`);
    else if (b.type === 'number') out.push(`1. ${text}`);
    else if (b.type === 'quote') out.push(`> ${text}`, '');
    else if (b.type === 'meta') out.push(`*${text}*`, '');
    else out.push(text, '');
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
export function printStory(app, parts) {
  const p = app.project;
  const d = h('div.print-doc');
  let list = null;
  for (const b of storyBlocks(p, parts)) {
    if (b.type !== 'bullet' && b.type !== 'number') list = null;
    if (b.type === 'pagebreak') { d.append(h('div', { style: { pageBreakAfter: 'always' } })); continue; }
    const content = b.el ? [...b.el.cloneNode(true).childNodes] : b.runs ? b.runs.map((r) => (r.b ? h('b', r.t) : r.t)) : [b.text || ''];
    if (b.type === 'bullet' || b.type === 'number') { if (!list) { list = h(b.type === 'bullet' ? 'ul' : 'ol'); d.append(list); } list.append(h('li', ...content)); continue; }
    const tag = { h1: 'h1', h2: 'h2', h3: 'h3', quote: 'blockquote', meta: 'p.meta' }[b.type] || 'p';
    d.append(h(tag, ...content));
  }
  document.body.append(d);
  const done = () => { d.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  setTimeout(() => window.print(), 50);
  setTimeout(done, 60000);
}

/* ---------------- notes ---------------- */
export async function notesDocx(notes, title) {
  const blocks = [];
  notes.filter((n) => !n.deleted).forEach((n, i) => {
    if (i) blocks.push({ type: 'pagebreak' });
    blocks.push({ type: 'h1', text: noteTitle(n) }, { type: 'meta', text: [fmtDate(n.created, true), (n.tags || []).map((t) => '#' + t).join(' ')].filter(Boolean).join(' · ') }, ...htmlBlocks(n.html));
  });
  const bytes = blocksToDocx(blocks, { title: title || 'Notes' });
  await deliver(bytes, safeName(title || (notes.length === 1 ? noteTitle(notes[0]) : 'Notes')) + '.docx', MIME.docx);
}

/* ---------------- backups ---------------- */
async function blobToB64(blob) {
  const u = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64ToBlob(b64, type) { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Blob([u], { type: type || 'application/octet-stream' }); }
async function filesOf(projectIds) {
  const out = [];
  for (const id of projectIds) for (const f of await db.listFiles(id)) { const { blob, ...meta } = f; out.push({ ...meta, data: await blobToB64(blob) }); }
  return out;
}
export const deviceName = (app) => (app.settings.deviceName || '').trim() || defaultDeviceName();
const stamp = () => { const d = new Date(); return `${localISO(d)} ${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`; };
export async function backupProject(app, p, { snapshots = true } = {}) {
  if (app.project && app.project.id === p.id && app.dirty) await app.save();
  const full = app.project && app.project.id === p.id ? app.project : (await db.loadProject(p.id)) || p;
  const snaps = snapshots ? await db.listSnapshots(full.id) : [];
  const hist = await db.listNoteVersions({ projectId: full.id }).catch(() => []);
  const data = { app: 'Type Fool', kind: 'project', version: 1, exported: Date.now(), device: deviceName(app), project: full, snapshots: snaps, notehist: hist, files: await filesOf([full.id]), writing: await exportLog(full.id) };
  const bytes = await gzip(JSON.stringify(data));
  const how = await deliver(bytes, `${fileBase(full)} from ${safeName(deviceName(app))} ${stamp()}.typefool`, MIME.typefool);
  if (how !== 'cancelled') { full.lastBackup = Date.now(); await db.saveProject(full, { loud: false }); app.bus.emit('library'); }
  return how;
}
export async function backupAll(app) {
  if (app.dirty) await app.save();
  const projects = await db.allProjects();
  const snaps = [], hist = [];
  for (const p of projects) { snaps.push(...await db.listSnapshots(p.id)); hist.push(...await db.listNoteVersions({ projectId: p.id }).catch(() => [])); }
  const data = { app: 'Type Fool', kind: 'library', version: 1, exported: Date.now(), device: deviceName(app), projects, snapshots: snaps, notehist: hist, files: await filesOf(projects.map((p) => p.id)), writing: await exportLog(), deviceKind: defaultDeviceName(), settings: { ...app.settings, deviceName: '' } };
  const bytes = await gzip(JSON.stringify(data));
  const how = await deliver(bytes, `Type Fool backup from ${safeName(deviceName(app))} ${stamp()}.typefool`, MIME.typefool);
  if (how !== 'cancelled') {
    app.settings.lastFullBackup = Date.now(); app.saveSettings();
    for (const p of projects) if (!p.deleted) {
      // the open story is marked on the copy being edited, so this window's next save isn't refused as stale
      const q = app.project && app.project.id === p.id ? app.project : p;
      q.lastBackup = Date.now(); await db.saveProject(q, { loud: false });
    }
    await app.refreshProjects(); app.bus.emit('library');
  }
  return how;
}
// Your name and your settings come back with a full backup. Into a fresh app (re-added, or a new device) everything
// comes back, and this device's own name too when the backup came from the same kind of device (an iPhone's backup
// onto an iPhone). Into an app that's already in use, only your name, and only where it's empty here: picking up
// the iPhone's work on the iPad leaves the iPad's own choices alone. Only plain values come in, so a damaged or
// doctored file can't put anything else into the app.
const PER_DEVICE = new Set(['deviceName', 'lastFullBackup', 'seenWelcome', 'seenStorage']);
function restoreSettings(app, data, fresh) {
  const inc = data.kind === 'library' && data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings) ? data.settings : null;
  if (!inc) return false;
  const s = app.settings;
  const ok = (k, v) => /^[A-Za-z][\w-]{0,40}$/.test(k) && (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v)) || (typeof v === 'string' && v.length <= 300)) && (s[k] === undefined || typeof s[k] === typeof v);
  let changed = false;
  const take = (k) => { if (ok(k, inc[k]) && s[k] !== inc[k]) { s[k] = inc[k]; changed = true; } };
  if (fresh) for (const k of Object.keys(inc)) { if (!PER_DEVICE.has(k)) take(k); }
  else for (const k of ['author', 'callMe']) if (!String(s[k] || '').trim()) take(k);
  // this device's name: only the same kind of device, and only a name someone chose (not just "iPhone")
  const here = defaultDeviceName(), named = typeof data.device === 'string' ? data.device.trim().slice(0, 60) : '';
  const sameKind = data.deviceKind ? data.deviceKind === here : named.includes(here); // older backups don't say their kind
  if (fresh && named && named !== here && named !== data.deviceKind && sameKind && !String(s.deviceName || '').trim()) { s.deviceName = named; changed = true; }
  if (fresh && Number.isFinite(data.exported)) { s.lastFullBackup = data.exported; changed = true; } // the file just restored is a backup of all of it
  if (changed) app.saveSettings();
  return changed;
}
async function restoreBackup(app, data) {
  const all = (data.kind === 'library' ? (Array.isArray(data.projects) ? data.projects : []) : data.project ? [data.project] : [])
    .filter((p) => p && typeof p === 'object' && typeof p.id === 'string' && p.id); // anything without an id isn't a story
  if (!all.length) throw new Error('This backup is empty.');
  const inboxIn = all.find((p) => p.id === INBOX_ID);
  const projects = all.filter((p) => p.id !== INBOX_ID);
  const existing = new Map(app.projects.map((m) => [m.id, m]));
  const fresh = !app.projects.some((m) => m.id !== INBOX_ID && !m.deleted); // nothing of its own yet: re-added, or a new device
  const clashes = projects.filter((p) => existing.has(p.id));
  let mode = 'replace';
  const from = data.device ? `from ${data.device}` : 'in the backup';
  if (clashes.length) {
    // moving between devices: say plainly which copy is newer, and default to keeping it
    const rows = clashes.map((p) => { const here = existing.get(p.id); const newer = (p.updated || 0) > (here.updated || 0) + 1000 ? 'backup' : (here.updated || 0) > (p.updated || 0) + 1000 ? 'here' : 'same'; return { p, here, newer }; });
    const olderIn = rows.filter((r) => r.newer === 'here').length;
    mode = await new Promise((resolve) => {
      modal({
        title: data.device ? `Pick up work from ${data.device}` : 'Restore backup', size: '',
        body: h('div', h('p', `${clashes.length === 1 ? 'This story is' : `${clashes.length} of these stories are`} already on this device. Here’s which copy is newer:`),
          h('div.col', { style: { gap: '6px', margin: '10px 0' } }, ...rows.map((r) => h('div.card-box.pick-row', h('div.grow', h('b', r.p.title), h('div.small.muted', `${from}: edited ${fmtDate(r.p.updated, true)} · here: edited ${fmtDate(r.here.updated, true)}`)),
            h(`span.chip${r.newer === 'here' ? '.warn' : r.newer === 'backup' ? '.ok' : ''}`, r.newer === 'backup' ? `Newer ${from}` : r.newer === 'here' ? 'Newer here' : 'The same')))),
          olderIn ? h('p.small', { style: { color: 'var(--warn)' } }, `${olderIn === 1 ? 'One story here is' : olderIn + ' stories here are'} newer than the backup. Keeping the newer copy leaves ${olderIn === 1 ? 'it' : 'them'} as they are.`) : null,
          h('p.small.muted', 'Whatever you choose, the copy that gets replaced is kept as a snapshot first, so nothing is lost.')),
        foot: (api) => foot(h('div.left', h('button.btn.ghost', { onclick: () => api.close(null) }, 'Cancel')), h('button.btn', { onclick: () => api.close('copy') }, 'Keep both'), h('button.btn', { onclick: () => api.close('replace') }, `Use ${data.device ? 'the ' + data.device + ' copy' : 'the backup'} for all`), h('button.btn.primary', { onclick: () => api.close('newer') }, 'Keep the newer of each')),
        onClose: (v) => resolve(v || null),
      });
    });
    if (!mode) return null;
  }
  let n = 0;
  const idMap = new Map();
  const skip = new Set();
  if (mode === 'newer') for (const p of clashes) if ((existing.get(p.id).updated || 0) >= (p.updated || 0)) skip.add(p.id);
  if (inboxIn) {
    const { loadInbox } = await import('./main.js');
    const inbox = app.project && app.project.id === INBOX_ID ? app.project : await loadInbox();
    const byId = new Map(inbox.notes.map((x) => [x.id, x]));
    let added = 0;
    for (const note of inboxIn.notes || []) { const cur = byId.get(note.id); if (!cur) { inbox.notes.push(note); added++; } else if ((note.updated || 0) > (cur.updated || 0)) { Object.assign(cur, note); added++; } }
    if (added) { inbox.updated = Date.now(); if (inbox === app.project) app.touch('notes'); else await db.saveProject(inbox); }
  }
  for (const p of projects) {
    if (skip.has(p.id)) continue;
    const clash = existing.has(p.id);
    if (clash && mode === 'copy') { const nid = uid('pr'); idMap.set(p.id, nid); p.id = nid; p.title = `${p.title} (restored)`; }
    else if (clash) {
      const cur = app.project && app.project.id === p.id ? app.project : await db.loadProject(p.id);
      if (cur) { const d = JSON.parse(JSON.stringify(cur)); delete d.fdx; await db.saveSnapshot({ id: uid('s'), projectId: cur.id, name: `Before restoring a backup · ${fmtDate(Date.now(), true)}`, auto: false, day: localISO(), created: Date.now(), pages: cur.stats?.pages || 0, scenes: cur.script.filter((x) => x.t === 'scene').length, data: d }); }
    }
    delete p.deleted;
    migrate(p);
    logEvent(p, 'restore', `Restored from a backup${data.device ? ` made on ${data.device}` : ''}${data.exported ? `, ${fmtDate(data.exported, true)}` : ''}`);
    await db.saveProject(p, { force: true }); // a restore replaces what's here on purpose (a snapshot was kept above)
    n++;
  }
  const known = new Set((await Promise.all(projects.map((p) => db.listSnapshots(p.id)))).flat().map((s) => s.id));
  for (const s of data.snapshots || []) {
    if (s.projectId === INBOX_ID) continue;
    const pid = idMap.get(s.projectId) || s.projectId;
    if (!projects.some((p) => p.id === pid)) continue;
    if (!idMap.has(s.projectId) && known.has(s.id)) continue;
    await db.saveSnapshot({ ...s, id: idMap.has(s.projectId) ? uid('s') : s.id, projectId: pid });
  }
  for (const v of data.notehist || []) {
    const pid = idMap.get(v.projectId) || v.projectId;
    if (skip.has(v.projectId) || !projects.some((p) => p.id === pid)) continue;
    try { await db.putNoteVersion({ ...v, id: idMap.has(v.projectId) ? uid('v') : v.id, projectId: pid }); } catch (e) { console.warn('restore history', e); }
  }
  for (const f of data.files || []) {
    const pid = idMap.get(f.projectId) || f.projectId;
    if (skip.has(f.projectId)) continue;
    if (pid === INBOX_ID ? !inboxIn : !projects.some((p) => p.id === pid)) continue;
    const { data: b64, ...meta } = f;
    try { await db.putFile({ ...meta, projectId: pid, blob: b64ToBlob(b64, f.type) }); } catch (e) { console.warn('restore file', e); }
  }
  // your writing history comes too: sessions join by id, and each day keeps the larger count
  if (data.writing) { try { await mergeLog(data.writing, idMap); app.bus.emit('writing'); } catch (e) { console.warn('restore writing', e); } }
  try { data.settingsBack = restoreSettings(app, data, fresh); } catch (e) { console.warn('restore settings', e); }
  if (app.project && mode !== 'copy' && projects.some((p) => p.id === app.project.id && !skip.has(p.id))) { app.project = null; app._layout = null; app.dirty = false; }
  const { refreshProjects } = await import('./main.js');
  await refreshProjects();
  if (skip.size) toast(`Kept ${skip.size} newer ${skip.size === 1 ? 'story' : 'stories'} on this device`);
  return n + (inboxIn ? 1 : 0);
}

/* ---------------- import ---------------- */
const ext = (name) => (name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
function titleFromTP(paras, fallback) {
  for (const x of paras || []) { const t = (x.r || []).map((r) => r.t).join('').trim(); if (t && x.al === 'center' && !/^(written|by|story by|screenplay by|an? .+ by)\b/i.test(t)) return t.replace(/^["“]|["”]$/g, ''); }
  return fallback;
}
const nameOnly = (f) => String(f && f.name !== undefined ? f.name : f).replace(/\.[^.]+$/, '');
function guessKind(pages) { return pages <= 40 ? 'short' : pages <= 75 ? 'pilot' : 'feature'; }
async function chooseKind(fileName, scriptLike, allowScript = true) {
  return new Promise((resolve) => {
    const opt = (id, ic, t, sub, primary) => h('button.card-box', { style: { display: 'flex', gap: '12px', alignItems: 'center', width: '100%', textAlign: 'left', cursor: 'pointer', padding: '12px 14px', ...(primary ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-soft)' } : {}) }, onclick: () => m.close(id) },
      h('span', { style: { color: 'var(--accent)' }, html: icon(ic) }), h('span.grow', h('div', { style: { fontWeight: 650 } }, t), h('div.small.muted', sub)));
    const m = modal({
      title: `Import “${fileName}” as…`, size: 'narrow',
      body: h('div.col', { style: { gap: '8px' } },
        opt('notes', 'notebook-pen', 'Notes', 'Into the notebook, to sort and file into the story', !scriptLike),
        opt('prose', 'scroll-text', 'A prose draft', 'A new story, chapters split at headings'),
        opt('poetry', 'feather', 'Poems', 'A new collection, one poem per heading'),
        allowScript ? opt('script', 'clapperboard', 'A screenplay', 'Scene headings, action and dialogue', scriptLike) : null),
      onClose: (v) => resolve(v || null),
    });
  });
}
/** Split imported HTML into sections at h1/h2 headings. */
function htmlToSections(html, kind) {
  const tpl = document.createElement('template');
  tpl.innerHTML = sanitize(html || '', { keepClips: false });
  const out = [];
  let cur = null;
  const start = (title) => { cur = newSection(kind, { title, html: '' }); out.push(cur); };
  for (const n of [...tpl.content.childNodes]) {
    if (n.nodeType === 1 && /^H[12]$/.test(n.tagName)) { start(n.textContent.trim()); continue; }
    if (!cur) start(kind === 'poetry' ? '' : '');
    cur.html += n.nodeType === 1 ? n.outerHTML : (n.textContent.trim() ? `<p>${esc(n.textContent)}</p>` : '');
  }
  for (const sec of out) { sec.html = sec.html || '<p><br></p>'; sec.text = plain(sec.html); sec.words = wordCount(sec.text); }
  return out.filter((x, i) => x.text.trim() || x.title || i === 0);
}
async function proseProject(app, title, html, kind) {
  const p = newProject({ title, kind, author: app.settings.author || '', template: kind === 'poetry' ? 'blank' : 'three' });
  p.manuscript.sections = htmlToSections(html, kind);
  if (!p.manuscript.sections.length) p.manuscript.sections = [newSection(kind)];
  if (kind === 'prose' && p.manuscript.sections.length > 3) p.kind = 'novel';
  else if (kind === 'prose') p.kind = 'story';
  p.titlePage.fields.title = title;
  syncCards(p);
  return p;
}

async function scriptProject(app, { paras, title, author, fdx, smart, page, specs, titlePage, fields }) {
  const p = newProject({ title: title || 'Untitled', kind: 'feature', author: author || app.settings.author || '', template: 'stc' });
  p.script = paras.length ? paras : p.script;
  if (fdx) { p.fdx = fdx; p.fdxSmart = smart; p.fdxPage = page; p.specs = specs; p.settings.page.size = page && page.h > 11.2 ? 'a4' : 'letter'; }
  if (titlePage) p.titlePage = titlePage;
  else if (fields) { p.titlePage.fields = { ...p.titlePage.fields, ...fields }; p.titlePage.fieldsParas = titleFromFields(p.titlePage.fields); }
  const lay = layoutScript(p.script, app.layoutOpts(p));
  p.kind = guessKind(lay.pages.length);
  syncCards(p);
  return p;
}

async function replaceScript(app, target, incoming, fileName = '') {
  const ok = await confirm({ title: `Replace the script of “${target.title}”?`, text: 'The current draft is saved as a snapshot first, so you can compare or go back. Notes, characters and the story bible are kept.', ok: 'Replace script' });
  if (!ok) return false;
  const { takeSnapshot } = await import('./main.js');
  await takeSnapshot(`Before import · ${fmtDate(Date.now(), true)}`);
  target.script = incoming.script;
  for (const k of ['fdx', 'fdxSmart', 'fdxPage', 'specs']) { if (incoming[k]) target[k] = incoming[k]; else delete target[k]; }
  if (incoming.titlePage && incoming.titlePage.mode === 'custom') target.titlePage = incoming.titlePage;
  syncCards(target);
  logEvent(target, 'import', fileName ? `Script replaced from “${fileName}”` : 'Script replaced from an import', { k: 'area', area: 'script' });
  app.touch('script');
  app.rerender();
  app.runAnalysis();
  return true;
}

async function notesFromFile(file) {
  const e = ext(file.name);
  const base = { title: nameOnly(file.name), created: file.lastModified || Date.now(), updated: file.lastModified || Date.now(), tags: [] };
  if (e === 'enex') return importENEX(await readFile(file, 'text'));
  if (e === 'md' || e === 'markdown') return [{ ...base, html: markdownToHTML(await readFile(file, 'text')) }];
  if (e === 'html' || e === 'htm') { const src = await readFile(file, 'text'); const d = new DOMParser().parseFromString(src, 'text/html'); return [{ ...base, title: d.title || base.title, html: sanitize(d.body ? d.body.innerHTML : src, { keepClips: false }) }]; }
  if (e === 'docx') { const { html } = await docxToHTML(await readFile(file, 'buffer')); return [{ ...base, html }]; }
  return [{ ...base, html: textToHTML(await readFile(file, 'text')) }];
}
function toNote(n) {
  const html = sanitize(n.html || '', { keepClips: false }) || '<p><br></p>';
  const text = plain(html);
  return { id: uid('n'), title: n.title || '', html, text, words: wordCount(text), created: n.created || Date.now(), updated: n.updated || n.created || Date.now(), tags: n.tags || [], folder: '', pinned: false, superseded: false, imported: true };
}

/**
 * Import files. opts.into: current project (script replace or notes); opts.target: 'notes' to force notes.
 * opts.files: File[] (from drag and drop or the OS) instead of the picker.
 */
export async function importFlow(app, opts = {}) {
  const files = opts.files || await pickFiles({ accept: isIOS ? '' : '.fdx,.fountain,.spmd,.pdf,.txt,.md,.markdown,.docx,.html,.htm,.enex,.typefool,.json,image/*,.heic,.heif', multiple: true });
  if (!files.length) return;
  const into = opts.into || (app.project && app.route.name === 'project' ? app.project : null);
  let created = null, notesAdded = 0, notesTarget = null;
  const addNotes = async (list, from = '') => {
    if (!list.length) return;
    let target = into;
    if (!target) { const { loadInbox } = await import('./main.js'); target = await loadInbox(); }
    for (const n of list) target.notes.unshift(toNote(n));
    logEvent(target, 'import', `Imported ${list.length === 1 ? 'a note' : `${list.length} notes`}${from ? ` from “${from}”` : ''}`, list.length === 1 ? { k: 'note', id: target.notes[0].id } : { k: 'area', area: 'notes' });
    notesAdded += list.length; notesTarget = target;
    if (target === app.project) app.touch('notes'); else { target.updated = Date.now(); await db.saveProject(target); }
  };
  // photos of handwritten pages (a notebook, a friend's poem): one note, the pages above, the words typed or lifted in below
  const isImage = (f) => /^image\//.test(f.type || '') || /^(jpe?g|png|heic|heif|webp|gif|tiff?|bmp)$/.test(ext(f.name || ''));
  const photos = files.filter(isImage);
  let scanNote = null;
  if (photos.length) {
    let target = into;
    if (!target) { const { loadInbox } = await import('./main.js'); target = await loadInbox(); }
    const camera = /^(img|image|photo|pxl|dsc|dcim|scan|screenshot|whatsapp|signal|telegram|wp|mvimg)([ _-]|\d|$)/i;
    const day = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); // a title that stays true tomorrow
    const title = photos.length === 1 && !camera.test(nameOnly(photos[0])) ? nameOnly(photos[0]) : `${photos.length === 1 ? 'Page' : `${photos.length} pages`} · ${day}`;
    const n = toNote({ title, html: '<p><br></p>' });
    n.scan = true; n.attachments = [];
    for (const f of photos) {
      const fid = uid('f');
      const meta = { id: fid, name: f.name || 'Page.jpg', type: f.type || 'image/jpeg', size: f.size, created: Date.now() };
      try { await db.putFile({ ...meta, projectId: target.id, noteId: n.id, blob: f }); n.attachments.push(meta); }
      catch (err) { toast(`Couldn’t keep “${f.name}”: ${(err && err.message) || 'storage refused it'}`, { kind: 'bad' }); }
    }
    if (n.attachments.length) {
      target.notes.unshift(n);
      logEvent(target, 'import', n.attachments.length === 1 ? 'Added a photo of a page, to type up' : `Added ${n.attachments.length} photos of pages, to type up`, { k: 'note', id: n.id });
      notesAdded++; notesTarget = target; scanNote = n;
      if (target === app.project) app.touch('notes'); else { target.updated = Date.now(); await db.saveProject(target); }
    }
  }
  for (const file of files.filter((f) => !isImage(f))) {
    const e = ext(file.name);
    try {
      if (e === 'typefool' || e === 'json') {
        const text = await gunzipToText(await readFile(file, 'buffer'));
        let data; try { data = JSON.parse(text); } catch { throw new Error('This isn’t a Type Fool backup.'); }
        if (data.app !== 'Type Fool') throw new Error('This isn’t a Type Fool backup.');
        const n = await restoreBackup(app, data);
        if (n === null) continue;
        app.bus.emit('library');
        toast(`Restored ${n} ${n === 1 ? 'story' : 'stories'}${data.settingsBack ? ' and your settings' : ''} from “${file.name}”`);
        if (data.kind === 'project' && data.project) created = data.project;
        continue;
      }
      if (e === 'pdf') {
        const buf = await readFile(file, 'buffer');
        const busy = toast(`Reading “${file.name}”…`, { timeout: 60000 });
        let doc = null;
        try { const { readPDF } = await import('./formats/pdf-import.js'); doc = await readPDF(buf.slice ? buf.slice(0) : buf); } catch (err) { console.warn('pdf', err); }
        busy();
        const P = await import('./formats/pdf-import.js');
        const hasText = !!doc && doc.pages.some((pg) => pg.lines.length);
        const scriptLike = hasText && P.looksLikeScript(doc);
        const kind = await choosePdf(file.name, { hasText, scriptLike, pages: doc ? doc.pages.length : 0, into: !!(into && opts.into) });
        if (!kind) continue;
        const title = nameOnly(file.name);
        if (kind === 'attach' || kind === 'notes') {
          let target = into;
          if (!target) { const { loadInbox } = await import('./main.js'); target = await loadInbox(); }
          const n = toNote({ title, html: kind === 'notes' ? textToHTML(P.pdfText(doc)) : '<p><br></p>', created: file.lastModified, updated: Date.now() });
          const fid = uid('f');
          try { await db.putFile({ id: fid, projectId: target.id, noteId: n.id, name: file.name, type: 'application/pdf', size: file.size, blob: file, created: Date.now() }); n.attachments = [{ id: fid, name: file.name, type: 'application/pdf', size: file.size, created: Date.now() }]; } catch (err) { console.warn(err); }
          target.notes.unshift(n);
          logEvent(target, 'import', kind === 'attach' ? `Attached “${file.name}” to a new note` : `Imported “${file.name}” as a note`, { k: 'note', id: n.id });
          notesAdded++; notesTarget = target;
          if (target === app.project) app.touch('notes'); else { target.updated = Date.now(); await db.saveProject(target); }
          continue;
        }
        if (kind === 'prose') { const p = await proseProject(app, title, textToHTML(P.pdfText(doc)), 'prose'); logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p; continue; }
        const s = P.pdfToScreenplay(doc);
        if (!s.paras.length) { toast('Couldn’t find screenplay pages in that PDF.'); continue; }
        const p = await scriptProject(app, { paras: s.paras, title: titleFromTP(s.titlePage?.paras, title), titlePage: s.titlePage, fields: s.titlePage ? null : { title } });
        p.importedFrom = { kind: 'pdf', name: file.name, at: Date.now(), counts: s.counts };
        if (into && opts.into && opts.target !== 'notes') { await replaceScript(app, into, p, file.name); toast(`Script replaced from “${file.name}”`); continue; }
        logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p;
        toast('Rebuilt from the PDF’s layout. Give it a read against the original.', { timeout: 7000 });
        continue;
      }
      if (e === 'fdx') {
        const imp = importFDX(await readFile(file, 'text'));
        const title = titleFromTP(imp.titlePage?.paras, nameOnly(file.name));
        const p = await scriptProject(app, { paras: imp.paras, title, fdx: imp.fdx, smart: imp.smart, page: imp.page, specs: imp.specs, titlePage: imp.titlePage });
        if (imp.warnings && imp.warnings.length) console.warn('FDX import', imp.warnings);
        if (into && opts.into && opts.target !== 'notes') { await replaceScript(app, into, p, file.name); toast(`Script replaced from “${file.name}”`); continue; }
        logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p;
        continue;
      }
      if (e === 'fountain' || e === 'spmd') {
        const { paras, title } = importFountain(await readFile(file, 'text'));
        const p = await scriptProject(app, { paras, title: title.title || nameOnly(file.name), fields: { title: title.title || nameOnly(file.name), credit: title.credit || 'Written by', author: title.author || title.authors || '', source: title.source || '', draft: '', date: title['draft date'] || title.date || '', contact: title.contact || '' } });
        if (into && opts.into && opts.target !== 'notes') { await replaceScript(app, into, p, file.name); toast(`Script replaced from “${file.name}”`); continue; }
        logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p;
        continue;
      }
      if (opts.target === 'notes' || e === 'enex') { await addNotes(await notesFromFile(file), file.name); continue; }
      if (['txt', 'docx', 'md', 'markdown', 'html', 'htm'].includes(e)) {
        let text, html = null;
        if (e === 'docx') { const r = await docxToHTML(await readFile(file, 'buffer')); text = r.text; html = r.html; }
        else if (e === 'md' || e === 'markdown') { text = await readFile(file, 'text'); html = markdownToHTML(text); }
        else if (e === 'html' || e === 'htm') { const n = (await notesFromFile(file))[0]; html = n.html; text = plain(html); }
        else text = await readFile(file, 'text');
        if (!String(text || '').trim() && !/<img/i.test(html || '')) { toast(`“${file.name}” is empty.`); continue; }
        const scriptLike = (text.match(/^\s*(INT|EXT|INT\.?\/EXT|I\/E)[.\s]/gim) || []).length >= 2;
        const kind = await chooseKind(file.name, scriptLike, e === 'txt' || e === 'docx');
        if (!kind) continue;
        if (kind === 'notes') { await addNotes(html ? [{ title: nameOnly(file.name), html, created: file.lastModified }] : [{ title: nameOnly(file.name), html: textToHTML(text), created: file.lastModified }], file.name); continue; }
        if (kind === 'prose' || kind === 'poetry') { const p = await proseProject(app, nameOnly(file.name), html || textToHTML(text), kind); logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p; continue; }
        const { paras, title } = importFountain(text);
        const p = await scriptProject(app, { paras, title: title.title || nameOnly(file.name), fields: { title: title.title || nameOnly(file.name) } });
        if (into && opts.into) { await replaceScript(app, into, p, file.name); continue; }
        logEvent(p, 'import', `Started from “${file.name}”`); await app.addProject(p); created = p;
        continue;
      }
      toast(`“${file.name}” isn’t a format Type Fool can open.`);
    } catch (err) {
      console.error(err);
      toast(`Couldn’t import “${file.name}”: ${err.message || err}`, { kind: 'bad', timeout: 9000 });
    }
  }
  if (scanNote && notesAdded === 1 && !created) {
    // straight to the page, ready to type it up
    if (notesTarget.id === INBOX_ID) app.go(`#/ideas/${scanNote.id}`); else app.go(`#/p/${notesTarget.id}/notebook/${scanNote.id}`);
    return;
  }
  if (notesAdded) {
    const where = notesTarget && notesTarget.id === INBOX_ID ? 'Ideas' : 'the notebook';
    toast(`Imported ${notesAdded} note${notesAdded === 1 ? '' : 's'} into ${where}`, { action: 'Open', onAction: () => notesTarget.id === INBOX_ID ? app.go('#/ideas') : app.open('notebook') });
    if (notesTarget === app.project) app.rerender();
  }
  if (created) {
    const full = await db.loadProject(created.id);
    if (full) {
      app.go(`#/p/${full.id}/script`); toast(`Opened “${full.title}”`);
      // a script that arrived whole: offer to fill Characters and Locations from it
      if ((full.script || []).some((x) => x.t === 'character') && !full.characters.length) {
        const t0 = Date.now();
        const wait = () => { if (app.project && app.project.id === full.id) { import('./views/breakdown.js').then(({ breakDown }) => breakDown(app, { auto: true })); } else if (Date.now() - t0 < 5000) setTimeout(wait, 120); };
        setTimeout(wait, 500);
      }
    }
  }
}
/** What to do with a PDF. */
function choosePdf(fileName, { hasText, scriptLike, pages, into }) {
  return new Promise((resolve) => {
    const opt = (id, ic, t, sub, primary, disabled) => h('button.card-box', { disabled: disabled || null, style: { display: 'flex', gap: '12px', alignItems: 'center', width: '100%', textAlign: 'left', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1, padding: '12px 14px', ...(primary ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-soft)' } : {}) }, onclick: () => !disabled && m.close(id) },
      h('span', { style: { color: 'var(--accent)' }, html: icon(ic) }), h('span.grow', h('div', { style: { fontWeight: 650 } }, t), h('div.small.muted', sub)));
    const m = modal({
      title: `“${fileName}”`, sub: hasText ? `${pages} page${pages === 1 ? '' : 's'} of text${scriptLike ? ', laid out like a screenplay' : ''}.` : 'This PDF has no text layer (it’s probably a scan), so its words can’t be read. You can still keep it with your notes.', size: 'narrow',
      body: h('div.col', { style: { gap: '8px' } },
        opt('script', 'clapperboard', into ? 'Replace this story’s script' : 'A screenplay', 'Scene headings, action, characters and dialogue, rebuilt from the page layout. Read it against the PDF after.', scriptLike, !hasText),
        opt('notes', 'notebook-pen', 'Notes', 'The text, in the notebook, ready to Develop into the story. The PDF stays attached.', hasText && !scriptLike, !hasText),
        opt('attach', 'paperclip', 'Attach it to a note', 'Keep the PDF as it is, in a new note, to open and read any time.', !hasText),
        opt('prose', 'scroll-text', 'A prose draft', 'A new story from the text, for a short story or novel.', false, !hasText || into)),
      onClose: (v) => resolve(v || null),
    });
  });
}

/* ---------------- export dialog ---------------- */
export function exportDialog(app) {
  const p = app.project;
  if (!p) return;
  const lay = app.getLayout();
  const parts = new Set(['bible', 'characters', 'places', 'decisions', 'beats', 'outline', 'questions']);
  const run = (fn) => async () => { try { m.close(); await fn(); } catch (e) { console.error(e); toast('Export failed: ' + (e.message || e), { kind: 'bad', timeout: 8000 }); } };
  const tile = (ic, title, sub, fn, primary = false) => h('button.card-box', { style: { display: 'flex', gap: '12px', alignItems: 'center', textAlign: 'left', cursor: 'pointer', width: '100%', padding: '12px 14px', ...(primary ? { borderColor: 'var(--accent)', boxShadow: '0 0 0 3px var(--accent-soft)' } : {}) }, onclick: run(fn) },
    h('span', { style: { width: '38px', height: '38px', borderRadius: '10px', display: 'grid', placeItems: 'center', background: primary ? 'var(--accent)' : 'var(--surface-3)', color: primary ? 'var(--accent-ink)' : 'var(--ink-2)', flex: 'none' }, html: icon(ic) }),
    h('span.grow', h('div', { style: { fontWeight: 650 } }, title), h('div.small.muted', sub)));
  const withTitle = h('input.switch', { type: 'checkbox', checked: titleParasOf(p).length ? true : null, disabled: !titleParasOf(p).length || null });
  const chips = h('div.tags');
  for (const [k, l] of DOC_PARTS) { const c = h('button.chip.on', l); c.addEventListener('click', () => { if (parts.has(k)) parts.delete(k); else parts.add(k); c.classList.toggle('on', parts.has(k)); }); chips.append(c); }
  const share = isIOS || canShareFiles();
  // the formats most people need are always there; the rest wait behind one tap
  const moreFormats = h('button.card-box.more-formats', { style: { display: 'flex', gap: '12px', alignItems: 'center', textAlign: 'left', cursor: 'pointer', width: '100%', padding: '12px 14px' } },
    h('span', { style: { width: '38px', height: '38px', borderRadius: '10px', display: 'grid', placeItems: 'center', background: 'var(--surface-3)', color: 'var(--ink-2)', flex: 'none' }, html: icon('ellipsis') }), h('span.grow', h('div', { style: { fontWeight: 650 } }, 'More formats'), h('div.small.muted', 'Plain text, and a scene list for scheduling')));
  moreFormats.addEventListener('click', () => { moreFormats.replaceWith(tile('type', 'Plain text', 'Formatted as on the page, for email or reading anywhere', () => exportPlainText(app)), tile('list', 'Scene list (.csv)', 'Headings, pages, lengths, cast and summaries for scheduling', () => exportSceneCSV(app))); });
  const m = modal({
    title: 'Export & share', sub: `${p.title} · ${formatOf(p) === 'screenplay' ? `${lay.pages.length} page${lay.pages.length === 1 ? '' : 's'}` : `${manuscriptWords(p).toLocaleString('en-GB')} words`}${share ? ' · opens the share sheet for AirDrop, Files and Mail' : ''}`, size: 'wide',
    body: h('div.col', { style: { gap: '10px' } },
      ...(formatOf(p) !== 'screenplay' ? [
        h('div.section-title', { style: { marginTop: '4px' } }, formatOf(p) === 'poetry' ? 'Poems' : 'Manuscript'),
        h('div.grid2', { style: { gap: '10px' } },
          tile('file-text', 'PDF', formatOf(p) === 'poetry' ? 'One poem per page, with your name and page numbers' : 'Standard manuscript format: Courier 12, double-spaced, header and word count', () => exportManuscriptPDF(app), true),
          tile('file-down', 'Word (.docx)', formatOf(p) === 'poetry' ? 'Each poem on its own page' : 'Times 12, double-spaced, ready to submit or edit', () => exportManuscriptDocx(app)),
          tile('type', 'Markdown', 'Plain text with headings, for other writing apps', () => exportManuscriptText(app, true)),
          tile('file-down', 'Plain text', 'Readable anywhere', () => exportManuscriptText(app, false))),
        h('p.small.muted', { style: { margin: '2px 0 0' } }, 'Your name and contact for the first page come from the title page fields in the story menu.'),
      ] : []),
      formatOf(p) !== 'screenplay' ? null : h('div.section-title', { style: { marginTop: '4px' } }, 'Screenplay'),
      formatOf(p) !== 'screenplay' ? null : h('div.grid2', { style: { gap: '10px' } },
        tile('file-text', 'PDF', 'Industry format, Courier Prime 12 pt, ready to send', () => exportPDF(app, { titlePage: withTitle.checked }), true),
        tile('clapperboard', 'Final Draft (.fdx)', p.fdx ? 'Untouched paragraphs stay exactly as Final Draft wrote them' : 'Opens in Final Draft 10 and later, with scene cards', () => exportFDXFile(app)),
        tile('file-down', 'Fountain', 'Plain-text screenplay for Highland, Slugline, WriterSolo', () => exportFountainFile(app)),
        tile('file-down', 'Word (.docx)', 'Screenplay formatting with paragraph styles', () => exportScriptDocx(app)),
        moreFormats),
      formatOf(p) !== 'screenplay' ? null : h('label.row.small', { style: { marginTop: '2px' } }, withTitle, h('span', titleParasOf(p).length ? 'Include the title page in the PDF' : 'No title page yet. Add one from the story menu.')),
      h('div.section-title', 'Story documents'),
      h('p.small.muted', { style: { margin: 0 } }, 'Everything you developed around the script: choose what to include.'), chips,
      h('div.grid2', { style: { gap: '10px', marginTop: '4px' } },
        tile('file-down', 'Word document', 'Story bible, characters, beats and outline', () => exportStoryDocx(app, [...parts])),
        tile('printer', 'Print or save as PDF', 'Uses your device’s print sheet', () => printStory(app, [...parts])),
        tile('copy', 'Copy as Markdown', 'The parts you chose, as plain text for any app', async () => { await navigator.clipboard.writeText(storyMarkdown(p, [...parts])); toast('Copied to the clipboard'); }),
        tile('file-down', 'Notebook (Word)', `${p.notes.length} note${p.notes.length === 1 ? '' : 's'} with dates and tags`, () => notesDocx(p.notes, `${p.title} notebook`))),
      h('div.section-title', 'Back up'),
      h('div.grid2', { style: { gap: '10px' } },
        tile('archive', 'Back up this story', 'A .typefool file with everything, including drafts. AirDrop it to another device and open it there.', () => backupProject(app, p)),
        tile('archive', 'Back up everything', 'All stories and ideas in one file', () => backupAll(app)))),
  });
  return m;
}
