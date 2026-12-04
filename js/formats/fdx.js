// Final Draft (.fdx) import and export.
// Fidelity rule: anything this app does not edit is written back exactly as it was read.
// Untouched paragraphs, the title page and every other section are copied byte-for-byte;
// only paragraphs you changed are regenerated, in the same style Final Draft writes them.

import { parseXML, attr, kids, kid, find, findAll, textOf, escText, escAttr } from '../core/xml.js';
import { FD2T, TYPES, DEFAULT_SPECS, DEFAULT_PAGE, baseCue, parseHeading } from '../script/elements.js';

const DEF_TEXT = { AdornmentStyle: '0', Background: '#FFFFFFFFFFFF', Color: '#000000000000', Font: 'Courier Final Draft', RevisionID: '0', Size: '12', Style: '' };
let seq = 0;
const nid = (p) => p + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 6);

export function flagsKey(r) { return (r.b ? 1 : 0) | (r.i ? 2 : 0) | (r.u ? 4 : 0) | (r.s ? 8 : 0); }
export function paraSig(p) {
  return JSON.stringify([p.t, p.ft || '', p.al || '', p.pb ? 1 : 0, p.dual || '', p.n || '',
    (p.r || []).map((r) => [r.t, flagsKey(r), r.fx ? JSON.stringify(r.fx) : ''])]);
}
export function cardSig(card) { return card ? JSON.stringify([card.title || '', card.summary || '', card.color || '']) : JSON.stringify(['', '', '']); }

function mergeRuns(runs) {
  const out = [];
  for (const r of runs) {
    const prev = out[out.length - 1];
    if (prev && flagsKey(prev) === flagsKey(r) && JSON.stringify(prev.fx || null) === JSON.stringify(r.fx || null)) prev.t += r.t;
    else out.push({ ...r });
  }
  if (!out.length) out.push({ t: '' });
  return out;
}

function readRuns(pel) {
  const runs = [];
  for (const c of pel.children) {
    if (c.name !== 'Text') continue;
    const r = { t: textOf(c) };
    const style = attr(c, 'Style') || '';
    const extra = [];
    for (const s of style.split('+').filter(Boolean)) {
      if (s === 'Bold') r.b = true; else if (s === 'Italic') r.i = true; else if (s === 'Underline') r.u = true; else if (s === 'Strikeout') r.s = true; else extra.push(s);
    }
    const fx = {};
    for (const [k, v] of c.attrs) {
      if (k === 'Style') continue;
      if (DEF_TEXT[k] !== undefined && DEF_TEXT[k] === v) continue;
      fx[k] = v;
    }
    if (extra.length) fx.StyleExtra = extra.join('+');
    if (Object.keys(fx).length) r.fx = fx;
    runs.push(r);
  }
  return mergeRuns(runs.filter((r, i) => r.t !== '' || i === 0));
}

function color48ToHex(c) {
  if (!c || !/^#[0-9A-Fa-f]{12}$/.test(c)) return '';
  return '#' + c.slice(1, 3) + c.slice(5, 7) + c.slice(9, 11);
}
export function hexTo48(h) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h || '');
  if (!m) return '';
  return ('#' + m[1] + m[1] + m[2] + m[2] + m[3] + m[3]).toUpperCase();
}

function readSceneProps(pel) {
  const sp = kid(pel, 'SceneProperties');
  if (!sp) return null;
  const sum = kid(sp, 'Summary');
  const summary = sum ? kids(sum, 'Paragraph').map((pp) => kids(pp, 'Text').map(textOf).join('')).join('\n').trim() : '';
  return { title: attr(sp, 'Title') || '', summary, color: color48ToHex(attr(sp, 'Color')) };
}

