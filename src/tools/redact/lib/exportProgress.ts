/**
 * PDK-171: the save's progress as a ticker outside the reducer. A dispatch per page re-rendered every page
 * card and box (430 s of a 470 s export on 300 pages); only the lines that show it subscribe.
 */
import type { SaveDetail } from './saveWork.ts';

export type SaveProgressNow = {
  /** 0..1 over the whole save, the check of the copy included. */
  fraction: number;
  /** What is being worked on; null until the first step says. */
  detail: SaveDetail | null;
  /** The copy is being made a second time, without the file details that held the covered words. */
  again: boolean;
};

export type ExportProgress = {
  get(): SaveProgressNow;
  /** Never goes back within one save. */
  set(fraction: number, detail?: SaveDetail): void;
  /** A new save starts from nothing. */
  reset(again?: boolean): void;
  subscribe(listener: () => void): () => void;
};

const START: SaveProgressNow = { fraction: 0, detail: null, again: false };

/** What a person can see of it, so anything smaller is not worth a render. */
const shown = ({ fraction, detail, again }: SaveProgressNow) => JSON.stringify([Math.round(fraction * 100), detail, again]);

export function createExportProgress(): ExportProgress {
  let now = START;
  const listeners = new Set<() => void>();
  const update = (next: SaveProgressNow) => {
    const before = shown(now);
    now = next;
    if (shown(next) !== before) for (const listener of [...listeners]) listener();
  };
  return {
    get: () => now,
    set: (value, detail = now.detail ?? undefined) => {
      const fraction = Number.isFinite(value) ? Math.min(1, Math.max(now.fraction, value)) : now.fraction;
      update({ ...now, fraction, detail: detail ?? null });
    },
    reset: (again = false) => update({ ...START, again }),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
