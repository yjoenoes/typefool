// Story bible: logline to treatment, decisions (locked / open / on the horizon), motifs, questions.
import { h, esc, uid, fmtDate, wordCount, debounce, isTouch, plain } from '../core/util.js';
import { DECISION_STATES, entities as projectEntities, paraText } from '../core/model.js';
import { termRegex, stripTags } from '../core/text.js';
import { icon } from '../ui/icons.js';
import { richText } from '../ui/richtext.js';
import { modal, foot, menu, confirm, toast, emptyState, autoGrow } from '../ui/ui.js';
import { clipsPanel, STORY_FIELDS } from './filing.js';
import { questionsButton, autoAsk } from './partner.js';

const SECTIONS = [
  { id: 'logline', label: 'Logline', icon: 'target', hint: 'One sentence: who, what they want, what stands in the way, and what’s at stake. Keep it under 35 words.', plain: true },
  { id: 'premise', label: 'Premise', icon: 'lightbulb', hint: 'The dramatic question and the situation that makes this story inevitable.' },
  { id: 'theme', label: 'Theme', icon: 'feather', hint: 'What the story is about underneath. Write it as a question or a tension, not a lesson.' },
  { id: 'synopsis', label: 'Synopsis', icon: 'align-center', hint: 'One paragraph, beginning to end, including the ending.' },
  { id: 'onePage', label: 'One-page synopsis', icon: 'file-text', hint: 'The whole story on a page: acts, turns and the ending.' },
  { id: 'treatment', label: 'Treatment', icon: 'scroll-text', hint: 'The story in prose, scene by scene or sequence by sequence, present tense.' },
  { id: 'world', label: 'World & research', icon: 'map', hint: 'Places, culture, rules of the world, folklore, facts to verify, sources.' },
  { id: 'tone', label: 'Tone & references', icon: 'film', hint: 'Films, books, music and images that set the tone, and what exactly you’re taking from each.' },
];

