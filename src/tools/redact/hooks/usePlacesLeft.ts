import { useMemo, useRef } from 'preact/hooks';
import { placeLookup, placesLeft, type PlaceLookup } from '../lib/placesLeft.ts';
import { MAX_PAGES } from '../lib/find/picturePlaces.ts';
import type { Uncounted } from '../lib/checkHold.ts';
import { copyOf, isSaving } from '../lib/saveStep.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import useQuiet from './useQuiet.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The places with the same words that nobody has decided on yet, over everything covered or deleted; null when there are none. */
export interface PlacesLeft {
  count: number;
  ids: readonly string[];
  /** Opens the note at the next of them. */
  show: () => void;
}

interface Edits {
  elements: RedactState['edits']['elements'];
  past: RedactState['edits']['history']['past'];
  deletedIds: RedactEditing['deleteTool']['markedForDeletionIds'];
  pieces: RedactEditing['deleteTool']['deletableObjects'];
}

/** The marks as they were when the person last stopped changing them. A press that acts on the count or the note goes by `live`, or calls `settle` first. */
export interface QuietEdits extends Edits {
  live: Edits;
  settle: () => void;
}

/**
 * What the note under a box and the count on Download go by. Three things count at once: a mark just made in a file
 * that is not long, once, whose controls wait to know if the note takes them in; an answer given in the note; and
 * everything there is when a save starts or asks.
 */
export function useQuietEdits({ asking, edits: { elements, history: { past } }, places, save, document: { pdfDocument, numPages } }: RedactState, { deleteTool: { markedForDeletionIds: deletedIds, deletableObjects: pieces } }: Pick<RedactEditing, 'deleteTool'>): QuietEdits {
  const edits = useMemo(() => ({ elements, past, deletedIds, pieces }), [elements, past, deletedIds, pieces]);
  const answered = places !== null && places.currentId !== null && past[0]?.operation === 'add';
  const isNew = (known: Edits) => numPages <= MAX_PAGES && places?.offering === true && !known.elements.some(({ id }) => id === places.markId);
  const [quiet, settle] = useQuiet(edits, { of: pdfDocument, now: (known) => answered || asking !== null || isSaving(save) || isNew(known) });
  return { ...quiet, live: edits, settle };
}

/** What the count and the note read about the words, read once for both. */
export function usePlaceLookup({ find: { pages, measure } }: RedactFind): PlaceLookup | null {
  return useMemo(() => pages && placeLookup(pages, measure), [pages, measure]);
}

type Open = ReturnType<typeof placesLeft>['left'][number];

/**
 * PDK-186: what is left, for the number on Download and the note after it. Only once the pages' text is there, which is
 * when the note under a box can speak too. `uncounted` is what nobody had counted when the last copy was asked for: all
 * of it where the text was not there yet, and otherwise the few places no note can go to. The check of the copy says
 * nothing about the rest.
 */
export default function usePlacesLeft({ state, dispatch, quiet, findKit: { find }, lookup }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  quiet: QuietEdits;
  findKit: RedactFind;
  lookup: PlaceLookup | null;
}): { left: PlacesLeft | null; leftNow: () => PlacesLeft | null; uncounted: Uncounted } {
  const { pages, measure } = find;
  const { skippedPlaces } = state;
  const { elements, past, deletedIds, pieces } = quiet;
  const look = (edits: Edits) => pages && lookup && placesLeft({ elements: edits.elements, past: edits.past, pieces: edits.pieces, deletedIds: edits.deletedIds, pages, skipped: skippedPlaces, lookup, measure });
  const found = useMemo(() => look(quiet), [elements, past, pages, skippedPlaces, pieces, deletedIds, lookup, measure]);
  const uncounted = useRef<Uncounted>('all');
  // As of the first moment of the save, which already has the last marks: words read later were not told about in time.
  const inSave = isSaving(state.save) || copyOf(state.save) !== null;
  const latched = useRef(false);
  if (!inSave || !latched.current) uncounted.current = found?.uncounted ?? 'all';
  latched.current = inSave;
  const goTo = ({ markId, place }: Open) => {
    find.setOpen(false);
    dispatch({ type: 'PLACES_RESUMED', markId });
    dispatch({ type: 'PLACE_REACHED', id: place.id, summons: {} });
  };
  const leftOf = (open: readonly Open[] | undefined): PlacesLeft | null => (open?.length ? {
    count: open.length,
    ids: open.map(({ place }) => place.id),
    show: () => {
      quiet.settle();
      const [next] = look(quiet.live)?.left ?? [];
      if (next) goTo(next);
    },
  } : null);
  return {
    uncounted: uncounted.current,
    left: leftOf(found?.left),
    /** For a press that decides on it: with the marks as they are, not as they were a moment ago. */
    leftNow: () => leftOf(look(quiet.live)?.left),
  };
}
