/**
 * PDK-186: the places with the same words that nobody has decided on yet, over everything covered or deleted in the
 * document. The note under a box is about one phrase at a time (usePlacesOf.ts); this adds them all up, for the Download
 * button. Pure; no DOM. Words only: a picture elsewhere has its note, and is not counted here.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { DeleteElement } from '#editor/registry/draftValidation.ts';
import { overlapShare } from './deleteMarquee.ts';
import { deletedPlaces, phrasePlaces, type Piece } from './find/deletedPlaces.ts';
import { isCovered, phraseSearch, type PhraseSearch, type SearchablePage } from './find/findMatches.ts';
import type { MeasureText } from './find/matchBoxes.ts';
import { otherPlaces } from './find/otherPlaces.ts';
import type { FindMatch } from './find/types.ts';
import { isCover, isDeleteElement, isStroke, type RedactCoverElement, type RedactElement, type RedactStrokeElement } from './redactElements.ts';
import { holdsText, settledPlaces } from './settledPlaces.ts';

/** What was read for one set of pages. An edit changes one box, so the rest is not read again. */
export interface PlaceLookup {
  search: PhraseSearch;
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

/** Dragging across several pieces is one deletion, and one phrase. */
function deletionsTogether(deletions: readonly DeleteElement[], past: readonly ActionHistoryEntry<RedactElement>[]): DeleteElement[][] {
  const together = new Map<string, DeleteElement[]>();
  for (const el of deletions) {
    const step = past.find((entry) => entry.operation === 'add' && entry.elements.some(({ element }) => element.id === el.id));
    const key = `${step?.id ?? el.id}:${el.pageIndex}`;
    together.set(key, [...(together.get(key) ?? []), el]);
  }
  return [...together.values()];
}

/**
 * `left` is in page then reading order. `uncounted` are the places of a deleted phrase that nothing can be deleted at, or
 * not yet: no note can go there, so the check of the copy is what speaks about them.
 */
export function placesLeft<P extends Piece>({ elements, past, pages, skipped, pieces, deletedIds, lookup: { search, around }, measure }: {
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
  const covers = elements.filter(isCover);
  const deletions = elements.filter(isDeleteElement).filter(({ kind }) => kind !== 'image');

  const isDeleted = (place: FindMatch) => place.boxes.every((part) => (
    deletions.reduce((sum, el) => sum + (el.pageIndex === place.pageIndex ? overlapShare(part, el) : 0), 0) >= 0.5
  ));
  const hiddenIn = (phrase: string) => new Set(search(phrase, 'core').filter((match) => isCovered(match, covers)).map(({ id }) => id));

  const isSettled = settledPlaces({ covers, past, around });

  const open: PlaceLeft[] = [];
  // The words under a mark are never still to decide on, also when another mark's phrase finds them; a longer phrase there is.
  const own: FindMatch[] = [];
  const add = (markId: string, places: readonly FindMatch[], ownId: string, isDone: (place: FindMatch) => boolean) => {
    for (const place of places) {
      if (place.id === ownId) own.push(place);
      else if (!isDone(place) && !isSettled(place)) open.push({ markId, place });
    }
  };

  for (const cover of covers) {
    const found = around(cover);
    if (!found) continue;
    const hidden = hiddenIn(found.phrase);
    add(cover.id, found.places, found.ownId, (place) => hidden.has(place.id) || isDeleted(place));
  }
  // What goes at each place takes a while to work out, and is the same for every deletion of a phrase.
  const asked = new Set<string>();
  const uncounted: string[] = [];
  for (const together of deletionsTogether(deletions, past)) {
    const said = phrasePlaces(together, pages, measure, search);
    if (!said || asked.has(said.phrase)) continue;
    asked.add(said.phrase);
    const found = deletedPlaces(said, pages, pieces);
    const hidden = hiddenIn(said.phrase);
    for (const place of said.places) {
      if (!found?.pieces.get(place.id)!.length && !hidden.has(place.id) && !isDeleted(place) && !isSettled(place)) uncounted.push(place.id);
    }
    if (!found) continue;
    add(together[0]!.id, found.places, found.ownId, (place) => hidden.has(place.id) || found.pieces.get(place.id)!.every(({ id }) => deletedIds.has(id)));
  }

  const left: PlaceLeft[] = [];
  for (const one of open.sort((a, b) => inOrder(a.place, b.place))) {
    const known = skipped.includes(one.place.id) || own.some((place) => holdsText(place, one.place)) || left.some(({ place }) => sharesText(place, one.place));
    if (!known) left.push(one);
  }
  return { left, uncounted };
}
