import { useEffect, useRef } from 'preact/hooks';
import { MergeFileError } from '../lib/merge.js';
import type { FileEntry, Model } from '../lib/mergeModel.ts';
import { markEntryMoved } from '../lib/mergePlan.ts';
import { reportSourceFileGone } from '../lib/sourceFileGone.ts';

type AmendModel = (update: (snapshot: Model) => Model) => void;

/** A file a read found moved or changed: flagged on its entry (its pages stay) and reported once, facts only. */
export function flagMoved(entries: FileEntry[], entryId: number, read: unknown, amendModel: AmendModel) {
  const index = entries.findIndex((e) => e.id === entryId);
  // An entry added this very tick may not be in `entries` yet: it is still flagged, just not reported.
  if (index !== -1) reportSourceFileGone(read, entries[index].file, index, entries.length);
  amendModel((snapshot) => markEntryMoved(snapshot, entryId));
}

/** A merge build that found a file gone flags that entry through the same path inspection and autosave use. */
export function useMovedFiles(entries: FileEntry[], preparedError: Error | null, amendModel: AmendModel) {
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  /** Each build error is acted on once. */
  const handledRef = useRef<Error | null>(null);
  useEffect(() => {
    if (!(preparedError instanceof MergeFileError) || preparedError.reason !== 'moved' || handledRef.current === preparedError) return;
    handledRef.current = preparedError;
    const entry = entriesRef.current[preparedError.fileIndex];
    if (entry && entry.error !== 'moved') flagMoved(entriesRef.current, entry.id, preparedError.cause, amendModel);
  }, [preparedError, amendModel]);
}
