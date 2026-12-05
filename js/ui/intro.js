// The launch intro. iOS opens the app on its launch screen (assets/splash: ink, the mark in the middle), and the
// page's first frame is the same picture (#intro in index.html), so the hand-over can't be seen. Once the first
// page is drawn, the mark settles and the ink fades to the app, the way pages change inside it.
// It adds no wait of its own beyond a short minimum, so a fast load reads as a fade rather than a flicker.
// A script in index.html clears it after four seconds if this never runs.
import { refreshStatusBar } from './frame.js';

const MIN_SHOWN = 320; // ms after the page started loading
let ended = null;

/** Fade the intro out. Resolves once the app is fully in view (so a first-run welcome can follow it). */
export function endIntro() {
  if (ended) return ended;
  const intro = document.getElementById('intro');
  if (!intro) return (ended = Promise.resolve());
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  ended = new Promise((resolve) => {
    setTimeout(() => {
      const root = document.documentElement;
      performance.mark('tf-intro-out');
      root.classList.add('intro-out');
      intro.classList.add('done');
      setTimeout(() => {
        intro.remove();
        root.classList.remove('intro-out');
        refreshStatusBar(); // the status bar took the intro's ink: let iOS look again
        resolve();
      }, calm ? 240 : 480);
    }, Math.max(0, MIN_SHOWN - performance.now()));
  });
  return ended;
}
