import { useMemo } from 'preact/hooks';
import { uniqueId } from '#editor/model/ids.ts';
import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { coverStyleOf, type CoverStyle } from '../lib/checkHold.ts';
import { overlapShare } from '../lib/deleteMarquee.ts';
import { deletedPlaces, phrasePlaces } from '../lib/find/deletedPlaces.ts';
import { isCovered } from '../lib/find/findMatches.ts';
import { hasWordsUnder, overlaps, type PlacesAround } from '../lib/find/otherPlaces.ts';
import { picturePlaces, readsPictures } from '../lib/find/picturePlaces.ts';
import type { FindMatch, PercentBox } from '../lib/find/types.ts';
import type { PlaceLookup } from '../lib/placesLeft.ts';
import { isCover, isDeleteElement, isStroke, type RedactCoverElement } from '../lib/redactElements.ts';
import { settledPlaces } from '../lib/settledPlaces.ts';
import { isSlanted, strokeOver } from '../lib/strokeOver.ts';
import type { RedactState } from '../state/redactState.ts';
import { useRedactMessages } from '../state/redactMessagesContext.tsx';
import usePictures from './usePictures.ts';
import type { RedactEditing } from './useRedactEditing.ts';
import type { RedactFind } from './useRedactFind.ts';

/** The places the note goes through, and what doing the same there is: a box or a brush stroke like the first one, or a deletion. */
interface PlacesOf {
  places: FindMatch[];
  ownId: string;
  everyPage: boolean;
  /** Covered, or deleted: what the walk is about. */
  doneIds: ReadonlySet<string>;
  /** The toolbar's name for it. */
  tool: string;
  /** Only after a deletion (placesNote.ts). */
  alone?: ReadonlySet<string>;
  /** What is on the page over a place: the boxes there, or the pieces a deletion takes out. */
  around: (place: FindMatch) => PercentBox[];
  /** Everything a deletion at a place would take off its page. */
  going: (place: FindMatch) => PercentBox[];
  /** Does the same at `places`, as one step. A box made at a single place comes back, to be nudged. */
  apply: (places: FindMatch[]) => { id: string } | null;
}

/** A picture is covered when no more than a hairline of its edge shows. */
const HIDDEN = 0.98;
/** How far past a picture its box goes, in percent of the page: its edge is often between two pixels, and would show as a line. */
const EDGE = 0.3;
const withEdge = (place: FindMatch): FindMatch => ({
  ...place,
  boxes: place.boxes.map(({ left, top, width, height }) => {
    const [x, y] = [Math.max(0, left - EDGE), Math.max(0, top - EDGE)];
    return { left: x, top: y, width: Math.min(100, left + width + EDGE) - x, height: Math.min(100, top + height + EDGE) - y };
  }),
});

/** The look of the box, or of the brush stroke, that was drawn. A Whiteout that follows its page takes each other page's colour, not the first one's (unreadColour.ts). */
function styleElsewhere(mark: RedactCoverElement): CoverStyle | undefined {
  const style = coverStyleOf(mark);
  return style?.type === 'whiteout' && style.colorMode === 'auto' ? { type: 'whiteout', colorMode: 'auto' } : style ?? undefined;
}

/** Without the places already dealt with the other way: words that are deleted need no box, and covered ones no deletion. */
function without<T extends { places: FindMatch[]; ownId: string }>(found: T | null, gone: (place: FindMatch) => boolean): T | null {
  if (!found) return null;
  const places = found.places.filter((place) => !gone(place));
  return places.length > 1 && places.some(({ id }) => id === found.ownId) ? { ...found, places } : null;
}