/** Parse an FDX string. */
export function importFDX(src) {
  const warnings = [];
  const doc = parseXML(src);
  const root = kid(doc, 'FinalDraft');
  if (!root) throw new Error('This file is not a Final Draft document.');
  const content = kid(root, 'Content');
  if (!content) throw new Error('This Final Draft file has no script content.');

  const paras = [];
  let prevEnd = content.openEnd;
  let firstStart = -1, lastEnd = content.openEnd;
  let dualCount = 0;
  for (const c of content.children) {
    if (!c.name) continue;
    if (c.name !== 'Paragraph') continue;
    if (firstStart < 0) firstStart = c.start;
    const pre = firstStart === c.start ? '' : src.slice(prevEnd, c.start);
    const raw = src.slice(c.start, c.end);
    const dd = kid(c, 'DualDialogue');
    if (dd) {
      const gid = nid('dg');
      const inner = kids(dd, 'Paragraph');
      let side = 'L', seenChar = 0;
      const members = [];
      for (const ip of inner) {
        const ftype = attr(ip, 'Type') || 'Dialogue';
        const t = FD2T[ftype] || 'general';
        if (t === 'character') { seenChar++; if (seenChar === 2) side = 'R'; }
        const p = { id: nid('p'), t, r: readRuns(ip), dual: side, dg: gid };
        if (!FD2T[ftype]) p.ft = ftype;
        members.push(p);
      }
      if (members.length) {
        members[0].dsrc = raw; members[0].pre = pre; members[0].dids = members.map((m) => m.id);
        for (const m of members) m.sig = paraSig(m);
        paras.push(...members);
        dualCount++;
      }
    } else {
      const ftype = attr(c, 'Type') || 'General';
      const t = FD2T[ftype] || 'general';
      const p = { id: nid('p'), t, r: readRuns(c), src: raw, pre };
      if (!FD2T[ftype]) p.ft = ftype;
      if (ftype.startsWith('Outline')) p.ft = ftype;
      const al = attr(c, 'Alignment');
      if (al && al !== 'Left' && t !== 'transition') p.al = al.toLowerCase();
      if (attr(c, 'StartsNewPage') === 'Yes') p.pb = true;
      const num = attr(c, 'Number');
      if (num) p.n = num;
      if (t === 'scene') { const sp = readSceneProps(c); if (sp) p.sp = sp; p.csig = cardSig(sp); }
      if (find(c, 'DynamicLabel')) p.locked = true;
      p.sig = paraSig(p);
      paras.push(p);
    }
    prevEnd = c.end; lastEnd = c.end;
  }
  const prefix = firstStart >= 0 ? src.slice(0, firstStart) : src.slice(0, content.openEnd);
  const contentTail = src.slice(firstStart >= 0 ? lastEnd : content.openEnd, content.closeStart);
  const suffix = src.slice(content.closeStart);
  const sufOff = content.closeStart;

  // ---- title page
  const tpEl = kid(root, 'TitlePage');
  let titlePage = null;
  if (tpEl) {
    const tpContent = kid(tpEl, 'Content');
    const tparas = tpContent ? kids(tpContent, 'Paragraph').map((pp) => {
      const runs = kids(pp, 'Text').map((t) => {
        const r = { t: textOf(t) };
        const st = attr(t, 'Style') || '';
        if (st.includes('Bold')) r.b = true; if (st.includes('Italic')) r.i = true; if (st.includes('Underline')) r.u = true;
        const size = parseFloat(attr(t, 'Size') || '12'); if (size && size !== 12) r.size = size;
        const font = attr(t, 'Font'); if (font && font !== 'Courier Final Draft') r.font = font;
        return r;
      });
      const para = { al: (attr(pp, 'Alignment') || 'Left').toLowerCase(), l: parseFloat(attr(pp, 'LeftIndent') || '1'), r2: parseFloat(attr(pp, 'RightIndent') || '7.5'), r: runs.length ? runs : [{ t: '' }], pb: attr(pp, 'StartsNewPage') === 'Yes' };
      // "contact <tab> draft" on one line: Final Draft right-aligns what follows the tab at a right tab stop
      const tabs = kid(pp, 'Tabstops');
      const rightTab = tabs ? kids(tabs, 'Tabstop').find((t) => attr(t, 'Type') === 'Right') : null;
      const at = runs.findIndex((r) => r.t.includes('\t'));
      if (rightTab && at >= 0) {
        const cut = runs[at].t.indexOf('\t');
        const left = [...runs.slice(0, at), { ...runs[at], t: runs[at].t.slice(0, cut) }].filter((r) => r.t);
        para.pair = (runs[at].t.slice(cut + 1) + runs.slice(at + 1).map((r) => r.t).join('')).replace(/\t/g, ' ').trim();
        para.r = left.length ? left : [{ t: '' }];
        para.tab = parseFloat(attr(rightTab, 'Position') || '7.5');
      }
      return para;
    }) : [];
    titlePage = { mode: 'custom', paras: tparas, src: src.slice(tpEl.start, tpEl.end), start: tpEl.start - sufOff, end: tpEl.end - sufOff };
    titlePage.sig = JSON.stringify(tparas);
    const hf = kid(tpEl, 'HeaderAndFooter');
    titlePage.hf = hf ? src.slice(hf.start, hf.end) : '';
  }

  // ---- element settings
  const specs = {};
  const enter = {};
  for (const es of kids(root, 'ElementSettings')) {
    const ftype = attr(es, 'Type');
    const t = FD2T[ftype] || ftype;
    const ps = kid(es, 'ParagraphSpec'), fs = kid(es, 'FontSpec'), bh = kid(es, 'Behavior');
    if (!ps) continue;
    const style = fs ? (attr(fs, 'Style') || '') : '';
    const spec = {
      l: parseFloat(attr(ps, 'LeftIndent') || '1.5'), r: parseFloat(attr(ps, 'RightIndent') || '7.5'), f: parseFloat(attr(ps, 'FirstIndent') || '0'),
      sb: Math.round(parseFloat(attr(ps, 'SpaceBefore') || '0') / 12), al: (attr(ps, 'Alignment') || 'Left').toLowerCase(),
      caps: /AllCaps/.test(style), b: /Bold/.test(style), i: /Italic/.test(style), u: /Underline/.test(style), np: attr(ps, 'StartsNewPage') === 'Yes',
      hidden: /HiddenText/.test(style),
    };
    specs[t] = spec;
    if (bh) { const rk = attr(bh, 'ReturnKey'); if (rk && FD2T[rk] && FD2T[ftype]) enter[FD2T[ftype]] = FD2T[rk]; }
  }

  // ---- page layout and continueds
  const page = {};
  const pl = kid(root, 'PageLayout');
  if (pl) {
    page.top = parseFloat(attr(pl, 'TopMargin') || '72') / 72; page.bottom = parseFloat(attr(pl, 'BottomMargin') || '72') / 72;
    page.header = parseFloat(attr(pl, 'HeaderMargin') || '36') / 72; page.footer = parseFloat(attr(pl, 'FooterMargin') || '36') / 72;
    page.smartQuotes = attr(pl, 'UsesSmartQuotes') !== 'No';
    page.sentences = attr(pl, 'BreakDialogueAndActionAtSentences') !== 'No';
    const ps = kid(pl, 'PageSize');
    if (ps) { page.w = parseFloat(attr(ps, 'Width') || '8.5'); page.h = parseFloat(attr(ps, 'Height') || '11'); }
  }
  const mc = kid(root, 'MoresAndContinueds');
  if (mc) {
    const db = kid(mc, 'DialogueBreaks');
    if (db) {
      page.autoContd = attr(db, 'AutomaticCharacterContinueds') !== 'No';
      page.moreText = attr(db, 'DialogueBottom') || '(MORE)';
      page.contdText = attr(db, 'DialogueTop') || "(CONT'D)";
      page.more = attr(db, 'BottomOfPage') !== 'No';
    }
  }
  const hf = kid(root, 'HeaderAndFooter');
  if (hf) page.headerFirst = attr(hf, 'HeaderFirstPage') === 'Yes';
  if (paras.some((p) => p.t === 'scene' && p.n)) page.sceneNumbers = true;

  // ---- SmartType lists
  const st = kid(root, 'SmartType');
  const list = (name, item) => { const el = st && kid(st, name); return el ? kids(el, item).map(textOf).filter(Boolean) : []; };
  const smart = { characters: list('Characters', 'Character'), locations: list('Locations', 'Location'), times: list('TimesOfDay', 'TimeOfDay'), extensions: list('Extensions', 'Extension'), transitions: list('Transitions', 'Transition') };

  const scriptChars = [...new Set(paras.filter((p) => p.t === 'character').map((p) => baseCue(p.r.map((r) => r.t).join(''))).filter(Boolean))];
  const scriptLocs = [...new Set(paras.filter((p) => p.t === 'scene').map((p) => parseHeading(p.r.map((r) => r.t).join('')).loc.toUpperCase()).filter(Boolean))];
  const fdx = { prefix, contentTail, suffix, version: attr(root, 'Version') || '5', hasLyricsSpec: !!specs.lyrics, scriptChars, scriptLocs };
  if (dualCount) warnings.push(`${dualCount} dual-dialogue block${dualCount > 1 ? 's' : ''} imported.`);
  return { paras, titlePage, specs, enter, page, smart, fdx, warnings };
}

