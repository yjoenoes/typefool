// Word (.docx) export for scripts and story documents, and .docx import to clean HTML.
import { zip, unzip, unzipText } from './zip.js';
import { parseXML, kids, kid, attr, textOf, escText, escAttr } from '../core/xml.js';
import { DEFAULT_SPECS } from '../script/elements.js';
import { mergeSpecs, specFor } from '../script/layout.js';

const TW = 1440; // twips per inch
const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>`;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering ${NS}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;

function core(title, author) {
  const d = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escText(title || '')}</dc:title><dc:creator>${escText(author || '')}</dc:creator><cp:lastModifiedBy>Type Fool</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${d}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${d}</dcterms:modified></cp:coreProperties>`;
}

function runXML(r, extra = '') {
  const pr = [r.b && '<w:b/>', r.i && '<w:i/>', r.u && '<w:u w:val="single"/>', r.s && '<w:strike/>', r.size && r.size !== 12 && `<w:sz w:val="${Math.round(r.size * 2)}"/>`, extra].filter(Boolean).join('');
  const parts = String(r.t).split('\n');
  return parts.map((t, i) => `${i ? '<w:r><w:br/></w:r>' : ''}<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${escText(t)}</w:t></w:r>`).join('');
}

/** Export screenplay to .docx with screenplay paragraph formatting (Courier Prime 12). */
export function scriptToDocx(project, titleParas = []) {
  const specs = mergeSpecs(project.specs);
  const page = { w: 8.5, h: 11, ...(project.settings?.page || {}) };
  const leftM = 1.5, rightM = 1.0;
  const body = [];
  // title page
  for (const tp of titleParas) {
    const jc = tp.al === 'center' ? 'center' : tp.al === 'right' ? 'right' : 'left';
    const runs = (tp.r || []).map((r) => runXML(r)).join('') + (tp.pair ? `<w:r><w:tab/></w:r>${runXML({ t: tp.pair })}` : '');
    body.push(`<w:p><w:pPr><w:pStyle w:val="TitleLine"/><w:jc w:val="${jc}"/>${tp.pair ? '<w:tabs><w:tab w:val="right" w:pos="8640"/></w:tabs>' : ''}<w:ind w:left="${Math.round(((tp.l ?? 1) - leftM) * TW)}" w:right="${Math.round(((page.w - rightM) - (tp.r2 ?? 7.5)) * TW)}"/></w:pPr>${runs}</w:p>`);
  }
  if (titleParas.length) body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>');
  for (const p of project.script || []) {
    if (p.t === 'outline') continue;
    const s = specFor(specs, p);
    const leftIn = s.l - leftM, rightIn = (page.w - rightM) - s.r;
    const firstTw = Math.round((s.f || 0) * TW);
    const jc = p.al === 'center' || s.al === 'center' ? 'center' : (s.al === 'right' ? 'right' : 'left');
    const caps = s.caps ? '<w:caps/>' : '';
    const sty = (s.b ? '<w:b/>' : '') + (s.u ? '<w:u w:val="single"/>' : '') + ((s.i || p.t === 'lyrics') ? '<w:i/>' : '');
    const ppr = `<w:pPr><w:pStyle w:val="SP${p.t}"/>${p.pb ? '<w:pageBreakBefore/>' : ''}<w:keepNext w:val="${['scene', 'character', 'paren', 'shot'].includes(p.t) ? 1 : 0}"/><w:spacing w:before="${(s.sb || 0) * 240}" w:after="0" w:line="240" w:lineRule="exact"/><w:ind w:left="${Math.round(leftIn * TW)}" w:right="${Math.round(rightIn * TW)}"${firstTw < 0 ? ` w:hanging="${-firstTw}"` : ''}/><w:jc w:val="${jc}"/></w:pPr>`;
    const runs = (p.r && p.r.length ? p.r : [{ t: '' }]).map((r) => runXML(r, caps + sty)).join('');
    body.push(`<w:p>${ppr}${runs}</w:p>`);
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${body.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="${Math.round(page.w * TW)}" w:h="${Math.round(page.h * TW)}"/><w:pgMar w:top="1440" w:right="${rightM * TW}" w:bottom="1440" w:left="${leftM * TW}" w:header="720" w:footer="720" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`;
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr ${NS}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>.</w:t></w:r></w:p></w:hdr>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier Prime" w:hAnsi="Courier Prime" w:cs="Courier New" w:eastAsia="Courier New"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>${Object.keys(DEFAULT_SPECS).map((t) => `<w:style w:type="paragraph" w:styleId="SP${t}"><w:name w:val="Screenplay ${t}"/><w:basedOn w:val="Normal"/></w:style>`).join('')}<w:style w:type="paragraph" w:styleId="TitleLine"><w:name w:val="Title Page"/><w:basedOn w:val="Normal"/></w:style></w:styles>`;
  return zip([
    { name: '[Content_Types].xml', data: CT },
    { name: '_rels/.rels', data: RELS },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/header1.xml', data: header },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'docProps/core.xml', data: core(project.title, project.titleFields?.author) },
  ]);
}

/* ------------ story documents (HTML-ish blocks) ------------ */

function inlineRuns(node, st = {}) {
  const out = [];
  for (const c of node.childNodes || []) {
    if (c.nodeType === 3) { if (c.nodeValue) out.push({ t: c.nodeValue.replace(/\s+/g, ' '), ...st }); continue; }
    if (c.nodeType !== 1) continue;
    const tag = c.tagName.toLowerCase();
    if (tag === 'br') { out.push({ t: '\n', ...st }); continue; }
    const s2 = { ...st };
    if (tag === 'b' || tag === 'strong') s2.b = true;
    if (tag === 'i' || tag === 'em') s2.i = true;
    if (tag === 'u') s2.u = true;
    if (tag === 's' || tag === 'strike' || tag === 'del') s2.s = true;
    out.push(...inlineRuns(c, s2));
  }
  return out;
}

/**
 * Build a document from sections: [{h1|h2|h3|p|li|ol|quote: text|runs|Element}]
 * Blocks: {type:'h1'|'h2'|'h3'|'p'|'bullet'|'number'|'quote'|'meta'|'pagebreak', runs?:[], text?:string, el?: Element}
 */
export function blocksToDocx(blocks, meta = {}) {
  const body = [];
  for (const b of blocks) {
    if (b.type === 'pagebreak') { body.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); continue; }
    const runs = b.runs || (b.el ? inlineRuns(b.el) : [{ t: b.text || '' }]);
    const style = { h1: 'Heading1', h2: 'Heading2', h3: 'Heading3', quote: 'Quote', meta: 'Meta' }[b.type] || 'Body';
    const num = b.type === 'bullet' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>' : b.type === 'number' ? '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>' : '';
    body.push(`<w:p><w:pPr><w:pStyle w:val="${style}"/>${num}</w:pPr>${runs.map((r) => runXML(r)).join('')}</w:p>`);
  }
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${body.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1300" w:right="1300" w:bottom="1300" w:left="1300" w:header="700" w:footer="700" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia" w:cs="Georgia"/><w:sz w:val="22"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Body"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Body"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Helvetica Neue" w:hAnsi="Helvetica Neue"/><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Body"/><w:pPr><w:keepNext/><w:spacing w:before="300" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:rFonts w:ascii="Helvetica Neue" w:hAnsi="Helvetica Neue"/><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Body"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:rFonts w:ascii="Helvetica Neue" w:hAnsi="Helvetica Neue"/><w:b/><w:sz w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Body"/><w:pPr><w:ind w:left="567"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Meta"><w:name w:val="Meta"/><w:basedOn w:val="Body"/><w:rPr><w:color w:val="777777"/><w:sz w:val="18"/></w:rPr></w:style></w:styles>`;
  return zip([
    { name: '[Content_Types].xml', data: CT.replace('<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>', '') },
    { name: '_rels/.rels', data: RELS },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS.replace('<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>', '') },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'docProps/core.xml', data: core(meta.title, meta.author) },
  ]);
}

