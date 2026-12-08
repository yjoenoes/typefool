// Library: all stories, the Ideas inbox and quick capture.
import { h, esc, fmtDate, relTime, uid, isIOS, isStandalone, plain, excerpt, wordCount } from '../core/util.js';
import { greeting } from '../core/greetings.js';
import { KINDS, INBOX_ID, newProject } from '../core/model.js';
import { icon } from '../ui/icons.js';
import { menu, prompt, confirm, toast, modal, foot } from '../ui/ui.js';
import * as db from '../core/db.js';
import { deviceName } from '../transfer.js';
import { writingCard } from './session.js';
import { addWords, addFlow } from '../core/writinglog.js';

export default {
  mount(app, host) {
    const root = h('div.library');
    host.append(root);
    let inbox = null;
    let showDeleted = false;

    async function load() {
      const { loadInbox } = await import('../main.js');
      inbox = await loadInbox();
      render();
    }

    function render() {
      root.innerHTML = '';
      const wrap = h('div.lib-wrap');
      root.append(wrap);
      // install / backup banners
      if (isIOS && !isStandalone()) {
        wrap.append(h('div.banner', { style: { borderRadius: '12px', marginBottom: '18px', border: '1px solid var(--line)' } },
          h('span', { html: icon('smartphone') }),
          h('div.grow', h('b', 'Install Type Fool for offline writing. '), 'In Safari, tap Share ', h('span', { html: icon('share', 'sm') }), ' then “Add to Home Screen”, and always open it from that icon. Your work stays on this device.'),
          h('button.btn.sm', { onclick: () => app.dialogs.installHelp() }, 'How')));
      }
      const live = app.projects.filter((p) => !p.deleted);
      // a quiet line about where the work is, and a gentle nudge when changes aren't in a backup yet
      const lastAny = Math.max(app.settings.lastFullBackup || 0, ...live.map((p) => p.lastBackup || 0));
      const unsaved = live.filter((p) => (p.updated || 0) > Math.max(p.lastBackup || 0, app.settings.lastFullBackup || 0) + 60000);
      const days = app.settings.backupDays || 0;
      const due = days && unsaved.length && Date.now() - Math.max(lastAny, Math.min(...unsaved.map((p) => p.updated || Date.now()))) > days * 864e5;
      const dev = deviceName(app);
      if (live.length) wrap.append(h(`div.save-strip${due ? '.due' : ''}`, h('span', { html: icon(due ? 'archive' : 'hard-drive') }),
        h('div.grow', due ? h('span', h('b', `${unsaved.length === 1 ? '“' + unsaved[0].title + '” has' : unsaved.length + ' stories have'} changes that aren’t in a backup yet. `), `Type Fool only saves on this ${dev}. `)
          : h('span', `Saved on this ${dev} only. `, lastAny ? `Last backup ${relTime(lastAny)}.` : 'No backup yet.', ' '),
          h('button.linkish', { onclick: () => app.dialogs.savingGuide() }, 'How saving and moving works')),
        h(`button.btn.sm${due ? '.primary' : ''}`, { onclick: () => app.dialogs.backupAll(), html: icon('archive') + 'Back up' })));

      // hero: greeting + capture
      const ideas = (inbox?.notes || []).filter((n) => !n.deleted).sort((a, b) => b.updated - a.updated);
      const ta = h('textarea', { placeholder: 'Catch an idea before it goes… a line, an image, a “what if”.', rows: 3 });
      const save = async () => {
        const text = ta.value.trim();
        if (!text) return;
        const n = { id: uid('n'), title: '', html: text.split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join(''), text, words: wordCount(text), created: Date.now(), updated: Date.now(), tags: [], folder: '', pinned: false };
        inbox.notes.unshift(n);
        inbox.updated = Date.now();
        await db.saveProject(inbox);
        addWords(n.words); addFlow(n.words, 0);
        ta.value = '';
        toast('Idea saved to Ideas');
        render();
      };
      ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
      const greet = greeting(app.settings);
      const end = /[.?!]$/.test(greet) ? 1 : 0;
      wrap.append(h('div.lib-hero',
        h('div.hello',
          h('h1', greet.slice(0, greet.length - end), end ? h('span', { style: { color: 'var(--spark)' } }, greet.slice(-1)) : null),
          h('p', live.length ? 'Pick up where you left off, or catch a new idea.' : 'Start a story, bring in a Final Draft script, or just write down the idea that won’t leave you alone.'),
          h('div.row', { style: { flexWrap: 'wrap' } },
            h('button.btn.primary.lg', { onclick: () => newStory(), html: icon('plus') + 'New story' }),
            h('button.btn.lg', { onclick: () => app.importFlow(), html: icon('upload') + 'Import' }),
            h('button.btn.ghost.lg', { onclick: () => app.go('#/ideas'), html: icon('lightbulb') + `Ideas <span class="muted">${ideas.length || ''}</span>` }))),
        h('div.capture', ta, h('div.row', h('span.small.muted', `Saved to Ideas, on this ${dev}`), h('button.btn.sm.primary', { onclick: save }, 'Save idea')))),
        writingCard());

      if (ideas.length) {
        const strip = h('div.ideas-strip');
        for (const n of ideas.slice(0, 12)) strip.append(h('div.idea', { onclick: () => app.go(`#/ideas/${n.id}`) }, h('div.d', fmtDate(n.updated)), excerpt(n.text || plain(n.html), 200)));
        wrap.append(h('div.section-title', 'Recent ideas'), strip);
      }

      // projects
      const ls = app.settings.librarySort;
      const sorted = [...live].sort((a, b) => ls === 'title' ? (a.title || '').localeCompare(b.title || '') : ls === 'opened' ? (b.opened || b.updated || 0) - (a.opened || a.updated || 0) : (b.updated || 0) - (a.updated || 0));
      const sortBtn = h('button.btn.ghost.sm', { html: icon('arrow-up-down', 'sm') + ({ title: 'Title', opened: 'Opened' }[ls] || 'Edited') });
      sortBtn.addEventListener('click', () => menu(sortBtn, [
        { heading: 'Sort by' },
        { label: 'Last edited', on: !['title', 'opened'].includes(ls), onClick: () => { app.settings.librarySort = 'updated'; app.saveSettings(); render(); } },
        { label: 'Last opened', on: ls === 'opened', onClick: () => { app.settings.librarySort = 'opened'; app.saveSettings(); render(); } },
        { label: 'Title', on: ls === 'title', onClick: () => { app.settings.librarySort = 'title'; app.saveSettings(); render(); } },
      ]));
      wrap.append(h('div.lib-bar', h('h2', 'Stories'), sortBtn));
      const grid = h('div.projects');
      grid.append(h('div.pcard.new', { onclick: () => newStory(), html: icon('plus', 'lg') + '<span>New story</span>' }));
      for (const p of sorted) grid.append(card(p));
      wrap.append(grid);
      const deleted = app.projects.filter((p) => p.deleted);
      if (deleted.length) {
        const tg = h('button.btn.ghost.sm', { style: { marginTop: '20px' }, html: icon('trash-2', 'sm') + `Recently deleted (${deleted.length})` });
        tg.addEventListener('click', () => { showDeleted = !showDeleted; render(); });
        wrap.append(tg);
        if (showDeleted) {
          const dg = h('div.projects', { style: { marginTop: '12px' } });
          for (const p of deleted) dg.append(h('div.pcard', { style: { minHeight: '120px', opacity: '.8' } },
            h('div.body', h('h3', p.title), h('div.meta', `Deleted ${relTime(p.deleted)}`),
              h('div.row', h('button.btn.sm', { onclick: async (e) => { e.stopPropagation(); const full = await db.loadProject(p.id); delete full.deleted; await db.saveProject(full); app.projects = (await db.listProjects()).filter((x) => x.id !== INBOX_ID); render(); } }, 'Restore'),
                h('button.btn.sm.danger', { onclick: async (e) => { e.stopPropagation(); if (await confirm({ title: `Delete “${p.title}” forever?`, text: 'This removes the story and its snapshots from this device. It cannot be undone.', ok: 'Delete forever', danger: true })) { await db.purgeProject(p.id); app.projects = app.projects.filter((x) => x.id !== p.id); render(); } } }, 'Delete forever')))));
          wrap.append(dg);
        }
      }
      if (!live.length) wrap.append(h('p.small.faint', { style: { marginTop: '34px', textAlign: 'center' } }, `Everything is stored on this ${dev} only. Use Back up to keep a copy in Files or to move work between devices.`));
    }

    function card(p) {
      const c = h('div.pcard', { style: { '--pc': `var(--c-${p.color || 'blue'})` } });
      const s = p.stats || {};
      const more = h('button.more', { 'aria-label': `More for ${p.title || 'this story'}`, html: icon('ellipsis') });
      const cardMenu = (at) => {
        menu(at, [
          { label: 'Open', icon: 'arrow-right', onClick: () => open(p) },
          { label: 'Rename…', icon: 'pencil', onClick: async () => { const t = await prompt({ title: 'Rename story', value: p.title }); if (t && t.trim()) { const full = await db.loadProject(p.id); full.title = t.trim(); await db.saveProject(full); Object.assign(p, db.metaOf(full)); render(); } } },
          { label: 'Duplicate', icon: 'copy', onClick: async () => { const full = await db.loadProject(p.id); const copy = JSON.parse(JSON.stringify(full)); copy.id = uid('pr'); copy.title = full.title + ' (copy)'; copy.created = copy.updated = Date.now(); await app.addProject(copy); render(); } },
          { label: 'Back up this story…', icon: 'archive', onClick: async () => { const full = await db.loadProject(p.id); app.dialogs.backupProject(full); } },
          { sep: true },
          { label: 'Delete', icon: 'trash-2', danger: true, onClick: () => app.deleteProject(p.id).then(render) },
        ], { align: 'end' });
      };
      more.addEventListener('click', (e) => { e.stopPropagation(); cardMenu(more); });
      // a secondary click (two fingers on the trackpad, right-click on a Mac) opens the same menu
      c.addEventListener('contextmenu', (e) => { e.preventDefault(); cardMenu({ x: e.clientX, y: e.clientY }); });
      c.append(more,
        h('div.cover', h('span.kind', KINDS[p.kind] || 'Story'), h('span.mono', (p.title || '?')[0].toUpperCase())),
        h('div.body', h('h3', p.title || 'Untitled'), h('div.log', p.logline || 'No logline yet.'),
          h('div.meta', h('span', s.words ? `${s.words.toLocaleString('en-GB')} words` : s.pages ? `${s.pages} pp` : 'Not started'), s.scenes ? h('span', `${s.scenes} scenes`) : s.sections > 1 ? h('span', `${s.sections} parts`) : null, h('span', { style: { marginLeft: 'auto' }, title: `Edited ${fmtDate(p.updated, true)}${p.opened ? ` · opened ${fmtDate(p.opened, true)}` : ''}` }, relTime(p.updated)))));
      c.addEventListener('click', () => open(p));
      c.tabIndex = 0; c.setAttribute('role', 'link'); c.setAttribute('aria-label', `Open ${p.title || 'Untitled'}`);
      c.addEventListener('keydown', (e) => { if (e.target === c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(p); } });
      return c;
    }
    const open = (p) => app.go(`#/p/${p.id}/${(p.stats && (p.stats.pages > 1 || p.stats.words > 150)) ? 'script' : 'notebook'}`);

    async function newStory() {
      let title, kind = 'feature', tpl = 'stc';
      const { BEAT_TEMPLATES, KIND_GROUPS } = await import('../core/model.js');
      const DEFAULT_TPL = { feature: 'stc', short: 'short', pilot: 'three', episode: 'three', other: 'three', story: 'short', novel: 'three', poetry: 'blank', prose: 'blank' };
      const kinds = h('div.col', { style: { gap: '8px' } });
      for (const [label, ks] of KIND_GROUPS) {
        const seg = h('div.seg', { style: { flexWrap: 'wrap' } });
        for (const k of ks) {
          const b = h(`button${k === kind ? '.on' : ''}`, KINDS[k]);
          b.addEventListener('click', () => { kind = k; kinds.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); tpl = DEFAULT_TPL[k] || 'blank'; tplSel.value = tpl; });
          seg.append(b);
        }
        kinds.append(h('div.small.muted', label), seg);
      }
      const tplSel = h('select.select', ...Object.entries(BEAT_TEMPLATES).map(([k, v]) => h('option', { value: k, selected: k === tpl || null }, v.name)));
      tplSel.addEventListener('change', () => { tpl = tplSel.value; });
      title = h('input.input', { placeholder: 'Working title', autofocus: true });
      const author = h('input.input', { placeholder: 'Your name', value: app.settings.author || '' });
      modal({
        title: 'New story', body: h('div.col', { style: { gap: '14px' } },
          h('div.field', h('label', 'Title'), title),
          h('div.field', h('label', 'Format'), kinds),
          h('div.field', h('label', 'Structure template'), tplSel, h('div.hint', 'You can switch or edit beats any time.')),
          h('div.field', h('label', 'Written by'), author)),
        foot: (api) => {
          const create = async () => {
            if (author.value.trim() !== (app.settings.author || '')) { app.settings.author = author.value.trim(); app.saveSettings(); }
            const p = await app.createProject({ title: title.value.trim() || 'Untitled story', kind, template: tpl, author: author.value.trim() });
            api.close();
            app.go(`#/p/${p.id}/notebook`);
          };
          title.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
          return foot(h('button.btn', { onclick: () => api.close() }, 'Cancel'), h('button.btn.primary', { onclick: create }, 'Create story'));
        },
      });
    }

    const off = app.bus.on('library', () => render());
    load();
    app.setTopbar({});
    return { destroy() { off(); } };
  },
};
