// Prose and poetry: turn manuscript sections into standard manuscript pages (Courier 12, double-spaced),
// poetry pages (one poem per page), plain text and Markdown.
import { runsText, charFlags, sliceRuns, wrapLines } from '../script/layout.js';
import { formatOf, manuscriptWords } from '../core/model.js';

/* ---------- HTML to blocks ---------- */
function inline(node, st = {}, out = []) {
  for (const c of node.childNodes || []) {
    if (c.nodeType === 3) { if (c.nodeValue) out.push({ t: c.nodeValue.replace(/[\t\r\n]+/g, ' '), ...st }); continue; }
    if (c.nodeType !== 1) continue;
    const tag = c.tagName;
    if (tag === 'BR') { out.push({ t: '\n', ...st }); continue; }
    if (tag === 'IMG') continue;
    const s2 = { ...st };
    if (tag === 'B' || tag === 'STRONG') s2.b = true;
    if (tag === 'I' || tag === 'EM') s2.i = true;
    if (tag === 'U') s2.u = true;
    inline(c, s2, out);
  }
  return out;
}
/** Section HTML -> [{type:'p'|'h'|'hr'|'li'|'quote', runs}] */
export function sectionBlocks(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html || '';
  const out = [];
  const walk = (root) => {
    let loose = [];
    const flush = () => { if (loose.length) { const d = document.createElement('p'); d.append(...loose); out.push({ type: 'p', runs: inline(d) }); loose = []; } };
    for (const n of [...root.childNodes]) {
      if (n.nodeType === 3 || ['B', 'I', 'U', 'S', 'EM', 'STRONG', 'SPAN', 'A', 'MARK', 'BR', 'CODE'].includes(n.tagName)) { loose.push(n); continue; }
      flush();
      const tag = n.tagName;
      if (tag === 'P' || tag === 'PRE') out.push({ type: 'p', runs: inline(n) });
      else if (/^H[1-3]$/.test(tag)) out.push({ type: 'h', runs: inline(n) });
      else if (tag === 'HR') out.push({ type: 'hr', runs: [] });
      else if (tag === 'BLOCKQUOTE') out.push({ type: 'quote', runs: inline(n) });
      else if (tag === 'UL' || tag === 'OL') [...n.children].forEach((li, i) => out.push({ type: 'li', runs: [{ t: tag === 'OL' ? `${i + 1}. ` : '• ' }, ...inline(li)] }));
      else if (tag === 'DIV') walk(n);
    }
    flush();
  };
  walk(tpl.content);
  // trim trailing whitespace runs; normalise empty paragraphs to blank lines
  for (const b of out) { const t = runsText(b.runs); if (!t.trim()) b.runs = []; }
  while (out.length && out[out.length - 1].type === 'p' && !out[out.length - 1].runs.length) out.pop();
  return out;
}

/* ---------- helpers ---------- */
export function roundWords(n) { if (n < 1000) return Math.max(100, Math.round(n / 100) * 100); if (n < 20000) return Math.round(n / 100) * 100; return Math.round(n / 1000) * 1000; }
function surname(name) { const w = String(name || '').trim().split(/\s+/); return w[w.length - 1] || 'Author'; }
function keyword(title) { const w = String(title || 'Untitled').toUpperCase().replace(/^(THE|A|AN)\s+/, '').split(/\s+/); return w.slice(0, 3).join(' '); }
const style = (r) => (r.b ? 'b' : '') + (r.i ? 'i' : '') || 'r';

/**
 * Manuscript pages for makePDF. Prose: standard manuscript format. Poetry: one poem per page.
 * project.titlePage.fields supply name, contact and title.
 */
