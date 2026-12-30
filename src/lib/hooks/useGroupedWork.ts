import { useEffect, useRef } from 'preact/hooks';

/** How long results that arrive together wait for each other. */
const GROUP_MS = 250;

type Work = () => void;

export interface GroupedWork {
  /** Runs `work` now or with the next group; resolves once it has run, rejects if it threw. */
  run: (work: Work) => Promise<void>;
  /** Nothing more is coming: what waits runs now. */
  flush: () => void;
}

/**
 * Screen updates for results that arrive in a burst (a page count, a page size, a thumbnail for each of fifty files).
 * Each one redrew the whole page list, and on a slow computer a merge waited behind over a hundred redraws (PDK-292).
 * The first update runs at once; those that follow within `GROUP_MS` run together, in the order they came, so the
 * list is drawn once for all of them. The same function asked for twice in a group runs once. A caller that knows the
 * burst is over calls `flush`, so the last result never waits.
 *
 * In a hidden tab nothing is drawn and timers are slow, so what arrives there runs at once. Work still waiting when
 * the component goes is dropped.
 */
export function useGroupedWork(): GroupedWork {
  const api = useRef<(GroupedWork & { drop: () => void }) | null>(null);

  if (api.current === null) {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const waiting = new Map<Work, { done: Promise<void>; start: Work }>();

    const stopTimer = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const flush = () => {
      if (waiting.size === 0) return;
      stopTimer();
      timer = setTimeout(() => { timer = null; flush(); }, GROUP_MS);
      const group = [...waiting.values()];
      waiting.clear();
      for (const { start } of group) start();
    };
    const run = (work: Work) => {
      let held = waiting.get(work);
      if (!held) {
        let start!: Work;
        const done = new Promise<void>((resolve, reject) => {
          start = () => {
            try {
              work();
              resolve();
            } catch (error) {
              // expected: whoever asked for the work hears of it through the promise
              reject(error);
            }
          };
        });
        held = { done, start };
        waiting.set(work, held);
      }
      if (timer === null || document.visibilityState === 'hidden') flush();
      return held.done;
    };
    api.current = { run, flush, drop: () => { stopTimer(); waiting.clear(); } };
  }

  useEffect(() => () => api.current?.drop(), []);
  return api.current;
}
