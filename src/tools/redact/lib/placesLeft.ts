/**
 * PDK-186: the places with the same words that nobody has decided on yet, over everything covered or deleted in the
 * document. The note under a box is about one phrase at a time (usePlacesOf.ts); this adds them all up, for the Download
 * button. Pure; no DOM. Words only: a picture elsewhere has its note, and is not counted here.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import { deletedPlaces, deletionsTogether, phrasePlaces, type Piece } from './find/deletedPlaces.ts';
import { hiddenBy, phraseSearch, type HiddenBy, type PhraseSearch, type SearchablePage } from './find/findMatches.ts';
import type { MeasureText } from './find/matchBoxes.ts';
import { otherPlaces } from './find/otherPlaces.ts';
import type { FindMatch } from './find/types.ts';
import { isCover, isDeleteElement, isStroke, type RedactCoverElement, type RedactElement, type RedactStrokeElement } from './redactElements.ts';
import { holdsText, placeStates, type PlaceState } from './placeState.ts';

/** What was read for one set of pages. An edit changes one box, so the rest is not read again. */
export interface PlaceLookup {
  search: PhraseSearch;
  isHidden: HiddenBy;
  around: (cover: RedactCoverElement) => ReturnType<typeof otherPlaces>;
}

/** The stretch the middle of the brush went over: its round ends often reach the word next to the one that was meant. */
function withoutEnds(stroke: RedactStrokeElement): RedactStrokeElement {
  const xs = stroke.points.map(([x]) => x);
  const left = Math.min(...xs);
  return { ...stroke, left, width: Math.max(...xs) - left };
}

export function placeLookup(pages: readonly SearchablePage[], measure?: MeasureText): PlaceLookup {
  const search = phraseSearch(pages, measure);
  const known = new WeakMap<RedactCoverElement, ReturnType<typeof otherPlaces>>();
  const read = (cover: RedactCoverElement) => otherPlaces(cover, pages, measure, search);
  return {
    search,
    isHidden: hiddenBy(pages, measure),
    around: (cover) => {
      if (!known.has(cover)) known.set(cover, read(cover) ?? (isStroke(cover) ? read(withoutEnds(cover)) : null));
      return known.get(cover)!;
    },
  };
}

interface PlaceLeft {
  /** What was covered or deleted: the note opens there. */
  markId: string;
  place: FindMatch;
}

const sharesText = (a: Pick<FindMatch, 'pageIndex' | 'start' | 'end'>, b: Pick<FindMatch, 'pageIndex' | 'start' | 'end'>) =>
  a.pageIndex === b.pageIndex && a.start < b.end && b.start < a.end;

const inOrder = (a: FindMatch, b: FindMatch) => a.pageIndex - b.pageIndex || a.start - b.start;

/**
 * `left` is in page then reading order. `uncounted` are the places of a deleted phrase that nothing can be deleted at, or
 * not yet: no note can go there, so the check of the copy is what speaks about them.
 */
export function placesLeft<P extends Piece>({ elements, past, pages, skipped, pieces, deletedIds, lookup: { search, isHidden, around }, measure }: {
  elements: readonly RedactElement[];
  past: readonly ActionHistoryEntry<RedactElement>[];
  pages: readonly SearchablePage[];
  /** The places left as they are, by id. */
  skipped: readonly string[];
  /** Everything the file has that can be deleted, and which of it is. */
  pieces: readonly P[];
  deletedIds: ReadonlySet<string>;
  lookup: PlaceLookup;
  measure?: MeasureText;
}): { left: PlaceLeft[]; uncounted: string[] } {
  const stateOf = placeStates({ elements, past, skipped, deletedIds, isHidden, around });

  const open: PlaceLeft[] = [];
  // The words under a mark are never still to decide on, also when another mark's phrase finds them; a longer phrase there is.
  const own: FindMatch[] = [];
  const add = (markId: string, places: readonly FindMatch[], ownId: string, stateAt: (place: FindMatch) => PlaceState | null) => {
    for (const place of places) {
      if (place.id === ownId) own.push(place);
      else if (stateAt(place) === 'open') open.push({ markId, place });
    }
  };

  // The boxes of one phrase all find the same places, and a box's answer about a place is every box's.
  const judged = new Set<string>();
  const once = (place: FindMatch): PlaceState | null => (judged.has(place.id) ? null : (judged.add(place.id), stateOf(place)));
  for (const cover of elements.filter(isCover)) {
    const found = around(cover);
    if (found) add(cover.id, found.places, found.ownId, once);
  }
  // What goes at each place takes a while to work out, and is the same for every deletion of a phrase.
  const asked = new Set<string>();
  const uncounted: string[] = [];
  for (const together of deletionsTogether(elements.filter(isDeleteElement).filter(({ kind }) => kind !== 'image'), past)) {
    const said = phrasePlaces(together, pages, measure, search);
    if (!said || asked.has(said.phrase)) continue;
    asked.add(said.phrase);
    const found = deletedPlaces(said, pages, pieces);
    uncounted.push(...said.places.filter((place) => !found?.pieces.get(place.id)!.length && stateOf(place) === 'open').map(({ id }) => id));
    if (found) add(together[0]!.id, found.places, found.ownId, (place) => stateOf(place, { pieces: found.pieces.get(place.id) }));
  }

  const left: PlaceLeft[] = [];
  for (const one of open.sort((a, b) => inOrder(a.place, b.place))) {
    const known = own.some((place) => holdsText(place, one.place)) || left.some(({ place }) => sharesText(place, one.place));
    if (!known) left.push(one);
  }
  return { left, uncounted };
}
