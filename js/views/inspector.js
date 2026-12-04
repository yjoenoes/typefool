// Inspector panels shared by the editors: thesaurus, proofreading, table read, notes, checks.
import { h, esc, uid, fmtDate, relTime, debounce, isTouch } from '../core/util.js';
import { paraText, characterForCue, scenesOf, formatOf } from '../core/model.js';
import { baseCue } from '../script/elements.js';
import { icon } from '../ui/icons.js';
import { toast, modal } from '../ui/ui.js';
import { CAT_LABELS, catLabel } from '../core/continuity.js';

/* ---------- thesaurus ---------- */
export function thesaurusPanel(app, { onPick } = {}) {
  const box = h('div.insp-body');
  const input = h('input.input', { type: 'search', placeholder: 'Look up a word' });
  const out = h('div');
  box.append(h('div.search', { html: icon('book-a') }, input), out);
  let T = null;
  async function ensure() {
    if (T) return T;
    out.innerHTML = '<div class="row muted small" style="padding:8px 2px"><div class="spinner"></div>Opening the thesaurus…</div>';
    T = await import('../core/thesaurus.js');
    try { await T.loadThesaurus(); } catch (e) { out.innerHTML = `<p class="small muted">${esc(e.message)}</p>`; T = null; throw e; }
    return T;
  }
  async function lookup(word) {
    input.value = word;
    if (!word.trim()) { out.innerHTML = ''; return; }
    try { await ensure(); } catch { return; }
    const res = T.lookup(word);
    out.innerHTML = '';
    if (!res || !res.senses.length) {
      out.append(h('p.small.muted', { style: { padding: '6px 2px' } }, `No entry for “${word}”.`));
      if (res && res.suggestions && res.suggestions.length) out.append(h('div.th-words', ...res.suggestions.map((s) => h('button', { onclick: () => lookup(s) }, s))));
      return;
    }
    const lemma = res.lemma;
    // verbs first when the word looks inflected as a verb
    let senses = res.senses;
    const lw = word.toLowerCase();
    if (/(ed|ing)$/.test(lw)) senses = [...senses.filter((s) => s.pos === 'v'), ...senses.filter((s) => s.pos !== 'v')];
    if (/(er|est)$/.test(lw) && lw !== lemma) senses = [...senses.filter((s) => s.pos === 'a'), ...senses.filter((s) => s.pos !== 'a')];
    out.append(h('div.small.muted', { style: { margin: '6px 2px 2px' } }, lemma !== lw ? `Showing “${lemma}”` : `${senses.length} sense${senses.length > 1 ? 's' : ''}`));
    for (const s of senses.slice(0, 18)) {
      const words = [...s.words, ...s.similar];
      if (!words.length && !s.ants.length && senses.length > 6) continue;
      const pick = (w) => { const final = T.inflectLike(word, lemma, w); onPick ? onPick(final) : navigator.clipboard?.writeText(final).then(() => toast(`Copied “${final}”`)); };
      out.append(h('div.th-sense', h('div.pos', s.posLabel), h('div.gl', s.gloss),
        words.length ? h('div.th-words', ...words.slice(0, 16).map((w) => h('button', { title: 'Use this word', onclick: () => pick(w) }, w))) : null,
        s.ants.length ? h('div.th-words', { style: { marginTop: '5px' } }, h('span.small.muted', 'Opposite:'), ...s.ants.map((w) => h('button.ant', { onclick: () => lookup(w) }, w))) : null));
    }
    out.append(h('p.small.faint', { style: { marginTop: '10px' } }, 'WordNet 3.1 © Princeton University. Works offline.'));
  }
  input.addEventListener('input', debounce(() => lookup(input.value), 250));
  return { el: box, lookup, focus: () => input.focus() };
}

