import { useCallback, useEffect, useRef } from 'preact/hooks';
import { MergeFileError } from '../lib/merge.js';
import type { FileEntry, Model } from '../lib/mergeModel.ts';
import { markEntryMoved } from '../lib/mergePlan.ts';
import { reportSourceFileGone, type Doing } from '../lib/sourceFileGone.ts';

type AmendModel = (update: (snapshot: Model) => Model) => void;

/**
 * A file a read found moved or changed: flagged on its entry (its pages stay) and reported once, facts only.
 * The entry is looked up by id in the latest list, and an id already reported is a no-op, so the paths that
 * reach it (inspection, the build, the autosave) give one report whatever order they land in.
 */
function flagMoved(entriesRef: { current: FileEntry[] }, reportedRef: { current: Set<number> }, entryId: number, read: unknown, doing: Doing, amendModel: AmendModel) {
  if (reportedRef.current.has(entryId)) return;
  const entries = entriesRef.current;
  const index = entries.findIndex((e) => e.id === entryId);
  // An entry that is not listed (yet) is still flagged, just not reported, and may be flagged again.
  if (index !== -1) {
    reportedRef.current.add(entryId);
    void reportSourceFileGone(read, entries[index].file, entries.map((e) => e.file), doing); // reason: evidence only, a failed look at the file is one of its answers
  }
  amendModel((snapshot) => markEntryMoved(snapshot, entryId));
}

/** The one way to flag a moved file: the ids already reported live here, shared by every path that finds a file gone. */
export function useMovedReporter(entriesRef: { current: FileEntry[] }, amendModel: AmendModel) {
  const reportedRef = useRef(new Set<number>());
  return useCallback((id: number, read: unknown, doing: Doing) => flagMoved(entriesRef, reportedRef, id, read, doing, amendModel), [entriesRef, amendModel]);
}

/** A merge build that found a file gone flags that entry through the same path inspection and autosave use. */
export function useMovedFiles(entries: FileEntry[], preparedError: Error | null, flagEntryMoved: (id: number, read: unknown, doing: Doing) => void) {
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  /** Each build error is acted on once. */
  const handledRef = useRef<Error | null>(null);
  useEffect(() => {
    if (!(preparedError instanceof MergeFileError) || preparedError.reason !== 'moved' || handledRef.current === preparedError) return;
    handledRef.current = preparedError;
    const entry = entriesRef.current[preparedError.fileIndex];
    if (entry && entry.error !== 'moved') flagEntryMoved(entry.id, preparedError.cause, 'build');
  }, [preparedError, flagEntryMoved]);
}
