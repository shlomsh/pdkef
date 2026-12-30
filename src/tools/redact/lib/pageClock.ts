import { pageMs, type DrawnPage } from './predictedWait.ts';
import { PRE_WARM_POLICY } from './preWarmPolicy.ts';

let drawn: DrawnPage[] = [];
let inViewSince = 0;

// A tab out of view draws only when the browser lets it, so a page begun there says nothing.
globalThis.document?.addEventListener('visibilitychange', () => {
  inViewSince = document.visibilityState === 'hidden' ? Infinity : performance.now();
});

/** @testSeam */
export function resetPageClockForTests(): void {
  drawn = [];
  inViewSince = 0;
}

/** One page was drawn on screen. */
export function notePageDrawn(page: DrawnPage): void {
  if (page.startedAt < inViewSince) return;
  drawn = [...drawn, page].slice(-PRE_WARM_POLICY.speed.pagesKept);
}

/** What a page on screen took to draw on this computer, in milliseconds; null until one was. */
export const drawnPageMs = (): number | null => pageMs(drawn);
