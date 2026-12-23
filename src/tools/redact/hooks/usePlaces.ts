import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { coverStyleOf, type CoverStyle } from '../lib/checkHold.ts';
import { termFinder } from '../lib/find/finders.ts';
import { coveredMatchIds } from '../lib/find/findMatches.ts';
import { otherPlaces, overlaps } from '../lib/find/otherPlaces.ts';
import type { FindMatch, PercentBox } from '../lib/find/types.ts';
import { placesNoteView, type PlacesAction, type PlacesNoteView } from '../lib/placesNote.ts';
import { isSettled, nextStop, waitingPlaces, type WalkedPlaces } from '../lib/placesWalk.ts';
import type { RedactBoxElement, RedactElement } from '../lib/redactElements.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** Reading a longer file takes long enough that the note would come after the person has moved on. One Find has read already is ready at once. */
const MAX_PAGES = 50;

export interface PlacesNoteState extends PlacesNoteView {
  /** What the note hangs under: the box, or the words where there is none yet. */
  anchor: PercentBox & { pageIndex: number };
  /** The place waiting for a decision, marked on its page; null once a box hides it. */
  marked: FindMatch | null;
  /** Changes when the note goes to another place. */
  stop: string;
  /** The person came to this box on their own, so the note comes to it and the page stays still. */
  arrives: boolean;
  close: () => void;
  run: (action: PlacesAction) => void;
}

/** Whether the pages' text is wanted for the note: from the first box drawn in a document, and then kept. */
export function useReadForPlaces({ places, document: { pdfDocument, numPages } }: RedactState): boolean {
  const wantedFor = useRef<PDFDocumentProxy | null>(null);
  if (places && numPages <= MAX_PAGES) wantedFor.current = pdfDocument;
  return pdfDocument !== null && wantedFor.current === pdfDocument;
}

/** Offers the note for a box just drawn. In an effect, so the click that ends the drag, which clears the selection, has come and gone. */
export function useOfferPlaces(dispatch: (action: RedactAction) => void) {
  const [drawnId, setDrawnId] = useState<string | null>(null);
  useEffect(() => {
    if (drawnId) dispatch({ type: 'PLACES_OFFERED', markId: drawnId });
  }, [drawnId]);
  return setDrawnId;
}

const isBox = (el: RedactElement): el is RedactBoxElement => el.type === 'blackout' || el.type === 'blur' || el.type === 'whiteout';

/** The drawn box's own look. A Whiteout that follows its page takes each other page's colour, not the first one's (unreadColour.ts). */
function styleElsewhere(mark: RedactBoxElement): CoverStyle | undefined {
  const style = coverStyleOf(mark);
  return style?.type === 'whiteout' && style.colorMode === 'auto' ? { type: 'whiteout', colorMode: 'auto' } : style ?? undefined;
}

