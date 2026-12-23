import { useMemo, useRef } from 'preact/hooks';
import { placeLookup, placesLeft, type PlaceLookup } from '../lib/placesLeft.ts';
import type { Uncounted } from '../lib/checkHold.ts';
import { copyOf, isSaving } from '../lib/saveStep.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The places with the same words that nobody has decided on yet, over everything covered or deleted; null when there are none. */
export interface PlacesLeft {
  count: number;
  ids: readonly string[];
  /** Opens the note at the next of them. */
  show: () => void;
}

/** What the count and the note read about the words, read once for both. */
export function usePlaceLookup({ find: { pages, measure } }: RedactFind): PlaceLookup | null {
  return useMemo(() => pages && placeLookup(pages, measure), [pages, measure]);
}

/**
 * PDK-186: what is left, for the Download button and the question it asks. Only once the pages' text is there, which is
 * when the note under a box can speak too. `uncounted` is what the last copy was asked for without a question about: all
 * of it where the text was not there yet, and otherwise the few places no note can go to. The check of the copy says
 * nothing about the rest.
 */
export default function usePlacesLeft({ state, dispatch, editing, findKit: { find }, lookup }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  editing: Pick<RedactEditing, 'deleteTool'>;
  findKit: RedactFind;
  lookup: PlaceLookup | null;
}): { left: PlacesLeft | null; uncounted: Uncounted } {
  const { elements, history: { past } } = state.edits;
  const { pages, measure } = find;
  const { deletableObjects, markedForDeletionIds } = editing.deleteTool;
  const { skippedPlaces } = state;
  const found = useMemo(
    () => pages && lookup && placesLeft({ elements, past, pages, skipped: skippedPlaces, pieces: deletableObjects, deletedIds: markedForDeletionIds, lookup, measure }),
    [elements, past, pages, skippedPlaces, deletableObjects, markedForDeletionIds, lookup, measure],
  );
  const open = found?.left;
  const next = open?.[0];
  // Words read only once the copy was being made were not told about in time.
  const uncounted = useRef<Uncounted>('all');
  if (!isSaving(state.save) && copyOf(state.save) === null) uncounted.current = found?.uncounted ?? 'all';
  return {
    uncounted: uncounted.current,
    left: open && next ? {
      count: open.length,
      ids: open.map(({ place }) => place.id),
      show: () => {
        find.setOpen(false);
        dispatch({ type: 'PLACES_RESUMED', markId: next.markId });
        dispatch({ type: 'PLACE_REACHED', id: next.place.id, summons: {} });
      },
    } : null,
  };
}
