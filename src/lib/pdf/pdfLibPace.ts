/**
 * pdf-lib yields to a timer every few objects it parses or saves, to keep a visible page responsive.
 * A hidden tab clamps timers to about 1 s (about 1 per minute after 5 minutes hidden), so a large document
 * would crawl in the background. Nobody is looking then, so nothing needs to stay responsive: skip the yields.
 */

// FASTEST_PARSE is Infinity; a static pdf-lib import here would break the lazy-module rule (DEBT-20).
const FASTEST_PARSE = Infinity;

function hiddenNow(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

/** Spread into `doc.save(...)`. */
export function savePace(): { objectsPerTick?: number } {
  return hiddenNow() ? { objectsPerTick: Infinity } : {};
}

/** Spread into `PDFDocument.load` options. */
export function parsePace(): { parseSpeed?: number } {
  return hiddenNow() ? { parseSpeed: FASTEST_PARSE } : {};
}
