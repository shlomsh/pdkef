import { useMemo } from 'preact/hooks';
import type { FindMatch } from '../lib/find/types.ts';
import { placesLeft } from '../lib/placesLeft.ts';
import type { RedactAction, RedactState } from '../state/redactState.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The places with the same words that nobody has decided on yet, over everything covered or deleted; null when there are none. */
export interface PlacesLeft {
  count: number;
  /** Opens the note at the next of them. */
  show: () => void;
}

const NONE: readonly FindMatch[] = [];

/**
 * PDK-186: what is left, for the Download button and the row under the pages. Only once the pages' text is there, which is
 * when the note under a box can speak too; `seen` is what it could speak of, so the Saved message does not say it again.
 */
export default function usePlacesLeft({ state, dispatch, editing, findKit: { find } }: {
  state: RedactState;
  dispatch: (action: RedactAction) => void;
  editing: Pick<RedactEditing, 'deleteTool'>;
  findKit: RedactFind;
}): { left: PlacesLeft | null; seen: readonly FindMatch[] } {
  const { elements, history: { past } } = state.edits;
  const { pages, measure } = find;
  const { deletableObjects, markedForDeletionIds } = editing.deleteTool;
  const { skippedPlaces } = state;
  const view = useMemo(
    () => pages && placesLeft({ elements, past, pages, skipped: skippedPlaces, pieces: deletableObjects, deletedIds: markedForDeletionIds, measure }),
    [elements, past, pages, skippedPlaces, deletableObjects, markedForDeletionIds, measure],
  );
  const next = view?.left[0];
  return {
    seen: view?.seen ?? NONE,
    left: view && next ? {
      count: view.left.length,
      show: () => {
        find.setOpen(false);
        dispatch({ type: 'PLACES_RESUMED', markId: next.markId });
        dispatch({ type: 'PLACE_REACHED', id: next.place.id });
      },
    } : null,
  };
}
