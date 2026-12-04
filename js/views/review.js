// Review: continuity flags across every section, script insights, and house rules for the craft checks.
import { h, esc, fmtDate, debounce, writeDebounce, wordCount, clamp, localISO } from '../core/util.js';
import { paraText, scenesOf, cueIndex, characterForCue, headingPlaces, HOUSE_RULES_DEFAULT, KINDS, formatOf, unitsOf, manuscriptWords, targetWords, placesLabel } from '../core/model.js';
import { nextSteps } from '../core/companion.js';
import { developNotes, undevelopedNotes } from './develop.js';
import { termRegex } from '../core/text.js';
import { buildActivity } from '../core/activity.js';
import * as wlog from '../core/writinglog.js';
import * as db from '../core/db.js';
import { parseHeading } from '../script/elements.js';
import { eighthsLabel } from '../script/layout.js';
import { CAT_LABELS, catLabel } from '../core/continuity.js';
import { icon } from '../ui/icons.js';
import { segmented, emptyState, toast, confirm, modal, foot } from '../ui/ui.js';
import { flagRow, pageOfPara } from './inspector.js';
import { targetPages } from './structure.js';

const RULES = [
  ['actionLines', 'num', 'Longest action block', 'Flag action paragraphs longer than this many lines. Short blocks keep the read moving.', 'lines'],
  ['parenPerScene', 'num', 'Parentheticals per scene', 'Flag scenes with more than this many. Let behaviour carry it where you can.', 'per scene'],
  ['speechLines', 'num', 'Longest speech', 'Flag speeches longer than this many lines on the page.', 'lines'],
  ['weSee', 'bool', '“We see / we hear”', 'Flag action that narrates the camera’s point of view.'],
  ['camera', 'bool', 'Camera directions', 'Flag ANGLE ON, CLOSE ON, PAN, ZOOM and the like in action lines.'],
  ['pastTense', 'bool', 'Past tense in action', 'Flag likely past-tense verbs. Action reads best in the present.'],
  ['introCaps', 'bool', 'Character introductions in CAPS', 'Suggest capitals the first time a profiled character appears in action.'],
  ['cutTo', 'bool', 'CUT TO:', 'Flag plain CUT TO: transitions, which most modern scripts leave out.'],
  ['adverbs', 'bool', 'Adverbs in action (proofreading)', 'Suggest a stronger verb when an action line leans on an -ly adverb.'],
  ['dialogueGrammar', 'bool', 'Grammar checks in dialogue (proofreading)', 'Off by default: characters don’t speak in correct sentences, and shouldn’t.'],
];