export function manuscriptPages(project, { a4 = false } = {}) {
  const fmt = formatOf(project);
  const W = a4 ? 8.27 : 8.5, H = a4 ? 11.69 : 11;
  const M = 72; // 1in margins
  const cw = 7.2; // Courier 12 pt advance
  const cpl = Math.floor((W * 72 - 2 * M) / cw);
  const f = project.titlePage?.fields || {};
  const author = (f.author || '').split('\n')[0] || '';
  const contact = [author, ...String(f.contact || '').split('\n')].map((s) => s.trim()).filter(Boolean);
  const title = f.title || project.title || 'Untitled';
  const pages = [];
  let page = null, y = 0;
  const lineH = fmt === 'poetry' ? 12 : 24;
  const bottom = H * 72 - M;
  const newPage = () => {
    page = { w: W * 72, h: H * 72, items: [] };
    pages.push(page);
    y = M;
    if (pages.length > 1) {
      const head = fmt === 'poetry' ? `${surname(author)} / ${pages.length}` : `${surname(author)} / ${keyword(title)} / ${pages.length}`;
      page.items.push({ x: W * 72 - M - head.length * cw, y: 36 + 9.6, size: 12, style: 'r', text: head });
    }
  };
  const ensure = (h) => { if (!page || y + h > bottom + 0.5) newPage(); };
  const textLine = (runs, col = 0, h = lineH) => {
    ensure(h);
    let x = M + col * cw;
    for (const r of runs) { if (r.t) page.items.push({ x, y: y + 9.6, size: 12, style: style(r), text: r.t, u: !!r.u && !!r.t.trim() }); x += [...r.t].length * cw; }
    y += h;
  };
  const centred = (text, st = {}, h = lineH) => { const n = [...text].length; textLine([{ t: text, ...st }], Math.max(0, Math.floor((cpl - n) / 2)), h); };
  const para = (runs, { indent = 0, first = 0, h = lineH, hang = 0 } = {}) => {
    const text = runsText(runs);
    if (!text.trim()) { ensure(h); y += h; return; }
    const flags = charFlags(runs);
    const width = cpl - indent - hang;
    const lines = wrapLines(text, width, cpl - indent - first);
    lines.forEach(([a, b], i) => {
      let s = a; while (s < b && text[s] === ' ' && i > 0) s++;
      const col = indent + (i === 0 ? first : hang);
      textLine(sliceRuns(text, flags, s, b), col, h);
    });
  };

  newPage();
  const sections = project.manuscript?.sections || [];
  if (fmt === 'poetry') {
    for (const l of contact) textLine([{ t: l }], 0, 12);
    y += 24;
    sections.forEach((sec, si) => {
      if (si > 0) newPage();
      textLine([{ t: (sec.title || 'Untitled').toUpperCase(), b: true }], 0, 12);
      y += 12;
      for (const b of sectionBlocks(sec.html)) {
        if (b.type === 'hr') { y += 12; continue; }
        if (!b.runs.length) { y += 12; continue; }
        // each <br> inside a paragraph is its own line of the poem
        const text = runsText(b.runs);
        const flags = charFlags(b.runs);
        let start = 0;
        for (const part of text.split('\n')) {
          const end = start + part.length;
          para(sliceRuns(text, flags, start, end), { h: 12, hang: 4 });
          start = end + 1;
        }
      }
    });
    return pages;
  }
  // prose: first page
  const words = manuscriptWords(project);
  const wc = `about ${roundWords(words).toLocaleString('en-GB')} words`;
  contact.forEach((l, i) => { if (i === 0) { page.items.push({ x: W * 72 - M - wc.length * cw, y: M + 9.6, size: 12, style: 'r', text: wc }); } textLine([{ t: l }], 0, 12); });
  if (!contact.length) textLine([{ t: wc }], cpl - wc.length, 12);
  const novel = project.kind === 'novel';
  y = Math.max(y, novel ? H * 72 * 0.42 : H * 72 * 0.38);
  centred(title.toUpperCase());
  if (author) centred(`by ${author}`);
  if (novel) newPage(); else y += lineH;
  sections.forEach((sec, si) => {
    const blocks = sectionBlocks(sec.html);
    if (novel) {
      if (si > 0) newPage();
      y = Math.max(y, H * 72 * 0.33);
      centred(sec.title || `Chapter ${si + 1}`);
      y += lineH;
    } else if (si > 0) { centred('#'); }
    if (!novel && sec.title && sections.length > 1) centred(sec.title, { b: true });
    let firstPara = true;
    for (const b of blocks) {
      if (b.type === 'hr') { centred('#'); firstPara = true; continue; }
      if (b.type === 'h') { const t = runsText(b.runs).trim(); if (t) centred(t, { b: true }); firstPara = true; continue; }
      if (b.type === 'quote') { para(b.runs, { indent: 5 }); continue; }
      if (b.type === 'li') { para(b.runs, { indent: 5, hang: 2 }); continue; }
      if (!b.runs.length) continue;
      para(b.runs, { first: 5 });
      firstPara = false;
    }
  });
  y += lineH;
  centred('END');
  return pages;
}

/* ---------- text and Markdown ---------- */
const mdRuns = (runs) => runs.map((r) => { let t = r.t.replace(/([*_\\])/g, '\\$1'); if (!t.trim()) return t; const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0]; t = t.trim(); if (r.b && r.i) t = `***${t}***`; else if (r.b) t = `**${t}**`; else if (r.i) t = `*${t}*`; return lead + t + trail; }).join('');
export function manuscriptText(project, { markdown = false } = {}) {
  const fmt = formatOf(project);
  const f = project.titlePage?.fields || {};
  const out = [];
  const title = f.title || project.title || 'Untitled';
  out.push(markdown ? `# ${title}` : title.toUpperCase());
  if (f.author) out.push(markdown ? `*by ${f.author.split('\n')[0]}*` : `by ${f.author.split('\n')[0]}`);
  out.push('');
  (project.manuscript?.sections || []).forEach((sec, i) => {
    if (sec.title || fmt !== 'prose' || project.kind === 'novel') out.push(markdown ? `## ${sec.title || (fmt === 'poetry' ? 'Untitled' : `Chapter ${i + 1}`)}` : `${(sec.title || '').toUpperCase()}`, '');
    else if (i > 0) out.push(markdown ? '* * *' : '#', '');
    for (const b of sectionBlocks(sec.html)) {
      const t = markdown ? mdRuns(b.runs) : runsText(b.runs);
      if (b.type === 'hr') { out.push(markdown ? '* * *' : '#', ''); continue; }
      if (b.type === 'h') { out.push(markdown ? `### ${t}` : t.toUpperCase(), ''); continue; }
      if (b.type === 'quote') { out.push(markdown ? `> ${t}` : `    ${t}`, ''); continue; }
      if (b.type === 'li') { out.push(t); continue; }
      if (fmt === 'poetry') { out.push(markdown ? t.replace(/\n/g, '  \n') + '  ' : t); continue; }
      out.push(t, '');
    }
    out.push('');
  });
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
