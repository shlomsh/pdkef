import { useMemo } from 'preact/hooks';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { coverStyleOf, styleElsewhere } from '../lib/lastCover.ts';
import { deletionsTogether, phrasePlaces } from '../lib/find/deletedPlaces.ts';
import { hasWordsUnder, overlaps, type PlacesAround } from '../lib/find/otherPlaces.ts';
import { picturePlaces, readsPictures } from '../lib/find/picturePlaces.ts';
import type { FindMatch, PercentBox } from '../lib/find/types.ts';
import type { PlaceLookup } from '../lib/placesLeft.ts';
import type { QuietEdits } from './usePlacesLeft.ts';
import { isCover, isDeleteElement } from '../lib/redactElements.ts';
import { isCoveredState, placeStates } from '../lib/placeState.ts';
import type { RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import usePictures from './usePictures.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The places the note goes through, and what doing the same there is: a box like the first one, or a deletion. */
interface PlacesOf {
  places: FindMatch[];
  ownId: string;
  everyPage: boolean;
  /** Covered, or deleted: what the walk is about. */
  doneIds: ReadonlySet<string>;
  skippedIds: ReadonlySet<string>;
  /** The toolbar's name for it. */
  tool: string;
  /** Only after a deletion (placesNote.ts). */
  alone?: ReadonlySet<string>;
  /** What is on the page over a place: the boxes there, or the pieces a deletion takes out. */
  around: (place: FindMatch) => PercentBox[];
  /** Everything a deletion at a place would take off its page. */
  going: (place: FindMatch) => PercentBox[];
  /** Does the same at `places`, as one step. */
  apply: (places: FindMatch[]) => void;
}

/** How far past a picture its box goes, in percent of the page: its edge is often between two pixels, and would show as a line. */
const EDGE = 0.3;
const withEdge = (place: FindMatch): FindMatch => ({
  ...place,
  boxes: place.boxes.map(({ left, top, width, height }) => {
    const [x, y] = [Math.max(0, left - EDGE), Math.max(0, top - EDGE)];
    return { left: x, top: y, width: Math.min(100, left + width + EDGE) - x, height: Math.min(100, top + height + EDGE) - y };
  }),
});

/** Without the places already dealt with the other way: words that are deleted need no box, and covered ones no deletion. */
function without<T extends { places: FindMatch[]; ownId: string }>(found: T, gone: (place: FindMatch) => boolean): T | null {
  const places = found.places.filter((place) => !gone(place));
  return places.length > 1 && places.some(({ id }) => id === found.ownId) ? { ...found, places } : null;
}

const idsWhere = (places: readonly FindMatch[], holds: (place: FindMatch) => boolean): ReadonlySet<string> => new Set(places.filter(holds).map(({ id }) => id));

/** `found` is null when what the mark `markId` is over is nowhere else, or, while `reading`, not known yet. */
export default function usePlacesOf({ markId, state, quiet, fileBytes, editing, findKit: { find: { pages, measure }, redactMatches }, lookup }: {
  markId: string | null;
  state: RedactState;
  /** The marks the places are worked out from; one being adjusted waits (useQuietEdits). */
  quiet: QuietEdits;
  fileBytes: ArrayBuffer | null;
  editing: Pick<RedactEditing, 'deleteTool'>;
  findKit: RedactFind;
  lookup: PlaceLookup | null;
}): { found: PlacesOf | null; reading: boolean } {
  const t = useRedactMessages();
  const { skippedPlaces } = state;
  const { elements, past, deletedIds: markedForDeletionIds, pieces: deletableObjects } = quiet;
  const { markObjects, markedForDeletionIds: goingNow } = editing.deleteTool;
  const mark = markId === null ? undefined : elements.find((el) => el.id === markId);
  const box = mark && isCover(mark) ? mark : undefined;
  const deletion = mark && isDeleteElement(mark) ? mark : undefined;

  const text = box && lookup ? lookup.around(box) : null;
  // Over no words at all, it may be a logo.
  const { file, numPages } = state.document;
  const askPictures = useMemo(
    () => box !== undefined && pages !== null && fileBytes !== null && readsPictures(numPages, fileBytes.byteLength) && !hasWordsUnder(box, pages),
    [box, pages, fileBytes, numPages],
  );
  const pictures = usePictures(file, fileBytes, askPictures);
  const picture = useMemo(
    () => (askPictures && box && pages && pictures ? picturePlaces(box, pictures.filter(({ id }) => !markedForDeletionIds.has(id)), pages) : null),
    [askPictures, box, pages, pictures, markedForDeletionIds],
  );
  const stateOf = useMemo(
    () => lookup && placeStates({ elements, past, skipped: skippedPlaces, deletedIds: markedForDeletionIds, isHidden: lookup.isHidden, around: lookup.around }),
    [elements, past, skippedPlaces, markedForDeletionIds, lookup],
  );
  const covered = useMemo(() => {
    const around = text ?? picture;
    const found = around && stateOf && without<PlacesAround>(around, (place) => stateOf(place) === 'deleted');
    return found && {
      ...found,
      doneIds: idsWhere(found.places, (place) => isCoveredState(stateOf!(place, { markId: box?.id }))),
      skippedIds: idsWhere(found.places, (place) => stateOf!(place) === 'skipped'),
    };
  }, [text, picture, box, stateOf]);

  const together = deletion && deletionsTogether(elements.filter(isDeleteElement), past).find((group) => group.includes(deletion));
  // Searching a long file takes a moment, so it is done once, not again for each edit or page of words read.
  const said = useMemo(
    () => (together && pages && lookup ? phrasePlaces(together, pages, measure, lookup.search) : null),
    [together?.map(({ id, preview }) => `${id}:${preview}`).join(), pages, measure, lookup],
  );
  const took = useMemo(() => said && lookup && lookup.deletedAt(said, deletableObjects), [said, lookup, deletableObjects]);
  const left = useMemo(() => {
    if (!took || !stateOf) return null;
    const stateAt = (place: FindMatch) => stateOf(place, { pieces: took.pieces.get(place.id) });
    const found = without(took, (place) => place.id !== took.ownId && isCoveredState(stateAt(place)));
    return found && {
      ...found,
      doneIds: idsWhere(found.places, (place) => place.id === took.ownId || stateAt(place) === 'deleted'),
      skippedIds: idsWhere(found.places, (place) => stateAt(place) === 'skipped'),
    };
  }, [took, stateOf]);

  if (left) {
    const { places, ownId, everyPage, pieces, alone, doneIds, skippedIds } = left;
    const waiting = (place: FindMatch) => pieces.get(place.id)!.filter(({ id }) => !goingNow.has(id));
    return { reading: false, found: {
      places, ownId, everyPage, alone, doneIds, skippedIds,
      tool: t.toolCopy.delete.button,
      around: (place) => pieces.get(place.id)!.map(({ rect }) => rect),
      going: (place) => pieces.get(place.id)!.map(({ rect }) => rect),
      apply: (chosen) => {
        markObjects([...new Set(chosen.flatMap(waiting))], { fromNote: true });
        recordAction('delete_mark');
      },
    } };
  }
  if (!covered || !box) return { reading: markId !== null && (pages === null || mark === undefined || (askPictures && pictures === null)), found: null };
  const { places, ownId, everyPage, doneIds, skippedIds } = covered;
  const style = styleElsewhere(box);
  return { reading: false, found: {
    places, ownId, everyPage, doneIds, skippedIds,
    tool: t.toolCopy[coverStyleOf(box)!.type].button,
    around: (place) => elements.filter(isCover).filter((el) => el.pageIndex === place.pageIndex && place.boxes.some((part) => overlaps(part, el))),
    going: () => [],
    apply: (chosen) => {
      // A logo is no line of words, so its box has no round ends.
      if (picture) redactMatches(chosen.map(withEdge), () => style && { ...style, brushed: undefined }, { undoChip: false });
      else redactMatches(chosen, () => style, { undoChip: false });
    },
  } };
}
