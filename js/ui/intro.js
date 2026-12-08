// The launch intro. iOS opens the app on its launch screen (assets/splash: ink, the app icon in the middle), and
// the page's first frame is the same picture (#intro in index.html), so the hand-over can't be seen. It holds for
// three seconds from the moment the app starts, then fades to the app in one movement: only the intro fades,
// the page under it is already drawn and stays still, so nothing flickers through.
// Automated tests (navigator.webdriver) get a short hold so they don't wait on it; tests/t_intro.mjs checks the
// real one. A script in index.html clears the intro after eight seconds if this never runs.
import { refreshStatusBar } from './frame.js';

const HOLD = navigator.webdriver ? 320 : 3000; // ms after the page started loading
const FADE = 600;                              // matches #intro's transition in app.css
let ended = null;

/** Fade the intro out. Resolves once the app is fully in view (so a first-run welcome can follow it). */
export function endIntro() {
  if (ended) return ended;
  const intro = document.getElementById('intro');
  if (!intro) return (ended = Promise.resolve());
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  ended = new Promise((resolve) => {
    setTimeout(() => {
      performance.mark('tf-intro-out');
      intro.classList.add('done');
      setTimeout(() => {
        intro.remove();
        refreshStatusBar(); // the status bar took the intro's ink: let iOS look again,
        setTimeout(refreshStatusBar, 800); // and again, as the first look after a fresh install can miss
        setTimeout(refreshStatusBar, 2500);
        resolve();
      }, (calm ? 200 : FADE) + 60);
    }, Math.max(0, HOLD - performance.now()));
  });
  return ended;
}
