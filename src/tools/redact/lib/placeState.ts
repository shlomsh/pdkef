/**
 * PDK-233: what has been done about one place, decided here and nowhere else. The note beside a box and the count on
 * Download both read it, and only say which states they take as an answer, so they never say two things about one place.
 * Find, the check of the copy and Fix it ask less, whether the words can still be read: `hiddenBy` (findMatches.ts),
 * which is what `hidden` means here too. Pure; no DOM.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { DeleteElement } from '#editor/registry/draftValidation.ts';
import { overlapShare } from './deleteMarquee.ts';
import type { HiddenBy } from './find/findMatches.ts';
import type { PlacesAround } from './find/otherPlaces.ts';
import type { FindMatch } from './find/types.ts';
import { isCover, isDeleteElement, type RedactCoverElement, type RedactElement } from './redactElements.ts';

/** In the order they are asked: a skipped place that was covered after all is hidden. */
export type PlaceState =
  /** A box or a brush stroke is over all of it. */
  | 'hidden'
  /** It goes from the file. */
  | 'deleted'
  /** A box the person sized is over half of it: that size is the one they want. */
  | 'sized'
  /** A box is over most of its words, and some still show. */
  | 'mostly'
  /** Left as it is. */
  | 'skipped'
  | 'open';

const COVERED: ReadonlySet<PlaceState> = new Set(['hidden', 'sized', 'mostly']);
/** Dealt with by a cover. The person who drew it over most of the words, or sized it, has looked at it. */
export const isCoveredState = (state: PlaceState) => COVERED.has(state);

/** False for a picture, which holds no text: every one of them starts and ends at 0 (picturePlaces.ts). */
const isWords = ({ start, end }: Pick<FindMatch, 'start' | 'end'>) => end > start;

export const holdsText = (outer: FindMatch, inner: FindMatch) => isWords(inner) && outer.pageIndex === inner.pageIndex && outer.start <= inner.start && inner.end <= outer.end;

const SIZE = ['left', 'top', 'width', 'height'] as const;

/** The boxes that were moved or resized by hand. */
const sizedByHand = (past: readonly ActionHistoryEntry<RedactElement>[]) => new Set(past.flatMap((entry) => (
  entry.operation === 'update' ? entry.updates.filter(({ after }) => SIZE.some((side) => side in after)).map(({ id }) => id) : []
)));

/** A picture is covered when no more than a hairline of its edge shows. */
const PICTURE_HIDDEN = 0.98;

/** What to know about a place besides where it is. */
interface Asked {
  /** The mark the question comes from. Its own words sticking out are still said, unless it was sized by hand. */
  markId?: string;
  /** What a deletion there would take out, where that is known: the place is deleted once all of it is. */
  pieces?: readonly { id: string }[];
}

type StateOf = (place: FindMatch, asked?: Asked) => PlaceState;

export function placeStates({ elements, past, skipped, deletedIds, isHidden, around }: {
  elements: readonly RedactElement[];
  past: readonly ActionHistoryEntry<RedactElement>[];
  /** The places left as they are, by id. */
  skipped: readonly string[];
  /** The pieces of the file that are deleted. */
  deletedIds: ReadonlySet<string>;
  isHidden: HiddenBy;
  /** Where the words under a cover are. */
  around: (cover: RedactCoverElement) => PlacesAround | null;
}): StateOf {
  const covers = elements.filter(isCover);
  // A picture that was deleted takes no words with it, even from on top of it.
  const deletions = elements.filter((el): el is DeleteElement => isDeleteElement(el) && el.kind !== 'image');
  const byHand = sizedByHand(past);
  const left = new Set(skipped);

  const share = (part: FindMatch['boxes'][number], over: readonly RedactElement[], { pageIndex }: FindMatch) => (
    over.reduce((sum, el) => sum + (el.pageIndex === pageIndex ? overlapShare(part, el) : 0), 0)
  );
  const isDeleted = (place: FindMatch, pieces: Asked['pieces']) => (pieces?.length
    ? pieces.every(({ id }) => deletedIds.has(id))
    : isWords(place) && deletions.length > 0 && place.boxes.every((part) => share(part, deletions, place) >= 0.5));
  const isOwnOf = (cover: RedactCoverElement, place: FindMatch) => {
    const found = around(cover);
    const own = found?.places.find(({ id }) => id === found.ownId);
    return own !== undefined && holdsText(own, place);
  };

  return (place, { markId, pieces } = {}) => {
    const onPage = covers.filter(({ pageIndex }) => pageIndex === place.pageIndex);
    if (isWords(place) ? isHidden(place, onPage) : onPage.some((cover) => place.boxes.every((part) => overlapShare(part, cover) >= PICTURE_HIDDEN))) return 'hidden';
    if (isDeleted(place, pieces)) return 'deleted';
    if (onPage.some((cover) => byHand.has(cover.id) && place.boxes.every((part) => overlapShare(part, cover) >= 0.5))) return 'sized';
    if (onPage.some((cover) => cover.id !== markId && isOwnOf(cover, place))) return 'mostly';
    return left.has(place.id) ? 'skipped' : 'open';
  };
}
