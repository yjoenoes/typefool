// Break down: the reverse of Develop. Take a finished draft (an imported .fdx, Fountain or PDF script,
// or a prose manuscript) and pull out who's in it and where it happens, so Characters, Locations and
// Structure start full. Only adds what isn't there yet; running it again picks up new names.
import { logEvent } from '../core/activity.js';
import { h, esc, titleCase, plain } from '../core/util.js';
import { cueIndex, characterForCue, headingPlaces, placeForHeading, scenesOf, formatOf, placesLabel, syncCards } from '../core/model.js';
import { findNames, findPlaces, charNames, placeNames } from '../core/names.js';
import { normalize } from '../core/text.js';
import { icon } from '../ui/icons.js';
import { modal, foot, toast } from '../ui/ui.js';
import { openQuestions, partnerOn } from './partner.js';

/** What a breakdown would add. */
export function candidates(p) {
  const out = { characters: [], places: [] };
  if (formatOf(p) === 'screenplay') {
    for (const s of [...cueIndex(p).values()].sort((a, b) => a.firstIdx - b.firstIdx)) {
      if (characterForCue(p, s.base)) continue;
      out.characters.push({ name: titleCase(s.base), cue: s.base, detail: `${s.speeches} speech${s.speeches === 1 ? '' : 'es'} in ${s.scenes.size} scene${s.scenes.size === 1 ? '' : 's'}`, on: s.speeches >= 2 || s.scenes.size >= 2, weight: s.speeches });
    }
    for (const x of [...headingPlaces(p).values()].sort((a, b) => b.count - a.count)) {
      if (placeForHeading(p, x.name)) continue;
      out.places.push({ name: titleCase(x.name), heading: x.name.toUpperCase(), ie: [...x.ie][0] || '', detail: `${x.count} scene${x.count === 1 ? '' : 's'}${x.times.size ? ' · ' + [...x.times].slice(0, 3).join(', ').toLowerCase() : ''}`, on: true, weight: x.count });
    }
  } else {
    const text = (p.manuscript?.sections || []).map((s) => s.text || plain(s.html)).join('\n');
    const known = [...p.characters.flatMap(charNames), ...p.places.flatMap(placeNames)];
    const places = findPlaces(text, { known, people: p.characters.flatMap(charNames) });
    const proper = new Set(places.filter((x) => x.proper).map((x) => normalize(x.name)));
    for (const n of findNames(text, { known, min: 3 })) if (!proper.has(normalize(n.name))) out.characters.push({ name: n.name, cue: n.name.toUpperCase(), detail: `${n.count} mentions`, on: n.count >= 5, weight: n.count });
    for (const x of places.filter((pl) => pl.count >= 2)) out.places.push({ name: x.name, heading: x.name.toUpperCase(), ie: '', detail: `${x.count} mentions`, on: x.proper || x.count >= 3, weight: x.count });
  }
  return out;
}

/**
 * Show what a breakdown would add, and add what you keep ticked.
 * opts.auto: offered right after an import (a gentler title, and nothing shown if there's nothing to add)
 */
export function breakDown(app, { auto = false, onDone } = {}) {
  const p = app.project;
  if (!p) return;
  const c = candidates(p);
  const PL = placesLabel(p);
  if (!c.characters.length && !c.places.length) { if (!auto) toast(`Everyone and every ${PL.one} is already in the story.`); onDone && onDone(); return; }
  const section = (title, list, kind) => {
    if (!list.length) return null;
    const box = h('div.col', { style: { gap: '4px' } });
    const all = h('button.btn.ghost.sm', { onclick: () => { const on = !list.every((x) => x.on); list.forEach((x) => { x.on = on; }); box.querySelectorAll('input').forEach((i) => { i.checked = on; }); refresh(); } }, 'All or none');
    box.append(h('div.row', { style: { justifyContent: 'space-between', marginTop: '6px' } }, h('div.section-title', { style: { margin: 0 } }, `${title} (${list.length})`), all));
    for (const x of list) {
      const cb = h('input', { type: 'checkbox', checked: x.on || null, style: { width: '18px', height: '18px', accentColor: 'var(--accent)' } });
      cb.addEventListener('change', () => { x.on = cb.checked; refresh(); });
      box.append(h('label.bd-row', cb, h('span.grow', h('b', kind === 'character' && formatOf(p) === 'screenplay' ? x.cue : x.name), h('span.small.muted', ` · ${x.detail}`))));
    }
    return box;
  };
  const go = h('button.btn.primary');
  const refresh = () => { const n = c.characters.filter((x) => x.on).length + c.places.filter((x) => x.on).length; go.textContent = n ? `Add ${n}` : 'Add nothing'; go.disabled = !n || null; };
  const screen = formatOf(p) === 'screenplay';
  const m = modal({
    title: auto ? 'Break down this script?' : 'Break down', size: 'wide',
    sub: screen ? `Profiles for the people who speak and the ${PL.many.toLowerCase()} in your scene headings. Scenes already have cards in Structure. Nothing in the script changes.` : 'People and places that keep coming up in the manuscript. Nothing in the manuscript changes.',
    body: h('div', section('Characters', c.characters, 'character'), section(PL.many, c.places, 'place'), h('p.small.muted', { style: { marginTop: '12px' } }, screen ? 'Ticked by default: anyone with more than one speech or scene. Walk-ons can wait; run Break down again any time to pick up new names.' : 'Ticked by default: names with five mentions or more.')),
    foot: (api) => foot(h('button.btn', { onclick: () => api.close() }, auto ? 'Not now' : 'Cancel'), go),
  });
  refresh();
  go.addEventListener('click', () => {
    let nc = 0, np = 0;
    for (const x of c.characters.filter((y) => y.on)) { app.newCharacter({ name: x.name, cue: x.cue }); nc++; }
    for (const x of c.places.filter((y) => y.on)) { app.newPlace({ name: x.name, heading: x.heading, ie: x.ie }); np++; }
    syncCards(p);
    if (nc || np) logEvent(p, 'breakdown', `Broke down the script: ${[nc ? `${nc} character${nc === 1 ? '' : 's'}` : '', np ? `${np} ${np === 1 ? PL.one.toLowerCase() : PL.many.toLowerCase()}` : ''].filter(Boolean).join(' and ')} added`, { k: 'area', area: nc ? 'characters' : 'places' });
    app.touch('any'); app.runAnalysis(); m.close();
    toast(`Added ${[nc ? `${nc} character${nc === 1 ? '' : 's'}` : '', np ? `${np} ${np === 1 ? PL.one : PL.many.toLowerCase()}` : ''].filter(Boolean).join(' and ')}`, { action: 'Characters', onAction: () => app.open('characters') });
    if (partnerOn(app) && nc) setTimeout(() => openQuestions(app, { section: 'characters', intro: 'They’re in. Now, who are they? A few questions to start their profiles.', onDone }), 300);
    else onDone && onDone();
  });
}
