// Dialogs: settings, story settings, title page, drafts & snapshots, welcome, install help, shortcuts.
import { logEvent } from './core/activity.js';
import { resetTips } from './ui/tips.js';
import { h, esc, uid, fmtDate, relTime, localISO, debounce, writeDebounce, clamp, isIOS, isMac, isStandalone, MOD, defaultDeviceName } from './core/util.js';
import { KINDS, COLORS, paraText, INBOX_ID, syncCards } from './core/model.js';
import { layoutTitlePage, titleFromFields, runsText } from './script/layout.js';
import { DEFAULT_PAGE } from './script/elements.js';
import { diffScripts } from './core/diff.js';
import * as db from './core/db.js';
import { icon } from './ui/icons.js';
import { modal, foot, toast, confirm, prompt, menu, segmented } from './ui/ui.js';
import { exportDialog, backupAll, backupProject, importFlow, notesDocx, exportPDF, exportFDXFile, titleParasOf, deviceName } from './transfer.js';
import { APP_NAME, VERSION, THEMES, takeSnapshot } from './main.js';

const MB = (n) => (n / 1048576).toFixed(n > 104857600 ? 0 : 1) + ' MB';
const switchRow = (label, hint, checked, onChange) => {
  const t = h('input.switch', { type: 'checkbox', checked: checked ? true : null });
  t.addEventListener('change', () => onChange(t.checked));
  return h('label.check-row', h('div.grow', h('div', label), hint ? h('div.small.muted', hint) : null), t);
};
function tabbed(tabs, initial) {
  const bar = h('div.tabs', { role: 'tablist', style: { margin: '0 -18px 14px', padding: '0 18px' } });
  const panel = h('div');
  let cur = initial || tabs[0][0];
  const draw = () => { bar.querySelectorAll('.tab').forEach((b) => { b.classList.toggle('on', b.dataset.id === cur); b.setAttribute('aria-selected', String(b.dataset.id === cur)); }); panel.innerHTML = ''; panel.append(tabs.find((t) => t[0] === cur)[2]()); };
  for (const [id, label] of tabs) { const b = h('button.tab', { role: 'tab' }, label); b.dataset.id = id; b.addEventListener('click', () => { cur = id; draw(); }); bar.append(b); }
  draw();
  return h('div', bar, panel);
}