/** Around a place's words and the boxes over them. */
function anchorOf(place: FindMatch, boxes: readonly RedactBoxElement[]): PlacesNoteState['anchor'] {
  const over = boxes.filter((box) => box.pageIndex === place.pageIndex && place.boxes.some((part) => overlaps(part, box)));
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
 * and picked up again at any box over words that are in more than one place. Advice only (placesWalk.ts says what ends it).
 */
export default function usePlaces({ state, dispatch, setAnnouncement, editing, findKit }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  setAnnouncement: (message: string) => void;
  editing: Pick<RedactEditing, 'repeatOnEveryPage' | 'undoLast'>;
  findKit: RedactFind;
}): PlacesNoteState | null {
  const t = useRedactMessages();
  const { places: walk } = state;
  const { elements, history } = state.edits;
  const { find, redactMatches } = findKit;
  const { pages, measure } = find;

  const mark = walk ? elements.filter(isBox).find((el) => el.id === walk.markId) : undefined;
  const found = useMemo(() => (mark && pages ? otherPlaces(mark, pages, measure) : null), [mark, pages, measure]);
  const coveredIds = useMemo(
    () => (found && pages ? coveredMatchIds(pages, termFinder(found.phrase), elements.filter(isBox), measure) : new Set<string>()),
    [found, pages, elements, measure],
  );

  const here = walk?.currentId ?? found?.ownId;
  const place = found?.places.find(({ id }) => id === here);
  const selected = elements.find((el) => el.id === state.selection.selectedBoxId);
  const isHere = (box: RedactElement) => isBox(box) && (
    (box === mark && here === found?.ownId) || (box.pageIndex === place?.pageIndex && place.boxes.some((part) => overlaps(part, box)))
  );
  // Find is the other way to do the same thing; with it open there is one list of matches, not two. The box can also have
  // been moved off its words, or be over words that are nowhere else.
  const over = walk !== null && (find.open || !mark || (pages !== null && !found));
  // Another box was picked: the note goes on from there.
  const pickedId = !over && found !== null && selected !== undefined && !isHere(selected) ? selected.id : null;
  const walked: WalkedPlaces | null = walk && found ? { places: found.places, ownId: found.ownId, coveredIds, walk } : null;
  const settled = walked !== null && isSettled(walked);
  useEffect(() => {
    if (over) dispatch({ type: 'PLACES_CLOSED' });
    else if (pickedId) dispatch({ type: 'PLACES_RESUMED', markId: pickedId });
    else if (walk && walk.settled !== settled) dispatch({ type: 'PLACES_SETTLED', settled });
  }, [over, pickedId, walk?.settled, settled]);

  const last = history.past[0]?.type;
  const canUndo = walk?.currentId != null && !walk.checking && (last === 'FIND_AND_REDACT' || last === 'REPEAT_ON_EVERY_PAGE');
  const view = walked && found && !over ? placesNoteView({ ...walked, everyPage: found.everyPage, canUndo, tool: t.toolCopy[mark!.type].button }, t) : null;
  useEffect(() => {
    if (view) setAnnouncement(`${view.text}.`);
  }, [view?.text, walk?.markId, walk?.currentId]);
  if (!view || !walked || !found || !mark || !place || !here) return null;

  const reach = (id: string, more: { skipped?: string; checking?: boolean } = {}) => dispatch({ type: 'PLACE_REACHED', id, ...more });
  const coverWaiting = () => {
    const waiting = new Set(waitingPlaces(walked).map(({ id }) => id));
    cover(found.places.filter(({ id }) => waiting.has(id)));
  };
  const cover = (matches: FindMatch[]) => redactMatches(matches, () => styleElsewhere(mark), { undoChip: false });

  const run = (action: PlacesAction) => {
    switch (action) {
      case 'show': case 'next': {
        const waiting = nextStop(walked);
        if (waiting) return reach(waiting);
        const again = nextStop({ ...walked, walk: { ...walked.walk, checking: true } });
        return again ? reach(again, { checking: true }) : undefined;
      }
      case 'skip': return reach(nextStop(walked, here) ?? here, { skipped: here });
      case 'cover': {
        // Selected, so its handles and controls are there if it needs a nudge.
        const [box] = cover([place]);
        return box && dispatch({ type: 'BOX_SELECTED', id: box.id });
      }
      case 'coverAll': coverWaiting(); return reach(here);
      case 'repeat': editing.repeatOnEveryPage(mark.id); return reach(here);
      case 'back': return reach(found.ownId, { checking: true });
      case 'undo': return editing.undoLast();
      case 'peek': return undefined; // Held, not pressed: PlacesNote wires it to the toolbar's own Peek.
    }
  };

  const boxes = elements.filter(isBox);
  return {
    ...view,
    anchor: here === found.ownId ? mark : anchorOf(place, boxes),
    marked: walk?.currentId == null || coveredIds.has(here) ? null : place,
    // The drawn box's own stop, whichever words it is moved over.
    stop: here === found.ownId ? mark.id : here,
    arrives: walk?.currentId == null,
    close: () => {
      dispatch({ type: 'PLACES_CLOSED' });
      // The next press anywhere on the box, handles and all, is then the one that picks it up again.
      dispatch({ type: 'SELECTION_CLEARED' });
    },
    run,
  };
}
