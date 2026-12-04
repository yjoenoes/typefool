// Fountain (plain-text screenplay) import and export. https://fountain.io/syntax
import { looksLikeScene, baseCue } from '../script/elements.js';

let seq = 0;
const nid = () => 'p' + Date.now().toString(36) + (seq++).toString(36) + Math.random().toString(36).slice(2, 5);

/** Parse Fountain emphasis into runs. */
export function parseEmphasis(text) {
  const runs = [];
  let b = false, i = false, u = false, buf = '';
  const flush = () => { if (buf) { runs.push({ t: buf, ...(b && { b: true }), ...(i && { i: true }), ...(u && { u: true }) }); buf = ''; } };
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === '\\' && k + 1 < text.length && '*_\\'.includes(text[k + 1])) { buf += text[k + 1]; k++; continue; }
    if (c === '*') {
      let n = 1; while (text[k + n] === '*' && n < 3) n++;
      const closing = (n === 3 && b && i) || (n === 2 && b) || (n === 1 && i);
      const hasClose = closing || text.indexOf('*'.repeat(n), k + n) > k + n;
      if (!hasClose) { buf += '*'.repeat(n); k += n - 1; continue; }
      flush();
      if (n === 3) { b = !b; i = !i; } else if (n === 2) b = !b; else i = !i;
      k += n - 1; continue;
    }
    if (c === '_') {
      const hasClose = u || text.indexOf('_', k + 1) > k;
      if (!hasClose || (/\w/.test(text[k - 1] || '') && /\w/.test(text[k + 1] || '') && !u)) { buf += c; continue; }
      flush(); u = !u; continue;
    }
    buf += c;
  }
  flush();
  return runs.length ? runs : [{ t: '' }];
}

