import { useEffect, useRef } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { overlaps } from '../lib/find/otherPlaces.ts';
import type { FindMatch, PercentBox } from '../lib/find/types.ts';
import { noteEnding, placesNoteView, type NoteEnding, type PlacesAction, type PlacesNoteView } from '../lib/placesNote.ts';
import { isSettled, nextStop, waitingPlaces, type WalkedPlaces } from '../lib/placesWalk.ts';
import type { PlaceLookup } from '../lib/placesLeft.ts';
import type { QuietEdits } from './usePlacesLeft.ts';
import { isCover, isStroke, type RedactElement } from '../lib/redactElements.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import { MAX_PAGES } from '../lib/find/picturePlaces.ts';
import usePlacesOf from './usePlacesOf.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The words the note is asking about and, after a deletion, everything that would go with them. */
export type MarkedPlace = Pick<FindMatch, 'pageIndex' | 'boxes'> & { going: PercentBox[] };

export interface PlacesNoteState extends PlacesNoteView {
  /** What the note hangs under: the box, or the words where there is none yet. */
  anchor: PercentBox & { pageIndex: number };
  /** The place waiting for a decision, marked on its page; null once a box hides it. */
  marked: MarkedPlace | null;
  /** Changes when the note goes to another place. */
  stop: string;
  /** The person came to this box on their own, so the note comes to it and the page stays still. */
  arrives: boolean;
  /** New each time the note is asked for from outside it, so it travels there even if it did not move. */
  summons?: object;
  ending: NoteEnding;
  close: () => void;
  run: (action: PlacesAction) => void;
}

/** Whether the pages' text is wanted for the note: from the first box in a document, drawn or brought back, and then kept. */
export function useReadForPlaces({ places, edits: { elements }, document: { pdfDocument, numPages } }: RedactState): boolean {
  const wantedFor = useRef<PDFDocumentProxy | null>(null);
  if ((places || elements.length > 0) && numPages <= MAX_PAGES) wantedFor.current = pdfDocument;
  return pdfDocument !== null && wantedFor.current === pdfDocument;
}

/** Offers the note for a mark just made: a box, a brush stroke, a deletion. In an effect, so the click that ends it, which clears the selection, has come and gone. */
export function useOfferPlaces({ drawnId, state: { places, edits: { elements } }, dispatch, lookup }: {
  drawnId: string | null;
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  lookup: PlaceLookup | null;
}) {
  useEffect(() => {
    if (drawnId === null) return;
    // Painting takes several strokes: a touch-up over nothing worth asking about leaves an open note as it is.
    const mark = elements.find(({ id }) => id === drawnId);
    if (places && lookup && mark && isStroke(mark) && !lookup.around(mark)) return;
    dispatch({ type: 'PLACES_OFFERED', markId: drawnId });
  }, [drawnId]);
}

/** Around a place's words and what is over them. */
function anchorOf(place: FindMatch, over: readonly PercentBox[]): PlacesNoteState['anchor'] {
  const all: PercentBox[] = [...place.boxes, ...over];
  const left = Math.min(...all.map((box) => box.left));
  const top = Math.min(...all.map((box) => box.top));
  return {
    pageIndex: place.pageIndex, left, top,
    width: Math.max(...all.map((box) => box.left + box.width)) - left,
    height: Math.max(...all.map((box) => box.top + box.height)) - top,
  };
}

/**
 * PDK-227: the note under a box, about the same words elsewhere, and the way through them. Offered when the box is drawn,
 * and picked up again at any box over words that are in more than one place. After a deletion it is the same note, about the
 * same phrase to delete (usePlacesOf.ts). Advice only (placesWalk.ts says what ends it).
 */
