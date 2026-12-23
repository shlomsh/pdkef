import { useMemo, useRef, useState, useEffect } from 'preact/hooks';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { uniqueId } from '#editor/model/ids.ts';
import type { PlaceHistoryEntry } from '#editor/model/actionHistory.ts';
import { checkBoxesFromElements } from '../lib/check/checkBoxes.ts';
import { removedMessage, type InPlaceFinding } from '../lib/check/checkCopy.ts';
import { deletedTerms } from '../lib/check/deletedTerms.ts';
import { uncoveredMatches } from '../lib/find/findMatches.ts';
import type { CheckTerm, SavedPlace } from '../lib/check/types.ts';
import type { CheckGate } from '../lib/checkGate.ts';
import { coverStyleOf, deleteRepeats, fixPlan, markOwners, repeatsInSight, withoutSeen, type CoverStyle } from '../lib/checkHold.ts';
import type { UseDeleteToolResult } from './useDeleteTool.ts';
import type { SearchablePage } from '../lib/find/findMatches.ts';
import type { MeasureText } from '../lib/find/matchBoxes.ts';
import type { CheckOutcome } from '../lib/check/runCheck.ts';
import type { RedactElement } from '../lib/redactElements.ts';
import type { FindMatch } from '../lib/find/types.ts';
import { describeDetails } from '../lib/details/describeDetails.ts';
import type { DetailEdits } from '../lib/detailEdits.js';
import { selectRemovedPlaces, type HeldAction, type RedactAction, type RedactState, type SavedExport } from '../state/redactState.ts';
import { useDocumentDetails } from './details/useDocumentDetails.ts';
import useSavedFileCheck, { traceLocale } from './useSavedFileCheck.ts';
import type { ExportOverrides } from './useRedactExport.ts';
import type { RedactFind } from './useRedactFind.ts';

/** PDK-179: the person's own cover for a phrase (Blur, Blackout or Whiteout), or none for the find bar's. */
function ownCoverFor(original: SearchablePage[], elements: readonly RedactElement[]) {
  const owners = markOwners(original, elements);
  return (term: CheckTerm) => {
    const owner = owners.get(term.label);
    return owner ? coverStyleOf(owner) ?? undefined : undefined;
  };
}

/**
 * PDK-179: Fix it, worked out from the check on screen: a box over each word on its page, as "Add a box over it"
 * makes, in the person's own cover for that phrase, and each place taken out, as Remove it does. `complete` is
 * false when part of what was found is not something a box or a removal answers (a box not solid, a page of the
 * wrong shape, a detail left).
 */
function planFixOf(outcome: CheckOutcome, detailsSurvived: number, elements: readonly RedactElement[], measure: MeasureText | undefined, deleteTool: FixDeleteTool) {
  const plan = fixPlan(outcome, detailsSurvived);
  const { original } = outcome.context;
  const coverFor = ownCoverFor(original, elements);
  const checkBoxes = checkBoxesFromElements(elements);
  // A Delete repeat is deleted the same way where the file stores it as its own piece; the rest is pointed at.
  const { pieces, pointAt, boxed } = deleteRepeats(plan.cover, deleteTool.deletableObjects, deleteTool.markedForDeletionIds);
  const styles = new Map<FindMatch, CoverStyle | undefined>();
  for (const { term, pageIndex } of boxed) {
    const style = coverFor(term);
    for (const match of uncoveredMatches(original.filter((page) => page.text.pageIndex === pageIndex), term.finder, checkBoxes, measure)) styles.set(match, style);
  }
  const matches = [...styles.keys()];
  const answered = plan.complete && matches.length >= boxed.length;
  return {
    matches, styleOf: (match: FindMatch) => styles.get(match), places: plan.places, pieces, pointAt,
    /** Part of what was found is something no box, removal or deletion answers (a box not solid, a detail left). */
    otherGaps: !answered,
    complete: answered && pointAt.length === 0,
  };
}

