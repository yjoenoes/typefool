// UI primitives: modals, menus, toasts, confirm/prompt, popovers.
import { h, esc, isTouch } from '../core/util.js';
import { icon } from './icons.js';

const overlays = () => document.getElementById('overlays');
const stack = [];

export function closeTop() { const t = stack[stack.length - 1]; if (t) { t.close(); return true; } return false; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && stack.length) { e.preventDefault(); e.stopPropagation(); closeTop(); } }, true);

/** Open a modal. content: Node or function(close) -> Node. Returns {el, close, body} */
export function modal({ title = '', sub = '', body, foot, size = '', onClose, dismissable = true, cls = '' } = {}) {
  const scrim = h('div.scrim');
  const card = h(`div.modal${size ? '.' + size : ''}${cls ? '.' + cls : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog' });
  let closed = false;
  const api = {
    el: card,
    close(v) {
      if (closed) return; closed = true;
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1);
      scrim.remove(); onClose && onClose(v);
    },
  };
  if (title) {
    const head = h('div.modal-head', h('div.grow', h('h3', title), sub ? h('div.sub', sub) : null), dismissable ? h('button.btn.ghost.icon', { 'aria-label': 'Close', html: icon('x'), onclick: () => api.close() }) : null);
    card.append(head);
  }
  const bodyEl = h('div.modal-body');
  const b = typeof body === 'function' ? body(api) : body;
  if (b) bodyEl.append(b);
  card.append(bodyEl);
  api.body = bodyEl;
  if (foot) { const f = typeof foot === 'function' ? foot(api) : foot; if (f) card.append(f); }
  scrim.append(card);
  if (dismissable) scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) api.close(); });
  overlays().append(scrim);
  stack.push(api);
  setTimeout(() => { const f = card.querySelector('[autofocus], input:not([type=checkbox]), textarea, select'); if (f && !isTouch) f.focus(); }, 30);
  return api;
}

export function foot(...buttons) { return h('div.modal-foot', ...buttons); }

export function confirm({ title, text = '', ok = 'OK', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    const m = modal({
      title, size: 'narrow',
      body: h('p', text),
      foot: (api) => foot(
        h('button.btn', { onclick: () => { api.close(false); } }, cancel),
        h(`button.btn.${danger ? 'danger.solid' : 'primary'}`, { autofocus: true, onclick: () => { api.close(true); } }, ok),
      ),
      onClose: (v) => resolve(!!v),
    });
    return m;
  });
}

export function prompt({ title, label = '', value = '', placeholder = '', ok = 'Save', multiline = false, hint = '' }) {
  return new Promise((resolve) => {
    let input;
    modal({
      title, size: 'narrow',
      body: () => h('div.field', label ? h('label', label) : null,
        input = multiline ? h('textarea.textarea', { placeholder, rows: 4 }) : h('input.input', { value, placeholder, autofocus: true }),
        hint ? h('div.hint', hint) : null),
      foot: (api) => {
        const done = () => api.close(input.value);
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) { e.preventDefault(); done(); } });
        if (multiline) input.value = value;
        return foot(h('button.btn', { onclick: () => api.close(null) }, 'Cancel'), h('button.btn.primary', { onclick: done }, ok));
      },
      onClose: (v) => resolve(v === undefined ? null : v),
    });
  });
}

/* ---------- toasts ---------- */
export function toast(msg, { action, onAction, timeout = 4200, kind = '' } = {}) {
  let host = document.getElementById('toasts');
  if (!host) { host = h('div#toasts'); document.body.append(host); }
  const t = h(`div.toast${kind ? '.' + kind : ''}`, h('span.grow', msg));
  let timer;
  const close = () => { clearTimeout(timer); t.style.opacity = '0'; t.style.transition = 'opacity .2s'; setTimeout(() => t.remove(), 200); };
  if (action) t.append(h('button.btn.sm', { onclick: () => { close(); onAction && onAction(); } }, action));
  host.append(t);
  timer = setTimeout(close, timeout);
  return close;
}

/* ---------- menus ---------- */
/** items: [{label, icon, key, onClick, danger, on, sep, heading, disabled}] anchored to an element or point */
export function menu(anchor, items, { align = 'start', onClose } = {}) {
  const m = h('div.menu', { role: 'menu' });
  let closed = false;
  const api = { close() { if (closed) return; closed = true; const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1); m.remove(); document.removeEventListener('pointerdown', outside, true); onClose && onClose(); } };
  const buttons = [];
  for (const it of items) {
    if (!it) continue;
    if (it.sep) { m.append(h('div.menu-sep')); continue; }
    if (it.heading) { m.append(h('div.menu-label', it.heading)); continue; }
    const b = h(`button.menu-item${it.danger ? '.danger' : ''}${it.on ? '.on' : ''}`, { role: 'menuitem', disabled: it.disabled || null, html: (it.icon ? icon(it.icon) : '') + `<span>${esc(it.label)}</span>` + (it.key ? `<span class="key">${esc(it.key)}</span>` : '') });
    b.addEventListener('click', (e) => { e.stopPropagation(); api.close(); it.onClick && it.onClick(); });
    buttons.push(b);
    m.append(b);
  }
  overlays().append(m);
  // position
  const vw = window.innerWidth, vh = window.innerHeight;
  let x, y;
  if (anchor && anchor.getBoundingClientRect) {
    const r = anchor.getBoundingClientRect();
    x = align === 'end' ? r.right - m.offsetWidth : r.left; y = r.bottom + 6;
    if (y + m.offsetHeight > vh - 8) y = Math.max(8, r.top - m.offsetHeight - 6);
  } else { x = anchor.x; y = anchor.y; if (y + m.offsetHeight > vh - 8) y = Math.max(8, vh - m.offsetHeight - 8); }
  x = Math.max(8, Math.min(x, vw - m.offsetWidth - 8));
  m.style.left = x + 'px'; m.style.top = y + 'px';
  const outside = (e) => { if (!m.contains(e.target)) api.close(); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  // keyboard
  let hi = -1;
  m.tabIndex = -1;
  m.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length; buttons.forEach((b, i) => b.classList.toggle('hi', i === hi)); buttons[hi].focus(); }
  });
  if (!isTouch) setTimeout(() => m.focus(), 0);
  stack.push(api);
  return api;
}

/** A positioned popover containing arbitrary content. */
export function popover(anchor, content, { width, onClose, offset = 6 } = {}) {
  const p = h('div.popover');
  if (width) p.style.width = width + 'px';
  p.append(content);
  overlays().append(p);
  let closed = false;
  const api = { el: p, close() { if (closed) return; closed = true; const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1); p.remove(); document.removeEventListener('pointerdown', outside, true); onClose && onClose(); }, place };
  function place() {
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
    const vw = window.innerWidth, vh = window.innerHeight;
    let x = r.left, y = r.bottom + offset;
    if (y + p.offsetHeight > vh - 8) y = Math.max(8, r.top - p.offsetHeight - offset);
    x = Math.max(8, Math.min(x, vw - p.offsetWidth - 8));
    p.style.left = x + 'px'; p.style.top = y + 'px';
  }
  place();
  const outside = (e) => { if (!p.contains(e.target) && !(anchor.contains && anchor.contains(e.target))) api.close(); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
  stack.push(api);
  return api;
}

/** Auto-growing textarea helper. */
export function autoGrow(ta) {
  const fit = () => { ta.style.height = 'auto'; ta.style.height = Math.max(ta.scrollHeight, 24) + 'px'; };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
  return fit;
}

/** Labeled field builder bound to an object property. */
export function bindField(obj, key, { label, multiline = false, placeholder = '', hint = '', onChange, type = 'text', rows = 2, cls = '' } = {}) {
  const ctl = multiline ? h('textarea.textarea.auto-grow', { placeholder, rows }) : h('input.input', { type, placeholder });
  ctl.value = obj[key] ?? '';
  ctl.addEventListener('input', () => { obj[key] = ctl.value; onChange && onChange(key, ctl.value); });
  if (multiline) autoGrow(ctl);
  return h(`div.field${cls ? '.' + cls : ''}`, label ? h('label', label) : null, ctl, hint ? h('div.hint', hint) : null);
}

export function emptyState({ icon: ic = 'feather', title, text, actions = [] }) {
  return h('div.empty', h('div.art', { html: icon(ic) }), h('h3', title), text ? h('p', text) : null, actions.length ? h('div.row', ...actions) : null);
}

export function segmented(options, value, onChange) {
  const el = h('div.seg', { role: 'tablist' });
  for (const o of options) {
    const b = h(`button${o.id === value ? '.on' : ''}`, { role: 'tab', 'aria-selected': String(o.id === value), html: (o.icon ? icon(o.icon, 'sm') : '') + esc(o.label) });
    b.addEventListener('click', () => { el.querySelectorAll('button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', String(x === b)); }); onChange(o.id); });
    el.append(b);
  }
  return el;
}

export function initials(name) { const p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
export function avatar(c, cls = '') {
  const el = h(`div.avatar${cls ? '.' + cls : ''}`, { title: c.name || c.cue || '' });
  el.style.background = `var(--c-${c.color || 'grey'})`;
  if (c.photo) el.append(h('img', { src: c.photo, alt: '' })); else el.textContent = initials(c.name || c.cue);
  return el;
}