const TRANS_RE = /^[A-Z0-9 .'’\-]+TO:$/;

/** Import Fountain text. Returns { paras, title (fields), notes } */
export function importFountain(src) {
  let text = src.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
  // boneyard
  text = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const lines = text.split('\n');
  let li = 0;
  const title = {};
  // title page: key: value at very top
  if (/^[A-Za-z ]+:/.test(lines[0] || '')) {
    let key = null;
    while (li < lines.length && lines[li].trim() !== '') {
      const l = lines[li];
      const m = l.match(/^([A-Za-z][A-Za-z ]*):\s*(.*)$/);
      if (m && !/^\s/.test(l)) { key = m[1].toLowerCase().trim(); title[key] = m[2].trim(); }
      else if (key) title[key] = (title[key] ? title[key] + '\n' : '') + l.trim();
      li++;
    }
  }
  const paras = [];
  const push = (t, raw, extra = {}) => {
    const notes = [];
    const clean = raw.replace(/\[\[([\s\S]*?)\]\]/g, (_, n) => { notes.push(n.trim()); return ''; }).replace(/\s+$/, '');
    const p = { id: nid(), t, r: parseEmphasis(clean), ...extra };
    if (notes.length) p.notes = notes.map((n) => ({ id: nid(), text: n, at: Date.now() }));
    paras.push(p);
    return p;
  };
  const blankBefore = (k) => k <= 0 || lines[k - 1].trim() === '';
  let pendingPB = false;
  while (li < lines.length) {
    const raw = lines[li];
    const line = raw.trim();
    if (line === '') { li++; continue; }
    if (/^={3,}$/.test(line)) { pendingPB = true; li++; continue; }
    const mark = (p) => { if (pendingPB && p) { p.pb = true; pendingPB = false; } return p; };
    if (/^#+\s*/.test(line)) { mark(push('outline', line.replace(/^#+\s*/, ''), { ft: 'Outline 1' })); li++; continue; }
    if (/^=(?!=)/.test(line)) { mark(push('outline', line.replace(/^=\s*/, ''), { ft: 'Outline Body' })); li++; continue; }
    if (/^>.*<$/.test(line)) { mark(push('action', line.slice(1, -1).trim(), { al: 'center' })); li++; continue; }
    if (/^>/.test(line)) { mark(push('transition', line.slice(1).trim())); li++; continue; }
    if (/^~/.test(line)) { mark(push('lyrics', line.slice(1).trimStart())); li++; continue; }
    if (/^\.(?!\.)/.test(line) || (looksLikeScene(line) && blankBefore(li))) {
      let h = line.replace(/^\./, '');
      let n;
      h = h.replace(/\s*#([\w.\-]+)#\s*$/, (_, x) => { n = x; return ''; });
      const p = mark(push('scene', h));
      if (n) p.n = n;
      li++; continue;
    }
    const next = (lines[li + 1] || '').trim();
    const isCue = (/^@/.test(line) || (/^[^a-z]*[A-Z][^a-z]*$/.test(line.replace(/\(.*?\)/g, '')) && !/^[!]/.test(line))) && blankBefore(li) && next !== '' && !TRANS_RE.test(line);
    if (isCue && !looksLikeScene(line)) {
      let cue = line.replace(/^@/, '');
      let dual = false;
      if (/\^\s*$/.test(cue)) { dual = true; cue = cue.replace(/\s*\^\s*$/, ''); }
      const c = mark(push('character', cue));
      const group = [c];
      li++;
      while (li < lines.length && lines[li].trim() !== '') {
        const dl = lines[li].trim();
        if (/^\(.*\)$/.test(dl)) group.push(push('paren', dl));
        else if (/^~/.test(dl)) group.push(push('lyrics', dl.slice(1).trimStart()));
        else {
          const prev = paras[paras.length - 1];
          if (prev && prev.t === 'dialogue' && prev !== c) { prev.r.push({ t: '\n' }, ...parseEmphasis(dl)); }
          else group.push(push('dialogue', lines[li].replace(/^\s+/, '').replace(/^ {2}$/, '')));
        }
        li++;
      }
      if (dual) {
        // mark this speech as right, the previous speech as left
        for (const g of group) g.dual = 'R';
        let k = paras.indexOf(c) - 1;
        while (k >= 0 && ['dialogue', 'paren', 'lyrics'].includes(paras[k].t)) { paras[k].dual = 'L'; k--; }
        if (k >= 0 && paras[k].t === 'character') paras[k].dual = 'L';
      }
      continue;
    }
    if (TRANS_RE.test(line) && blankBefore(li) && (lines[li + 1] || '').trim() === '') { mark(push('transition', line)); li++; continue; }
    // action (may span lines)
    const block = [line.replace(/^!/, '')];
    li++;
    while (li < lines.length && lines[li].trim() !== '' && !/^={3,}$/.test(lines[li].trim())) { block.push(lines[li].replace(/^!/, '')); li++; }
    mark(push('action', block.join('\n')));
  }
  return { paras, title };
}

function emph(runs) {
  return (runs || []).map((r) => {
    let t = r.t.replace(/([*_\\])/g, '\\$1');
    if (!t.trim()) return t;
    const lead = t.match(/^\s*/)[0], trail = t.match(/\s*$/)[0];
    t = t.trim();
    if (r.b && r.i) t = `***${t}***`; else if (r.b) t = `**${t}**`; else if (r.i) t = `*${t}*`;
    if (r.u) t = `_${t}_`;
    return lead + t + trail;
  }).join('');
}

/** Export paragraphs to Fountain. */
export function exportFountain(project) {
  const out = [];
  const tp = project.titleFields || {};
  const keys = [['Title', tp.title || project.title], ['Credit', tp.credit], ['Author', tp.author], ['Source', tp.source], ['Draft date', tp.date || tp.draft], ['Contact', tp.contact]];
  const tpl = keys.filter(([, v]) => v).map(([k, v]) => {
    const vs = String(v).split('\n');
    return vs.length > 1 ? `${k}:\n${vs.map((x) => '    ' + x).join('\n')}` : `${k}: ${vs[0]}`;
  });
  if (tpl.length) out.push(tpl.join('\n'), '');
  const paras = project.script || [];
  let prevT = null;
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i];
    let s = emph(p.r);
    const plain = (p.r || []).map((r) => r.t).join('');
    const notes = (p.notes || []).map((n) => ` [[${n.text}]]`).join('');
    if (p.pb) out.push('===', '');
    switch (p.t) {
      case 'scene': out.push((looksLikeScene(plain) ? '' : '.') + s.toUpperCase() + (p.n ? ` #${p.n}#` : '') + notes, ''); break;
      case 'character': {
        const cue = s.toUpperCase();
        const forced = /[a-z]/.test(plain) || !/[A-Z]/.test(plain);
        out.push((forced ? '@' : '') + cue + (p.dual === 'R' ? ' ^' : '') + notes);
        break;
      }
      case 'paren': out.push(s + notes); break;
      case 'dialogue': out.push(s.split('\n').map((l) => l === '' ? '  ' : l).join('\n') + notes); break;
      case 'lyrics': out.push(s.split('\n').map((l) => '~' + l).join('\n') + notes); break;
      case 'transition': out.push((TRANS_RE.test(plain.toUpperCase()) ? s.toUpperCase() : '> ' + s.toUpperCase()) + notes, ''); break;
      case 'outline': out.push((p.ft === 'Outline Body' ? '= ' : '# ') + plain, ''); break;
      default: {
        if (p.al === 'center') { out.push('>' + s + '<' + notes, ''); break; }
        let a = s;
        if (p.t === 'shot') a = s.toUpperCase();
        const ambiguous = looksLikeScene(plain) || (/^[^a-z]+$/.test(plain) && /[A-Z]/.test(plain) && (paras[i + 1] && ['dialogue', 'paren'].includes(paras[i + 1].t))) || /^[!@#~.>=]/.test(plain) || TRANS_RE.test(plain);
        out.push((ambiguous ? '!' : '') + a + notes, '');
      }
    }
    // blank line after a dialogue block ends
    const next = paras[i + 1];
    if (['character', 'paren', 'dialogue', 'lyrics'].includes(p.t) && (!next || !['paren', 'dialogue', 'lyrics'].includes(next.t) || next.dual !== p.dual)) out.push('');
    prevT = p.t;
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

/** Turn loose plain text (pasted or imported) into screenplay paragraphs using Fountain rules. */
export function textToScript(text) { return importFountain(text).paras; }

export { baseCue };