/**
 * PDK-204: the repeats in plain sight in a copy that went out, and how they can be hidden: in the person's own way,
 * after which the file is saved again as Remove it does. A repeat inside a longer deleted line is told about, with
 * nothing to press (`hide` is null). One the note could tell about while they covered (`seen`) is not said again (PDK-186).
 */
function savedRepeats({ finish, document }: RedactState, { state: check, detailsSurvived }: ReturnType<typeof useSavedFileCheck>, seen: readonly FindMatch[], planFix: (outcome: CheckOutcome) => ReturnType<typeof planFixOf>) {
  const saved = finish.exportedForHandoff !== null && !finish.held && document.status === 'editing';
  const outcome = saved && check.status === 'done' ? withoutSeen(check.outcome, seen) : null;
  const found = outcome ? repeatsInSight(outcome, detailsSurvived.length) : [];
  if (!outcome || found.length === 0) return { repeats: null, plan: null };
  const plan = planFix(outcome);
  const hide = plan.matches.length ? 'cover' as const : plan.pieces.length ? 'remove' as const : null;
  return { repeats: { found, hide }, plan };
}

type FixDeleteTool = Pick<UseDeleteToolResult, 'deletableObjects' | 'markedForDeletionIds' | 'markObjects'>;

/**
 * What the file says about itself (RED-59) with the sheet that edits it, the check
 * of each saved export (RED-17), and the re-save that Remove it and closing the
 * sheet run through the normal export (RED-60, RED-25).
 */