/* ================= settings ================= */
export function settings(app, initialTab) {
  const s = app.settings;
  const save = () => app.saveSettings();
  const general = () => {
    const box = h('div.col', { style: { gap: '16px' } });
    box.append(h('div.field', h('label', 'Appearance'), segmented(THEMES.map(([id, label, ic]) => ({ id, label, icon: ic })), s.theme, (v) => { s.theme = v; save(); })));
    const name = h('input.input', { value: s.author || '', placeholder: 'For title pages of new stories' });
    name.addEventListener('input', debounce(() => { s.author = name.value.trim(); save(); }, 400));
    box.append(h('div.field', h('label', 'Your name'), name));
    const callMe = h('input.input', { value: s.callMe || '', placeholder: (s.author || '').trim().split(/\s+/)[0] || 'A first name or a nickname', style: { maxWidth: '260px' } });
    callMe.addEventListener('input', debounce(() => { s.callMe = callMe.value.trim(); save(); }, 400));
    box.append(h('div.field', h('label', 'What Type Fool calls you'), callMe));
    box.append(h('div.row', { style: { gap: '10px', flexWrap: 'wrap', alignItems: 'center' } }, h('button.btn.sm', { html: icon('lightbulb') + 'Show tips again', onclick: (e) => { resetTips(app); e.currentTarget.textContent = 'Tips will show again'; } }), h('span.small.muted', 'The short intros that appear the first time you use Develop, the writing partner and sessions.')));
    box.append(h('div', switchRow('Playful greetings', 'A different line on the library each visit, now and then a nod to a famous film. Off: a plain “Good evening”.', s.playfulGreetings !== false, (v) => { s.playfulGreetings = v; save(); })));
    box.append(h('p.small.muted', { style: { margin: '-6px 0 0' } }, 'Auto follows your device’s light and dark setting. Paper is warm and low-glare for long daytime sessions. Midnight is black with warm, dimmer text, made for writing in the dark on a plane or late at night.'));
    box.append(h('div', switchRow('White pages in Dark and Midnight', 'Keep the screenplay page white at night, like paper.', s.paper === 'white', (v) => { s.paper = v ? 'white' : 'auto'; save(); })));
    return box;
  };
  const writing = () => {
    const box = h('div.col', { style: { gap: '16px' } });
    const partner = h('div.card-box.partner-settings');
    const drawPartner = () => {
      partner.innerHTML = '';
      partner.append(h('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, h('span.partner-ico', { html: icon('message-circle-question') }), h('div.grow',
        h('div', { style: { fontWeight: 700 } }, 'Writing partner'),
        h('div.small.muted', 'Asks questions grounded in your notes, a few at a time: who’s still unnamed, what someone wants, what two people are to each other, what a place feels like, how it ends, and the questions you left yourself. Your answers go into the section, and back into the note with the date. It works offline and never writes for you.')),
        h('input.switch', { type: 'checkbox', checked: s.partner !== false || null, 'aria-label': 'Writing partner', onchange: (e) => { s.partner = e.target.checked; save(); drawPartner(); } })));
      if (s.partner !== false) partner.append(h('div', { style: { marginTop: '10px' } }, switchRow('Ask when I open a section', 'The first time a section has something new to ask. Otherwise questions wait behind the Questions button.', s.partnerAuto !== false, (v) => { s.partnerAuto = v; save(); })));
    };
    drawPartner();
    box.append(partner);
    box.append(h('div.field', h('label', 'Notebook font'), segmented([{ id: 'serif', label: 'Serif' }, { id: 'sans', label: 'Sans' }, { id: 'mono', label: 'Typewriter' }], s.proseFont, (v) => { s.proseFont = v; save(); })));
    const size = h('input', { type: 'range', min: '15', max: '24', step: '1', value: String(s.proseSize), style: { width: '100%' } });
    const sizeL = h('span.small.muted', `${s.proseSize} px`);
    size.addEventListener('input', () => { s.proseSize = +size.value; sizeL.textContent = `${s.proseSize} px`; save(); });
    box.append(h('div.field', h('label', 'Notebook text size'), h('div.row', size, sizeL)));
    const goal = h('input.input', { type: 'number', min: 0, max: 20000, step: 50, value: String(s.goal || 0), style: { width: '110px' } });
    goal.addEventListener('input', () => { s.goal = clamp(+goal.value || 0, 0, 20000); save(); });
    box.append(h('div.field', h('label', 'Daily writing goal'), h('div.row', goal, h('span.small.muted', 'words a day')), h('div.hint', 'Counts toward your streak in the Library, and shows as a quiet progress line in free-write.')));
    // Writing sessions: the defaults the session sheet starts from (it remembers your last choice too)
    const ses = h('div.card-box.session-settings');
    const num = (val, min, max, step, set, w = '76px') => { const i = h('input.input', { type: 'number', min, max, step, value: val === '' || val == null ? '' : String(val), style: { width: w } }); i.addEventListener('input', () => set(i.value === '' ? '' : clamp(Math.round(+i.value || 0), min, max))); return i; };
    const brkField = h('div.field', h('label', 'Breaks between'), h('div.row', num(s.sessionBreak || 5, 1, 60, 1, (v) => { if (v) { s.sessionBreak = v; save(); } }), h('span.small.muted', 'minutes')));
    const showBrk = () => { brkField.style.display = (s.sessionBursts || 1) > 1 ? '' : 'none'; };
    ses.append(
      h('div', { style: { fontWeight: 700, marginBottom: '2px' } }, 'Writing sessions'),
      h('div.small.muted', { style: { marginBottom: '12px' } }, 'A timer that sits quietly in the corner while you write, like a run you start and stop. These are the defaults; you can change them each time. Targets and your history are in Your writing, from the Library.'),
      h('div.session-set-grid',
        h('div.field', h('label', 'Each sprint'), h('div.row', num(s.sessionMins || 25, 1, 600, 5, (v) => { if (v) { s.sessionMins = v; save(); } }), h('span.small.muted', 'minutes'))),
        h('div.field', h('label', 'Sprints'), segmented([{ id: 1, label: '1' }, { id: 2, label: '2' }, { id: 3, label: '3' }, { id: 4, label: '4' }], s.sessionBursts || 1, (v) => { s.sessionBursts = +v; save(); showBrk(); })),
        brkField,
        h('div.field', h('label', 'Word goal for a session (words written)'), h('div.row', num(s.sessionGoal || '', 0, 20000, 50, (v) => { s.sessionGoal = v || ''; save(); }, '96px'), h('span.small.muted', 'optional'))),
        h('div.field', h('label', 'The timer shows'), segmented([{ id: 'minutes', label: 'Minutes left' }, { id: 'ring', label: 'Just a ring' }], s.sessionShow === 'ring' ? 'ring' : 'minutes', (v) => { s.sessionShow = v; save(); app.bus.emit('session', app.session); }))),
      h('div', { style: { marginTop: '6px' } }, switchRow('Chime', 'A soft sound when a sprint or break ends. Sessions keep the screen awake while they run.', s.sessionSound !== false, (v) => { s.sessionSound = v; save(); })));
    showBrk();
    box.append(ses);
    const rows = h('div');
    rows.append(
      switchRow('Spelling underlines', 'Uses your device’s dictionary, which works offline.', s.spellcheck, (v) => { s.spellcheck = v; save(); }),
      switchRow('Smart quotes', 'Curly quotes and apostrophes as you type.', s.smartQuotes, (v) => { s.smartQuotes = v; save(); }),
      switchRow('Typewriter scrolling', 'Keep the line you’re writing in the middle of the screen.', s.typewriter, (v) => { s.typewriter = v; save(); }),
      switchRow('Page breaks in the script', 'Dashed lines where Final Draft would break the page.', s.showPageBreaks, (v) => { s.showPageBreaks = v; save(); }),
      switchRow('Element name in the margin', 'Shows Action, Character, Dialogue beside the current line.', s.elementLabel, (v) => { s.elementLabel = v; save(); }),
      switchRow('Scene numbers in the margin', 'Only on screen. Numbers on exported pages are in Story settings.', s.sceneNumbersInEditor, (v) => { s.sceneNumbersInEditor = v; save(); }));
    box.append(rows);
    return box;
  };
  const storage = () => {
    const box = h('div.col', { style: { gap: '14px' } });
    const status = h('div.card-box', h('div.row', h('div.spinner'), h('span.muted', 'Checking storage…')));
    box.append(status);
    (async () => {
      const st = await db.persistStatus();
      const offline = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
      status.innerHTML = '';
      status.append(
        h('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, h('span', { style: { color: 'var(--ok)' }, html: icon('hard-drive', 'lg') }), h('div.grow',
          h('div', { style: { fontWeight: 650 } }, 'Your work is stored on this device'),
          h('div.small.muted', `Using ${MB(st.usage)}${st.quota ? ` of ${MB(st.quota)} available` : ''}. Nothing is uploaded anywhere.`))),
        h('div.divider'),
        h('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, h('span', { style: { color: st.persisted || (isIOS && isStandalone()) ? 'var(--ok)' : 'var(--warn)' }, html: icon(st.persisted || (isIOS && isStandalone()) ? 'shield-check' : 'circle-alert', 'lg') }), h('div.grow',
          h('div', { style: { fontWeight: 650 } }, st.persisted ? 'Protected from automatic clean-up' : isIOS && isStandalone() ? 'Installed on your Home Screen' : 'Not yet protected'),
          h('div.small.muted', st.persisted ? 'The browser won’t clear Type Fool’s storage to free up space.' : isIOS ? (isStandalone() ? 'Home Screen apps keep their storage. Still make backups now and then.' : 'Safari may clear website data you haven’t used for a while. Add Type Fool to your Home Screen to keep it.') : 'Ask the browser to keep your work even when space runs low.'),
          !st.persisted && st.supported && !(isIOS && isStandalone()) ? h('button.btn.sm', { style: { marginTop: '8px' }, onclick: async () => { const ok = await db.requestPersist(); toast(ok ? 'Storage is now protected' : 'The browser declined. Installing the app usually allows it.'); m.close(); settings(app, 'storage'); } }, 'Protect my work') : null)),
        h('div.divider'),
        h('div.row', { style: { alignItems: 'flex-start', gap: '12px' } }, h('span', { style: { color: offline ? 'var(--ok)' : 'var(--ink-3)' }, html: icon(offline ? 'wifi-off' : 'refresh-cw', 'lg') }), h('div.grow',
          h('div', { style: { fontWeight: 650 } }, offline ? 'Ready to work offline' : 'Getting ready for offline use'),
          h('div.small.muted', offline ? 'Everything Type Fool needs is saved on this device, including the thesaurus and fonts.' : 'Keep Type Fool open for a moment while online. Next time it will start without a connection.'))));
    })();
    const dev = h('input.input', { value: s.deviceName || '', placeholder: defaultDeviceName(), style: { maxWidth: '220px' } });
    dev.addEventListener('input', debounce(() => { s.deviceName = dev.value.trim(); save(); }, 300));
    box.append(h('div.field', h('label', 'This device is called'), dev, h('div.hint', 'Backups are named after it (“from iPad”), so when you pick work up on another device you can tell where it came from, and which copy is newer.')));
    const remind = h('select.select', { style: { width: 'auto' } }, ...[[0, 'Never'], [1, 'Every day'], [3, 'Every 3 days'], [7, 'Every week'], [30, 'Every month']].map(([v, l]) => h('option', { value: v, selected: +s.backupDays === v || null }, l)));
    remind.addEventListener('change', () => { s.backupDays = +remind.value; save(); });
    box.append(h('div.field', h('label', 'Backups'), h('div.small.muted', s.lastFullBackup ? `Last full backup ${relTime(s.lastFullBackup)}.` : 'No backup yet.'),
      h('div.row', { style: { flexWrap: 'wrap', marginTop: '6px' } }, h('button.btn', { onclick: () => backupAll(app), html: icon('archive') + 'Back up everything' }), h('button.btn', { onclick: () => { m.close(); importFlow(app); }, html: icon('upload') + 'Restore from a backup' })),
      h('div.row', { style: { marginTop: '8px' } }, h('span.small.muted', 'Remind me'), remind)),
      h('p.small.muted', { style: { margin: 0 } }, 'A backup is one .typefool file with every story, note and draft, your writing history and your settings. Save it to Files or AirDrop it to your other devices, then open it with Import.'),
      h('button.btn', { style: { alignSelf: 'flex-start' }, onclick: () => savingGuide(app), html: icon('circle-help') + 'How saving and moving works' }));
    return box;
  };
  const about = () => h('div.col', { style: { gap: '12px' } },
    h('div.row', { style: { gap: '14px' } }, h('img', { src: 'assets/icons/icon-192.png', alt: '', style: { width: '56px', height: '56px', borderRadius: '13px', boxShadow: 'var(--sh-1)' } }), h('div', h('div', { style: { fontWeight: 750, fontSize: '18px' } }, APP_NAME), h('div.small.muted', `Version ${VERSION}`))),
    h('p', 'From free-writing to a finished screenplay, story or collection of poems. Free, offline and private: no account, no tracking, no servers, no AI. Your work lives on your device and leaves it only when you export or share.'),
    h('div.card-box', h('div.small', h('b', 'Courier Prime'), ' by Alan Dague-Greene, SIL Open Font License 1.1.'), h('div.small', { style: { marginTop: '6px' } }, h('b', 'Lucide icons'), ', ISC License.'), h('div.small', { style: { marginTop: '6px' } }, h('b', 'WordNet 3.1'), ' © Princeton University, used under the WordNet licence.'), h('div.small', { style: { marginTop: '6px' } }, h('b', 'PDF.js'), ' by Mozilla, Apache License 2.0, for reading PDFs on the device.'), h('div.small.muted', { style: { marginTop: '8px' } }, 'Final Draft is a trademark of Cast & Crew. Type Fool is independent and reads and writes the open .fdx format.')),
    h('div.row', h('button.btn', { onclick: () => shortcuts(app), html: icon('keyboard') + 'Keyboard shortcuts' }), h('button.btn', { onclick: () => { m.close(); welcome(app); }, html: icon('lightbulb') + 'Show the welcome' }), h('button.btn', { onclick: () => installHelp(app), html: icon('smartphone') + 'Install' })));
  const m = modal({ title: 'Settings', size: 'wide', body: tabbed([['general', 'General', general], ['writing', 'Writing', writing], ['storage', 'Storage & backup', storage], ['about', 'About', about]], initialTab) });
  return m;
}

