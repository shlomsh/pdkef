/**
 * pdf-lib yields to a timer every few objects it parses or saves, to keep a visible page responsive.
 * A hidden tab clamps timers to about 1 s (about 1 per minute after 5 minutes hidden), so a large document
 * would crawl in the background. Nobody is looking then, so nothing needs to stay responsive: skip the yields.
 * A job usually starts visible (click Export, then switch tab), and its pace is chosen once at the start, so the
 * visible pace yields only every 1500 objects: a page hidden mid-job then waits for at most a few ticks, and
 * 1500 objects of work between yields stays short.
 */

// FASTEST_PARSE is Infinity; a static pdf-lib import here would break the lazy-module rule (DEBT-20).
const FASTEST_PARSE = Infinity;
// pdf-lib's ParseSpeeds.Fast, also used as the save pace.
const VISIBLE_OBJECTS_PER_TICK = 1500;

function hiddenNow(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/** Spread into `doc.save(...)`. */
export function savePace(): { objectsPerTick: number } {
  return { objectsPerTick: hiddenNow() ? Infinity : VISIBLE_OBJECTS_PER_TICK };
}

/** Spread into `PDFDocument.load` options. */
export function parsePace(): { parseSpeed: number } {
  return { parseSpeed: hiddenNow() ? FASTEST_PARSE : VISIBLE_OBJECTS_PER_TICK };
}