export default function useRedactDetails({ state, dispatch, setAnnouncement, fileBytes, findKit, deleteTool, seen, handleSavePdf, checkGate, makeChecked }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  fileBytes: ArrayBuffer | null;
  findKit: RedactFind;
  /** PDK-179: Fix it deletes a Delete repeat the way the person did. */
  deleteTool: FixDeleteTool;
  /** PDK-186: the places the note could tell about (usePlacesLeft.ts). */
  seen: readonly FindMatch[];
  handleSavePdf: (mode: 'download' | 'share', overrides?: ExportOverrides) => Promise<boolean>;
  /** PDK-179: the export asks the check through this before the copy leaves the page. */
  checkGate: CheckGate;
  /** PDK-179: Fix it's export: made and checked, delivered by the export that was held. */
  makeChecked: (overrides: ExportOverrides, heldAs: HeldAction) => Promise<SavedExport | null>;
}) {
  const t = useRedactMessages();
  const { elements, documentRevision } = state.edits;
  const { pdfDocument } = state.document;
  const { exportedForHandoff, removing } = state.finish;
  const { find, redactMatches } = findKit;

  // RED-17: the check of each saved export. Every page with a box is saved
  // as a picture, with no text layer at all (redact.js), so those are the
  // pages text search can't see.
  const checkBoxes = checkBoxesFromElements(elements);
  // RED-59: what the file says about itself, as it was opened.
  const traces = useDocumentDetails(fileBytes, pdfDocument !== null, () => dispatch({ type: 'PICTURES_ONLY_DETECTED' }));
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
    saved: exportedForHandoff?.blob ?? null,
    boxes: checkBoxes,
    deletedWords: deletedTerms(elements),
    picturePages: [...new Set(checkBoxes.map((box) => box.pageIndex))].sort((a, b) => a - b),
    measure: find.measure,
  });
  const coverFromCheck = (term: CheckTerm, pageIndex: number) => {
    if (savedCheck.state.status !== 'done') return;
    const { original } = savedCheck.state.outcome.context;
    const style = ownCoverFor(original, elements)(term);
    redactMatches(uncoveredMatches(original.filter((page) => page.text.pageIndex === pageIndex), term.finder, checkBoxes, find.measure), () => style);
  };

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

  // A Remove it run that a later one replaced must not settle the later one's busy state.
  const removalRef = useRef(0);
  const reexport = async (change: () => void, overrides: ExportOverrides, note?: string) => {
    if (removing || savedCheck.state.status !== 'done' || !exportedForHandoff) return;
    const mine = ++removalRef.current;
    dispatch({ type: 'REMOVE_STARTED' });
    try {
      if ((await afterEdit(change, (fresh) => fresh.handleSavePdf('download', overrides))) && note) dispatch({ type: 'REMOVAL_NOTED', note });
    } finally {
      if (removalRef.current === mine) dispatch({ type: 'REMOVE_SETTLED' });
    }
  };

  const placeEntry = (place: SavedPlace): PlaceHistoryEntry => ({
    id: uniqueId(),
    type: 'place',
    operation: 'remove-place',
    place,
    pageIndex: place.pageIndex ?? 0,
    description: removedMessage(place, t).replace(` ${t.check.removedDone}`, '').replace(/\.$/, ''),
    timestamp: Date.now(),
  });

  // RED-25: Remove it.
  const removeFromCheck = async (finding: InPlaceFinding) => {
    if (savedCheck.state.status !== 'done') return;
    const place = savedCheck.state.outcome.context.saved.places[finding.placeIndex];
    if (!place) return;
    const entry = placeEntry(place);
    await reexport(
      () => dispatch({ type: 'PLACE_REMOVED', entry }),
      { removedPlaces: [place, ...selectRemovedPlaces(state)] },
      removedMessage(place, t),
    );
  };

  const planFor = (outcome: CheckOutcome) => planFixOf(outcome, savedCheck.detailsSurvived.length, elements, find.measure, deleteTool);
  const planFix = () => (savedCheck.state.status === 'done' ? planFor(savedCheck.state.outcome) : null);
  const fixable = savedCheck.state.status === 'done' && state.finish.held !== null ? planFix() : null;
  /** Does the plan as one edit, then makes and checks the file again; the export that was held delivers the result. */
  const fixHeld = (heldAs: HeldAction): Promise<SavedExport | null> => {
    const plan = planFix();
    if (!plan || (plan.matches.length === 0 && plan.places.length === 0 && plan.pieces.length === 0)) return Promise.resolve(null);
    return afterEdit(() => {
      redactMatches(plan.matches, plan.styleOf);
      deleteTool.markObjects(plan.pieces);
      for (const place of plan.places) dispatch({ type: 'PLACE_REMOVED', entry: placeEntry(place) });
    }, (fresh) => fresh.makeChecked({ removedPlaces: [...[...plan.places].reverse(), ...selectRemovedPlaces(state)] }, heldAs));
  };

  const { repeats, plan: hidePlan } = useMemo(() => savedRepeats(state, savedCheck, seen, planFor), [seen, state.finish, state.document.status, elements, savedCheck.state, savedCheck.detailsSurvived, deleteTool.deletableObjects]);
  const hideRepeats = () => reexport(() => {
    redactMatches(hidePlan!.matches, hidePlan!.styleOf);
    deleteTool.markObjects(hidePlan!.pieces);
  }, {});

  // RED-59: closing the sheet commits what changed in it. An existing export
  // is made again with the new details; otherwise the commit only saves the draft.
  const closeDetails = () => {
    setDetailsOpen(false);
    if (JSON.stringify(state.edits.details) === JSON.stringify(detailsAtOpenRef.current)) return;
    const commit = () => dispatch({ type: 'DETAILS_COMMITTED' });
    if (removing || savedCheck.state.status !== 'done' || !exportedForHandoff) { commit(); return; }
    return reexport(commit, { details: state.edits.details });
  };

  return {
    traces, rows, detailsOpen, openDetails, closeDetails, savedCheck, coverFromCheck, removeFromCheck,
    /** PDK-179: whether Fix it can do anything, and whether that answers everything found. */
    fix: fixable && {
      can: fixable.matches.length + fixable.places.length + fixable.pieces.length > 0,
      complete: fixable.complete, otherGaps: fixable.otherGaps, pointAt: fixable.pointAt,
    },
    fixHeld, repeats, hideRepeats,
  };
}

export type RedactDetails = ReturnType<typeof useRedactDetails>;