/* ---------- proofreading ---------- */
export function proofPanel(app, { getItems, apply, scopeLabel }) {
  const box = h('div.insp-body');
  const scopeSel = h('div.seg');
  let scope = 'scene', style = false;
  const opts = [['scene', 'This scene'], ['all', 'Whole script']];
  if (!getItems.multiScope) opts.length = 0;
  for (const [id, l] of opts) { const b = h(`button${scope === id ? '.on' : ''}`, l); b.addEventListener('click', () => { scope = id; scopeSel.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); run(); }); scopeSel.append(b); }
  const styleT = h('input.switch', { type: 'checkbox' });
  styleT.addEventListener('change', () => { style = styleT.checked; run(); });
  const list = h('div.col', { style: { gap: '8px' } });
  box.append(
    opts.length ? scopeSel : null,
    h('label.row.small', { style: { gap: '10px' } }, styleT, h('span', 'Style suggestions (filler words, passive voice)')),
    h('p.small.muted', { style: { margin: 0 } }, 'Dialogue is only checked for typos and spelling: grammar stays as each character speaks it.'),
    list);
  let T = null;
  async function run() {
    list.innerHTML = '<div class="row muted small"><div class="spinner"></div>Checking…</div>';
    const { proofread } = await import('../core/proof.js');
    if (!T) { try { T = await import('../core/thesaurus.js'); await T.loadThesaurus(); } catch { T = null; } }
    const p = app.project;
    const dict = new Set([...(p.settings.dictionary || []), ...p.characters.flatMap((c) => [c.name, c.cue, ...(c.aliases || []), ...(c.retired || [])]), ...p.places.flatMap((x) => [x.name, x.heading, ...(x.aliases || [])])].filter(Boolean).flatMap((w) => String(w).toLowerCase().split(/[\s\-']+/)));
    const items = getItems(scope);
    const issues = [];
    for (const it of items) {
      if (!it.text || it.kind === 'skip') continue;
      const rules = p.settings.rules || {};
      const res = proofread(it.text, { kind: it.kind, style, dict, isWord: T ? T.isWord : null, suggest: T ? T.suggest : null, adverbs: style || !!rules.adverbs, dialogueGrammar: !!rules.dialogueGrammar });
      for (const r of res) issues.push({ ...r, item: it });
    }
    list.innerHTML = '';
    if (!issues.length) { list.append(h('div.empty', { style: { height: 'auto', padding: '24px 8px' } }, h('div.art', { html: icon('circle-check') }), h('p', 'Nothing to fix here.'))); return; }
    list.append(h('div.small.muted', `${issues.length} suggestion${issues.length > 1 ? 's' : ''}`));
    for (const is of issues.slice(0, 200)) {
      const t = is.item.text;
      const a = Math.max(0, is.s - 30), b = Math.min(t.length, is.e + 30);
      const q = h('div.q', { html: (a > 0 ? '…' : '') + esc(t.slice(a, is.s)) + `<b>${esc(t.slice(is.s, is.e)) || '&nbsp;'}</b>` + esc(t.slice(is.e, b)) + (b < t.length ? '…' : '') });
      const row = h('div.row');
      for (const sg of is.sugg.slice(0, 4)) row.append(h('button.btn.sm', { onclick: () => { apply(is.item, is.s, is.e, sg); card.remove(); } }, sg.trim() ? sg : '⎵ (remove)'));
      if (is.rule === 'spell') row.append(h('button.btn.ghost.sm', { onclick: () => { const w = t.slice(is.s, is.e).toLowerCase(); p.settings.dictionary = [...new Set([...(p.settings.dictionary || []), w])]; app.touch('settings'); toast(`“${w}” added to this story’s dictionary`); run(); } }, 'Add to dictionary'));
      row.append(h('button.btn.ghost.sm', { onclick: () => is.item.reveal && is.item.reveal(is.s, is.e) }, 'Show'));
      const card = h('div.issue', h('div.small', h('b', { style: { color: is.sev === 'spell' ? 'var(--info)' : is.sev === 'style' ? 'var(--ink-3)' : 'var(--bad)' } }, is.sev === 'spell' ? 'Spelling' : is.sev === 'style' ? 'Style' : 'Fix'), ' · ', is.msg), q, row);
      list.append(card);
    }
  }
  return { el: box, run };
}

/* ---------- table read ---------- */
export function tableReadPanel(app, editor) {
  const box = h('div.insp-body');
  const synth = window.speechSynthesis;
  if (!synth) { box.append(h('p.muted', 'Speech isn’t available in this browser.')); return { el: box, stop() {} }; }
  const p = app.project;
  p.settings.voices = p.settings.voices || {};
  const opts = p.settings.readOpts || (p.settings.readOpts = { action: true, headings: true, parens: false, names: false, rate: 1 });
  let voices = [];
  const list = h('div.col', { style: { gap: '8px' } });
  const status = h('div.small.muted', 'Hear the rhythm and the pauses. Each character gets a voice; action is read by a narrator.');
  const playBtn = h('button.btn.primary', { html: icon('play') + 'Read from cursor' });
  const stopBtn = h('button.btn', { html: icon('square') + 'Stop', disabled: true });
  const rate = h('input', { type: 'range', min: '0.7', max: '1.5', step: '0.05', value: String(opts.rate || 1), style: { width: '100%' } });
  rate.addEventListener('input', () => { opts.rate = +rate.value; app.touch('settings', { silent: true }); });
  const toggles = h('div.col', { style: { gap: '0' } });
  for (const [k, l] of [['headings', 'Read scene headings'], ['action', 'Read action'], ['parens', 'Read parentheticals'], ['names', 'Announce character names']]) {
    const sw = h('input.switch', { type: 'checkbox' }); sw.checked = !!opts[k];
    sw.addEventListener('change', () => { opts[k] = sw.checked; app.touch('settings', { silent: true }); });
    toggles.append(h('label.check-row', h('span.grow', l), sw));
  }
  box.append(status, h('div.row', playBtn, stopBtn), h('div.field', h('label', 'Speed'), rate), toggles, h('div.section-title', 'Voices'), list);
  const loadVoices = () => {
    voices = synth.getVoices();
    list.innerHTML = '';
    const cues = [...new Set(p.script.filter((x) => x.t === 'character').map((x) => baseCue(paraText(x))).filter(Boolean))];
    const row = (key, label) => {
      const sel = h('select.select', h('option', { value: '' }, 'Automatic'), ...voices.map((v) => h('option', { value: v.name, selected: p.settings.voices[key] === v.name || null }, `${v.name} (${v.lang})`)));
      sel.addEventListener('change', () => { p.settings.voices[key] = sel.value; app.touch('settings', { silent: true }); });
      return h('div.field', h('label', label), sel);
    };
    list.append(row('__narrator', 'Narrator'));
    for (const c of cues.slice(0, 40)) list.append(row(c, c));
  };
  loadVoices();
  synth.addEventListener?.('voiceschanged', loadVoices);
  let playing = false, queue = [];
  const english = () => voices.filter((v) => /^en/i.test(v.lang));
  const autoVoice = (key, i) => { const en = english(); return en.length ? en[(i * 7 + 3) % en.length] : voices[0]; };
  const voiceFor = (key, lang) => {
    if (p.settings.voices[key]) return voices.find((v) => v.name === p.settings.voices[key]) || null;
    if (lang) { const v = voices.find((x) => x.lang.toLowerCase().startsWith(lang.toLowerCase())); if (v) return v; }
    if (key === '__narrator') return english().find((v) => /Daniel|Samantha|Karen|Moira|Serena/i.test(v.name)) || english()[0] || null;
    const cues = [...new Set(p.script.filter((x) => x.t === 'character').map((x) => baseCue(paraText(x))))];
    return autoVoice(key, Math.max(0, cues.indexOf(key)));
  };
  function stop() {
    playing = false; queue = []; synth.cancel();
    playBtn.disabled = false; stopBtn.disabled = true;
    if (CSS.highlights) CSS.highlights.delete('tf-read');
    status.textContent = 'Stopped.';
  }
  function play() {
    stop();
    const s = editor.getSel();
    let i = s ? s.ia : 0;
    const ps = p.script;
    let speaker = null;
    for (let k = i; k >= 0; k--) if (ps[k].t === 'character') { speaker = baseCue(paraText(ps[k])); break; } else if (!['dialogue', 'paren', 'lyrics'].includes(ps[k].t)) break;
    queue = [];
    for (let k = i; k < ps.length; k++) {
      const x = ps[k];
      const text = paraText(x).trim();
      if (x.t === 'character') { speaker = baseCue(text); if (opts.names) queue.push({ id: x.id, text: titleish(speaker), key: '__narrator' }); continue; }
      if (!text) continue;
      if (x.t === 'scene') { if (opts.headings) queue.push({ id: x.id, text: text.replace(/^INT\.?/i, 'Interior.').replace(/^EXT\.?/i, 'Exterior.').replace(/ - /g, '. '), key: '__narrator' }); speaker = null; continue; }
      if (x.t === 'paren') { if (opts.parens) queue.push({ id: x.id, text: text.replace(/[()]/g, ''), key: '__narrator' }); continue; }
      if (x.t === 'dialogue' || x.t === 'lyrics') { queue.push({ id: x.id, text, key: speaker || '__narrator', lang: x.lang }); continue; }
      if (x.t === 'transition') continue;
      speaker = null;
      if (opts.action) queue.push({ id: x.id, text, key: '__narrator' });
    }
    if (!queue.length) { status.textContent = 'Nothing to read from here.'; return; }
    playing = true; playBtn.disabled = true; stopBtn.disabled = false;
    next();
  }
  function next() {
    if (!playing) return;
    const it = queue.shift();
    if (!it) { stop(); status.textContent = 'Finished.'; return; }
    const u = new SpeechSynthesisUtterance(it.text);
    const v = voiceFor(it.key, it.lang);
    if (v) { u.voice = v; u.lang = v.lang; }
    u.rate = opts.rate || 1;
    u.onstart = () => {
      status.textContent = it.key === '__narrator' ? 'Narrator' : it.key;
      const el = editor.elOf(it.id);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); if (CSS.highlights) { const r = new Range(); r.selectNodeContents(el); CSS.highlights.set('tf-read', new Highlight(r)); } }
    };
    u.onend = () => setTimeout(next, it.key === '__narrator' ? 250 : 120);
    u.onerror = () => setTimeout(next, 50);
    synth.speak(u);
  }
  const titleish = (s) => s.charAt(0) + s.slice(1).toLowerCase();
  playBtn.addEventListener('click', play);
  stopBtn.addEventListener('click', stop);
  return { el: box, stop };
}

/* ---------- script notes ---------- */
export function notesPanel(app, editor) {
  const box = h('div.insp-body');
  const p = app.project;
  const draw = () => {
    box.innerHTML = '';
    const s = editor.getSel();
    const cur = s ? p.script.find((x) => x.id === s.pid) : null;
    const add = h('button.btn.primary.sm', { html: icon('message-square-plus') + 'Note on this line' });
    add.addEventListener('click', () => addNote());
    box.append(h('div.row', add, h('span.small.muted', '⌘⇧N')));
    const all = [];
    p.script.forEach((x, i) => (x.notes || []).forEach((n) => all.push({ para: x, n, i })));
    if (!all.length) { box.append(h('p.small.muted', 'Notes sit beside a line without touching the script, like margin notes. Use them for questions, research to check, or reminders for the next pass.')); return; }
    const open = all.filter((x) => !x.n.done), done = all.filter((x) => x.n.done);
    for (const group of [[open, 'Open'], [done, 'Resolved']]) {
      if (!group[0].length) continue;
      box.append(h('div.section-title', `${group[1]} (${group[0].length})`));
      for (const { para, n } of group[0]) {
        const ta = h('textarea.textarea.auto-grow', { rows: 2 });
        ta.value = n.text;
        ta.addEventListener('input', () => { n.text = ta.value; app.touch('script', { silent: true }); });
        const q = paraText(para);
        box.append(h('div.issue', { style: cur && cur.id === para.id ? { borderColor: 'var(--accent)' } : {} },
          h('button.q', { style: { border: 0, background: 'none', textAlign: 'left', padding: 0, cursor: 'pointer' }, onclick: () => editor.reveal(para.id) }, q.length > 90 ? q.slice(0, 90) + '…' : q || '(empty line)'),
          ta,
          h('div.row', h('span.small.faint', fmtDate(n.at, true)), h('span.grow'),
            h('button.btn.ghost.sm', { onclick: () => { n.done = !n.done; app.touch('script'); editor.refreshGutter(); draw(); } }, n.done ? 'Reopen' : 'Resolve'),
            h('button.btn.ghost.icon.sm', { 'aria-label': 'Delete note', html: icon('trash-2'), onclick: () => { para.notes = para.notes.filter((x) => x !== n); app.touch('script'); editor.refreshGutter(); draw(); } }))));
      }
    }
    requestAnimationFrame(() => box.querySelectorAll('textarea').forEach((t) => { t.style.height = t.scrollHeight + 'px'; }));
  };
  function addNote(text = '') {
    const s = editor.getSel();
    const para = s ? p.script.find((x) => x.id === s.pid) : p.script[0];
    if (!para) return;
    para.notes = para.notes || [];
    const n = { id: uid('sn'), text, at: Date.now(), done: false };
    para.notes.push(n);
    app.touch('script');
    editor.refreshGutter();
    draw();
    setTimeout(() => { const tas = box.querySelectorAll('textarea'); const t = [...tas].find((x) => x.value === text); (t || tas[0])?.focus(); }, 30);
  }
  draw();
  return { el: box, draw, addNote };
}

/* ---------- checks for the current scene ---------- */
export function checksPanel(app, { sceneId, scenePids }) {
  const box = h('div.insp-body');
  const ids = new Set(scenePids || []);
  const flags = app.flags.filter((f) => f.refs.some((r) => r.k === 'para' && ids.has(r.id)) || f.refs.some((r) => r.k === 'card' && app.project.cards.find((c) => c.id === r.id && c.pid === sceneId)));
  if (!flags.length) { box.append(h('div.empty', { style: { height: 'auto', padding: '24px 8px' } }, h('div.art', { html: icon('shield-check') }), h('p', 'No continuity flags in this scene.'))); }
  for (const f of flags) box.append(flagRow(app, f, { compact: true }));
  box.append(h('button.btn.sm', { onclick: () => app.open('review') }, 'Open Review'));
  return { el: box };
}

const SEV_ICON = { conflict: 'triangle-alert', warn: 'circle-alert', info: 'info' };
export function flagRow(app, f, { compact = false, onChange } = {}) {
  const row = h('div.flag');
  const refs = h('div.refs');
  for (const r of f.refs.slice(0, compact ? 3 : 8)) {
    const label = refLabel(app, r);
    if (!label) continue;
    refs.append(h('button.chip', { onclick: () => app.reveal(r), html: icon(r.k === 'para' ? 'clapperboard' : r.k === 'section' ? 'scroll-text' : r.k === 'note' ? 'notebook-pen' : r.k === 'character' ? 'user' : r.k === 'place' ? 'map-pin' : r.k === 'card' ? 'sticky-note' : r.k === 'decision' ? 'lock' : r.k === 'story' ? 'book-open' : r.k === 'beat' ? 'milestone' : 'arrow-right') + esc(label) }));
  }
  const acts = h('div.acts');
  if (f.fix && !compact) acts.append(h('button.btn.sm', { onclick: () => applyFix(app, f, f.fix).then((ok) => ok && onChange && onChange()) }, fixLabel(f.fix)));
  if (f.fix2 && !compact) acts.append(h('button.btn.sm', { onclick: () => applyFix(app, f, f.fix2).then((ok) => ok && onChange && onChange()) }, fixLabel(f.fix2)));
  acts.append(h('button.btn.ghost.sm', { title: 'Ignore this flag', onclick: () => { app.project.ignored = [...new Set([...(app.project.ignored || []), f.id])]; app.touch('settings'); app.runAnalysis(); onChange && onChange(); row.remove(); } }, 'Ignore'));
  row.append(h(`div.sv.${f.sev}`, { html: icon(SEV_ICON[f.sev]) }), h('div', h('div.ft', f.title), h('div.fd', f.detail), refs, compact ? null : h('div.small.faint', { style: { marginTop: '6px' } }, catLabel(app.project, f.cat))), acts);
  return row;
}
/** Fixes for notes and sections that drifted apart. */
async function applySyncFix(app, fx) {
  const p = app.project;
  const sync = await import('../core/sync.js');
  if (fx.kind === 'answerUse') {
    const a = (p.answers || []).find((x) => x.id === fx.id); if (!a || !a.conflict) return false;
    const note = p.notes.find((n) => n.id === a.noteId);
    if (fx.from === 'note') { sync.fieldReplace(p, a.target, a.conflict.section, a.conflict.note) || sync.fieldAppend(p, a.target, a.conflict.note); a.text = a.conflict.note; }
    else { if (note) { sync.setDevLine(note, a.id, a.conflict.section, { why: 'changed' }); app.bus.emit('note:external', note.id); } a.text = a.conflict.section; }
    delete a.conflict; a.edited = Date.now();
    app.touch('any'); app.runAnalysis(); toast('Now the same in both places');
    return true;
  }
  if (fx.kind === 'clipUpdate' || fx.kind === 'clipKeep') {
    const c = (p.clips || []).find((x) => x.id === fx.id); if (!c) return false;
    const now = sync.clipNow(p, c); if (now === null) return false;
    if (fx.kind === 'clipUpdate') {
      if (c.to.kind === 'character' && c.to.field === 'lines') { const ch = p.characters.find((x) => x.id === c.to.id); const l = ch && (ch.lines || []).find((x) => x.text === c.text); if (l) l.text = now; else if (ch) (ch.lines = ch.lines || []).push({ id: Date.now().toString(36), text: now, from: c.from.noteId }); }
      else if (c.to.kind === 'story' && c.to.field === 'questions') { const q = p.story.questions.find((x) => x.text === c.text); if (q) q.text = now; else p.story.questions.push({ id: Date.now().toString(36), text: now, done: false, from: c.from.noteId }); }
      else if (c.to.kind === 'decision') { const d = p.decisions.find((x) => x.id === c.to.id); if (d) { const t = document.createElement('template'); t.innerHTML = d.body || ''; let done = false; for (const el of t.content.querySelectorAll('p')) if (!done && el.textContent.trim() === c.text.trim()) { el.textContent = now; done = true; } d.body = done ? t.innerHTML : (d.body || '') + `<p>${esc(now)}</p>`; } }
      else if (!sync.fieldReplace(p, c.to, c.text, now)) sync.fieldAppend(p, c.to, now);
      toast(`Updated ${sync.targetName(p, c.to)}`);
    }
    c.text = now; c.noteDate = Date.now();
    app.touch('any'); app.runAnalysis();
    return true;
  }
  if (fx.kind === 'renameNote') {
    const note = p.notes.find((n) => n.id === fx.noteId); if (!note) return false;
    const { renameChoice } = await import('./partner.js');
    renameChoice(app, note, { kind: fx.entity, id: fx.id, from: fx.from, to: fx.to }, { onDone: () => app.bus.emit('flags', app.flags) });
    return false;
  }
  return false;
}
function fixLabel(fix) {
  if (fix.label) return fix.label;
  if (fix.kind === 'replace' || fix.kind === 'replaceCue') return `Change to “${fix.to}”`;
  if (fix.kind === 'addCharacter') return 'Add character';
  if (fix.kind === 'stripContd') return 'Remove (CONT’D)';
  return 'Fix';
}
export function refLabel(app, r) {
  const p = app.project;
  if (r.k === 'para') {
    const i = p.script.findIndex((x) => x.id === r.id);
    if (i < 0) return null;
    let sc = 0; for (let k = 0; k <= i; k++) if (p.script[k].t === 'scene') sc++;
    const t = paraText(p.script[i]);
    const pg = app.getLayout()?.breaks ? pageOfPara(app, r.id) : null;
    return `${sc ? 'Sc ' + sc : 'Opening'}${pg ? ' · p' + pg : ''} · ${t.length > 28 ? t.slice(0, 28) + '…' : t || '(empty)'}`;
  }
  if (r.k === 'note') { const n = p.notes.find((x) => x.id === r.id); return n ? 'Note: ' + (n.title || (n.text || '').slice(0, 24) || 'Untitled') : null; }
  if (r.k === 'section') { const i = (p.manuscript?.sections || []).findIndex((x) => x.id === r.id); if (i < 0) return null; const sec = p.manuscript.sections[i]; return `${formatOf(p) === 'poetry' ? 'Poem' : 'Manuscript'} · ${sec.title || '#' + (i + 1)}`; }
  if (r.k === 'character') { const c = p.characters.find((x) => x.id === r.id); return c ? c.name || c.cue : null; }
  if (r.k === 'card') { const c = p.cards.find((x) => x.id === r.id); return c ? 'Card: ' + (c.title || 'Untitled') : null; }
  if (r.k === 'decision') { const c = p.decisions.find((x) => x.id === r.id); return c ? 'Decision: ' + c.title : null; }
  if (r.k === 'story') return 'Story: ' + r.id;
  if (r.k === 'clip') { const c = p.clips.find((x) => x.id === r.id); return c ? `Filed ${fmtDate(c.noteDate || c.at)}` : null; }
  if (r.k === 'beat') { const b = p.beats.items.find((x) => x.id === r.id); return b ? 'Beat: ' + b.name : null; }
  if (r.k === 'place') { const x = p.places.find((y) => y.id === r.id); return x ? x.name || x.heading : null; }
  if (r.k === 'motif') { const x = p.motifs.find((y) => y.id === r.id); return x ? 'Motif: ' + x.name : null; }
  return r.k;
}
export function pageOfPara(app, pid) {
  const lay = app.getLayout();
  if (!lay) return null;
  for (const pg of lay.pages) if (pg.lines.some((l) => l.pid === pid)) return pg.no;
  return null;
}
function replaceInHTML(html, re, to, count) {
  const d = document.createElement('div'); d.innerHTML = html || '';
  const w = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
  let t;
  while ((t = w.nextNode())) t.nodeValue = t.nodeValue.replace(re, () => { count.n++; return to; });
  return d.innerHTML;
}
async function applyFix(app, f, fx = f.fix) {
  const p = app.project;
  if (['answerUse', 'clipUpdate', 'clipKeep', 'renameNote'].includes(fx.kind)) return applySyncFix(app, fx);
  const { termRegex } = await import('../core/text.js');
  const { plain } = await import('../core/util.js');
  if (fx.kind === 'replace' || fx.kind === 'replaceCue') {
    const re = termRegex(fx.from, true);
    const count = { n: 0 };
    const rep = (str) => String(str || '').replace(re, () => { count.n++; return fx.to; });
    const where = fx.kind === 'replaceCue' || fx.scope === 'headings' ? 'para' : (fx.k || 'para');
    if (where === 'para') {
      for (const para of p.script) {
        if (fx.kind === 'replaceCue' && para.t !== 'character') continue;
        if (fx.scope === 'headings' && para.t !== 'scene') continue;
        for (const r of para.r) r.t = rep(r.t);
      }
    } else if (where === 'note') {
      const note = p.notes.find((x) => x.id === fx.id);
      if (note) { note.html = replaceInHTML(note.html, re, fx.to, count); note.text = plain(note.html); note.updated = Date.now(); }
    } else if (where === 'section') {
      const sec = (p.manuscript?.sections || []).find((x) => x.id === fx.id);
      if (sec) { sec.html = replaceInHTML(sec.html, re, fx.to, count); sec.title = rep(sec.title); sec.text = plain(sec.html); sec.updated = Date.now(); }
    } else if (where === 'story') {
      const v = p.story[fx.id];
      if (typeof v === 'string') p.story[fx.id] = fx.id === 'logline' ? rep(v) : replaceInHTML(v, re, fx.to, count);
    } else if (where === 'card') {
      const c = p.cards.find((x) => x.id === fx.id);
      if (c) for (const k of ['title', 'summary', 'notes']) c[k] = rep(c[k]);
    } else if (where === 'beat') {
      const b = p.beats.items.find((x) => x.id === fx.id);
      if (b) b.notes = rep(b.notes);
    }
    app.touch(where === 'para' ? 'script' : where === 'section' ? 'manuscript' : 'any'); app.rerender(); app.runAnalysis();
    toast(count.n ? `Changed ${count.n} occurrence${count.n === 1 ? '' : 's'}` : 'Nothing left to change');
    return true;
  }
  if (fx.kind === 'addCharacter') { const c = app.newCharacter({ name: fx.name.charAt(0) + fx.name.slice(1).toLowerCase(), cue: fx.name }); app.runAnalysis(); toast(`Added ${c.name} to Characters`, { action: 'Open', onAction: () => app.open('characters', c.id) }); return true; }
  if (fx.kind === 'stripContd') { const para = p.script.find((x) => x.id === fx.id); if (para) for (const r of para.r) r.t = r.t.replace(/\s*\(CONT['’]?D\)/gi, ''); app.touch('script'); app.rerender(); app.runAnalysis(); return true; }
  return false;
}
export { applyFix };
