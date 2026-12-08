/* What the special features do, in a sentence or two.
   With a trackpad or mouse: a small card after a short hover on anything marked data-tip.
   On first use (touch or not): a short intro just before the feature runs, shown once. */
import { h } from '../core/util.js';
import { icon } from './icons.js';

export const TIPS = {
  develop: { icon: 'aperture', title: 'Develop', short: 'File what this note says into the story.',
    text: 'Type Fool reads the note and suggests where each part belongs: a character, a location, the logline, a beat or a scene card. Nothing is filed until you tick it, and your words stay as they are. All that’s added to the note is a dated list of what went where.' },
  questions: { icon: 'message-circle-question', title: 'Writing partner', short: 'A few questions drawn from your notes.',
    text: 'Short questions about what your notes already say: who someone is, what they want, how two people are tied, what a place feels like, and the questions you left yourself. A few at a time; skip any of them. Your answers go into the right section and into the note they came from, dated.' },
  session: { icon: 'timer', title: 'Writing session', short: 'Write for a set time, quietly.',
    text: 'A small timer sits in the corner while you write, and a soft chime marks each break and the end. You can stop whenever you like; what you wrote still counts. Nothing hides the rest of the app unless you turn on “Hold me to it”.' },
  focus: { icon: 'focus', title: 'Focus on one note', short: 'Sections show what came from this note first.',
    text: 'After you develop a note, Characters, Locations, Story and Structure show what came from it first. Tap “Show all” to see everything again. The script is never filtered.' },
  freewrite: { icon: 'maximize-2', title: 'Free-write', short: 'A full-screen page with nothing else on it.',
    text: 'Just you and the page. Keep going without fixing anything, then tidy up later.' },
  history: { icon: 'history', title: 'History', short: 'Earlier versions of this note.',
    text: 'Versions are kept as you write: every one from the last week, then one a day. Compare any of them with now, or bring one back.' },
};

/* ---------- hover cards ---------- */
let card = null, timer = 0, owner = null;
function hide() { clearTimeout(timer); timer = 0; owner = null; if (card) { card.remove(); card = null; } }
function show(el) {
  const t = TIPS[el.dataset.tip]; if (!t || !el.isConnected) return;
  hide(); owner = el;
  card = h('div.tipcard', { role: 'tooltip' }, h('b', { html: icon(t.icon, 'sm') + t.title }), h('span', t.short));
  document.body.append(card);
  const r = el.getBoundingClientRect(), c = card.getBoundingClientRect();
  const below = r.bottom + 8 + c.height < innerHeight - 8;
  const left = Math.max(8, Math.min(innerWidth - c.width - 8, r.left + r.width / 2 - c.width / 2));
  card.style.left = left + 'px'; card.style.top = (below ? r.bottom + 8 : r.top - c.height - 8) + 'px';
}
export function installTips() {
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = e.target.closest && e.target.closest('[data-tip]');
    if (!el) { if (owner && !owner.contains(e.target)) hide(); return; }
    if (el === owner) return;
    hide(); owner = el; timer = setTimeout(() => owner === el && show(el), 450);
  });
  for (const ev of ['pointerdown', 'keydown', 'scroll', 'blur']) window.addEventListener(ev, hide, true);
}

/** The first time a feature opens: a short intro at the top of its own sheet (no extra step). Shown once. */
export function introBanner(app, key) {
  const st = app.settings, seen = st.seenTips || (st.seenTips = {});
  if (seen[key] || st.tips === false || !TIPS[key]) return null;
  seen[key] = true; app.saveSettings && app.saveSettings();
  const t = TIPS[key];
  const el = h('div.intro-banner', h('span.intro-ic', { html: icon(t.icon) }), h('div.grow', h('b', t.title + '. '), t.text),
    h('button.btn.ghost.icon.sm', { 'aria-label': 'Got it', title: 'Got it', html: icon('x'), onclick: () => el.remove() }));
  return el;
}
/** True once, the first time a quieter feature is used (for a one-line toast instead of a banner). */
export function firstTime(app, key) {
  const st = app.settings, seen = st.seenTips || (st.seenTips = {});
  if (seen[key] || st.tips === false) return false;
  seen[key] = true; app.saveSettings && app.saveSettings(); return true;
}
/** Settings → Show tips again. */
export function resetTips(app) { app.settings.seenTips = {}; app.settings.tips = true; app.saveSettings && app.saveSettings(); }