/* ---------------- export ---------------- */

const sortAttrs = (o) => Object.keys(o).sort().map((k) => ` ${k}="${escAttr(o[k])}"`).join('');

function textXML(r, ind) {
  const a = {};
  const st = [];
  if (r.b) st.push('Bold'); if (r.i) st.push('Italic'); if (r.u) st.push('Underline'); if (r.s) st.push('Strikeout');
  if (r.fx) {
    for (const [k, v] of Object.entries(r.fx)) { if (k === 'StyleExtra') st.push(...String(v).split('+').filter(Boolean)); else a[k] = v; }
  }
  if (st.length) a.Style = st.join('+');
  return `${ind}<Text${sortAttrs(a)}>${escText(r.t)}</Text>`;
}

function scenePropsXML(p, card, origChildXML, ind) {
  const title = card ? (card.title || '') : (p.sp ? p.sp.title : '');
  const summary = card ? (card.summary || '') : (p.sp ? p.sp.summary : '');
  const color = card && card.color ? hexTo48(card.color) : '';
  let orig = origChildXML || '';
  let attrs = { Title: title };
  let inner = '';
  if (orig) {
    const el = kid(parseXML(orig), 'SceneProperties');
    for (const [k, v] of el.attrs) attrs[k] = v;
    attrs.Title = title;
    if (color) attrs.Color = color; else if (card && !card.color) delete attrs.Color;
    inner = el.children.filter((c) => c.name && c.name !== 'Summary').map((c) => orig.slice(c.start, c.end)).join(`\n${ind}  `);
  } else if (color) attrs.Color = color;
  let sumXML = '';
  if (summary) {
    sumXML = `<Summary>\n${ind}    <Paragraph Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="0.00" RightIndent="1.39" SpaceBefore="0" Spacing="1" StartsNewPage="No">\n${ind}      <Text>${escText(summary)}</Text>\n${ind}    </Paragraph>\n${ind}  </Summary>`;
  }
  const body = [inner, sumXML].filter(Boolean).join(`\n${ind}  `);
  if (!body) return `${ind}<SceneProperties${sortAttrs(attrs)}/>`;
  return `${ind}<SceneProperties${sortAttrs(attrs)}>\n${ind}  ${body}\n${ind}</SceneProperties>`;
}