/* ================= story settings ================= */
export function projectSettings(app) {
  const p = app.project;
  if (!p) return;
  let changed = false;
  const touch = (scope = 'settings') => { changed = true; app.touch(scope); };
  const title = h('input.input', { value: p.title });
  title.addEventListener('input', () => { const old = p.title; p.title = title.value; if (p.titlePage?.fields && (p.titlePage.fields.title === old || !p.titlePage.fields.title)) { p.titlePage.fields.title = title.value; p.titlePage.fieldsParas = titleFromFields(p.titlePage.fields); } touch('any'); });
  const kind = h('select.select', ...Object.entries(KINDS).map(([k, l]) => h('option', { value: k, selected: p.kind === k || null }, l)));
  kind.addEventListener('change', () => { p.kind = kind.value; touch(); });
  const colors = h('div.row', { style: { flexWrap: 'wrap', gap: '6px' } });
  const drawColors = () => { colors.innerHTML = ''; for (const c of Object.keys(COLORS)) { const b = h('button', { 'aria-label': c, style: { width: '26px', height: '26px', borderRadius: '8px', border: p.color === c ? '2px solid var(--ink)' : '1px solid transparent', background: `var(--c-${c})` } }); b.addEventListener('click', () => { p.color = c; touch('any'); drawColors(); }); colors.append(b); } };
  drawColors();
  const ps = p.settings.page;
  const size = segmented([{ id: 'letter', label: 'US Letter' }, { id: 'a4', label: 'A4' }], ps.size || 'letter', (v) => { ps.size = v; touch('script'); });
  const dict = h('textarea.textarea', { rows: 3, placeholder: 'Names and words the spellchecker should accept, separated by commas' });
  dict.value = (p.settings.dictionary || []).join(', ');
  dict.addEventListener('input', writeDebounce(() => { p.settings.dictionary = dict.value.split(/[,\n]/).map((x) => x.trim().toLowerCase()).filter(Boolean); touch(); }, 400));
  const target = h('input.input', { type: 'number', min: 1, max: 400, value: String(p.settings.targetPages || ''), placeholder: { feature: '110', short: '15', pilot: '55', episode: '30', other: '90' }[p.kind], style: { width: '100px' } });
  target.addEventListener('input', () => { p.settings.targetPages = target.value ? clamp(+target.value, 1, 400) : ''; touch(); });
  modal({
    title: 'Story settings', sub: p.title, size: 'wide',
    body: h('div.col', { style: { gap: '16px' } },
      h('div.grid2', h('div.field', h('label', 'Title'), title), h('div.field', h('label', 'Format'), kind), h('div.field', h('label', 'Colour'), colors), h('div.field', h('label', 'Target length'), h('div.row', target, h('span.small.muted', 'pages')))),
      h('div.section-title', { style: { margin: '6px 0 0' } }, 'Pages'),
      h('div.field', h('label', 'Paper size'), size, p.fdx ? h('div.hint', 'Imported from Final Draft: margins and element settings come from the original file.') : null),
      h('div',
        switchRow('Scene numbers on pages', 'Printed in both margins of exported PDFs, like a shooting script.', ps.sceneNumbers, (v) => { ps.sceneNumbers = v; touch('script'); }),
        switchRow('(MORE) and (CONT’D) at page breaks', 'When a speech runs onto the next page.', ps.more !== false, (v) => { ps.more = v; touch('script'); }),
        switchRow('Automatic (CONT’D)', 'When the same character speaks again after action in the same scene.', ps.autoContd !== false, (v) => { ps.autoContd = v; touch('script'); }),
        switchRow('Smart quotes in the script', 'Curly quotes and apostrophes, as Final Draft does.', ps.smartQuotes !== false, (v) => { ps.smartQuotes = v; touch('script'); })),
      h('div.field', h('label', 'Story dictionary'), dict, h('div.hint', 'Character and place names are accepted automatically.')),
      h('div.row', h('button.btn', { onclick: async () => { const { houseRules } = await import('./views/review.js'); houseRules(app); }, html: icon('sliders-horizontal') + 'House rules…' }), h('span.small.muted', 'Your own craft standards: action length, camera directions, past tense and more.'))),
    foot: (api) => foot(
      h('div.left', h('button.btn.danger', { onclick: async () => { if (await confirm({ title: `Delete “${p.title}”?`, text: 'It moves to Recently deleted in the Library, where you can restore it.', ok: 'Delete', danger: true })) { api.close(); app.deleteProject(p.id); } } }, 'Delete story')),
      h('button.btn', { onclick: () => { api.close(); titlePage(app); } }, 'Title page…'),
      h('button.btn.primary', { onclick: () => api.close() }, 'Done')),
    onClose: () => { if (changed) app.rerender(); },
  });
}

