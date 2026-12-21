import { useCallback, useRef } from 'preact/hooks';
import type { FileEntry, Model } from '../lib/mergeModel.ts';
import { markEntryMoved } from '../lib/mergePlan.ts';
import { reportSourceFileGone } from '../lib/sourceFileGone.ts';

type AmendModel = (update: (snapshot: Model) => Model) => void;

/**
 * A file the browser could not read when it was added (moved, deleted or changed on disk since it was picked):
 * flagged on its entry and reported once, facts only. Only that first read can find it gone: everything after it
 * reads the bytes it returned (sourceBytes.ts, PDK-170). The entry is looked up by id in the latest list, and an id
 * already reported is a no-op.
 */
function flagMoved(entriesRef: { current: FileEntry[] }, reportedRef: { current: Set<number> }, entryId: number, read: unknown, amendModel: AmendModel) {
  if (reportedRef.current.has(entryId)) return;
  const entries = entriesRef.current;
  const index = entries.findIndex((e) => e.id === entryId);
  // An entry that is not listed (yet) is still flagged, just not reported, and may be flagged again.
  if (index !== -1) {
    reportedRef.current.add(entryId);
    void reportSourceFileGone(read, entries[index].file, entries.map((e) => e.file)); // reason: evidence only, a failed look at the file is one of its answers
  }
  amendModel((snapshot) => markEntryMoved(snapshot, entryId));
}

/** The one way to flag a moved file: the ids already reported live here. */
export function useMovedReporter(entriesRef: { current: FileEntry[] }, amendModel: AmendModel) {
  const reportedRef = useRef(new Set<number>());
  return useCallback((id: number, read: unknown) => flagMoved(entriesRef, reportedRef, id, read, amendModel), [entriesRef, amendModel]);
}
