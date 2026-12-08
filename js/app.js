// Type Fool entry point: registers the views, dialogs, palette and app-wide helpers, then starts.
import { installTips } from './ui/tips.js';
import { installFrame } from './ui/frame.js';
import { boot, registerView, saveSettings, setPalette } from './main.js';
import { h } from './core/util.js';
import { modal, toast } from './ui/ui.js';
import library from './views/library.js';
import notebook from './views/notebook.js';
import story from './views/story.js';
import { characters, places, newCharacter, newPlace } from './views/people.js';
import structure from './views/structure.js';
import script from './views/script.js';
import manuscript from './views/manuscript.js';
import { formatOf } from './core/model.js';
import review from './views/review.js';
import writing from './views/writing.js';
import { thesaurusPanel } from './views/inspector.js';
import { installDialogs } from './dialogs.js';
import { openPaletteUI } from './palette.js';
import { installSessions, sessionSheet } from './views/session.js';

/** Thesaurus anywhere: replaces the selected word when you pick a synonym, or copies it. */
function lookup(app, word) {
  if (app.inspector) { app.inspector.lookup(word); return; }
  const sel = getSelection();
  let range = null, host = null;
  if (sel && sel.rangeCount) {
    const r = sel.getRangeAt(0);
    const el = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
    host = el && el.closest('[contenteditable="true"]');
    if (host && !r.collapsed) range = r.cloneRange();
  }
  const panel = thesaurusPanel(app, {
    onPick: (w) => {
      if (range && host) {
        m.close();
        host.focus();
        const s = getSelection(); s.removeAllRanges(); s.addRange(range);
        document.execCommand('insertText', false, w);
        toast(`Replaced with “${w}”`);
      } else navigator.clipboard?.writeText(w).then(() => toast(`Copied “${w}”`), () => toast(w));
    },
  });
  const m = modal({ title: 'Thesaurus', sub: range ? 'Pick a word to replace your selection.' : 'Pick a word to copy it.', size: 'narrow', body: panel.el });
  panel.lookup(word || '');
}

/** Drop files anywhere (outside text) to import them. */
function installDrop(app) {
  let shade = null;
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  const inText = (e) => e.target && e.target.closest && e.target.closest('[contenteditable="true"], input, textarea');
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || inText(e)) return;
    e.preventDefault();
    if (!shade) { shade = h('div.scrim', { style: { pointerEvents: 'none', zIndex: 150 } }, h('div.card-box', { style: { fontWeight: 650, fontSize: '16px', boxShadow: 'var(--sh-3)' } }, 'Drop to import: Final Draft, Fountain, Word, Markdown, Evernote or a Type Fool backup')); document.body.append(shade); }
  });
  const clear = () => { if (shade) { shade.remove(); shade = null; } };
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) clear(); });
  window.addEventListener('drop', (e) => {
    clear();
    if (!hasFiles(e) || inText(e)) return;
    e.preventDefault();
    const files = [...e.dataTransfer.files];
    if (files.length) app.importFlow({ files });
  });
}

boot((app) => {
  app.saveSettings = saveSettings;
  app.toast = toast;
  app.newCharacter = (fields) => newCharacter(app, fields);
  app.newPlace = (fields) => newPlace(app, fields);
  app.lookup = (word) => lookup(app, word);
  installDialogs(app);
  installSessions(app);
  installTips();
  installFrame();
  app.sessionSheet = sessionSheet;
  setPalette((mode) => openPaletteUI(app, mode));
  registerView('library', library);
  registerView('notebook', notebook);
  registerView('story', story);
  registerView('characters', characters);
  registerView('places', places);
  registerView('structure', structure);
  registerView('script', { mount: (a, host, route) => (formatOf(a.project) === 'screenplay' ? script : manuscript).mount(a, host, route) });
  registerView('review', review);
  registerView('writing', writing);
  installDrop(app);
  // Opening .fdx, .fountain or .typefool files with the installed app (desktop Chrome and Edge).
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      if (!params.files || !params.files.length) return;
      const files = await Promise.all(params.files.map((f) => f.getFile()));
      app.importFlow({ files });
    });
  }
});
