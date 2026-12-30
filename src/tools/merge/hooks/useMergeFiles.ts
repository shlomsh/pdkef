import { useCallback, useRef } from 'preact/hooks';
import type { Dispatch } from 'preact/hooks';
import { reportEdit } from '#lib/telemetry/productAnalytics.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { deriveFileKind } from '#lib/handoff/fileKind.js';
import { moveEntry } from '#lib/pages/pageOrder.js';
import { renderThumbnail } from '#lib/pdf/thumbnails.js';
import { formatMessage } from '#lib/text/formatMessage.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { isOutOfMemory } from '#lib/telemetry/outOfMemory.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { watchStep } from '#lib/telemetry/watchdog.ts';
import { readSourceBytes } from '../lib/sourceBytes.ts';
import { isOfflineEngineFailure } from '#lib/pdf/offlineEngineFailure.ts';
import { handOffChunkFailure } from '#lib/app/chunkFailureHandoff.ts';
import { whenReloadCalledOff } from '#lib/appUpdate/updateHolds.ts';
import { inspectPdf, MergeFileError } from '../lib/merge.js';
import { useArrivals } from './useArrivals.ts';
import { useMovedReporter } from './useMovedReporter.ts';
import { recordEnvironment } from '#lib/telemetry/environmentSteps.ts';
import { watchPageSignals } from '#lib/telemetry/stepDiary.ts';
import { reportableCause } from '../lib/reportableCause.ts';
import { toEntry, type FileEntry, type Model, type SortMode } from '../lib/mergeModel.ts';
import {
  applyInspection,
  dropEntry,
  fileIndexForPlanDrop,
  insertReplacing,
  movedEntriesReadded,
  moveEntryTo,
  recordPendingPlanIndexes,
  regroupPlan,
  removeFile,
  settlePendingPlanIndexes,
  sortFiles,
  withFileOrder,
} from '../lib/mergePlan.ts';
import type { MergeAction } from '../state/mergeState.ts';
import type { MergeMessages } from '../messages';

interface Options {
  /** Read at the catch (MEM-44: an engine chunk missing offline is not a bad file, and not reported); a test supplies it. */
  isOnline?: () => boolean;
  /** Read at the catch (PDK-134: a stale-build chunk failure is handed to the reload path); undefined is window. A test supplies it. */
  chunkFailureTarget?: EventTarget;
  model: Model;
  commitModel: (update: (current: Model) => Model) => void;
  amendModel: (update: (snapshot: Model) => Model) => void;
  dispatch: Dispatch<MergeAction>;
  announce: (message: string) => void;
  /** Reads (and clears) where a native file drag last pointed. */
  takeDropPosition: () => { fileIndex: number; planIndex: number };
  t: MergeMessages;
}

// Module-level so the default has one identity: a fresh arrow per render would change inspectEntry's deps every render.
const browserOnline = () => navigator.onLine;

type AmendModel = Options['amendModel'];

const SLOW_ADD_MS = 30_000;

/** Reading or parsing an added file has not answered: a cloud folder still fetching it, a very big file, a slow device. */
class MergeAddFileStalled extends DocumentError {
  constructor(facts: { bytes: number; kind: string; file_index: number; files: number }) {
    super('MergeAddFileStalled', 'adding a file is taking longer than expected', { ...facts, pages: 'unknown' }, { limitMs: SLOW_ADD_MS });
  }
  declare readonly limitMs: number;
}

/** What a report says about one file in the list: its place, size and kind, never its name. */
const placeOf = (entry: FileEntry, list: FileEntry[]) => ({
  bytes: entry.file.size,
  kind: deriveFileKind(entry.file) ?? 'other',
  file_index: list.findIndex((e) => e.id === entry.id),
  files: list.length,
});

