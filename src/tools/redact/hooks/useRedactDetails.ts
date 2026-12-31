import { useMemo, useRef, useState, useEffect } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { uniqueId } from '#editor/model/ids.ts';
import type { PlaceHistoryEntry } from '#editor/model/actionHistory.ts';
import { checkBoxesFromElements } from '../lib/check/checkBoxes.ts';
import { removedMessage } from '../lib/check/checkCopy.ts';
import { deletedTerms } from '../lib/check/deletedTerms.ts';
import type { SavedPlace } from '../lib/check/types.ts';
import type { CheckGate, ExportResult } from '../lib/checkGate.ts';
import { copyCameOutWrong, type Uncounted } from '../lib/checkHold.ts';
import { planFix } from '../lib/planFix.ts';
import type { UseDeleteToolResult } from './useDeleteTool.ts';
import { describeDetails } from '../lib/details/describeDetails.ts';
import type { DetailEdits } from '../lib/detailEdits.js';
import { copyOf, type HeldAction } from '../lib/saveStep.ts';
import { selectRemovedPlaces, type RedactAction, type RedactState } from '../state/redactState.ts';
import { useDocumentDetails } from './details/useDocumentDetails.ts';
import useSavedFileCheck, { traceLocale } from './useSavedFileCheck.ts';
import type { ExportOverrides } from './useRedactExport.ts';
import type { RedactFind } from './useRedactFind.ts';

/**
 * What the file says about itself (RED-59) with the sheet that edits it, the check
 * of each saved export (RED-17), and the re-save that Fix it and closing the
 * sheet run through the normal export (RED-60).
 */
