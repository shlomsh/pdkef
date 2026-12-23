import { useMemo, useRef } from 'preact/hooks';
import { placeLookup, placesLeft } from '../lib/placesLeft.ts';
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

/**
 * PDK-186: what is left, for the Download button and the question it asks. Only once the pages' text is there, which is
 * when the note under a box can speak too. `counted` says whether it was there when the last copy was asked for: if so
 * the person has decided on every repeat, and the check of the copy says nothing about them.
 */
export default function usePlacesLeft({ state, dispatch, editing, findKit: { find } }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  editing: Pick<RedactEditing, 'deleteTool'>;
  findKit: RedactFind;
}): { left: PlacesLeft | null; counted: boolean } {
  const { elements, history: { past } } = state.edits;
  const { pages, measure } = find;
  const { deletableObjects, markedForDeletionIds } = editing.deleteTool;
  const { skippedPlaces } = state;
  const lookup = useMemo(() => pages && placeLookup(pages, measure), [pages, measure]);
  const open = useMemo(
    () => pages && lookup && placesLeft({ elements, past, pages, skipped: skippedPlaces, pieces: deletableObjects, deletedIds: markedForDeletionIds, lookup, measure }),
    [elements, past, pages, skippedPlaces, deletableObjects, markedForDeletionIds, lookup, measure],
  );
  const next = open?.[0];
  // Words read only once the copy was being made were not told about in time.
  const counted = useRef(false);
  if (state.document.status !== 'redacting' && state.finish.exportedForHandoff === null) counted.current = open !== null;
  return {
    counted: counted.current,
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