function paraXML(p, opts, ind = '    ') {
  const base = {};
  const extraChildren = [];
  let spOrig = '', origAl = '', origSNP = '';
  if (p.src) {
    const el = kid(parseXML(p.src), 'Paragraph');
    origAl = attr(el, 'Alignment') || ''; origSNP = attr(el, 'StartsNewPage') || '';
    for (const [k, v] of el.attrs) if (!['Type', 'Alignment', 'StartsNewPage', 'Number'].includes(k)) base[k] = v;
    for (const c of el.children) {
      if (!c.name || c.name === 'Text') continue;
      if (c.name === 'SceneProperties') { spOrig = p.src.slice(c.start, c.end); continue; }
      extraChildren.push(`${ind}  ` + p.src.slice(c.start, c.end));
    }
  }
  const t = p.ft || (TYPES[p.t] ? TYPES[p.t].fd : 'General');
  base.Type = t;
  if (p.al && p.al !== 'left') base.Alignment = p.al[0].toUpperCase() + p.al.slice(1);
  else if (origAl) base.Alignment = origAl === 'Right' && p.t === 'transition' ? 'Right' : 'Left';
  if (p.pb) base.StartsNewPage = 'Yes'; else if (origSNP) base.StartsNewPage = 'No';
  if (p.n && opts.sceneNumbers !== false) base.Number = p.n;
  const lines = [`${ind}<Paragraph${sortAttrs(base)}>`];
  if (p.t === 'scene') {
    const card = opts.cardFor ? opts.cardFor(p) : null;
    if (card || spOrig) lines.push(scenePropsXML(p, card, spOrig, ind + '  '));
  }
  lines.push(...extraChildren);
  let runs = mergeRuns((p.r && p.r.length) ? p.r : [{ t: '' }]);
  if (p.t === 'lyrics' && !opts.lyricsElement) runs = runs.map((r) => ({ ...r, i: true }));
  for (const r of runs) lines.push(textXML(r, ind + '  '));
  lines.push(`${ind}</Paragraph>`);
  return lines.join('\n');
}

