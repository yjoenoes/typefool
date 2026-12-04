// A small, dependable PDF writer for screenplays: embeds Courier Prime (TrueType,
// WinAnsi encoding), draws positioned text runs and underlines. No dependencies.

const FONT_INFO = {
  r:  { name: 'CourierPrime-Regular',    bbox: [-371, -257, 1568, 892], italic: 0,   flags: 33, stemV: 80 },
  b:  { name: 'CourierPrime-Bold',       bbox: [-387, -266, 1587, 892], italic: 0,   flags: 33 | 262144, stemV: 140 },
  i:  { name: 'CourierPrime-Italic',     bbox: [-450, -256, 1547, 892], italic: -10, flags: 33 | 64, stemV: 80 },
  bi: { name: 'CourierPrime-BoldItalic', bbox: [-459, -266, 1569, 892], italic: -10, flags: 33 | 64 | 262144, stemV: 140 },
};

const WIN = { 0x20AC: 0x80, 0x201A: 0x82, 0x0192: 0x83, 0x201E: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02C6: 0x88, 0x2030: 0x89, 0x0160: 0x8A, 0x2039: 0x8B, 0x0152: 0x8C, 0x017D: 0x8E, 0x2018: 0x91, 0x2019: 0x92, 0x201C: 0x93, 0x201D: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02DC: 0x98, 0x2122: 0x99, 0x0161: 0x9A, 0x203A: 0x9B, 0x0153: 0x9C, 0x017E: 0x9E, 0x0178: 0x9F };

/** Encode text to WinAnsi bytes as a hex string; collects characters that can't be shown. */
export function winAnsiHex(str, missing) {
  let hex = '';
  for (const ch of str) {
    const cp = ch.codePointAt(0);
    let b;
    if (cp < 0x80) b = cp;
    else if (cp >= 0xA0 && cp <= 0xFF) b = cp;
    else if (WIN[cp]) b = WIN[cp];
    else if (cp === 0x2010 || cp === 0x2011) b = 0x2D;
    else if (cp === 0x00A0 || cp === 0x2009 || cp === 0x202F) b = 0x20;
    else {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '');
      const c0 = base.codePointAt(0);
      if (base && c0 < 0x80) b = c0; else { b = 0x3F; if (missing) missing.add(ch); }
    }
    hex += (b < 16 ? '0' : '') + b.toString(16);
  }
  return hex.toUpperCase();
}

function utf16Hex(s) {
  let h = 'FEFF';
  for (let i = 0; i < s.length; i++) h += s.charCodeAt(i).toString(16).padStart(4, '0');
  return `<${h.toUpperCase()}>`;
}

const enc = new TextEncoder();
const num = (n) => (Math.round(n * 1000) / 1000).toString();

async function deflate(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const cs = new CompressionStream('deflate');
    const stream = new Blob([bytes]).stream().pipeThrough(cs);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch { return null; }
}

/**
 * pages: [{ w, h, items: [{ x, y, size, style:'r'|'b'|'i'|'bi', text, u }] }]  (points; y = baseline from top)
 * fonts: { r, b, i, bi } -> Uint8Array of TTF data (only used styles are needed)
 */