/** `found` is null when what the mark `markId` is over is nowhere else, or, while `reading`, not known yet. */
export default function usePlacesOf({ markId, state, fileBytes, editing, findKit: { find: { pages, measure }, redactMatches }, lookup }: {
  markId: string | null;
  state: RedactState;
  fileBytes: ArrayBuffer | null;
  editing: Pick<RedactEditing, 'deleteTool'>;
  findKit: RedactFind;
  lookup: PlaceLookup | null;
}): { found: PlacesOf | null; reading: boolean } {
  const t = useRedactMessages();
  const { elements, history } = state.edits;
  const { deletableObjects, markedForDeletionIds, markObjects } = editing.deleteTool;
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
  const found = useMemo(() => {
    if (!text) return picture;
    // A picture that was deleted takes no words with it, even from on top of it.
    const deleted = elements.filter(isDeleteElement).filter(({ kind }) => kind !== 'image');
    return without<PlacesAround>(text, (place) => place.boxes.every((part) => (
      deleted.reduce((sum, el) => sum + (el.pageIndex === place.pageIndex ? overlapShare(part, el) : 0), 0) >= 0.5
    )));
  }, [text, picture, elements]);
  const coveredIds = useMemo((): ReadonlySet<string> => {
    const covers = elements.filter(isCover);
    const places = (text ?? picture)?.places;
    if (!places || !lookup) return new Set();
    const words = text && new Set(lookup.search(text.phrase, 'core').filter((match) => isCovered(match, covers)).map(({ id }) => id));
    const isHidden = ({ id, pageIndex, boxes: [rect] }: FindMatch) => (
      words ? words.has(id) : covers.some((el) => el.pageIndex === pageIndex && overlapShare(rect!, el) >= HIDDEN)
    );
    const isSettled = settledPlaces({ covers, past: history.past, around: lookup.around, markId: box?.id });
    return new Set(places.filter((place) => isHidden(place) || isSettled(place)).map(({ id }) => id));
  }, [text, picture, box, elements, history.past, lookup]);

  // Dragging across several pieces is one deletion, and one phrase.
  const step = deletion && history.past.find((entry) => entry.operation === 'add' && entry.elements.some(({ element }) => element.id === deletion.id));
  // Searching a long file takes a moment, so it is done once, not again for each edit or page of words read.
  const said = useMemo(() => {
    if (!deletion || !pages) return null;
    const together = step?.operation === 'add' ? step.elements.flatMap(({ element }) => (isDeleteElement(element) ? [element] : [])) : [deletion];
    return phrasePlaces(together, pages, measure);
  }, [deletion, step, pages, measure]);
  const took = useMemo(() => said && pages && deletedPlaces(said, pages, deletableObjects), [said, pages, deletableObjects]);
  const left = useMemo(() => {
    if (!took) return null;
    const boxes = elements.filter(isCover);
    return without(took, (place) => place.id !== took.ownId && place.boxes.every((part) => (
      boxes.some((el) => el.pageIndex === place.pageIndex && overlapShare(part, el) >= 0.5)
    )));
  }, [took, elements]);

  if (left) {
    const { places, ownId, everyPage, pieces, alone } = left;
    const waiting = (place: FindMatch) => pieces.get(place.id)!.filter(({ id }) => !markedForDeletionIds.has(id));
    return { reading: false, found: {
      places, ownId, everyPage, alone,
      doneIds: new Set(places.filter((place) => place.id === ownId || waiting(place).length === 0).map(({ id }) => id)),
      tool: t.toolCopy.delete.button,
      around: (place) => pieces.get(place.id)!.map(({ rect }) => rect),
      going: (place) => pieces.get(place.id)!.map(({ rect }) => rect),
      apply: (chosen) => {
        markObjects([...new Set(chosen.flatMap(waiting))], { fromNote: true });
        recordAction('delete_mark');
        return null;
      },
    } };
  }
  if (!found || !box) return { reading: markId !== null && (pages === null || (askPictures && pictures === null)), found: null };
  const { places, ownId, everyPage } = found;
  // A logo is no line of words: a stroke would leave its corners.
  const paint = isStroke(box) && !picture ? (match: FindMatch, rect: PercentBox) => {
    const page = pages?.find(({ text: { pageIndex } }) => pageIndex === match.pageIndex);
    return page ? strokeOver(box, { id: uniqueId(), pageIndex: match.pageIndex, box: rect, page: page.geometry, slanted: isSlanted(page.text, match) }) : null;
  } : undefined;
  return { reading: false, found: {
    places, ownId, everyPage,
    doneIds: coveredIds,
    tool: t.toolCopy[coverStyleOf(box)!.type].button,
    around: (place) => elements.filter(isCover).filter((el) => el.pageIndex === place.pageIndex && place.boxes.some((part) => overlaps(part, el))),
    going: () => [],
    apply: (chosen) => {
      const made = redactMatches(picture ? chosen.map(withEdge) : chosen, () => styleElsewhere(box), { undoChip: false, paint });
      return chosen.length === 1 ? made[0] ?? null : null;
    },
  } };
}