function dualXML(members, opts) {
  const inner = members.map((m) => paraXML({ ...m, src: undefined, pre: undefined }, opts, '        ')).join('\n');
  return `    <Paragraph>\n      <DualDialogue>\n${inner}\n      </DualDialogue>\n    </Paragraph>`;
}

/** Build the <Content> paragraphs. */
function contentXML(paras, opts) {
  const out = [];
  let first = true;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    if (p.dual && p.dg) {
      const members = [];
      let j = i;
      while (j < paras.length && paras[j].dg === p.dg) { members.push(paras[j]); j++; }
      i = j - 1;
      const lead = members[0];
      const intact = lead.dsrc && lead.dids && lead.dids.length === members.length && lead.dids.every((id, k) => members[k].id === id) && members.every((m) => m.sig === paraSig(m));
      const xml = intact ? lead.dsrc : dualXML(members.map((m) => ({ ...m, t: m.t === 'lyrics' ? 'dialogue' : m.t })), opts);
      out.push((first ? '' : (lead.pre ?? '\n    ')) + xml);
      first = false;
      continue;
    }
    if (p.dual && !p.dg) {
      // dual created in the app: group consecutive dual paragraphs into one block
      const members = [p];
      let j = i + 1;
      while (j < paras.length && paras[j].dual && !paras[j].dg) { members.push(paras[j]); j++; }
      i = j - 1;
      out.push((first ? '' : '\n    ') + dualXML(members, opts));
      first = false;
      continue;
    }
    let unchanged = p.src && p.sig === paraSig(p);
    if (unchanged && p.t === 'scene' && opts.cardFor) unchanged = (p.csig || cardSig(null)) === cardSig(opts.cardFor(p));
    const xml = unchanged ? p.src : paraXML(p, opts);
    out.push((first ? '' : (p.pre ?? '\n    ')) + xml);
    first = false;
  }
  return out.join('');
}

