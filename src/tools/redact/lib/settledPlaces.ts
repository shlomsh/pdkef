/**
 * PDK-186: whether the person has settled a place themselves, though not every letter of it is hidden. The count on
 * Download and the note beside a box both ask here, so they never say two things about one place. Pure; no DOM.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import { overlapShare } from './deleteMarquee.ts';
import type { PlacesAround } from './find/otherPlaces.ts';
import type { FindMatch } from './find/types.ts';
import type { RedactCoverElement, RedactElement } from './redactElements.ts';

/** False for a picture, which holds no text: every one of them starts and ends at 0 (picturePlaces.ts). */
export const holdsText = (outer: FindMatch, inner: FindMatch) => inner.end > inner.start && outer.pageIndex === inner.pageIndex && outer.start <= inner.start && inner.end <= outer.end;

const SIZE = ['left', 'top', 'width', 'height'] as const;

/** The boxes that were moved or resized by hand. */
const sizedByHand = (past: readonly ActionHistoryEntry<RedactElement>[]) => new Set(past.flatMap((entry) => (
  entry.operation === 'update' ? entry.updates.filter(({ after }) => SIZE.some((side) => side in after)).map(({ id }) => id) : []
)));

/**
 * Settled by a box over most of its words, or by one sized by hand over half of it: that size is the one the person
 * wants. `markId` is the box the note is about: its own words sticking out are still said, unless it was sized by hand.
 */
export function settledPlaces({ covers, past, around, markId }: {
  covers: readonly RedactCoverElement[];
  past: readonly ActionHistoryEntry<RedactElement>[];
  around: (cover: RedactCoverElement) => PlacesAround | null;
  markId?: string;
}): (place: FindMatch) => boolean {
  const byHand = sizedByHand(past);
  const isOverWords = (cover: RedactCoverElement, place: FindMatch) => {
    const found = cover.id === markId ? null : around(cover);
    const own = found?.places.find(({ id }) => id === found.ownId);
    return own !== undefined && holdsText(own, place);
  };
  return (place) => covers.some((cover) => cover.pageIndex === place.pageIndex && (
    (byHand.has(cover.id) && place.boxes.every((part) => overlapShare(part, cover) >= 0.5)) || isOverWords(cover, place)
  ));
}
