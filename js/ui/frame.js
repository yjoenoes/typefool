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
  // step; once it settles, the window-button check runs and iOS is asked to recolour the status bar.
  let t = 0;
  const root = document.documentElement;
  const onResize = () => { root.classList.add('resizing'); clearTimeout(t); t = setTimeout(() => { root.classList.remove('resizing'); placeWindowButtons(); refreshStatusBar(); }, 450); };
  addEventListener('resize', onResize);
  addEventListener('orientationchange', onResize);
  placeWindowButtons();
  refreshStatusBar();
}