function titlePageXML(tp) {
  const ind = '      ';
  const paras = (tp.paras || []).map((pp) => {
    const a = { Alignment: (pp.al || 'left')[0].toUpperCase() + (pp.al || 'left').slice(1), FirstIndent: '0.00', Leading: 'Regular', LeftIndent: (pp.l ?? 1).toFixed(2), RightIndent: (pp.r2 ?? 7.5).toFixed(2), SpaceBefore: '0', Spacing: '1', StartsNewPage: pp.pb ? 'Yes' : 'No' };
    const runs = (pp.r || []).filter((r) => r.t);
    const rows = [];
    if (!runs.length && !pp.pair) return `${ind}<Paragraph${sortAttrs(a)}/>`;
    for (const r of runs) {
      const ta = {};
      const st = []; if (r.b) st.push('Bold'); if (r.i) st.push('Italic'); if (r.u) st.push('Underline');
      if (st.length) ta.Style = st.join('+');
      if (r.size && r.size !== 12) ta.Size = String(r.size);
      if (r.font) ta.Font = r.font;
      rows.push(`${ind}  <Text${sortAttrs(ta)}>${escText(r.t)}</Text>`);
    }
    if (pp.pair) {
      // the draft or date sits at the right margin on the same line: Final Draft needs a right tab stop for that
      const tab = pp.tab || 7.5;
      a.RightIndent = Math.max(pp.r2 ?? 7.5, tab + 0.5).toFixed(2); // room past the stop, or the last word wraps
      rows.push(`${ind}  <Text>${escText('\t' + pp.pair)}</Text>`);
      rows.push(`${ind}  <Tabstops>\n${ind}    <Tabstop Position="${tab.toFixed(2)}" Type="Right"/>\n${ind}  </Tabstops>`);
    }
    return `${ind}<Paragraph${sortAttrs(a)}>\n${rows.join('\n')}\n${ind}</Paragraph>`;
  });
  const hf = tp.hf ? `    ${tp.hf}\n` : '';
  return `<TitlePage>\n${hf}    <Content>\n${paras.join('\n')}\n    </Content>\n  </TitlePage>`;
}

function insertListItems(suffix, listName, itemName, items) {
  if (!items.length) return suffix;
  const stStart = suffix.indexOf('<SmartType>');
  if (stStart < 0) return suffix;
  const stEnd = suffix.indexOf('</SmartType>', stStart);
  const block = suffix.slice(stStart, stEnd);
  const close = block.indexOf(`</${listName}>`);
  const xml = items.map((x) => `      <${itemName}>${escText(x)}</${itemName}>\n`).join('');
  if (close >= 0) {
    const abs = stStart + close;
    const lineStart = suffix.lastIndexOf('\n', abs) + 1;
    return suffix.slice(0, lineStart) + xml + suffix.slice(lineStart);
  }
  const selfClose = block.indexOf(`<${listName}/>`);
  if (selfClose >= 0) {
    const abs = stStart + selfClose;
    return suffix.slice(0, abs) + `<${listName}>\n${xml}    </${listName}>` + suffix.slice(abs + listName.length + 3);
  }
  return suffix;
}

const LYRICS_SPEC = `  <ElementSettings Type="Lyrics">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style="Italic"/>
    <ParagraphSpec Alignment="Left" FirstIndent="0.00" Leading="Regular" LeftIndent="2.50" RightIndent="6.00" SpaceBefore="0" Spacing="1" StartsNewPage="No"/>
    <Behavior PaginateAs="Dialogue" ReturnKey="Lyrics" Shortcut="0" WinShortcut="0"/>
  </ElementSettings>
`;

/** Export a project's script to FDX. */
export function exportFDX(project) {
  const paras = project.script || [];
  const cardsByPara = new Map((project.cards || []).filter((c) => c.pid).map((c) => [c.pid, c]));
  const usesLyrics = paras.some((p) => p.t === 'lyrics');
  const orig = project.fdx && project.fdx.prefix ? project.fdx : null;
  const opts = { cardFor: (p) => cardsByPara.get(p.id) || null, lyricsElement: true, sceneNumbers: true };

  if (orig) {
    let suffix = orig.suffix;
    // title page: copy original unless edited
    const tp = project.titlePage;
    if (tp && tp.start !== undefined && tp.src && tp.mode === 'custom') {
      const changed = JSON.stringify(tp.paras) !== tp.sig;
      if (changed) suffix = suffix.slice(0, tp.start) + titlePageXML(tp) + suffix.slice(tp.end);
    } else if (tp && tp.start !== undefined && tp.mode === 'fields') {
      suffix = suffix.slice(0, tp.start) + titlePageXML({ ...tp, paras: tp.fieldsParas || [] }) + suffix.slice(tp.end);
    }
    if (usesLyrics && !/<ElementSettings Type="Lyrics">/.test(suffix)) {
      const at = suffix.lastIndexOf('</ElementSettings>');
      if (at >= 0) { const eol = suffix.indexOf('\n', at) + 1; suffix = suffix.slice(0, eol) + LYRICS_SPEC + suffix.slice(eol); }
    }
    // SmartType: add new names and locations so Final Draft can autocomplete them
    const known = new Set([...(project.fdxSmart?.characters || []), ...(orig.scriptChars || [])].map((s) => s.toUpperCase()));
    const newChars = [...new Set(paras.filter((p) => p.t === 'character').map((p) => baseCue(p.r.map((r) => r.t).join(''))).filter((c) => c && !known.has(c)))];
    const knownLoc = new Set([...(project.fdxSmart?.locations || []), ...(orig.scriptLocs || [])].map((s) => s.toUpperCase()));
    const newLocs = [...new Set(paras.filter((p) => p.t === 'scene').map((p) => parseHeading(p.r.map((r) => r.t).join('')).loc.toUpperCase()).filter((l) => l && !knownLoc.has(l)))];
    suffix = insertListItems(suffix, 'Characters', 'Character', newChars);
    suffix = insertListItems(suffix, 'Locations', 'Location', newLocs);
    return orig.prefix + contentXML(paras, opts) + orig.contentTail + suffix;
  }
  return newFDX(project, paras, opts, usesLyrics);
}