export default function useRedactDetails({ state, dispatch, setAnnouncement, fileBytes, findKit, deleteTool, uncounted, handleSavePdf, checkGate, makeChecked }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  fileBytes: ArrayBuffer | null;
  findKit: RedactFind;
  /** PDK-179: Fix it deletes a Delete repeat the way the person did. */
  deleteTool: Pick<UseDeleteToolResult, 'deletableObjects' | 'markedForDeletionIds' | 'markObjects'>;
  /** PDK-186: the places in plain sight that were not counted before the copy was made (usePlacesLeft.ts). */
  uncounted: Uncounted;
  handleSavePdf: (mode: 'download' | 'share', overrides?: ExportOverrides) => Promise<unknown>;
  /** PDK-179: the export asks the check through this before the copy leaves the page. */
  checkGate: CheckGate;
  /** PDK-179: Fix it's export: made and checked, delivered by the export that was held. */
  makeChecked: (overrides: ExportOverrides, heldAs: HeldAction) => Promise<ExportResult>;
}) {
  const t = useRedactMessages();
  const { elements, documentRevision } = state.edits;
  const { pdfDocument } = state.document;
  const copy = copyOf(state.save);
  const { find, redactMatches } = findKit;

  // RED-17: the check of each saved export. Every page with a box is saved
  // as a picture, with no text layer at all (redact.js), so those are the
  // pages text search can't see.
  const checkBoxes = checkBoxesFromElements(elements);
  // RED-59: what the file says about itself, as it was opened.
  const traces = useDocumentDetails(fileBytes, pdfDocument !== null, () => dispatch({ type: 'PICTURES_ONLY_DETECTED' }), state.document.numPages);
  const rows = useMemo(() => (traces ? describeDetails(traces, { locale: traceLocale(), now: new Date() }, t) : []), [traces, t]);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsAtOpenRef = useRef<DetailEdits>({});
  const openDetails = () => { detailsAtOpenRef.current = state.edits.details; setDetailsOpen(true); };
  const savedCheck = useSavedFileCheck({
    gate: checkGate,
    pdfDocument,
    originalBytes: fileBytes,
    announce: setAnnouncement,
    detailEdits: state.edits.details,
    detailRows: rows,
    saved: copy?.blob ?? null,
    boxes: checkBoxes,
    deletedWords: deletedTerms(elements),
    picturePages: [...new Set(checkBoxes.map((box) => box.pageIndex))].sort((a, b) => a - b),
    measure: find.measure,
    uncounted,
    skipped: state.skippedPlaces,
  });
  // RED-60: a change that takes something out of the saved file is a history
  // step, and the file is saved again through the normal export (which replays
  // every step). The edit bumps `documentRevision`, whose invalidation effect
  // retires any export begun before the render, so the export starts from an
  // effect declared after it, once the new revision is the current one.
  // `start` gets this render's export functions, which have seen the edit; the ones from before it have not.
  type Exports = { handleSavePdf: typeof handleSavePdf; makeChecked: typeof makeChecked };
  const pendingExportRef = useRef<null | { start: (fresh: Exports) => Promise<unknown>; done: (result: unknown) => void }>(null);
  useEffect(() => {
    const pending = pendingExportRef.current;
    if (!pending) return;
    pendingExportRef.current = null;
    // expected: the export reports its own failures; a rejection here only releases whoever waits on it
    pending.start({ handleSavePdf, makeChecked }).then(pending.done, () => pending.done(null));
  }, [documentRevision]);
  /** Runs `change` (an edit, so the revision moves) and then `start`, once the new revision is the current one. */
  const afterEdit = <T,>(change: () => void, start: (fresh: Exports) => Promise<T>) => new Promise<T | null>((resolve) => {
    pendingExportRef.current = { start, done: resolve as (result: unknown) => void };
    change();
  });

  const placeEntry = (place: SavedPlace): PlaceHistoryEntry => ({
    id: uniqueId(),
    type: 'place',
    operation: 'remove-place',
    place,
    pageIndex: place.pageIndex ?? 0,
    description: removedMessage(place, t).replace(/\.$/, ''),
    timestamp: Date.now(),
  });

  const check = savedCheck.state;
  const survived = savedCheck.detailsSurvived.length;
  const plannedFix = () => (check.status === 'done' ? planFix({
    outcome: check.outcome, detailsSurvived: survived, elements, skipped: state.skippedPlaces, file: deleteTool.deletableObjects, deletedIds: deleteTool.markedForDeletionIds,
  }) : null);
  /** Does the plan as one edit, then makes the file again without what it takes out. */
  const fixThen = <T,>(make: (fresh: Exports, overrides: ExportOverrides) => Promise<T>): Promise<T | null> => {
    const plan = plannedFix();
    if (!plan || (plan.matches.length === 0 && plan.places.length === 0 && plan.pieces.length === 0)) return Promise.resolve(null);
    return afterEdit(() => {
      redactMatches(plan.matches, plan.styleOf);
      deleteTool.markObjects(plan.pieces);
      for (const place of plan.places) dispatch({ type: 'PLACE_REMOVED', entry: placeEntry(place) });
    }, (fresh) => make(fresh, { removedPlaces: [...[...plan.places].reverse(), ...selectRemovedPlaces(state)] }));
  };
  /** The export that was held delivers the result. */
  const fixHeld = (heldAs: HeldAction): Promise<ExportResult> => fixThen((fresh, overrides) => fresh.makeChecked(overrides, heldAs));
  /** For a copy that is already saved: another one, saved the same way. */
  const fixSaved = (mode: 'download' | 'share') => fixThen((fresh, overrides) => fresh.handleSavePdf(mode, overrides));

  const fixCounts = ({ matches, places, pieces }: NonNullable<ReturnType<typeof plannedFix>>) => ({ places: places.length, covers: matches.length, pieces: pieces.length });

  /** The words the check found in the copy that was saved, for the note beside it; null when there are none, or when it was stopped over them first. */
  const wordsInSaved = () => {
    if (state.save.at !== 'saved' || check.status !== 'done' || copyCameOutWrong(check.outcome, survived) || check.outcome.results.every(({ findings }) => findings.length === 0)) return null;
    return { outcome: check.outcome, fix: fixCounts(plannedFix()!) };
  };

  /** The copy the check stopped before it left the page: what for, and what Fix it can do about it. Null when none is. */
  const heldCopy = () => {
    if (state.save.at !== 'held' || check.status !== 'done') return null;
    const plan = plannedFix()!;
    return {
      action: state.save.action, outcome: check.outcome, survived: savedCheck.detailsSurvived,
      /** The copy itself came out wrong: a warning (RedactHold), where words left somewhere are a question (useSaveAsk). */
      wrong: copyCameOutWrong(check.outcome, survived),
      fix: { counts: fixCounts(plan), otherGaps: plan.otherGaps, pointAt: plan.pointAt },
    };
  };

  // RED-59: closing the sheet commits what changed in it. An existing export
  // is made again with the new details; otherwise the commit only saves the draft.
  const closeDetails = () => {
    setDetailsOpen(false);
    if (JSON.stringify(state.edits.details) === JSON.stringify(detailsAtOpenRef.current)) return;
    const commit = () => dispatch({ type: 'DETAILS_COMMITTED' });
    if (check.status !== 'done' || !copy) { commit(); return; }
    return afterEdit(commit, (fresh) => fresh.handleSavePdf('download', { details: state.edits.details }));
  };

  return { traces, rows, detailsOpen, openDetails, closeDetails, savedCheck, held: heldCopy(), fixHeld, wordsInSaved: wordsInSaved(), fixSaved };
}

export type RedactDetails = ReturnType<typeof useRedactDetails>;