/** PDK-169: so a report here says what the device had, and whether the person left or lost the connection. Noted once per page. */
function inspectWatched(entry: FileEntry, list: FileEntry[]) {
  recordEnvironment();
  watchPageSignals();
  let stage = 'read';
  const watch = watchStep('pdf_tool_run', 'stall_add_file', new MergeAddFileStalled(placeOf(entry, list)), undefined, () => ({ stage }));
  // The same read inspectPdf waits for (sourceBytes.ts keeps it).
  // oxlint-disable-next-line landmines/no-silent-catch -- inspectPdf meets the same failure and reports it
  readSourceBytes(entry.file).then(() => { stage = 'parse'; }, () => {});
  return inspectPdf(entry.file).finally(() => watch.done());
}

// An inspection that failed: handed to the reload path (PDK-134), shown offline (MEM-44), or unreadable.
function handleInspectFailure(
  err: unknown,
  entry: FileEntry,
  entriesRef: { current: FileEntry[] },
  amendModel: AmendModel,
  pendingPlanIndexRef: { current: Map<number, number> },
  isOnline: () => boolean,
  chunkFailureTarget: EventTarget | undefined,
  flagEntryMoved: (id: number, read: unknown) => void,
) {
  const { id } = entry;
  // A file the browser can no longer read is the person's to add again, not a damaged one: it keeps its place and says so.
  if (err instanceof MergeFileError && err.reason === 'moved') {
    flagEntryMoved(id, err.cause);
    // Its pages never arrive, so a file dropped on the grid behind it must not wait for them.
    pendingPlanIndexRef.current = settlePendingPlanIndexes(pendingPlanIndexRef.current, id, { pageCount: 0, encrypted: false });
    return;
  }
  // Reported unless protected or with no `%PDF-` at all (reportableCause): a valid PDF the
  // library cannot parse is ours, and only the report can tell it from a broken one.
  const cause = reportableCause(err);
  // PDK-134: online, a stale-build chunk failure reloads the page onto the current build.
  // PDK-158: the file stays in the list until then, so the flush before the reload still sees it; if the
  // reload is called off after all, it goes, as before.
  if (handOffChunkFailure(cause, { online: isOnline(), target: chunkFailureTarget })) {
    pendingPlanIndexRef.current = settlePendingPlanIndexes(pendingPlanIndexRef.current, id, { pageCount: 0, encrypted: false });
    whenReloadCalledOff(() => amendModel((snapshot) => dropEntry(snapshot, id)));
    return;
  }
  const offline = isOfflineEngineFailure(cause, isOnline());
  // The list is read again here: it may have changed while the file was being read.
  if (cause && !offline) reportError('pdf_tool_run', documentFailed('MergeAddFile', cause, { ...placeOf(entry, entriesRef.current), pages: 'unknown' }), 'inspect_pdf');
  amendModel((snapshot) => ({
    ...snapshot,
    entries: snapshot.entries.map((e) => (e.id === id ? { ...e, error: 'unreadable' as const, offline, outOfMemory: isOutOfMemory(cause) } : e)),
  }));
}

const withThumbnail = (snapshot: Model, id: number, thumbnail: FileEntry['thumbnail']): Model => ({
  ...snapshot,
  entries: snapshot.entries.map((e) => (e.id === id ? { ...e, thumbnail } : e)),
});

/**
 * Every way the file list changes: adding, inspecting, removing, reordering
 * and sorting. Document edits go through the history stack: a user edit is a
 * `commit`, a late arrival (a count or thumbnail resolving, files coming in)
 * is an `amend`, so Undo can never take it away. The decisions themselves
 * are pure functions in mergePlan.ts.
 */