function specXML(type, s) {
  const style = [s.b && 'Bold', s.i && 'Italic', s.u && 'Underline', s.caps && 'AllCaps'].filter(Boolean).join('+');
  const fdName = TYPES[type] ? TYPES[type].fd : type;
  const ret = { scene: 'Action', action: 'Action', character: 'Dialogue', paren: 'Dialogue', dialogue: 'Action', transition: 'Scene Heading', shot: 'Action', general: 'General', lyrics: 'Lyrics', newact: 'Scene Heading', endact: 'New Act', cast: 'Action' }[type] || 'Action';
  const pag = { scene: 'Scene Heading', shot: 'Scene Heading', character: 'Character', paren: 'Parenthetical', dialogue: 'Dialogue', lyrics: 'Dialogue', transition: 'Transition', newact: 'Scene Heading', endact: 'Character', general: 'General' }[type] || 'Action';
  const al = (s.al || 'left'); const AL = al[0].toUpperCase() + al.slice(1);
  return `  <ElementSettings Type="${fdName}">
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style="${style}"/>
    <ParagraphSpec Alignment="${AL}" FirstIndent="${(s.f || 0).toFixed(2)}" Leading="Regular" LeftIndent="${s.l.toFixed(2)}" RightIndent="${s.r.toFixed(2)}" SpaceBefore="${(s.sb || 0) * 12}" Spacing="1" StartsNewPage="${s.np ? 'Yes' : 'No'}"/>
    <Behavior PaginateAs="${pag}" ReturnKey="${ret}" Shortcut="${TYPES[type]?.key || '0'}" WinShortcut="${TYPES[type]?.key || '0'}"/>
  </ElementSettings>
`;
}

