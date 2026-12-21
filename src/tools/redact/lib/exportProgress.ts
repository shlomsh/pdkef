/**
 * PDK-171: the export's percent as a ticker outside the reducer. A dispatch per page re-rendered every page
 * card and box (430 s of a 470 s export on 300 pages); only the two places that show the percent subscribe.
 */
export type ExportProgress = {
  get(): number;
  set(fraction: number): void;
  reset(): void;
  subscribe(listener: () => void): () => void;
};

export function createExportProgress(): ExportProgress {
  let fraction = 0;
  const listeners = new Set<() => void>();
  const percent = (value: number) => Math.round(value * 100);
  const update = (next: number) => {
    const shownBefore = percent(fraction);
    fraction = next;
    // Only a change in the whole percent shown is worth a render.
    if (percent(next) !== shownBefore) for (const listener of [...listeners]) listener();
  };
  return {
    get: () => fraction,
    set: (value) => update(Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0),
    reset: () => update(0),
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