export default {
  mount(app, host, route) {
    const p = app.project;
    let mode = ['flags', 'steps', 'insights', 'activity'].includes(route.sub) ? route.sub : 'flags';
    if (route.sub === 'rules') setTimeout(() => houseRules(app), 80);
    let sev = '', cat = '';
    const view = h('div.view');
    host.append(view);
    const main = h('div.pane-main', { style: { background: 'var(--bg)' } });
    view.append(main);
    const head = h('div.pane-head', { style: { borderBottom: '1px solid var(--line)', background: 'var(--surface)', flexWrap: 'wrap' } });
    const body = h('div.pane-body');
    main.append(head, body);

    function draw() {
      head.innerHTML = ''; body.innerHTML = '';
      head.append(segmented([{ id: 'flags', label: 'Checks', icon: 'shield-check' }, { id: 'steps', label: 'Next steps', icon: 'sparkles' }, { id: 'insights', label: 'Insights', icon: 'chart-column' }, { id: 'activity', label: 'Activity', icon: 'history' }], mode, (m) => { mode = m; history.replaceState(null, '', `#/p/${p.id}/review/${m}`); draw(); }), h('span.grow'));
      app.setTopbar({ crumb: { flags: 'Checks', steps: 'Next steps', insights: 'Insights', activity: 'Activity' }[mode] });
      const wrap = h('div.review');
      body.append(wrap);
      if (mode === 'flags') drawFlags(wrap);
      else if (mode === 'steps') drawSteps(wrap);
      else if (mode === 'activity') drawActivity(wrap);
      else (formatOf(p) === 'screenplay' ? drawInsights : drawProseInsights)(wrap);
    }

    /* ---------- flags ---------- */
    function drawFlags(wrap) {
      const rerun = h('button.btn.sm', { html: icon('refresh-cw') + '<span class="hide-phone">Check again</span>' });
      rerun.addEventListener('click', () => { app.runAnalysis(); toast('Checked'); });
      head.append(h('button.btn.ghost.sm', { title: 'Your own craft standards for this story', onclick: () => houseRules(app, draw), html: icon('sliders-horizontal') + '<span class="hide-phone">House rules</span>' }), rerun);
      const all = app.flags;
      const n = (s) => all.filter((f) => f.sev === s).length;
      const sum = h('div.flag-sum');
      for (const [s, one, many, ic] of [['conflict', 'Conflict', 'Conflicts', 'triangle-alert'], ['warn', 'Warning', 'Warnings', 'circle-alert'], ['info', 'Suggestion', 'Suggestions', 'info']]) {
        const label = n(s) === 1 ? one : many;
        const st = h(`div.stat${sev === s ? '.on' : ''}`, { role: 'button', tabindex: 0, 'aria-pressed': String(sev === s) }, h('div.v', { style: { color: n(s) ? `var(--${s === 'conflict' ? 'bad' : s === 'warn' ? 'warn' : 'info'})` : '' } }, String(n(s))), h('div.l', { html: icon(ic, 'sm') + ' ' + label }));
        st.addEventListener('click', () => { sev = sev === s ? '' : s; draw(); });
        st.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); st.click(); } });
        sum.append(st);
      }
      wrap.append(sum);
      const cats = [...new Set(all.map((f) => f.cat))];
      if (cats.length > 1) {
        const chips = h('div.tags', { style: { marginBottom: '14px' } });
        const chip = (id, label, count) => { const b = h(`button.chip${cat === id ? '.on' : ''}`, `${label}${count !== undefined ? ' · ' + count : ''}`); b.addEventListener('click', () => { cat = cat === id ? '' : id; draw(); }); return b; };
        chips.append(chip('', 'All'));
        for (const c of cats) chips.append(chip(c, catLabel(p, c), all.filter((f) => f.cat === c && (!sev || f.sev === sev)).length));
        wrap.append(chips);
      }
      const list = all.filter((f) => (!sev || f.sev === sev) && (!cat || f.cat === cat));
      if (!all.length) {
        wrap.append(emptyState({ icon: 'shield-check', title: 'All clear', text: 'Type Fool checks the script against your notebook, story bible, characters, places, decisions and timeline every time you pause: retired names, ages, spelling of places, cue names, rules from your decisions, story dates and times, motifs, and your house rules.' }));
      } else if (!list.length) wrap.append(h('p.muted', 'Nothing in this filter.'));
      // the same check in many places reads as one line you can open, not a wall of copies
      const keyOf = (f) => (f.fix?.kind === 'addCharacter' ? 'cast' : `${f.sev}|${f.cat}|${f.title}`);
      const groups = new Map();
      for (const f of list) { const k = keyOf(f); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(f); }
      const ignoreAll = (fs) => { p.ignored = [...new Set([...(p.ignored || []), ...fs.map((f) => f.id)])]; app.touch('settings'); app.runAnalysis(); setTimeout(draw, 30); };
      let shown = 0;
      for (const [k, fs] of groups) {
        if (shown >= 300) break;
        if (fs.length < 3) { for (const f of fs) { wrap.append(flagRow(app, f, { onChange: () => setTimeout(draw, 30) })); shown++; } continue; }
        const f0 = fs[0];
        const cast = k === 'cast';
        const names = cast ? fs.slice().sort((a, b) => (b.fix.count || 0) - (a.fix.count || 0)).map((f) => `${f.fix.name}${f.fix.count ? ` (${f.fix.count})` : ''}`) : []; // who speaks most first
        const stop = (fn) => (e) => { e.preventDefault(); e.stopPropagation(); fn(); };
        const acts = h('div.acts',
          cast ? h('button.btn.sm', { onclick: stop(async () => { const { breakDown } = await import('./breakdown.js'); breakDown(app, { onDone: draw }); }) }, 'Add profiles…') : null,
          h('button.btn.ghost.sm', { title: 'Ignore every one of these', onclick: stop(() => ignoreAll(fs)) }, 'Ignore all'));
        const head = h('summary.flag.flag-head', h(`div.sv.${f0.sev}`, { html: icon(f0.sev === 'conflict' ? 'triangle-alert' : f0.sev === 'warn' ? 'circle-alert' : 'info') }),
          h('div', h('div.ft', cast ? `${fs.length} speaking parts without a profile` : f0.title, cast ? null : h('span.flag-count', `${fs.length} places`)),
            h('div.fd', cast ? `${names.slice(0, 6).join(', ')}${names.length > 6 ? ` and ${names.length - 6} more` : ''}. Profiles track voice, arc and continuity.` : f0.detail),
            h('div.small.faint', { style: { marginTop: '6px' } }, `${catLabel(p, f0.cat)} · open to see each one`)), acts);
        wrap.append(h('details.flag-group', head, h('div.flag-items', ...fs.map((f) => flagRow(app, f, { onChange: () => setTimeout(draw, 30) })))));
        shown += 1;
      }
      if (list.length > 300 && shown >= 300) wrap.append(h('p.small.muted', `Showing the first 300 of ${list.length}.`));
      if ((p.ignored || []).length) {
        wrap.append(h('div.row', { style: { marginTop: '18px' } }, h('span.small.muted', `${p.ignored.length} ignored`), h('button.btn.ghost.sm', { onclick: async () => { if (await confirm({ title: 'Show ignored checks again?', ok: 'Restore' })) { p.ignored = []; app.touch('settings'); app.runAnalysis(); draw(); } } }, 'Restore all')));
      }
    }

    /* ---------- next steps: the companion ---------- */
    function drawSteps(wrap) {
      const steps = nextSteps(p, { pages: formatOf(p) === 'screenplay' ? app.getLayout().pages.length : 0 });
      wrap.append(h('p.muted', { style: { marginTop: 0 } }, 'What’s missing, thin or waiting, worked out from everything in this story. Checks catch contradictions; these are the gaps. They update as you write.'));
      if (!steps.length) { wrap.append(emptyState({ icon: 'sparkles', title: 'Nothing waiting', text: 'Every part of the story has what it needs for now. Keep writing.' })); return; }
      for (const st of steps) {
        const go = () => {
          if (st.go.sort) { developNotes(app, undevelopedNotes(p), { onDone: draw }); return; }
          if (st.go.k) app.reveal(st.go); else app.open(st.go.section, st.go.sub || '');
        };
        wrap.append(h('div.flag', h('div.sv.info', { html: icon(st.go.sort ? 'aperture' : { Story: 'book-open', Characters: 'user', Places: 'map-pin', Locations: 'map-pin', Structure: 'columns-3', Decisions: 'lock', Notebook: 'notebook-pen', Script: 'clapperboard', Manuscript: 'scroll-text', Poems: 'feather' }[st.area] || 'arrow-right') }),
          h('div', h('div.ft', st.title), h('div.fd', st.detail), st.ask ? h('div', { style: { font: 'italic 15px/1.5 var(--serif)', color: 'var(--ink-2)', marginTop: '8px' } }, st.ask) : null, h('div.small.faint', { style: { marginTop: '6px' } }, st.area)),
          h('div.acts', h('button.btn.sm', { onclick: go }, st.go.sort ? 'Develop' : st.ask ? 'Write it' : 'Go'))));
      }
    }

    /* ---------- activity: what was added and changed, day by day ---------- */
    function drawActivity(wrap) {
      wrap.append(h('p.muted', { style: { marginTop: 0 } }, 'What you added and changed in this story, day by day. Tap anything to open it.'));
      const host = h('div.activity');
      wrap.append(host);
      const PL = placesLabel(p);
      const AREA_GO = { script: ['script'], manuscript: ['script'], story: ['story'], characters: ['characters'], places: ['places'], structure: ['structure'], cards: ['structure', 'cards'], titlepage: null, notes: ['notebook'] };
      const goRef = (ref) => {
        if (!ref) return null;
        if (ref.k === 'snapshots') return () => app.dialogs.snapshots();
        if (ref.k === 'area') { if (ref.area === 'titlepage') return () => app.dialogs.titlePage(); const r = AREA_GO[ref.area]; return r ? () => app.open(...r) : null; }
        if (ref.k === 'note' && !p.notes.some((n) => n.id === ref.id)) return null;
        return () => app.reveal(ref);
      };
      const link = (label, ref, cls = 'act-link') => { const go = goRef(ref); return go ? h(`button.${cls}`, { onclick: go }, label) : h('span', label); };
      const t = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
      const dayLabel = (iso) => { const today = localISO(); const y = new Date(); y.setDate(y.getDate() - 1); if (iso === today) return 'Today'; if (iso === localISO(y)) return 'Yesterday'; const d = new Date(iso + 'T12:00'); return d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
      let shown = 14;
      const render = (days) => {
        host.innerHTML = '';
        if (!days.length) { host.append(emptyState({ icon: 'history', title: 'Nothing yet', text: 'As you write, this fills in: notes you add, what you develop, the partner’s questions you answer, scenes you work on. Day by day, so you can always find your way back.' })); return; }
        for (const d of days.slice(0, shown)) {
          const box = h('section.act-day', h('h3', dayLabel(d.day)));
          const list = h('div.act-list');
          for (const it of d.items) {
            const go = goRef(it.ref);
            list.append(h(`div.act-row${go ? '.can' : ''}`, { onclick: go || null, role: go ? 'button' : null, tabindex: go ? '0' : null, onkeydown: go ? (e) => { if (e.key === 'Enter') go(); } : null },
              h('span.act-t', t(it.at)), h(`span.act-ic.k-${it.kind}`, { html: icon(it.icon) }),
              h('div.act-main', h('div.act-title', it.title), it.detail ? h('div.act-detail', it.detail) : null)));
          }
          const lines = (groups, areaRef) => h('div.act-edits', ...groups.map((e) => h('div.act-edit', areaRef(e) ? link(e.label, areaRef(e), 'act-area') : h('span.act-area', e.label),
            e.names.length ? h('span.act-names', ...e.names.slice(0, 8).flatMap((nm, i) => [i ? ', ' : '', link(nm, e.refs[i], 'act-link')]), e.names.length > 8 ? ` and ${e.names.length - 8} more` : '') : null,
            e.f ? h('span.act-when', e.l && t(e.l) !== t(e.f) ? `${t(e.f)}–${t(e.l)}` : t(e.f)) : null)));
          const ADD_AREA = { notes: 'notes', characters: 'characters', places: 'places', decisions: 'story', cards: 'cards', manuscript: 'manuscript' };
          if (d.added.length) list.append(h('div.act-row.act-sum', h('span.act-t'), h('span.act-ic.k-added', { html: icon('circle-plus') }), h('div.act-main', h('div.act-title', 'Added'), lines(d.added, (e) => ({ k: 'area', area: ADD_AREA[e.kind] })))));
          if (d.edited.length) list.append(h('div.act-row.act-sum', h('span.act-t'), h('span.act-ic.k-edited', { html: icon('pencil') }), h('div.act-main', h('div.act-title', 'Edited'), lines(d.edited, (e) => e.ref || { k: 'area', area: e.area }))));
          box.append(list);
          host.append(box);
        }
        if (days.length > shown) host.append(h('div', { style: { textAlign: 'center', marginTop: '14px' } }, h('button.btn.sm', { onclick: () => { shown += 14; render(days); } }, 'Earlier days')));
      };
      host.append(h('div.row', h('div.spinner'), h('span.muted', 'Gathering…')));
      Promise.all([wlog.load().catch(() => ({ sessions: [] })), db.listSnapshots(p.id).catch(() => [])]).then(([l, snaps]) => {
        render(buildActivity(p, { sessions: l.sessions || [], snapshots: snaps || [], days: 120 }));
      });
    }

    /* ---------- insights for prose and poetry ---------- */
    function drawProseInsights(wrap) {
      const secs = p.manuscript.sections;
      const words = manuscriptWords(p);
      const T = targetWords(p);
      let dialogue = 0;
      for (const s of secs) for (const m of (s.text || '').match(/[“"][^”"]{1,400}[”"]/g) || []) dialogue += (m.match(/\S+/g) || []).length;
      const unit = formatOf(p) === 'poetry' ? 'Poems' : p.kind === 'novel' ? 'Chapters' : 'Sections';
      wrap.append(h('div.stat-row', ...[[words.toLocaleString('en-GB'), T ? `Words of ${T.toLocaleString('en-GB')}` : 'Words'], [secs.length, unit], [secs.length ? Math.round(words / secs.length).toLocaleString('en-GB') : 0, 'Average length'], [`≈ ${Math.max(1, Math.round(words / 230))} min`, 'Reading time'], [`${words ? Math.round(dialogue / words * 100) : 0}%`, 'In dialogue'], [p.characters.length, 'Characters']].map(([v, l]) => h('div.stat', h('div.v', String(v)), h('div.l', l)))));
      if (T) wrap.append(h('div.section-title', 'Length'), h('div.meter', h('i', { style: { width: `${clamp(words / T * 100, 0, 100)}%`, background: 'var(--spark)' } })));
      if (!secs.length) return;
      const maxW = Math.max(50, ...secs.map((s) => s.words || 0));
      const bars = h('div.bars');
      secs.forEach((s, i) => { const b = h('i', { title: `${i + 1}. ${s.title || 'Untitled'} · ${s.words || 0} words`, style: { height: `${Math.max(2, (s.words || 0) / maxW * 100)}%`, cursor: 'pointer' } }); b.addEventListener('click', () => app.reveal({ k: 'section', id: s.id })); bars.append(b); });
      wrap.append(h('div.section-title', `${unit} by length`), h('div.card-box', bars, h('div.small.muted', 'Tap a bar to open it.')));
      if (p.characters.length) {
        const tbl = h('table.tbl', h('thead', h('tr', h('th', 'Character'), h('th.n', 'Mentions'), h('th.n', unit), h('th.n', 'First'))));
        const tb = h('tbody');
        const rows = p.characters.map((c) => {
          const names = [c.name, c.cue, ...(c.aliases || [])].filter((n) => n && n.length > 1);
          let mentions = 0, inSecs = 0, first = null;
          secs.forEach((s, i) => { let k = 0; for (const n of names) k += ((s.text || '').match(termRegex(n, true)) || []).length; if (k) { mentions += k; inSecs++; if (first === null) first = i + 1; } });
          return { c, mentions, inSecs, first };
        }).sort((a, b) => b.mentions - a.mentions);
        for (const r of rows) { const tr = h('tr', { style: { cursor: 'pointer' } }, h('td', h('b', r.c.name || r.c.cue)), h('td.n', String(r.mentions)), h('td.n', String(r.inSecs)), h('td.n', r.first ? String(r.first) : '–')); tr.addEventListener('click', () => app.open('characters', r.c.id)); tb.append(tr); }
        tbl.append(tb);
        wrap.append(h('div.section-title', 'Who’s on the page'), h('div.card-box', { style: { padding: '6px 10px' } }, tbl));
      }
    }

    /* ---------- insights ---------- */
    function drawInsights(wrap) {
      const lay = app.getLayout();
      const scenes = scenesOf(p).filter((s) => !s.opening);
      const pages = lay.pages.length;
      const lastFill = pages ? (lay.pages[pages - 1].lines.reduce((a, l) => Math.max(a, l.y), 0) + 1) / lay.lpp : 0;
      const runtime = Math.max(0, Math.round(pages - 1 + lastFill));
      let dWords = 0, aWords = 0, ints = 0, exts = 0, day = 0, night = 0;
      for (const x of p.script) {
        const w = wordCount(paraText(x));
        if (['dialogue', 'lyrics'].includes(x.t)) dWords += w; else if (['action', 'general', 'shot'].includes(x.t)) aWords += w;
        if (x.t === 'scene') { const hd = parseHeading(paraText(x)); if (/INT/.test(hd.ie)) ints++; if (/EXT/.test(hd.ie)) exts++; if (/NIGHT|EVENING|DUSK|MIDNIGHT/.test(hd.time)) night++; else if (/DAY|MORNING|AFTERNOON|DAWN|NOON|SUNRISE|SUNSET/.test(hd.time)) day++; }
      }
      const T = targetPages(p);
      wrap.append(h('div.stat-row', ...[
        [pages, `Pages${T ? ` of ${T}` : ''}`], [scenes.length, 'Scenes'], [`≈ ${runtime} min`, 'Screen time'],
        [`${Math.round(dWords / Math.max(1, dWords + aWords) * 100)}%`, 'Dialogue'], [cueIndex(p).size, 'Speaking parts'], [headingPlaces(p).size, 'Locations'],
      ].map(([v, l]) => h('div.stat', h('div.v', String(v)), h('div.l', l)))));
      if (!scenes.length) { wrap.append(h('p.muted', { style: { marginTop: '20px' } }, 'Insights fill in as the script grows: scene lengths, who speaks how much, where the story spends its time, and how dialogue and action are balanced page by page.')); return; }
      // progress towards target
      wrap.append(h('div.section-title', 'Length'), h('div.meter', { title: `${pages} of ${T} pages` }, h('i', { style: { width: `${clamp(pages / T * 100, 0, 100)}%` } })), h('div.small.muted', { style: { marginTop: '6px' } }, `${pages} of a ${T}-page target (${KINDS[p.kind] || 'story'}). Change the target on the Beat sheet.`));
      // scene lengths
      const maxE = Math.max(8, ...scenes.map((s) => lay.scenes.get(s.id)?.eighths || 0));
      const bars = h('div.bars');
      for (const s of scenes) {
        const st = lay.scenes.get(s.id);
        const card = p.cards.find((c) => c.pid === s.id);
        const b = h('i', { title: `${s.no}. ${s.heading} · ${st ? eighthsLabel(st.eighths) : 0} pg`, style: { height: `${Math.max(2, (st?.eighths || 0) / maxE * 100)}%`, cursor: 'pointer', ...(card && card.color ? { background: `var(--c-${card.color})` } : {}) } });
        b.addEventListener('click', () => app.reveal({ k: 'para', id: s.id }));
        bars.append(b);
      }
      const longest = [...scenes].sort((a, b) => (lay.scenes.get(b.id)?.eighths || 0) - (lay.scenes.get(a.id)?.eighths || 0))[0];
      wrap.append(h('div.section-title', 'Scene lengths'), h('div.card-box', bars, h('div.small.muted', `Average ${eighthsLabel(Math.round(scenes.reduce((a, s) => a + (lay.scenes.get(s.id)?.eighths || 0), 0) / scenes.length))} pages. Longest: scene ${longest.no} (${eighthsLabel(lay.scenes.get(longest.id)?.eighths || 0)} pg). Tap a bar to open the scene.`)));
      // dialogue density per page
      const dens = h('div.bars', { style: { height: '70px' } });
      const byPara = new Map(p.script.map((x) => [x.id, x.t]));
      for (const pg of lay.pages) {
        let d = 0, a = 0;
        for (const ln of pg.lines) { const t = byPara.get(ln.pid); if (['dialogue', 'paren', 'character', 'lyrics'].includes(t)) d++; else if (t) a++; }
        dens.append(h('i.d', { title: `Page ${pg.no}: ${Math.round(d / Math.max(1, d + a) * 100)}% dialogue`, style: { height: `${Math.max(2, d / Math.max(1, d + a) * 100)}%` } }));
      }
      wrap.append(h('div.section-title', 'Dialogue by page'), h('div.card-box', dens, h('div.small.muted', 'Share of each page given to dialogue. Long low stretches are visual or action passages; long high ones are talk.')));
      // characters
      const idx = cueIndex(p);
      const rows = [...idx.values()].map((s) => ({ s, c: characterForCue(p, s.base) })).sort((a, b) => b.s.words - a.s.words);
      const totalW = rows.reduce((a, r) => a + r.s.words, 0) || 1;
      const tbl = h('table.tbl', h('thead', h('tr', h('th', 'Character'), h('th.n', 'Speeches'), h('th.n', 'Words'), h('th.n', 'Scenes'), h('th.n.hide-phone', 'First'), h('th', { style: { width: '24%' } }, 'Share'))));
      const tb = h('tbody');
      for (const { s, c } of rows.slice(0, 40)) {
        const name = c ? (c.name || c.cue) : s.base;
        const tr = h('tr', { style: { cursor: 'pointer' } }, h('td', h('b', name), c ? null : h('span.small.faint', ' · no profile')), h('td.n', String(s.speeches)), h('td.n', String(s.words)), h('td.n', String(s.scenes.size)), h('td.n.hide-phone', 'p. ' + (pageOfPara(app, s.first) || '–')), h('td', h('div.meter', h('i', { style: { width: `${s.words / totalW * 100}%`, ...(c && c.color ? { background: `var(--c-${c.color})` } : {}) } }))));
        tr.addEventListener('click', () => c ? app.open('characters', c.id) : app.reveal({ k: 'para', id: s.first }));
        tb.append(tr);
      }
      tbl.append(tb);
      wrap.append(h('div.section-title', 'Who speaks'), h('div.card-box', { style: { padding: '6px 10px', overflowX: 'auto' } }, tbl));
      // locations
      const hp = [...headingPlaces(p).values()].sort((a, b) => b.count - a.count);
      const lt = h('table.tbl', h('thead', h('tr', h('th', 'Location'), h('th.n', 'Scenes'), h('th.n', 'Pages'), h('th.hide-phone', 'Times'))));
      const lb = h('tbody');
      for (const x of hp.slice(0, 40)) {
        const e = x.scenes.reduce((a, id) => a + (lay.scenes.get(id)?.eighths || 0), 0);
        const tr = h('tr', { style: { cursor: 'pointer' } }, h('td', h('span', { style: { fontFamily: 'var(--mono)', fontSize: '12.5px' } }, x.name), h('span.small.faint', ' ' + [...x.ie].join('/'))), h('td.n', String(x.count)), h('td.n', eighthsLabel(e)), h('td.small.muted.hide-phone', [...x.times].join(', ')));
        tr.addEventListener('click', () => app.reveal({ k: 'para', id: x.scenes[0] }));
        lb.append(tr);
      }
      lt.append(lb);
      wrap.append(h('div.section-title', 'Where the story spends its time'), h('div.small.muted', { style: { marginBottom: '8px' } }, `${ints} interior · ${exts} exterior · ${day} day · ${night} night`), h('div.card-box', { style: { padding: '6px 10px', overflowX: 'auto' } }, lt));
      // development
      const words = p.notes.reduce((a, n) => a + (n.words || 0), 0);
      wrap.append(h('div.section-title', 'Development'), h('div.stat-row', ...[
        [p.notes.length, 'Notes'], [words.toLocaleString(), 'Words in the notebook'], [p.clips.length, 'Passages filed'],
        [p.decisions.filter((d) => d.state === 'locked').length, 'Decisions locked'], [p.decisions.filter((d) => d.state === 'open').length, 'Still open'], [p.story.questions.filter((q) => !q.done).length, 'Open questions'],
      ].map(([v, l]) => h('div.stat', h('div.v', String(v)), h('div.l', l)))));
    }

    /* ---------- house rules ---------- */

    const offFlags = app.bus.on('flags', () => { if (mode === 'flags') draw(); });
    draw();
    return {
      update(r) { if (r.sub === 'rules') { houseRules(app); return; } if (r.sub && r.sub !== mode && ['flags', 'steps', 'insights', 'activity'].includes(r.sub)) { mode = r.sub; draw(); } },
      destroy() { offFlags(); },
    };
  },
};

/* ---------- house rules: your craft standards, as gentle suggestions ---------- */
export function houseRules(app, onChange) {
  const p = app.project;
  const wrap = h('div');
  const rules = p.settings.rules = { ...HOUSE_RULES_DEFAULT, ...(p.settings.rules || {}) };
  const apply = writeDebounce(() => { app.touch('settings'); app.runAnalysis(); onChange && onChange(); }, 300);
  wrap.append(h('p.muted', { style: { marginTop: 0 } }, 'House rules are your own standards for this story. They appear as suggestions, never errors, and you can ignore any single one.'));
  const box = h('div.card-box', { style: { padding: '4px 16px' } });
  for (const [k, type, label, hint, unit] of RULES) {
    let ctl;
    if (type === 'num') {
      ctl = h('input.input', { type: 'number', min: 0, max: 99, value: String(rules[k] ?? ''), style: { width: '72px' } });
      ctl.addEventListener('input', () => { rules[k] = ctl.value === '' ? 0 : clamp(+ctl.value, 0, 99); apply(); });
      ctl = h('div.row', ctl, h('span.small.muted', unit));
    } else {
      ctl = h('input.switch', { type: 'checkbox', checked: rules[k] ? true : null });
      ctl.addEventListener('change', () => { rules[k] = ctl.checked; apply(); });
    }
    box.append(h('label.check-row', h('div.grow', h('div', label), h('div.small.muted', hint)), ctl));
  }
  const infoT = h('input.switch', { type: 'checkbox', checked: app.settings.showInfoFlags ? true : null });
  infoT.addEventListener('change', () => { app.settings.showInfoFlags = infoT.checked; app.saveSettings(); app.bus.emit('flags', app.flags); });
  box.append(h('label.check-row', h('div.grow', h('div', 'Mark suggestions in the script margin'), h('div.small.muted', 'Conflicts and warnings are always marked. This adds a blue dot for suggestions too.')), infoT));
  wrap.append(box, h('p.small.faint', { style: { marginTop: '10px' } }, 'Set 0 to turn a number check off.'));
  modal({ title: 'House rules', sub: p.title, size: 'wide', body: wrap, foot: (api) => foot(h('button.btn.primary', { onclick: () => api.close() }, 'Done')) });
}