export function useMergeFiles({ model, commitModel, amendModel, dispatch, announce, takeDropPosition, t, isOnline = browserOnline, chunkFailureTarget }: Options) {
  const { entries, plan } = model;
  /* MERGE-10: the plan index a file dropped onto the grid wants, recorded per
     new entry and consumed when its page count arrives, because the pages
     cannot be placed before the count is known. The ref only holds the Map;
     every change replaces it with the next one (mergePlan). */
  const pendingPlanIndexRef = useRef(new Map<number, number>());
  const entriesRef = useRef(entries);
  entriesRef.current = entries;
  // One report per moved file, found by the read when it was added.
  const flagEntryMoved = useMovedReporter(entriesRef, amendModel);

  const expectArrival = useArrivals();
  // Everything inspectEntry writes is a late arrival, not a user edit: it is
  // amended into the present and every undo/redo snapshot, so a count or a
  // thumbnail that lands after an edit survives undoing past that edit (and a
  // file removed before its count arrived still gets its pages on Undo).
  const inspectEntry = useCallback((entry: FileEntry) => {
    const landCount = expectArrival('counts');
    const landThumbnail = expectArrival('thumbnails');
    const inspection = inspectWatched(entry, entriesRef.current)
      .then((result) => landCount(() => {
        // Read once, as the pages land: the mapper runs on every snapshot, the bookkeeping must happen exactly once.
        const recorded = pendingPlanIndexRef.current.get(entry.id);
        amendModel((snapshot) => applyInspection(snapshot, entry.id, result, recorded));
        pendingPlanIndexRef.current = settlePendingPlanIndexes(pendingPlanIndexRef.current, entry.id, result);
      }))
      // expected: handleInspectFailure reports it, or hands a stale build's chunk failure to the reload
      .catch((err) => {
        handleInspectFailure(err, entry, entriesRef, amendModel, pendingPlanIndexRef, isOnline, chunkFailureTarget, flagEntryMoved);
        return landCount(); // the report never waits for the group
      });
    // Thumbnails are nice-to-have, not blocking: render as they resolve
    // instead of waiting before the file appears.
    const thumbnail = renderThumbnail(entry.file)
      .then((image) => landThumbnail(() => amendModel((snapshot) => withThumbnail(snapshot, entry.id, image))))
      // expected: the thumbnail is decoration, encrypted or malformed user PDFs fail pdf.js by design
      .catch(() => landThumbnail());
    return Promise.all([inspection, thumbnail]).then(() => undefined);
  }, [amendModel, isOnline, chunkFailureTarget, flagEntryMoved, expectArrival]);

  // Adding files is not an undo step (amend): Undo takes back edits, never a
  // file the person just brought in.
  const insertEntries = useCallback((newEntries: FileEntry[], atIndex: number, replacedIds: number[] = []) => {
    // A moved file the person adds again leaves with its pages, as "Remove it and merge the rest" removes it.
    amendModel((snapshot) => ({ ...snapshot, ...insertReplacing(snapshot, newEntries, atIndex, replacedIds) }));
    // Inspection can fail before the next render: the ref already lists the new files, so a report says which one.
    entriesRef.current = insertReplacing({ entries: entriesRef.current, plan: [] }, newEntries, atIndex, replacedIds).entries;
    for (const entry of newEntries) inspectEntry(entry);
  }, [amendModel, inspectEntry]);

  const addFiles = useCallback((fileList: FileList | File[], options: { force?: boolean; fresh?: boolean } = {}) => {
    const incoming = Array.from(fileList);
    // MERGE-02, MERGE-22: classify through deriveFileKind, which falls back to the
    // extension when a drag source or picker hands over a File with an
    // empty `type` - the exact case Compress already accepts.
    const known = incoming.filter((f) => deriveFileKind(f) !== null);
    const rejected = incoming.filter((f) => deriveFileKind(f) === null);

    // MERGE-07: a file with the same name and size as one already in the
    // list is almost always the same file picked twice; nudge, do not refuse.
    let accepted = known;
    let duplicates: File[] = [];
    if (!options.force) {
      // A moved file is not a copy: adding it again is what the notice asks for.
      duplicates = known.filter((f) => entries.some((e) => e.error !== 'moved' && e.file.name === f.name && e.file.size === f.size));
      accepted = known.filter((f) => !duplicates.includes(f));
    }
    dispatch({ type: 'FILES_OFFERED', rejected: rejected.map((f) => f.name), duplicates });
    if (accepted.length === 0) return;

    const newEntries = accepted.map(toEntry);
    const replacedIds = movedEntriesReadded(entries, accepted);
    // MERGE-07: dropped onto the list, files go where they were dropped;
    // every other route appends.
    const drop = takeDropPosition();
    let atIndex = drop.fileIndex;
    const { planIndex } = drop;
    // MERGE-10: dropped onto the grid, the pages go at that position. At a
    // file boundary the file itself slots in between; inside another file's
    // pages the list appends it and the plan interleaves (pages rearranged).
    if (planIndex >= 0) {
      atIndex = fileIndexForPlanDrop(plan, entries, planIndex);
      pendingPlanIndexRef.current = recordPendingPlanIndexes(pendingPlanIndexRef.current, newEntries.map((e) => e.id), planIndex);
    }
    insertEntries(newEntries, atIndex, replacedIds);
    // DEBT-58: the first files into an empty list are the file arriving, not an edit.
    if (entries.length > 0 && !options.fresh) reportEdit('merge');
    recordAction('add_files');
    announce(newEntries.length === 1 ? t.filesAddedOne : formatMessage(t.filesAddedMany, { count: newEntries.length }));
  }, [entries, plan, insertEntries, dispatch, announce, takeDropPosition, t.filesAddedOne, t.filesAddedMany]);

  // One undo step: the snapshot restores the file and its pages where they
  // were, so a page order rearranged across files survives remove-and-undo.
  const removeEntry = useCallback((id: number) => {
    commitModel((current) => {
      const entry = current.entries.find((e) => e.id === id);
      if (!entry) return current;
      announce(formatMessage(t.fileRemoved, { name: entry.file.name }));
      return { ...current, entries: current.entries.filter((e) => e.id !== id), plan: removeFile(current.plan, id) };
    });
    recordAction('remove_file');
    reportEdit('merge');
  }, [commitModel, announce, t.fileRemoved]);

  // Reordering a file regroups the plan around the new file order (MERGE-09).
  const applyFileReorder = useCallback((oldIndex: number, newIndex: number) => {
    if (oldIndex === newIndex) return;
    commitModel((current) => withFileOrder(current, moveEntryTo(current.entries, oldIndex, newIndex), 'added'));
    recordAction('reorder');
    reportEdit('merge');
  }, [commitModel]);

  const moveFileEntry = useCallback((id: number, delta: number) => {
    commitModel((current) => {
      const next: FileEntry[] = moveEntry(current.entries, id, delta);
      if (next === current.entries) return current;
      const newIndex = next.findIndex((e) => e.id === id);
      const moved = next[newIndex];
      announce(formatMessage(t.fileMovedTo, { name: moved.file.name, position: newIndex + 1, total: next.length }));
      return withFileOrder(current, next, 'added');
    });
    recordAction('reorder');
    reportEdit('merge');
  }, [commitModel, announce, t.fileMovedTo]);

  const onSortChange = useCallback((value: string) => {
    const mode = value as SortMode;
    commitModel((current) => withFileOrder(current, sortFiles(entries, mode), mode));
    announce(t.filesReordered);
    reportEdit('merge');
    recordAction('sort');
  }, [entries, commitModel, announce, t.filesReordered]);

  const resetPageOrder = useCallback(() => {
    commitModel((current) => ({ ...current, plan: regroupPlan(current.plan, current.entries.map((e) => e.id)) }));
    announce(t.filesReordered);
    recordAction('sort');
    reportEdit('merge');
  }, [commitModel, announce, t.filesReordered]);

  /** Forgets files still waiting for a grid position (Clear all, hand-off). */
  const forgetPendingPlanIndexes = useCallback(() => {
    pendingPlanIndexRef.current = new Map();
  }, []);

  return {
    inspectEntry, addFiles, removeEntry, applyFileReorder, moveFileEntry, onSortChange, resetPageOrder, forgetPendingPlanIndexes,
  };
}