/* ================= title page ================= */
function renderTitlePreview(host, paras, page) {
  host.innerHTML = '';
  const z = 0.42;
  const d = h('div.pv-page', { style: { margin: '0 auto' } });
  d.style.setProperty('--pz', z);
  d.style.width = `calc(${page.w}in * ${z})`; d.style.height = `calc(${page.h}in * ${z})`;
  const pages = layoutTitlePage(paras, page);
  for (const ln of (pages[0] || { lines: [] }).lines) {
    let x = ln.xPt;
    for (const r of ln.runs) {
      const el = h('div.ln');
      el.textContent = r.t;
      if (r.b) el.style.fontWeight = '700'; if (r.i) el.style.fontStyle = 'italic'; if (r.u) el.style.textDecoration = 'underline';
      el.style.left = `${x * z}pt`; el.style.top = `${ln.yPt * z}pt`; el.style.fontSize = `${(r.size || 12) * z}pt`;
      d.append(el);
      x += [...r.t].length * (r.size || 12) * 0.6;
    }
  }
  host.append(d);
}
export function titlePage(app) {
  const p = app.project;
  if (!p) return;
  const tp = p.titlePage = p.titlePage || { mode: 'fields', fields: { title: p.title, credit: 'Written by', author: app.settings.author || '' }, paras: [] };
  tp.fields = tp.fields || { title: p.title, credit: 'Written by', author: app.settings.author || '' };
  const page = { ...DEFAULT_PAGE, ...(p.fdxPage || {}) };
  const preview = h('div', { style: { position: 'sticky', top: 0 } });
  const left = h('div.col', { style: { gap: '12px' } });
  const refresh = () => { if (tp.mode === 'fields') tp.fieldsParas = titleFromFields(tp.fields); renderTitlePreview(preview, tp.mode === 'fields' ? tp.fieldsParas : tp.paras, page); app.touch('titlepage', { silent: true }); };
  const drawFields = () => {
    left.innerHTML = '';
    const f = tp.fields;
    const inp = (k, label, ph, rows = 0) => {
      const c = rows ? h('textarea.textarea', { rows, placeholder: ph }) : h('input.input', { placeholder: ph });
      c.value = f[k] || '';
      c.addEventListener('input', () => { if (k === 'title' && (p.title === f.title || !p.title)) p.title = c.value || 'Untitled'; f[k] = c.value; refresh(); });
      return h('div.field', h('label', label), c);
    };
    left.append(inp('title', 'Title', 'Title'), inp('credit', 'Credit', 'Written by'), inp('author', 'Writer', 'Your name (one per line)', 2), inp('source', 'Based on', 'Based on the novel by…', 2), h('div.grid2', inp('draft', 'Draft', 'First draft'), inp('date', 'Date', 'e.g. 4 December 2026')), inp('contact', 'Contact', 'Agent, email, phone (bottom left)', 3));
  };
  const drawCustom = () => {
    left.innerHTML = '';
    left.append(h('p.small.muted', { style: { margin: 0 } }, p.fdx && tp.src ? 'This title page came from Final Draft and is exported exactly as it was unless you change it here.' : 'One row per line on the page. Empty rows add space.'));
    const list = h('div.col', { style: { gap: '4px', maxHeight: '52vh', overflow: 'auto', paddingRight: '4px' } });
    const rows = () => {
      list.innerHTML = '';
      tp.paras.forEach((x, i) => {
        const al = h('select.select', { style: { width: '92px', height: '30px', fontSize: '12.5px' } }, ...['left', 'center', 'right'].map((a) => h('option', { value: a, selected: (x.al || 'left') === a || null }, a[0].toUpperCase() + a.slice(1))));
        al.addEventListener('change', () => { x.al = al.value; refresh(); });
        const t = h('input.input', { value: runsText(x.r || []), style: { height: '30px', fontFamily: 'var(--mono)', fontSize: '13px' } });
        t.addEventListener('input', () => { const st = (x.r && x.r[0]) || {}; x.r = [{ ...st, t: t.value }]; refresh(); });
        const del = h('button.btn.ghost.icon.sm', { 'aria-label': 'Remove line', html: icon('x') });
        del.addEventListener('click', () => { tp.paras.splice(i, 1); rows(); refresh(); });
        const add = h('button.btn.ghost.icon.sm', { 'aria-label': 'Insert line below', html: icon('plus') });
        add.addEventListener('click', () => { tp.paras.splice(i + 1, 0, { al: x.al || 'left', l: x.l ?? 1, r2: x.r2 ?? 7.5, r: [{ t: '' }] }); rows(); refresh(); list.querySelectorAll('input.input')[i + 1]?.focus(); });
        list.append(h('div.row', { style: { gap: '4px' } }, al, t, add, del));
      });
      if (!tp.paras.length) list.append(h('button.btn.sm', { onclick: () => { tp.paras.push({ al: 'center', l: 1, r2: 7.5, r: [{ t: p.title.toUpperCase() }] }); rows(); refresh(); } }, 'Add the first line'));
    };
    rows();
    left.append(list);
  };
  const draw = () => { if (tp.mode === 'fields') drawFields(); else drawCustom(); refresh(); };
  const seg = segmented([{ id: 'fields', label: 'Simple' }, { id: 'custom', label: 'Line by line' }], tp.mode, async (v) => {
    if (v === tp.mode) return;
    if (v === 'custom' && !(tp.paras || []).length) tp.paras = JSON.parse(JSON.stringify(tp.fieldsParas || titleFromFields(tp.fields)));
    tp.mode = v; draw();
  });
  modal({
    title: 'Title page', sub: 'Shown before page one in PDF, Word and Final Draft exports.', size: 'wide',
    body: h('div', h('div', { style: { marginBottom: '14px' } }, seg), h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto', gap: '22px', alignItems: 'start' } }, left, h('div.hide-phone', preview))),
    foot: (api) => foot(h('button.btn.primary', { onclick: () => api.close() }, 'Done')),
    onClose: () => { app.touch('titlepage'); app.bus.emit('change', 'titlepage'); },
  });
  draw();
}

/* ================= drafts & snapshots ================= */
export async function snapshots(app) {
  const p = app.project;
  if (!p || p.id === INBOX_ID) return;
  if (app.dirty) await app.save();
  const body = h('div');
  const m = modal({ title: 'Drafts & snapshots', sub: 'Saved versions of this story. Type Fool also keeps one automatically each day you write.', size: 'wide', body });
  const nameIn = h('input.input', { placeholder: 'Name this version, e.g. “Draft 3 · after table read”' });
  const saveB = h('button.btn.primary', { html: icon('save') + 'Save snapshot' });
  const doSave = async () => { await takeSnapshot(nameIn.value.trim() || `Snapshot · ${fmtDate(Date.now(), true)}`); nameIn.value = ''; toast('Snapshot saved'); draw(); };
  saveB.addEventListener('click', doSave);
  nameIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') doSave(); });
  async function draw() {
    body.innerHTML = '';
    body.append(h('div.row', { style: { marginBottom: '14px' } }, nameIn, saveB));
    const list = await db.listSnapshots(p.id);
    if (!list.length) { body.append(h('p.muted', 'No snapshots yet. Save one before a big rewrite, or when you send a draft out.')); return; }
    for (const s of list) {
      const row = h('div.card-box', { style: { display: 'flex', alignItems: 'center', gap: '12px', padding: '10px 14px', marginBottom: '8px' } },
        h('span', { style: { color: s.auto ? 'var(--ink-4)' : 'var(--accent)' }, html: icon(s.auto ? 'history' : 'bookmark') }),
        h('div.grow', h('div', { style: { fontWeight: 650 } }, s.name), h('div.small.muted', `${fmtDate(s.created, true)} · ${s.pages || 0} page${s.pages === 1 ? '' : 's'} · ${s.scenes || 0} scene${s.scenes === 1 ? '' : 's'}`)),
        h('button.btn.sm', { onclick: () => compare(s) }, 'Compare'),
        h('button.btn.sm', { onclick: () => restore(s) }, 'Restore'));
      const more = h('button.btn.ghost.icon.sm', { 'aria-label': 'More', html: icon('ellipsis') });
      more.addEventListener('click', () => menu(more, [
        { label: 'Rename…', icon: 'pencil', onClick: async () => { const n = await prompt({ title: 'Rename snapshot', value: s.name }); if (n && n.trim()) { s.name = n.trim(); s.auto = false; await db.saveSnapshot(s); draw(); } } },
        { label: 'Export as PDF', icon: 'file-text', onClick: async () => { const full = await db.getSnapshot(s.id); await exportPDF(app, { project: { ...full.data, title: `${p.title} (${s.name})` } }); } },
        { label: 'Export as Final Draft', icon: 'clapperboard', onClick: async () => { const full = await db.getSnapshot(s.id); const proj = { ...full.data, title: `${p.title} (${s.name})` }; delete proj.fdx; await exportFDXFile(app, proj); } },
        { sep: true },
        { label: 'Delete', icon: 'trash-2', danger: true, onClick: async () => { if (await confirm({ title: 'Delete this snapshot?', text: s.name, ok: 'Delete', danger: true })) { await db.deleteSnapshot(s.id); draw(); } } },
      ], { align: 'end' }));
      row.append(more);
      body.append(row);
    }
  }
  async function compare(s) {
    const full = await db.getSnapshot(s.id);
    const items = (script) => script.map((x) => ({ t: x.t, text: paraText(x), id: x.id }));
    const ops = diffScripts(items(full.data.script || []), items(p.script));
    const counts = { ins: 0, del: 0, mod: 0 };
    for (const o of ops) if (counts[o.op] !== undefined) counts[o.op]++;
    body.innerHTML = '';
    const back = h('button.btn.sm', { html: icon('chevron-left') + 'All snapshots', onclick: () => draw() });
    body.append(h('div.row', { style: { marginBottom: '12px', flexWrap: 'wrap' } }, back, h('span.grow'), h('span.chip.ok', `+${counts.ins} added`), h('span.chip.conflict', `−${counts.del} removed`), h('span.chip.warn', `${counts.mod} changed`)));
    body.append(h('p.small.muted', `Changes from “${s.name}” to the current draft.`));
    const box = h('div.cmp.card-box', { style: { padding: '6px 0' } });
    const label = { scene: 'Scene', action: 'Action', character: 'Char', dialogue: 'Dial', paren: 'Paren', transition: 'Trans', shot: 'Shot', lyrics: 'Lyric', general: 'Gen', outline: 'Note' };
    const row = (cls, item, inner) => h(`div.row2${cls ? '.' + cls : ''}`, h('span.ty', label[item.t] || item.t), inner);
    let eqRun = [];
    const flushEq = () => {
      if (!eqRun.length) return;
      if (eqRun.length <= 4) for (const o of eqRun) box.append(row('', o.b, o.b.text));
      else { for (const o of eqRun.slice(0, 2)) box.append(row('', o.b, o.b.text)); box.append(h('div.gap', `· · · ${eqRun.length - 4} unchanged · · ·`)); for (const o of eqRun.slice(-2)) box.append(row('', o.b, o.b.text)); }
      eqRun = [];
    };
    if (!counts.ins && !counts.del && !counts.mod) box.append(h('div.gap', 'The script is the same as this snapshot.'));
    else for (const o of ops) {
      if (o.op === 'eq') { eqRun.push(o); continue; }
      flushEq();
      if (o.op === 'ins') { const r = row('ins', o.b, o.b.text); r.style.cursor = 'pointer'; r.addEventListener('click', () => { m.close(); app.reveal({ k: 'para', id: o.b.id }); }); box.append(r); }
      else if (o.op === 'del') box.append(row('del', o.a, o.a.text));
      else { const span = h('span'); for (const w of o.words) span.append(w.op === 'eq' ? w.t : h(w.op === 'ins' ? 'ins' : 'del', w.t)); const r = row('mod', o.b, span); r.style.cursor = 'pointer'; r.addEventListener('click', () => { m.close(); app.reveal({ k: 'para', id: o.b.id }); }); box.append(r); }
    }
    flushEq();
    body.append(box);
  }
  async function restore(s) {
    if (!(await confirm({ title: `Restore “${s.name}”?`, text: 'The whole story goes back to this version: script, notes and development. The current version is saved as a snapshot first.', ok: 'Restore' }))) return;
    await takeSnapshot(`Before restoring “${s.name}” · ${fmtDate(Date.now(), true)}`);
    const full = await db.getSnapshot(s.id);
    const keep = { id: p.id, fdx: p.fdx, created: p.created, rev: p.rev, activity: p.activity, edits: p.edits };
    for (const k of Object.keys(p)) delete p[k];
    Object.assign(p, JSON.parse(JSON.stringify(full.data)), { id: keep.id, created: keep.created, rev: keep.rev });
    if (!p.fdx && keep.fdx) p.fdx = keep.fdx;
    // what happened stays on record: a restore is part of the story's history, not a rewind of it
    if (keep.activity) p.activity = keep.activity; if (keep.edits) p.edits = keep.edits;
    logEvent(p, 'restore', `Restored the snapshot “${s.name}”`, { k: 'snapshots' });
    syncCards(p);
    app.touch('any');
    await app.save();
    m.close();
    app.rerender();
    app.runAnalysis();
    toast(`Restored “${s.name}”`);
  }
  draw();
}

/* ================= saving and moving: the plain-language guide ================= */
export function savingGuide(app) {
  const dev = deviceName(app);
  const other = dev === 'Mac' ? 'iPad' : dev === 'iPad' || dev === 'iPhone' ? 'Mac' : 'other device';
  const block = (ic, title, ...body) => h('div.guide-block', h('span.guide-ico', { html: icon(ic) }), h('div.grow', h('h4', title), ...body));
  const step = (n, text) => h('div.guide-step', h('span', String(n)), h('div', text));
  const installed = isStandalone();
  modal({
    title: 'Saving and moving your work', sub: 'Type Fool is an offline app. Here’s what that means for your files.', size: 'wide',
    body: h('div.col.guide', { style: { gap: '14px' } },
      block('hard-drive', `Your work lives on this ${dev}, and only here`,
        h('p', 'Everything saves as you type, inside Type Fool on this device. There’s no account and no cloud, and nothing is uploaded anywhere. That’s what makes it private and lets it work on a plane. It also means ', h('b', 'nothing is copied anywhere else unless you do it.'))),
      block('shield-check', 'Keep it safe on this device',
        isIOS ? h('p', installed ? 'You’re using the Home Screen app, which is the safest place: iPadOS and iOS keep a Home Screen app’s storage. ' : h('span', h('b', 'Add Type Fool to your Home Screen and always open it from there. '), 'In a Safari tab, Safari can clear a website’s data if you don’t visit it for about a week. The Home Screen app keeps its own storage. '), 'Removing Type Fool from your Home Screen, or clearing website data in Settings, deletes your work, so back up first.')
          : h('p', 'Keep Type Fool installed (Safari: File → Add to Dock; Chrome: the install icon in the address bar). Clearing your browser’s website data deletes your work, so back up first.')),
      block('archive', 'Back up: one file with everything',
        h('p', h('b', 'Export & share → Back up this story'), ', or ', h('b', 'Settings → Storage & backup → Back up everything'), '. You get one .typefool file with your stories, notes, history and attachments. Back up everything also keeps your writing sessions, day counts and settings.'),
        h('p', isIOS ? 'Choose Save to Files and pick On My iPad, or AirDrop it straight to another device.' : 'It goes to your Downloads folder. Keep a copy somewhere safe.'),
        h('p.small.muted', `Type Fool reminds you quietly when there are changes that aren’t in a backup yet${app.settings.backupDays ? ` (after ${app.settings.backupDays === 1 ? 'a day' : app.settings.backupDays + ' days'})` : ''}. You can change that below.`)),
      block('send', `Carry on on your ${other}`,
        h('p', `Each device has its own Type Fool library. To pick up where you left off:`),
        step(1, h('span', `On this ${dev}: back up the story (or everything).`)),
        step(2, h('span', isIOS ? 'In the share sheet, choose AirDrop and your other device.' : 'AirDrop the file, or copy it across.')),
        step(3, h('span', `On your ${other}: open Type Fool, tap `, h('b', 'Import'), ', and choose the file.')),
        h('p.small.muted', 'If the story is already there, Type Fool shows which copy is newer and keeps the newer one unless you say otherwise. The copy it replaces is saved as a snapshot, so nothing is lost. Final Draft (.fdx) files go back and forth the same way.')),
      block('triangle-alert', 'Two things to avoid',
        h('p', 'Writing the same story on two devices at once, then moving one over the other: only the newer copy is kept as the main version. Move first, then write.'),
        h('p', 'Opening Type Fool in two browser tabs at once: use one.'))),
    foot: (api) => foot(h('div.left', h('label.small.muted.row', { style: { gap: '6px' } }, 'Remind me to back up', (() => { const sel = h('select.select', { style: { width: 'auto', height: '30px' } }, ...[[0, 'Never'], [1, 'Every day'], [3, 'Every 3 days'], [7, 'Every week'], [30, 'Every month']].map(([v, l]) => h('option', { value: v, selected: +app.settings.backupDays === v || null }, l))); sel.addEventListener('change', () => { app.settings.backupDays = +sel.value; app.saveSettings(); }); return sel; })())),
      h('button.btn', { onclick: () => { api.close(); backupAll(app); }, html: icon('archive') + 'Back up now' }), h('button.btn.primary', { onclick: () => api.close() }, 'Got it')),
    onClose: () => { if (!app.settings.seenStorage) { app.settings.seenStorage = true; app.saveSettings(); } },
  });
}

/* ================= welcome, install, shortcuts ================= */
export function welcome(app) {
  const seen = () => { if (!app.settings.seenWelcome) { app.settings.seenWelcome = true; app.saveSettings(); } };
  const step = (ic, title, text) => h('div.row', { style: { alignItems: 'flex-start', gap: '14px' } }, h('span', { style: { width: '40px', height: '40px', borderRadius: '11px', background: 'var(--accent-soft)', color: 'var(--accent)', display: 'grid', placeItems: 'center', flex: 'none' }, html: icon(ic) }), h('div', h('div', { style: { fontWeight: 700 } }, title), h('div.small.muted', { style: { fontSize: '13.5px', lineHeight: 1.5 } }, text)));
  modal({
    size: '',
    body: h('div.col', { style: { gap: '16px', paddingTop: '18px' } },
      h('div.row', { style: { gap: '14px' } }, h('img', { src: 'assets/icons/icon-192.png', alt: '', style: { width: '58px', height: '58px', borderRadius: '14px', boxShadow: 'var(--sh-1)' } }), h('div', h('div', { style: { font: '700 26px/1.1 var(--serif)', letterSpacing: '-.01em' } }, 'Welcome to Type Fool'), h('div.muted', 'From free-writing to a finished screenplay.'))),
      step('notebook-pen', 'Write freely', 'The notebook is for thinking on the page. Free-write mode hides everything else, and Keep going stops you deleting.'),
      step('aperture', 'Develop it', 'In a story, Develop reads a note and suggests where each passage belongs: a character’s wound, a scene card, the logline. Then the writing partner asks what the note leaves open, and your answers go back into the note, dated.'),
      step('clapperboard', 'Write the script, or the manuscript', 'Final Draft-style elements and page breaks, .fdx in and out, a title page. Short stories, novels and poems too.'),
      step('shield-check', 'Stay consistent', 'Review flags anything that contradicts what you’ve decided: a retired name, an age, a place spelt two ways, a night scene at noon.'),
      h('div.card-box.welcome-note', h('span', { html: icon('hard-drive') }), h('div.grow.small', h('b', 'An offline app: your work stays on this device. '), isIOS && !isStandalone() ? 'Add it to your Home Screen first (Share → Add to Home Screen) so it opens without a connection and keeps your work. ' : 'No account and no cloud. ', 'To carry on elsewhere, back up and AirDrop the file. ', h('button.linkish', { onclick: () => savingGuide(app) }, 'How saving and moving works')))),
    foot: (api) => foot(
      h('div.left', h('button.btn.ghost', { onclick: () => { api.close(); importFlow(app); }, html: icon('upload') + 'Import a script' })),
      h('button.btn', { onclick: async () => { api.close(); const { sampleProject } = await import('./sample.js'); const s = sampleProject(); await app.addProject(s); app.go(`#/p/${s.id}/notebook`); } }, 'Open a sample story'),
      h('button.btn.primary', { onclick: () => api.close() }, 'Start writing')),
    onClose: seen,
  });
}

export function installHelp(app) {
  const step = (n, text) => h('div.row', { style: { alignItems: 'flex-start', gap: '12px', padding: '6px 0' } }, h('span', { style: { width: '24px', height: '24px', borderRadius: '12px', background: 'var(--accent)', color: 'var(--accent-ink)', display: 'grid', placeItems: 'center', fontWeight: 700, fontSize: '12.5px', flex: 'none' } }, String(n)), h('div', text));
  modal({
    title: 'Install Type Fool', sub: 'Free, offline and on your device. No App Store needed.', size: 'wide',
    body: h('div.col', { style: { gap: '14px' } },
      h('div.card-box', h('h4', { html: icon('tablet') + 'iPad and iPhone' }),
        step(1, h('span', 'Open this page in ', h('b', 'Safari'), '.')),
        step(2, h('span', 'Tap ', h('b', 'Share'), ' ', h('span', { html: icon('share', 'sm') }), ', then ', h('b', 'Add to Home Screen'), '.')),
        step(3, 'Open Type Fool from its Home Screen icon from now on. It starts without a connection, so it works on a plane.'),
        h('p.small.muted', { style: { margin: '6px 0 0' } }, 'The Home Screen app keeps its own storage, separate from Safari. Work you did in a Safari tab before installing stays in Safari: export a backup there and import it in the app.')),
      h('div.card-box', h('h4', { html: icon('laptop') + 'Mac' }),
        step(1, h('span', 'In ', h('b', 'Safari'), ': File → ', h('b', 'Add to Dock'), '.')),
        step(2, h('span', 'In ', h('b', 'Chrome'), ' or ', h('b', 'Edge'), ': the install icon at the right of the address bar.'))),
      h('div.card-box', h('h4', { html: icon('archive') + 'Moving work between devices' }),
        h('p', { style: { margin: 0 } }, 'Each device keeps its own library. To move a story, use Export & share → Back up this story, AirDrop the .typefool file, then Import it on the other device. Final Draft files (.fdx) can go back and forth the same way.'))),
    foot: (api) => foot(h('button.btn.primary', { onclick: () => api.close() }, 'Got it')),
  });
}

export function shortcuts(app) {
  const K = (s) => h('span', ...s.split(' ').map((k) => h('span.kbd', { style: { marginLeft: '3px' } }, k.replace('Mod', MOD))));
  const group = (title, rows) => h('div.card-box', h('h4', title), ...rows.map(([k, l]) => h('div.row', { style: { justifyContent: 'space-between', padding: '5px 0', borderBottom: '1px solid var(--line)' } }, h('span', l), K(k))));
  modal({
    title: 'Keyboard shortcuts', size: 'wide',
    body: h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '14px' } },
      group('Script', [['↩', 'Next element'], ['⇥', 'Change element (Action ↔ Character)'], ['⇧ ↩', 'Line break in the same element'], ['Mod 1', 'Scene heading'], ['Mod 2', 'Action'], ['Mod 3', 'Character'], ['Mod 4', 'Parenthetical'], ['Mod 5', 'Dialogue'], ['Mod 6', 'Transition'], ['Mod 7', 'Shot'], ['Mod 9', 'Lyrics'], ['Mod ⇧ D', 'Dual dialogue'], ['Mod ⇧ N', 'Note on this line'], ['Mod ⌥ ↑', 'Previous scene'], ['Mod ⌥ ↓', 'Next scene'], ['Mod F', 'Find and replace'], ['Mod ⌥ T', 'Thesaurus']]),
      group('Everywhere', [['Mod K', 'Command palette'], ['Mod ⇧ F', 'Search everything'], ['Mod S', 'Save now'], ['Mod ⇧ S', 'Drafts & snapshots'], ['Mod E', 'Export & share'], ['Mod Z', 'Undo'], ['Mod ⇧ Z', 'Redo'], ['Mod ⌥ 1', 'Notebook'], ['Mod ⌥ 6', 'Script'], ['Mod ⌥ 7', 'Review'], ['Mod ,', 'Settings'], ['Mod /', 'This list']]),
      group('Notebook', [['Mod B', 'Bold'], ['Mod I', 'Italic'], ['Mod ⇧ H', 'Highlight'], ['Mod ⇧ 8', 'Bulleted list'], ['Mod ⇧ 9', 'Checklist'], ['# space', 'Heading'], ['- space', 'List'], ['[] space', 'Checklist'], ['> space', 'Quote'], ['@', 'Link a character, place or scene']])),
  });
}

export function installDialogs(app) {
  app.dialogs = {
    settings: (tab) => settings(app, tab), projectSettings: () => projectSettings(app), titlePage: () => titlePage(app), snapshots: () => snapshots(app),
    shortcuts: () => shortcuts(app), welcome: () => welcome(app), installHelp: () => installHelp(app), exportDialog: () => exportDialog(app), savingGuide: () => savingGuide(app),
    backupAll: () => backupAll(app), backupProject: (p) => backupProject(app, p || app.project),
  };
  app.exports = { notesDocx };
  app.importFlow = (opts) => importFlow(app, opts);
}
