import type { FileEntry, Model } from './mergeModel.ts';

/** PDK-163: reads the files there was no memory left for once more. False when there is none. */
export function readAgain(
  entries: FileEntry[],
  amendModel: (update: (snapshot: Model) => Model) => void,
  inspectEntry: (entry: FileEntry) => unknown,
): boolean {
  const waiting = entries.filter((e) => e.outOfMemory);
  if (waiting.length === 0) return false;
  amendModel((snapshot) => ({
    ...snapshot,
    entries: snapshot.entries.map((e) => (e.outOfMemory ? { ...e, error: null, outOfMemory: false } : e)),
  }));
  for (const entry of waiting) inspectEntry(entry);
  return true;
}