function newFDX(project, paras, opts, usesLyrics) {
  const s = project.settings || {};
  const page = { ...DEFAULT_PAGE, ...(s.page || {}) };
  const specs = { ...DEFAULT_SPECS, ...(project.specs || {}) };
  const types = ['general', 'scene', 'action', 'character', 'paren', 'dialogue', 'transition', 'shot', 'cast', 'newact', 'endact'];
  if (usesLyrics) types.push('lyrics');
  const tp = project.titlePage || { paras: [] };
  const tparas = tp.mode === 'fields' ? (tp.fieldsParas || []) : (tp.paras || []);
  const chars = [...new Set(paras.filter((p) => p.t === 'character').map((p) => baseCue(p.r.map((r) => r.t).join(''))).filter(Boolean))].sort();
  const locs = [...new Set(paras.filter((p) => p.t === 'scene').map((p) => parseHeading(p.r.map((r) => r.t).join('')).loc.toUpperCase()).filter(Boolean))];
  const times = [...new Set(paras.filter((p) => p.t === 'scene').map((p) => parseHeading(p.r.map((r) => r.t).join('')).time).filter(Boolean))];
  const L = (tag, item, arr) => arr.length ? `    <${tag}>\n${arr.map((x) => `      <${item}>${escText(x)}</${item}>`).join('\n')}\n    </${tag}>\n` : `    <${tag}/>\n`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FinalDraft DocumentType="Script" Template="No" Version="5">

  <Content>
${contentXML(paras, opts)}
  </Content>

  <HeaderAndFooter FooterFirstPage="Yes" FooterVisible="No" HeaderFirstPage="${page.headerFirst ? 'Yes' : 'No'}" HeaderVisible="Yes" StartingPage="1">
    <Header>
      <Paragraph Alignment="Right" FirstIndent="0.00" Leading="Regular" LeftIndent="1.25" RightIndent="-1.25" SpaceBefore="0" Spacing="1" StartsNewPage="No">
        <DynamicLabel Type="Page #"/>
        <Text>.</Text>
      </Paragraph>
    </Header>
    <Footer>
      <Paragraph Alignment="Right" FirstIndent="0.00" Leading="Regular" LeftIndent="1.25" RightIndent="-1.25" SpaceBefore="0" Spacing="1" StartsNewPage="No"/>
    </Footer>
  </HeaderAndFooter>

  <PageLayout BackgroundColor="#FFFFFFFFFFFF" BottomMargin="${Math.round(page.bottom * 72)}" BreakDialogueAndActionAtSentences="Yes" DocumentLeading="Normal" FooterMargin="${Math.round(page.footer * 72)}" ForegroundColor="#000000000000" HeaderMargin="${Math.round(page.header * 72)}" InvisiblesColor="#808080808080" TopMargin="${Math.round(page.top * 72)}" UsesSmartQuotes="${page.smartQuotes ? 'Yes' : 'No'}">
    <PageSize Height="${page.h.toFixed(2)}" Width="${page.w.toFixed(2)}"/>
  </PageLayout>

${types.map((t) => specXML(t, specs[t] || DEFAULT_SPECS[t])).join('')}
  ${titlePageXML({ paras: tparas, hf: '' })}

  <SmartType>
${L('Characters', 'Character', chars)}${L('Extensions', 'Extension', ['V.O.', 'O.S.', 'O.C.', "CONT'D"])}    <SceneIntros Separator=". ">
      <SceneIntro>INT</SceneIntro>
      <SceneIntro>EXT</SceneIntro>
      <SceneIntro>I/E</SceneIntro>
    </SceneIntros>
${L('Locations', 'Location', locs)}    <TimesOfDay Separator=" - ">
${[...new Set(['DAY', 'NIGHT', 'AFTERNOON', 'MORNING', 'EVENING', 'LATER', 'MOMENTS LATER', 'CONTINUOUS', ...times])].map((x) => `      <TimeOfDay>${escText(x)}</TimeOfDay>`).join('\n')}
    </TimesOfDay>
${L('Transitions', 'Transition', ['CUT TO:', 'FADE IN:', 'FADE OUT.', 'FADE TO:', 'DISSOLVE TO:', 'BACK TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'FADE TO BLACK.'])}  </SmartType>

  <MoresAndContinueds>
    <FontSpec AdornmentStyle="0" Background="#FFFFFFFFFFFF" Color="#000000000000" Font="Courier Final Draft" RevisionID="0" Size="12" Style=""/>
    <DialogueBreaks AutomaticCharacterContinueds="${page.autoContd ? 'Yes' : 'No'}" BottomOfPage="${page.more ? 'Yes' : 'No'}" DialogueBottom="${escAttr(page.moreText)}" DialogueTop="${escAttr(page.contdText)}" TopOfNext="Yes"/>
    <SceneBreaks ContinuedNumber="No" SceneBottom="(CONTINUED)" SceneBottomOfPage="No" SceneTop="CONTINUED:" SceneTopOfNext="No"/>
  </MoresAndContinueds>

  <SceneNumberOptions LeftLocation="0.75" NumberScheme="1A" RightLocation="7.38" ShowNumbersOnLeft="Yes" ShowNumbersOnRight="Yes"/>

</FinalDraft>
`;
}
