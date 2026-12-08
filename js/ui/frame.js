// The edges of the app's window on iPhone and iPad.
// 1. The status bar. Safari 26 and later ignore theme-color: iOS paints the status bar from a full-width strip
//    pinned to the top of the page (#statustint, in index.html). Its colour follows the top bar through CSS;
//    here it dims with an open sheet, and iOS is asked to look again after a theme change or a return from
//    another app, when it can otherwise keep an old colour.
// 2. The iPad's window buttons. A Home Screen app in a window (iPadOS 26 and later) has three window buttons
//    over its top-left corner, and iPadOS doesn't tell web pages where they are. On wider windows the rail's
//    empty top cell takes them; a narrow window (the phone layout) moves the top bar's contents along.
import { isIOS, isStandalone } from '../core/util.js';

const SURFACE = { light: '#FFFFFF', dark: '#161A24', paper: '#FBF9F4', midnight: '#0B0C10' };
let raf = 0;

export function refreshStatusBar() {
  const strip = document.getElementById('statustint');
  if (strip) {
    strip.classList.toggle('dim', !!document.querySelector('#overlays .scrim'));
    // taking the strip away for a moment and putting it back makes WebKit sample its colour afresh
    cancelAnimationFrame(raf);
    strip.style.display = 'none';
    raf = requestAnimationFrame(() => requestAnimationFrame(() => { strip.style.display = ''; }));
  }
  // for browsers that still read it (Chrome, Android, installed apps on the Mac)
  const meta = document.querySelector('meta[name="theme-color"]');
  const c = document.getElementById('intro') ? '#151B2C' : SURFACE[document.documentElement.dataset.theme] || SURFACE.light;
  if (meta && meta.content !== c) meta.content = c;
}

/** iOS can lose track of where things are after a Home Screen app turns: the page looks right, but taps land
 *  somewhere else (the top bar's timer and search went dead on an iPhone turned sideways and back). Taking the app
 *  out of the layout and straight back in, in one step, makes WebKit work everything out afresh. Nothing is drawn
 *  in between and scroll positions are put back. While you're typing it waits (false), so the keyboard stays up. */
export function healLayout() {
  const app = document.getElementById('app');
  if (!app) return true;
  const a = document.activeElement;
  if (a && app.contains(a) && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return false;
  const kept = [];
  for (const el of app.querySelectorAll('*')) if (el.scrollTop || el.scrollLeft) kept.push([el, el.scrollTop, el.scrollLeft]);
  const was = app.style.display;
  app.style.display = 'none';
  void app.offsetHeight;
  app.style.display = was;
  for (const [el, top, left] of kept) { el.scrollTop = top; el.scrollLeft = left; }
  if (scrollX || scrollY) scrollTo(0, 0);
  return true;
}

/** iPad only: is this Home Screen app in a window rather than full screen? */
export function inWindow() {
  if (!isIOS || !isStandalone()) return false;
  const v = +((navigator.userAgent.match(/Version\/(\d+)/) || [])[1] || 0);
  if (v && v < 26) return false; // window buttons arrived in iPadOS 26
  const long = Math.max(screen.width, screen.height), short = Math.min(screen.width, screen.height);
  if (short < 600) return false; // an iPhone is always full screen
  const w = innerWidth, h = innerHeight;
  const full = Math.abs(w - long) <= 2 || (Math.abs(w - short) <= 2 && h >= long - 80);
  return !full;
}
function placeWindowButtons() { document.documentElement.classList.toggle('windowed', inWindow()); }

export function installFrame() {
  const overlays = document.getElementById('overlays');
  if (overlays) new MutationObserver(() => refreshStatusBar()).observe(overlays, { childList: true });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { placeWindowButtons(); refreshStatusBar(); } });
  addEventListener('pageshow', () => refreshStatusBar());
  // While the size changes (a phone turning, a window resizing) nothing animates, so the new layout lands in one
  // step. Once it settles, the window-button check runs, and a Home Screen app that has turned gets its layout
  // worked out afresh (healLayout). The status bar strip is left alone here: it doesn't change colour on a turn.
  let t = 0, wide = innerWidth > innerHeight, pending = false;
  const root = document.documentElement;
  const heal = () => { pending = !healLayout(); };
  const settle = () => {
    root.classList.remove('resizing');
    placeWindowButtons();
    const now = innerWidth > innerHeight;
    if (now !== wide) { wide = now; if (isIOS && isStandalone()) heal(); }
  };
  const onResize = () => { root.classList.add('resizing'); clearTimeout(t); t = setTimeout(settle, 450); };
  addEventListener('resize', onResize);
  addEventListener('orientationchange', onResize);
  document.addEventListener('focusout', () => { if (pending) setTimeout(() => { if (pending) heal(); }, 0); });
  placeWindowButtons();
  refreshStatusBar();
}