export default function usePlaces({ state, quiet, dispatch, setAnnouncement, fileBytes, editing, findKit, lookup }: {
  state: RedactState;
  quiet: QuietEdits;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  fileBytes: ArrayBuffer | null;
  editing: Pick<RedactEditing, 'repeatOnEveryPage' | 'undoLast' | 'deleteTool'>;
  findKit: RedactFind;
  lookup: PlaceLookup | null;
}): PlacesNoteState | null {
  const t = useRedactMessages();
  const { places: walk, quietPlaces } = state;
  const { elements, history } = state.edits;
  const { find } = findKit;

  const mark = walk ? elements.find((el) => el.id === walk.markId) : undefined;
  const { found, reading } = usePlacesOf({ markId: walk?.markId ?? null, state, quiet, fileBytes, editing, findKit, lookup });

  const here = walk?.currentId ?? found?.ownId;
  const place = found?.places.find(({ id }) => id === here);
  const selected = elements.find((el) => el.id === state.selection.selectedBoxId);
  const isOver = (box: RedactElement, at: FindMatch | undefined) => isCover(box) && box.pageIndex === at?.pageIndex && at.boxes.some((part) => overlaps(part, box));
  const isHere = (box: RedactElement) => isOver(box, place) || (box === mark && isCover(box) && here === found?.ownId);
  // Find is the other way to do the same thing; with it open there is one list of matches, not two. The box can also have
  // been moved off its words, or be over words that are nowhere else.
  const over = walk !== null && (find.open || !mark || (!reading && !found));
  // Another box was picked: the note goes on from there.
  const pickedId = !over && found !== null && selected !== undefined && !isHere(selected) ? selected.id : null;
  const walked: WalkedPlaces | null = walk && found ? { places: found.places, ownId: found.ownId, coveredIds: found.doneIds, skippedIds: found.skippedIds, walk } : null;
  const settled = walked !== null && isSettled(walked);
  useEffect(() => {
    const resumeAt = (markId: string) => dispatch(quietPlaces.includes(markId) ? { type: 'PLACES_CLOSED' } : { type: 'PLACES_RESUMED', markId });
    // Nothing to say about the last box, but one was selected while its page was being read.
    if (over && !find.open && selected && selected !== mark && isCover(selected)) resumeAt(selected.id);
    else if (over) dispatch({ type: 'PLACES_CLOSED' });
    else if (pickedId) resumeAt(pickedId);
    else if (walk && walk.settled !== settled) dispatch({ type: 'PLACES_SETTLED', settled });
  }, [over, pickedId, walk?.markId, walk?.settled, settled]);

  const [step] = history.past;
  const last = step?.type;
  // The mark's own step is the person's, not the note's: for a deletion both are the same kind.
  const isOwn = step?.operation === 'add' && step.elements.some(({ element }) => element.id === walk?.markId);
  const canUndo = walk?.currentId != null && !walk.checking && !isOwn && (last === 'FIND_AND_REDACT' || last === 'REPEAT_ON_EVERY_PAGE' || last === 'ADD_DELETE');
  const view = walked && found && !over ? placesNoteView({ ...walked, everyPage: found.everyPage, canUndo, tool: found.tool, alone: found.alone }, t) : null;
  useEffect(() => {
    if (view) setAnnouncement(`${view.text}.`);
  }, [view?.text, walk?.markId, walk?.currentId]);
  if (!view || !walked || !found || !mark || !place || !here) return null;

  const reach = (id: string, more: { skipped?: string; checking?: boolean } = {}) => dispatch({ type: 'PLACE_REACHED', id, ...more });
  const waitingIds = waitingPlaces(walked).map(({ id }) => id);

  const run = (action: PlacesAction) => {
    // The box was moved or stretched a moment ago: the first press shows what is under it now, and acts on nothing else.
    const isStale = quiet.elements.find(({ id }) => id === mark.id) !== mark;
    if (isStale && (action === 'cover' || action === 'coverAll')) return quiet.settle();
    switch (action) {
      case 'show': case 'next': {
        const waiting = nextStop(walked);
        if (waiting) return reach(waiting);
        const again = nextStop({ ...walked, walk: { ...walked.walk, checking: true } });
        return again ? reach(again, { checking: true }) : undefined;
      }
      case 'skip': return reach(nextStop(walked, here) ?? here, { skipped: here });
      case 'cover': {
        found.apply([place]);
        // One press a place: on to the next one waiting. Clicking a box comes back to it, to nudge it.
        const onward = walked.walk.checking ? null : nextStop(walked, here);
        return onward ? reach(onward) : undefined;
      }
      case 'coverAll': found.apply(found.places.filter(({ id }) => waitingIds.includes(id))); return reach(here);
      case 'repeat': editing.repeatOnEveryPage(mark.id); return reach(here);
      case 'back': return reach(found.ownId, { checking: true });
      case 'undo': return editing.undoLast();
      case 'peek': return undefined; // Held, not pressed: PlacesNote wires it to the toolbar's own Peek.
    }
  };

  return {
    ...view,
    anchor: here === found.ownId ? mark : anchorOf(place, found.around(place)),
    marked: walk?.currentId == null || found.doneIds.has(here) ? null : { pageIndex: place.pageIndex, boxes: place.boxes, going: found.going(place) },
    // The drawn box's own stop, whichever words it is moved over.
    stop: here === found.ownId ? mark.id : here,
    arrives: walk?.currentId == null,
    summons: walk?.summons,
    ending: noteEnding(walked, t),
    // The places still waiting are let go, so Download does not ask about them. No box over these words brings the note
    // back; a selected one keeps its controls.
    close: () => {
      if (waitingIds.length > 0) dispatch({ type: 'PLACES_LET_GO', ids: waitingIds });
      dispatch({ type: 'PLACES_CLOSED', at: elements.filter((el) => el === mark || found.places.some((one) => isOver(el, one))).map(({ id }) => id) });
    },
    run,
  };
}