/** Import a .docx into simple HTML (headings, paragraphs, lists, bold/italic/underline). */
export async function docxToHTML(buf) {
  const entries = unzip(buf);
  const xml = await unzipText(entries, 'word/document.xml');
  if (!xml) throw new Error('This Word file has no document body.');
  const doc = parseXML(xml);
  const body = kid(kid(doc, 'w:document'), 'w:body');
  const out = [];
  let list = null;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const plainLines = [];
  for (const p of kids(body, 'w:p')) {
    const ppr = kid(p, 'w:pPr');
    const style = ppr && kid(ppr, 'w:pStyle') ? attr(kid(ppr, 'w:pStyle'), 'w:val') || '' : '';
    const numPr = ppr && kid(ppr, 'w:numPr');
    let html = '', plain = '';
    const walkRuns = (el) => {
      for (const r of el.children) {
        if (!r.name) continue;
        if (r.name === 'w:hyperlink' || r.name === 'w:ins' || r.name === 'w:smartTag') { walkRuns(r); continue; }
        if (r.name !== 'w:r') continue;
        const rpr = kid(r, 'w:rPr');
        const on = (n) => { const e = rpr && kid(rpr, n); return e && attr(e, 'w:val') !== '0' && attr(e, 'w:val') !== 'false' && attr(e, 'w:val') !== 'none'; };
        let t = '';
        for (const c of r.children) {
          if (c.name === 'w:t') t += textOf(c);
          else if (c.name === 'w:tab') t += '\t';
          else if (c.name === 'w:br' || c.name === 'w:cr') t += '\n';
        }
        if (!t) continue;
        plain += t;
        let h = escText(t).replace(/\n/g, '<br>');
        if (on('w:b')) h = `<b>${h}</b>`;
        if (on('w:i')) h = `<i>${h}</i>`;
        if (on('w:u')) h = `<u>${h}</u>`;
        if (on('w:strike')) h = `<s>${h}</s>`;
        html += h;
      }
    };
    walkRuns(p);
    plainLines.push(plain);
    const hm = /Heading\s*([1-6])|^Title$/i.exec(style);
    if (numPr) {
      const isNum = /List\s*Number|ListNumber/i.test(style);
      const tag = isNum ? 'ol' : 'ul';
      if (list !== tag) { closeList(); out.push(`<${tag}>`); list = tag; }
      out.push(`<li>${html || '<br>'}</li>`);
      continue;
    }
    closeList();
    if (hm) { const lvl = Math.min(3, hm[1] ? +hm[1] : 1); out.push(`<h${lvl}>${html}</h${lvl}>`); }
    else if (/Quote/i.test(style)) out.push(`<blockquote>${html}</blockquote>`);
    else out.push(`<p>${html || '<br>'}</p>`);
  }
  closeList();
  return { html: out.join(''), text: plainLines.join('\n') };
}