export default {
  mount(app, host, route) {
    const p = app.project;
    const view = h('div.view');
    host.append(view);
    const listPane = h('div.pane-list');
    const main = h('div.pane-main');
    view.append(listPane, main);
    let sec = route.sub || 'logline';
    let editor = null;
    const qBtn = questionsButton(app, 'story', { compact: true, onDone: () => { drawList(); drawMain(); } });

    function drawList() {
      listPane.innerHTML = '';
      const list = h('div.list');
      const item = (id, label, ic, meta) => {
        const li = h(`div.li${sec === id ? '.on' : ''}`, { tabindex: 0 }, h('span', { html: icon(ic), style: { color: 'var(--ink-3)', paddingTop: '1px' } }), h('div.grow', h('div.t', label), meta ? h('div.m', meta) : null));
        li.addEventListener('click', () => { sec = id; history.replaceState(null, '', `#/p/${p.id}/story/${id}`); view.classList.add('detail'); drawList(); drawMain(); });
        return li;
      };
      for (const s of SECTIONS) {
        const v = p.story[s.id] || '';
        const words = wordCount(s.plain ? v : stripTags(v));
        list.append(item(s.id, s.label, s.icon, words ? `${words} words` : 'Empty'));
      }
      list.append(h('div.group-label', 'Development'));
      const open = p.decisions.filter((d) => d.state === 'open').length;
      list.append(item('decisions', 'Decisions', 'lock', `${p.decisions.filter((d) => d.state === 'locked').length} locked · ${open} open`));
      list.append(item('motifs', 'Motifs', 'feather', `${p.motifs.length} tracked`));
      list.append(item('questions', 'Open questions', 'circle-help', `${p.story.questions.filter((q) => !q.done).length} open`));
      listPane.append(h('div.pane-head', h('h2', 'Story'), h('span.grow'), qBtn), h('div.pane-body', list));
      qBtn.refresh();
    }

    function drawMain() {
      if (editor) { editor.destroy(); editor = null; }
      main.innerHTML = '';
      if (sec === 'decisions') return drawDecisions();
      if (sec === 'motifs') return drawMotifs();
      if (sec === 'questions') return drawQuestions();
      const s = SECTIONS.find((x) => x.id === sec) || SECTIONS[0];
      app.setTopbar({ crumb: s.label });
      const doc = h('div.doc');
      doc.append(h('h1.doc-title', { style: { marginBottom: '4px' } }, s.label), h('p.muted', { style: { margin: '0 0 18px', fontSize: '14px' } }, s.hint));
      const wc = h('span.small.muted');
      if (s.plain) {
        const ta = h('textarea.textarea.auto-grow', { rows: 3, style: { font: '20px/1.6 var(--serif)', padding: '14px 16px' }, placeholder: 'When a … must … before …, or else …' });
        ta.value = p.story[s.id] || '';
        const upd = () => { p.story[s.id] = ta.value; const n = wordCount(ta.value); wc.textContent = `${n} words${n > 35 ? ' · long for a logline' : ''}`; app.touch('story', { silent: true }); drawListSoon(); };
        ta.addEventListener('input', upd);
        autoGrow(ta);
        doc.append(ta, h('div.row', { style: { marginTop: '8px' } }, wc));
        const n = wordCount(ta.value); wc.textContent = `${n} words`;
      } else {
        editor = richText({
          html: p.story[s.id] || '', toolbar: true, placeholder: `Write the ${s.label.toLowerCase()}…`, entities: () => projectEntities(p),
          onChange(html, text) { p.story[s.id] = html; wc.textContent = `${wordCount(text)} words`; app.touch('story', { silent: true }); drawListSoon(); },
          onMention: (ref) => app.reveal({ k: ref.kind === 'scene' ? 'para' : ref.kind, id: ref.id }),
          onLookup: (w) => app.lookup(w),
        });
        wc.textContent = `${wordCount(plain(p.story[s.id] || ''))} words`;
        main.append(editor.toolbar);
        doc.append(editor.editor, h('div.row', { style: { marginTop: '6px' } }, wc));
      }
      doc.append(clipsPanel(app, (to) => to.kind === 'story' && to.field === s.id, { onChange: drawMain }));
      main.append(h('div.pane-body', doc));
    }
    const drawListSoon = debounce(drawList, 500);

    /* ---------- decisions ---------- */
    function drawDecisions() {
      app.setTopbar({ crumb: 'Decisions' });
      const add = h('button.btn.primary.sm', { html: icon('plus') + 'New decision' });
      add.addEventListener('click', () => editDecision(null));
      const head = h('div.pane-head', h('h2', 'Decisions'), h('span.small.muted.hide-phone', 'Keep what’s settled, what’s open with a default, and what’s on the horizon.'), add);
      const board = h('div.dec-board');
      for (const st of DECISION_STATES.filter((x) => x.id !== 'dropped')) {
        const col = h('div.dec-col', h('h4', h('span.state-dot.' + st.id), st.label, h('span.muted', String(p.decisions.filter((d) => d.state === st.id).length))));
        const items = p.decisions.filter((d) => d.state === st.id).sort((a, b) => (b.updated || 0) - (a.updated || 0));
        if (!items.length) col.append(h('p.small.muted', st.hint));
        for (const d of items) col.append(decisionCard(d));
        board.append(col);
      }
      const dropped = p.decisions.filter((d) => d.state === 'dropped');
      const body = h('div.pane-body', board);
      if (dropped.length) {
        const dz = h('div', { style: { padding: '0 20px 40px' } }, h('div.section-title', `Dropped (${dropped.length})`), h('div.cards-grid', ...dropped.map(decisionCard)));
        body.append(dz);
      }
      main.append(head, body);
    }
    function decisionCard(d) {
      const rules = p.rules.filter((r) => r.decision === d.id);
      const c = h('div.dec', h('div.t', d.state === 'locked' ? h('span', { html: icon('lock', 'sm'), style: { color: 'var(--ink-3)', marginRight: '4px' } }) : null, d.title || 'Untitled decision'),
        d.body ? h('div.b', stripTags(d.body)) : null,
        d.options && d.options.length ? h('div.opts', ...d.options.map((o) => h(`div.opt${o.isDefault ? '.def' : ''}`, h('span', { html: icon(o.isDefault ? 'circle-check' : 'circle') }), h('span', o.text)))) : null,
        rules.length ? h('div.small.muted', { style: { marginTop: '8px' }, html: icon('shield-check', 'sm') + ` Watching ${rules.length} rule${rules.length > 1 ? 's' : ''}` }) : null);
      c.addEventListener('click', () => editDecision(d));
      return c;
    }
    function editDecision(d) {
      const isNew = !d;
      d = d ? d : { id: uid('d'), title: '', state: 'open', body: '', options: [], created: Date.now(), updated: Date.now() };
      const draft = JSON.parse(JSON.stringify(d));
      const rules = p.rules.filter((r) => r.decision === d.id).map((r) => ({ ...r }));
      const title = h('input.input', { value: draft.title, placeholder: 'What is being decided? e.g. “What she calls her father”', autofocus: true });
      title.addEventListener('input', () => { draft.title = title.value; });
      const state = h('div.seg', { style: { flexWrap: 'wrap' } });
      for (const st of DECISION_STATES) { const b = h(`button${draft.state === st.id ? '.on' : ''}`, { html: `<span class="state-dot ${st.id}"></span>${st.label}` }); b.addEventListener('click', () => { draft.state = st.id; state.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); drawOpts(); }); state.append(b); }
      const body = richText({ html: draft.body, placeholder: 'Details, reasoning, what it affects…', onChange(html) { draft.body = html; } });
      body.editor.classList.add('prose-sm');
      body.editor.style.minHeight = '90px';
      body.editor.style.border = '1px solid var(--line-2)'; body.editor.style.borderRadius = '10px'; body.editor.style.padding = '10px 12px';
      const optsBox = h('div.col', { style: { gap: '6px' } });
      const drawOpts = () => {
        optsBox.innerHTML = '';
        if (draft.state !== 'open' && !draft.options.length) return;
        optsBox.append(h('label.lbl', 'Options (the default is what you’ll go with unless you decide otherwise)'));
        draft.options.forEach((o, i) => {
          const radio = h('input', { type: 'radio', name: 'def', checked: o.isDefault || null });
          radio.addEventListener('change', () => { draft.options.forEach((x) => { x.isDefault = x === o; }); });
          const inp = h('input.input', { value: o.text, placeholder: `Option ${i + 1}` });
          inp.addEventListener('input', () => { o.text = inp.value; });
          optsBox.append(h('div.row', radio, inp, h('button.btn.ghost.icon.sm', { 'aria-label': 'Remove option', html: icon('x'), onclick: () => { draft.options.splice(i, 1); if (o.isDefault && draft.options[0]) draft.options[0].isDefault = true; drawOpts(); } })));
        });
        optsBox.append(h('button.btn.sm', { style: { alignSelf: 'flex-start' }, html: icon('plus') + 'Add option', onclick: () => { draft.options.push({ id: uid('o'), text: '', isDefault: !draft.options.length }); drawOpts(); setTimeout(() => optsBox.querySelectorAll('input.input')[draft.options.length - 1]?.focus(), 10); } }));
      };
      drawOpts();
      // rules
      const rulesBox = h('div.col', { style: { gap: '8px' } });
      const drawRules = () => {
        rulesBox.innerHTML = '';
        rulesBox.append(h('label.lbl', 'Watch the script and notes for…'), h('div.hint', 'Type Fool flags anything that contradicts this decision, wherever you write it.'));
        rules.forEach((r, i) => {
          const kind = h('select.select', { style: { width: 'auto' } }, ...[['forbid', 'Words that must not appear'], ['speaker', 'Words a character never says'], ['count', 'Words that appear a set number of times']].map(([v, l]) => h('option', { value: v, selected: r.kind === v || null }, l)));
          kind.addEventListener('change', () => { r.kind = kind.value; drawRules(); });
          const terms = h('input.input', { value: (r.terms || []).join(', '), placeholder: 'e.g. Robert, Robert’s' });
          terms.addEventListener('input', () => { r.terms = terms.value.split(',').map((x) => x.trim()).filter(Boolean); });
          const row = h('div.card-box', { style: { padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '8px' } }, h('div.row', kind, h('span.grow'), h('button.btn.ghost.icon.sm', { 'aria-label': 'Remove rule', html: icon('trash-2'), onclick: () => { rules.splice(i, 1); drawRules(); } })), terms);
          if (r.kind === 'speaker') {
            const who = h('select.select', h('option', { value: '' }, 'Choose character'), ...p.characters.map((c) => h('option', { value: c.id, selected: r.who === c.id || null }, c.name || c.cue)));
            who.addEventListener('change', () => { r.who = who.value; });
            row.append(who);
          }
          if (r.kind === 'count') {
            const min = h('input.input', { type: 'number', min: 0, value: r.min ?? '', placeholder: 'At least' });
            const max = h('input.input', { type: 'number', min: 0, value: r.max ?? '', placeholder: 'At most' });
            min.addEventListener('input', () => { r.min = min.value === '' ? '' : +min.value; });
            max.addEventListener('input', () => { r.max = max.value === '' ? '' : +max.value; });
            row.append(h('div.row', min, max));
          }
          if (r.kind !== 'speaker') {
            const scope = h('select.select', ...[['all', 'Everywhere'], ['script', 'Script only'], ['notes', 'Notes and story only']].map(([v, l]) => h('option', { value: v, selected: (r.scope || 'all') === v || null }, l)));
            scope.addEventListener('change', () => { r.scope = scope.value; });
            row.append(scope);
          }
          rulesBox.append(row);
        });
        rulesBox.append(h('button.btn.sm', { style: { alignSelf: 'flex-start' }, html: icon('plus') + 'Add a rule', onclick: () => { rules.push({ id: uid('r'), kind: 'forbid', terms: [], scope: 'all', decision: d.id, note: '' }); drawRules(); } }));
      };
      drawRules();
      const m = modal({
        title: isNew ? 'New decision' : 'Decision', size: 'wide',
        body: h('div.col', { style: { gap: '14px' } }, h('div.field', h('label', 'Decision'), title), h('div.field', h('label', 'Status'), state), h('div.field', h('label', 'Details'), body.editor), optsBox, h('div.divider'), rulesBox, !isNew ? h('div.small.faint', `Created ${fmtDate(d.created, true)} · updated ${fmtDate(d.updated, true)}`) : null),
        foot: (api) => foot(
          !isNew ? h('div.left', h('button.btn.danger', { onclick: async () => { if (await confirm({ title: 'Delete this decision?', text: 'Its watch rules are removed too.', ok: 'Delete', danger: true })) { p.decisions = p.decisions.filter((x) => x.id !== d.id); p.rules = p.rules.filter((r) => r.decision !== d.id); app.touch('story'); api.close(); drawMain(); drawList(); } } }, 'Delete')) : null,
          h('button.btn', { onclick: () => api.close() }, 'Cancel'),
          h('button.btn.primary', { onclick: () => {
            if (!draft.title.trim()) { title.focus(); return; }
            if (d.state === 'locked' && draft.state !== 'locked' && !isNew) toast('Unlocked. Remember to tell any collaborators.');
            draft.updated = Date.now();
            draft.options = draft.options.filter((o) => o.text.trim());
            Object.assign(d, draft);
            if (isNew) p.decisions.push(d);
            p.rules = [...p.rules.filter((r) => r.decision !== d.id), ...rules.filter((r) => (r.terms || []).length).map((r) => ({ ...r, decision: d.id, note: r.note || `Decision: ${d.title}` }))];
            app.touch('story'); app.runAnalysis();
            api.close(); drawMain(); drawList();
          } }, 'Save')),
        onClose: () => body.destroy(),
      });
      return m;
    }

    /* ---------- motifs ---------- */
    function drawMotifs() {
      app.setTopbar({ crumb: 'Motifs' });
      const add = h('button.btn.primary.sm', { html: icon('plus') + 'New motif' });
      add.addEventListener('click', () => { const m = { id: uid('m'), name: '', desc: '', terms: [], target: '', color: 'purple' }; p.motifs.push(m); app.touch('story'); drawMain(); setTimeout(() => main.querySelector(`[data-m="${m.id}"] input`)?.focus(), 30); });
      const body = h('div.form');
      if (!p.motifs.length) body.append(emptyState({ icon: 'feather', title: 'Track your motifs', text: 'Name an image, phrase or object that recurs. Type Fool counts every appearance in the script and notebook, and flags when a motif is used more or less often than you planned.', actions: [add.cloneNode(true)] }));
      body.querySelector('.empty .btn')?.addEventListener('click', () => add.click());
      for (const m of p.motifs) {
        const occ = occurrences(m);
        const name = h('input.input', { value: m.name, placeholder: 'Motif, e.g. feathers, a song, the hum' });
        name.addEventListener('input', () => { m.name = name.value; app.touch('story', { silent: true }); });
        const terms = h('input.input', { value: (m.terms || []).join(', '), placeholder: 'Other forms to count, comma separated' });
        terms.addEventListener('input', () => { m.terms = terms.value.split(',').map((x) => x.trim()).filter(Boolean); app.touch('story', { silent: true }); });
        const target = h('input.input', { type: 'number', min: 0, value: m.target ?? '', placeholder: 'e.g. 3', style: { width: '110px' } });
        target.addEventListener('input', () => { m.target = target.value === '' ? '' : +target.value; app.touch('story', { silent: true }); });
        const desc = h('textarea.textarea.auto-grow', { rows: 2, placeholder: 'What it means, where it should land, how it changes.' });
        desc.value = m.desc || '';
        desc.addEventListener('input', () => { m.desc = desc.value; app.touch('story', { silent: true }); });
        autoGrow(desc);
        const occList = h('div.col', { style: { gap: '4px' } });
        for (const o of occ.slice(0, 30)) occList.append(h('button.chip', { style: { justifyContent: 'flex-start' }, onclick: () => app.reveal(o.ref) }, o.label));
        body.append(h('div.card-box', { style: { marginBottom: '14px' }, dataset: { m: m.id } },
          h('div.grid2', h('div.field', h('label', 'Motif'), name), h('div.field', h('label', 'Planned uses in the script'), h('div.row', target, h('span.small.muted', occ.filter((o) => o.ref.k === 'para').length + ' in the script now')))),
          h('div.field', { style: { marginTop: '12px' } }, h('label', 'Also count'), terms), h('div.field', { style: { marginTop: '12px' } }, h('label', 'Notes'), desc),
          h('div.section-title', `Appearances (${occ.length})`), occ.length ? occList : h('p.small.muted', 'Not found yet.'),
          h('div.row', { style: { marginTop: '10px' } }, h('span.grow'), h('button.btn.ghost.sm.danger', { onclick: () => { p.motifs = p.motifs.filter((x) => x !== m); app.touch('story'); drawMain(); } }, 'Remove motif'))));
      }
      main.append(h('div.pane-head', h('h2', 'Motifs'), add), h('div.pane-body', body));
    }
    function occurrences(m) {
      const terms = [m.name, ...(m.terms || [])].filter((x) => x && x.trim());
      if (!terms.length) return [];
      const res = [];
      let sceneNo = 0;
      for (const para of p.script) {
        if (para.t === 'scene') sceneNo++;
        const t = paraText(para);
        const term = [...terms].sort((a, b) => b.length - a.length).find((x) => termRegex(x, true).test(t));
        if (term) res.push({ ref: { k: 'para', id: para.id, term }, label: `Script · scene ${sceneNo || '–'} · ${t.slice(0, 50)}` });
      }
      for (const n of p.notes) for (const term of terms) if (termRegex(term, true).test(n.text || '')) { res.push({ ref: { k: 'note', id: n.id, term }, label: `Note · ${n.title || (n.text || '').slice(0, 40)}` }); break; }
      return res;
    }

    /* ---------- questions ---------- */
    function drawQuestions() {
      app.setTopbar({ crumb: 'Open questions' });
      const body = h('div.form');
      const input = h('input.input', { placeholder: 'What don’t you know yet? Press Enter to add.' });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && input.value.trim()) { p.story.questions.unshift({ id: uid('q'), text: input.value.trim(), done: false, at: Date.now() }); input.value = ''; app.touch('story'); drawMain(); drawList(); setTimeout(() => main.querySelector('input.input')?.focus(), 20); } });
      body.append(input);
      const open = p.story.questions.filter((q) => !q.done), done = p.story.questions.filter((q) => q.done);
      for (const [list, label] of [[open, 'Open'], [done, 'Answered']]) {
        if (!list.length) continue;
        body.append(h('div.section-title', `${label} (${list.length})`));
        for (const q of list) {
          const cb = h('input', { type: 'checkbox', checked: q.done || null, style: { width: '20px', height: '20px', accentColor: 'var(--accent)' } });
          cb.addEventListener('change', () => { q.done = cb.checked; app.touch('story'); drawMain(); drawList(); });
          const t = h('input.input', { value: q.text, style: { border: 0, background: 'none', padding: '0 4px', fontSize: '15px', textDecoration: q.done ? 'line-through' : '' } });
          t.addEventListener('input', () => { q.text = t.value; app.touch('story', { silent: true }); });
          body.append(h('div.row', { style: { padding: '6px 0', borderBottom: '1px solid var(--line)' } }, cb, t, h('button.btn.ghost.icon.sm', { 'aria-label': 'Delete question', html: icon('x'), onclick: () => { p.story.questions = p.story.questions.filter((x) => x !== q); app.touch('story'); drawMain(); drawList(); } })));
        }
      }
      if (!p.story.questions.length) body.append(h('p.muted', { style: { marginTop: '16px' } }, 'Unanswered questions are part of the work. Keep them here so they don’t get lost in your notes. You can also file a passage from the notebook straight into this list.'));
      main.append(h('div.pane-head', h('h2', 'Open questions')), h('div.pane-body', body));
    }

    const offBack = app.bus.on('back', () => { view.classList.remove('detail'); });
    drawList();
    drawMain();
    if (route.sub) view.classList.add('detail');
    if (app.pendingFocus && app.pendingFocus.k === 'decision') { const d = p.decisions.find((x) => x.id === app.pendingFocus.id); app.pendingFocus = null; if (d) setTimeout(() => editDecision(d), 50); }
    else autoAsk(app, 'story', { onDone: () => { drawList(); drawMain(); } });
    return {
      update(r) { if (r.sub && r.sub !== sec) { sec = r.sub; drawList(); drawMain(); view.classList.add('detail'); } if (app.pendingFocus && app.pendingFocus.k === 'decision') { const d = p.decisions.find((x) => x.id === app.pendingFocus.id); app.pendingFocus = null; if (d) editDecision(d); } },
      destroy() { offBack(); if (editor) editor.destroy(); },
    };
  },
};
