import type { ShownPages } from './pageBudget.ts';

/**
 * How long the view shows the same pages before they are drawn. A flick or the page handle passes a page in less, and every
 * page asked for on the way is work the page it stops on waits behind: on a phone, a scan stayed blank for many seconds. A
 * reader who scrolls does not see the wait, since the next pages are drawn already.
 */
const SETTLED_MS = 150;
/** A scroll that never rests has its pages drawn this often all the same: short pages can pass faster than that for a long time. */
const UNSETTLED_MS = 1000;

/** Tells which pages are on screen once the view has settled on them; at once for the first it sees, where the file opens. */
export function onceSettled(tell: (shown: ShownPages) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seen: ShownPages | null = null; // the pages last on screen, still or not
  let movingSince: number | null = null;
  return {
    see(shown: ShownPages) {
      if (seen && seen.first === shown.first && seen.last === shown.last) return;
      const opening = !seen;
      seen = shown;
      clearTimeout(timer);
      if (opening) { tell(shown); return; }
      movingSince ??= performance.now();
      const wait = Math.min(SETTLED_MS, Math.max(0, movingSince + UNSETTLED_MS - performance.now()));
      timer = setTimeout(() => { movingSince = null; tell(shown); }, wait);
    },
    stop() { clearTimeout(timer); },
  };
}