/* ------------ manuscripts: prose in standard manuscript format, poetry one poem per page ------------ */
import { sectionBlocks, roundWords } from './manuscript.js';
import { formatOf, manuscriptWords } from '../core/model.js';
export function manuscriptToDocx(project) {
  const poetry = formatOf(project) === 'poetry';
  const novel = project.kind === 'novel';
  const f = project.titlePage?.fields || {};
  const author = (f.author || '').split('\n')[0] || '';
  const title = f.title || project.title || 'Untitled';
  const sur = author.trim().split(/\s+/).pop() || 'Author';
  const key = title.toUpperCase().replace(/^(THE|A|AN)\s+/, '').split(/\s+/).slice(0, 3).join(' ');
  const R = (r) => runXML(r);
  const P = (style, runs, extra = '') => `<w:p><w:pPr><w:pStyle w:val="${style}"/>${extra}</w:pPr>${runs.map(R).join('')}</w:p>`;
  const body = [];
  const contact = [author, ...String(f.contact || '').split('\n')].map((s) => s.trim()).filter(Boolean);
  const wc = poetry ? '' : `about ${roundWords(manuscriptWords(project)).toLocaleString('en-GB')} words`;
  contact.forEach((l, i) => body.push(P('Contact', i === 0 && wc ? [{ t: l }, { t: '\t' + wc }] : [{ t: l }], i === 0 && wc ? '<w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs>' : '')));
  if (!contact.length && wc) body.push(P('Contact', [{ t: wc }], '<w:jc w:val="right"/>'));
  if (!poetry) {
    body.push(P('MsTitle', [{ t: title.toUpperCase() }]));
    if (author) body.push(P('Byline', [{ t: `by ${author}` }]));
  }
  const sections = project.manuscript?.sections || [];
  sections.forEach((sec, si) => {
    const blocks = sectionBlocks(sec.html);
    if (poetry) {
      body.push(P('PoemTitle', [{ t: (sec.title || 'Untitled').toUpperCase(), b: true }], si > 0 ? '<w:pageBreakBefore/>' : ''));
      for (const b of blocks) {
        if (b.type === 'hr' || !b.runs.length) { body.push(P('PoemLine', [])); continue; }
        const parts = []; let cur = [];
        for (const r of b.runs) { const bits = r.t.split('\n'); bits.forEach((t, k) => { if (k > 0) { parts.push(cur); cur = []; } if (t) cur.push({ ...r, t }); }); }
        parts.push(cur);
        for (const line of parts) body.push(P('PoemLine', line));
      }
      return;
    }
    if (novel) body.push(P('Chapter', [{ t: sec.title || `Chapter ${si + 1}` }], si > 0 || true ? '<w:pageBreakBefore/>' : ''));
    else { if (si > 0) body.push(P('Break', [{ t: '#' }])); if (sec.title && sections.length > 1) body.push(P('Break', [{ t: sec.title, b: true }])); }
    for (const b of blocks) {
      if (b.type === 'hr') { body.push(P('Break', [{ t: '#' }])); continue; }
      if (b.type === 'h') { body.push(P('Break', b.runs.map((r) => ({ ...r, b: true })))); continue; }
      if (b.type === 'quote') { body.push(P('Quote', b.runs)); continue; }
      if (b.type === 'li') { body.push(P('ListPara', b.runs)); continue; }
      if (!b.runs.length) continue;
      body.push(P('Body', b.runs));
    }
  });
  if (!poetry) body.push(P('Break', [{ t: 'END' }]));
  const headText = poetry ? `${sur} / ` : `${sur} / ${key} / `;
  const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:hdr ${NS}><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:t xml:space="preserve">${escText(headText)}</w:t></w:r><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>`;
  const line = poetry ? 240 : 480;
  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-GB"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:before="0" w:after="0" w:line="${line}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Body"><w:name w:val="Normal"/><w:pPr><w:ind w:firstLine="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Contact"><w:name w:val="Contact"/><w:pPr><w:spacing w:line="240" w:lineRule="auto"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="MsTitle"><w:name w:val="Manuscript title"/><w:pPr><w:jc w:val="center"/><w:spacing w:before="${novel ? 4800 : 3600}"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Byline"><w:name w:val="Byline"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="480"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Chapter"><w:name w:val="Chapter"/><w:pPr><w:keepNext/><w:jc w:val="center"/><w:spacing w:before="3600" w:after="480"/><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Break"><w:name w:val="Scene break"/><w:pPr><w:keepNext/><w:jc w:val="center"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:pPr><w:ind w:left="720" w:right="720"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="ListPara"><w:name w:val="List"/><w:pPr><w:ind w:left="1080" w:hanging="360"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="PoemTitle"><w:name w:val="Poem title"/><w:pPr><w:keepNext/><w:spacing w:before="480" w:after="240"/><w:outlineLvl w:val="0"/></w:pPr></w:style>
<w:style w:type="paragraph" w:styleId="PoemLine"><w:name w:val="Poem line"/><w:pPr><w:ind w:left="0" w:hanging="0"/></w:pPr></w:style></w:styles>`;
  const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document ${NS}><w:body>${body.join('')}<w:sectPr><w:headerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/><w:titlePg/></w:sectPr></w:body></w:document>`;
  return zip([
    { name: '[Content_Types].xml', data: CT },
    { name: '_rels/.rels', data: RELS },
    { name: 'word/_rels/document.xml.rels', data: DOC_RELS },
    { name: 'word/document.xml', data: doc },
    { name: 'word/styles.xml', data: styles },
    { name: 'word/header1.xml', data: header },
    { name: 'word/numbering.xml', data: NUMBERING },
    { name: 'docProps/core.xml', data: core(title, author) },
  ]);
}
