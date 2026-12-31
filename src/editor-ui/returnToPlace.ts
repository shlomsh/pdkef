import type { ReadingPlace } from '#lib/drafts/readingPlace.ts';
import { offsetOf } from './readingPlace.ts';

/** How long the page must hold still after it is back in place, and the longest to try. */
const STEADY_MS = 1000;
/**
 * The most one frame counts for. An iPhone draws nothing for over a second while it lays out a long book, and then the page
 * is another height and moves: by the clock it had been steady all along, and the hold let go just before.
 */
const FRAME_MS = 50;
const GIVE_UP_MS = 15_000;
/**
 * A drag of the scroll bar sends none of the events below. It shows as the scroll moving in frame after frame on a page that
 * is not growing, counted in frames because they can be slow. Only a mouse can do it, so a phone never counts moves: there
 * Safari was seen to move the page three times by itself, applying our own earlier scrolls late.
 */
const DRAG_MOVES = 3;
const DRAG_FRAMES = 9;
/** Whatever the reader does ends the return: from there on the scroll is theirs. */
const TAKES_OVER = ['wheel', 'touchstart', 'touchmove', 'pointerdown', 'keydown'] as const;

/** Every page as it is on screen. */
export const pageBoxes = () => [...document.querySelectorAll('[data-page-wrapper]')].map((page) => page.getBoundingClientRect());
/** The height on screen a place is read at. */
export const line = () => window.innerHeight / 4;

/** How far the place being read is from where it was; null while its page is not there. */
export const whereReading = (place: ReadingPlace) => () => offsetOf(pageBoxes(), place, line());
/** How far the start of the page is. */
export const theStart = () => -window.scrollY;

/**
 * Scrolls until nothing is left of `offset`, and keeps it so while the pages take their size. Once is not enough: the browser
 * tries its own old scroll again as the page grows, and iOS can lose a scroll made while the old pages leave; both end at
 * the footer. Calls `done` once it is steady, given up, or taken over.
 */
export function holdAt(offsetNow: () => number | null, done: () => void): () => void {
  const started = performance.now();
  let steady = 0;
  let drawnAt = started;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const type of TAKES_OVER) window.removeEventListener(type, onReader, true);
  };
  const finish = () => { stop(); done(); };
  // Before the pages are there it moves an empty page, and there is no place to take over from.
  const onReader = () => { if (left) finish(); };
  let left: { scroll: number; height: number } | null = null; // as the last step left the page, once its place was there
  const mouse = window.matchMedia?.('(any-pointer: fine)').matches ?? false;
  let moves: boolean[] = [];
  const step = () => {
    const now = performance.now();
    const height = document.documentElement.scrollHeight;
    steady += Math.min(FRAME_MS, now - drawnAt);
    drawnAt = now;
    const moved = left !== null && height === left.height && Math.abs(window.scrollY - left.scroll) >= 1;
    moves = [...moves, moved].slice(-DRAG_FRAMES);
    if (mouse && moves.filter(Boolean).length >= DRAG_MOVES) { finish(); return; }
    const offset = offsetNow();
    if (offset !== null) {
      const before = window.scrollY;
      // A place on the page, never a distance: iOS can apply a scroll late, when the page stands elsewhere.
      if (Math.abs(offset) >= 1) window.scrollTo({ top: before + offset, left: window.scrollX, behavior: 'instant' });
      // At the very start or end the page cannot go further, and the nearest it can be is where it stays.
      if (!left || left.height !== height || Math.abs(window.scrollY - before) >= 1) steady = 0;
      left = { scroll: window.scrollY, height };
    }
    if ((left && steady >= STEADY_MS) || now - started >= GIVE_UP_MS) finish();
    else frame = requestAnimationFrame(step);
  };
  for (const type of TAKES_OVER) window.addEventListener(type, onReader, { capture: true, passive: true });
  step();
  return stop;
}