export async function makePDF({ pages, fonts, title = '', author = '', subject = '', compress = true }) {
  const missing = new Set();
  const used = new Set();
  for (const p of pages) for (const it of p.items) used.add(it.style || 'r');
  for (const s of used) if (!fonts[s]) { used.delete(s); }
  if (!used.size && fonts.r) used.add('r');

  const objects = []; // index = obj number - 1; value: Uint8Array parts
  const alloc = () => { objects.push(null); return objects.length; };
  const catalogId = alloc(), pagesId = alloc(), infoId = alloc();
  const fontIds = {};
  const fontRes = {};
  let fi = 1;
  for (const s of ['r', 'b', 'i', 'bi']) if (used.has(s)) { fontIds[s] = { font: alloc(), desc: alloc(), file: alloc() }; fontRes[s] = 'F' + fi++; }

  const set = (id, parts) => { objects[id - 1] = parts; };
  const streamObj = async (dict, data, doCompress) => {
    let body = data, filter = '';
    if (doCompress && compress) { const z = await deflate(data); if (z && z.length < data.length) { body = z; filter = ' /Filter /FlateDecode'; } }
    return [enc.encode(`<< ${dict} /Length ${body.length}${filter} >>\nstream\n`), body, enc.encode('\nendstream')];
  };

  // fonts
  for (const s of Object.keys(fontIds)) {
    const info = FONT_INFO[s];
    const ids = fontIds[s];
    const data = fonts[s] instanceof Uint8Array ? fonts[s] : new Uint8Array(fonts[s]);
    const widths = Array.from({ length: 224 }, () => 600).join(' ');
    set(ids.font, [enc.encode(`<< /Type /Font /Subtype /TrueType /BaseFont /${info.name} /FirstChar 32 /LastChar 255 /Widths [${widths}] /Encoding /WinAnsiEncoding /FontDescriptor ${ids.desc} 0 R >>`)]);
    set(ids.desc, [enc.encode(`<< /Type /FontDescriptor /FontName /${info.name} /Flags ${info.flags} /FontBBox [${info.bbox.join(' ')}] /ItalicAngle ${info.italic} /Ascent 781 /Descent -342 /CapHeight 580 /StemV ${info.stemV} /FontFile2 ${ids.file} 0 R >>`)]);
    set(ids.file, await streamObj(`/Length1 ${data.length}`, data, true));
  }
  const fontDict = Object.keys(fontIds).map((s) => `/${fontRes[s]} ${fontIds[s].font} 0 R`).join(' ');

  // pages
  const pageIds = [];
  for (const pg of pages) {
    const pid = alloc(), cid = alloc();
    pageIds.push(pid);
    let ops = '';
    let lastFont = '';
    for (const it of pg.items) {
      if (!it.text) continue;
      const style = fontIds[it.style || 'r'] ? (it.style || 'r') : (fontIds.r ? 'r' : Object.keys(fontIds)[0]);
      const size = it.size || 12;
      const y = pg.h - it.y;
      const fkey = `${style}:${size}`;
      ops += 'BT ';
      if (fkey !== lastFont) { ops += `/${fontRes[style]} ${num(size)} Tf `; }
      ops += `1 0 0 1 ${num(it.x)} ${num(y)} Tm <${winAnsiHex(it.text, missing)}> Tj ET\n`;
      lastFont = '';
      if (it.u) {
        const w = [...it.text].length * size * 0.6;
        const uy = y - size * 0.12;
        ops += `${num(Math.max(0.5, size * 0.045))} w ${num(it.x)} ${num(uy)} m ${num(it.x + w)} ${num(uy)} l S\n`;
      }
    }
    set(cid, await streamObj('', enc.encode(ops), true));
    set(pid, [enc.encode(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(pg.w)} ${num(pg.h)}] /Resources << /Font << ${fontDict} >> >> /Contents ${cid} 0 R >>`)]);
  }
  set(pagesId, [enc.encode(`<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)]);
  set(catalogId, [enc.encode(`<< /Type /Catalog /Pages ${pagesId} 0 R /ViewerPreferences << /DisplayDocTitle true >> >>`)]);
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const date = `D:${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  set(infoId, [enc.encode(`<< /Title ${utf16Hex(title)} /Author ${utf16Hex(author)} /Subject ${utf16Hex(subject)} /Creator (Type Fool) /Producer (Type Fool) /CreationDate (${date}) >>`)]);

  // assemble
  const chunks = [enc.encode('%PDF-1.4\n%âãÏÓ\n')];
  let offset = chunks[0].length;
  const offsets = [];
  objects.forEach((parts, i) => {
    offsets.push(offset);
    const head = enc.encode(`${i + 1} 0 obj\n`);
    const tail = enc.encode('\nendobj\n');
    chunks.push(head); offset += head.length;
    for (const p of parts || [enc.encode('null')]) { chunks.push(p); offset += p.length; }
    chunks.push(tail); offset += tail.length;
  });
  const xrefStart = offset;
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(enc.encode(xref));
  const total = chunks.reduce((a, c) => a + c.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return { bytes: out, missing: [...missing] };
}

/** Convert layout pages (from layout.js) into PDF pages. */
export function scriptToPdfPages(layout, titlePages = []) {
  const { page } = layout;
  const W = page.w * 72, H = page.h * 72;
  const out = [];
  const base = 9.6; // baseline offset within a 12 pt line
  for (const tp of titlePages) {
    const items = [];
    for (const ln of tp.lines) {
      let x = ln.xPt;
      for (const r of ln.runs) {
        const size = r.size || 12;
        items.push({ x, y: ln.yPt + Math.min(ln.lh, size) * 0.8 + Math.max(0, ln.lh - size * 1.16) / 2, size, style: (r.b ? 'b' : '') + (r.i ? 'i' : '') || 'r', text: r.t, u: r.u });
        x += [...r.t].length * size * 0.6;
      }
    }
    out.push({ w: W, h: H, items });
  }
  for (const pg of layout.pages) {
    const items = [];
    for (const ln of pg.lines) {
      const top = page.top * 72 + ln.y * 12;
      let xIn = ln.x;
      if (ln.al === 'right') xIn = ln.r - ln.len / 10;
      else if (ln.al === 'center') xIn = (ln.x + ln.r) / 2 - ln.len / 20;
      let x = xIn * 72;
      for (const r of ln.runs) {
        const style = (r.b ? 'b' : '') + (r.i ? 'i' : '') || 'r';
        items.push({ x, y: top + base, size: 12, style, text: r.t, u: r.u && r.t.trim() ? true : false });
        x += [...r.t].length * 7.2;
      }
    }
    for (const ex of pg.extras || []) {
      const top = ex.yIn !== undefined ? ex.yIn * 72 : page.top * 72 + ex.y * 12;
      items.push({ x: ex.x * 72, y: top + base, size: 12, style: 'r', text: ex.text });
    }
    out.push({ w: W, h: H, items });
  }
  return out;
}
