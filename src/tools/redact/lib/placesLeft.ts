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
import { isBox, isDeleteElement, type RedactBoxElement, type RedactElement } from './redactElements.ts';

/** What was read for one set of pages. An edit changes one box, so the rest is not read again. */
interface PlaceLookup {
  search: PhraseSearch;
  around: (box: RedactBoxElement) => ReturnType<typeof otherPlaces>;
}

export function placeLookup(pages: readonly SearchablePage[], measure?: MeasureText): PlaceLookup {
  const search = phraseSearch(pages, measure);
  const known = new WeakMap<RedactBoxElement, ReturnType<typeof otherPlaces>>();
  return {
    search,
    around: (box) => {
      if (!known.has(box)) known.set(box, otherPlaces(box, pages, measure, search));
      return known.get(box)!;
    },
  };
}

interface PlaceLeft {
  /** What was covered or deleted: the note opens there. */
  markId: string;
  place: FindMatch;
}

interface PlacesLeftView {
  /** In page then reading order. */
  left: PlaceLeft[];
  /** Every place the person was told about, decided on or not. */
  seen: FindMatch[];
}

export const sharesText = (a: Pick<FindMatch, 'pageIndex' | 'start' | 'end'>, b: Pick<FindMatch, 'pageIndex' | 'start' | 'end'>) =>
  a.pageIndex === b.pageIndex && a.start < b.end && b.start < a.end;

const holdsText = (outer: FindMatch, inner: FindMatch) => outer.pageIndex === inner.pageIndex && outer.start <= inner.start && inner.end <= outer.end;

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
}): PlacesLeftView {
  const boxes = elements.filter(isBox);
  const deletions = elements.filter(isDeleteElement).filter(({ kind }) => kind !== 'image');

  const isDeleted = (place: FindMatch) => place.boxes.every((part) => (
    deletions.reduce((sum, el) => sum + (el.pageIndex === place.pageIndex ? overlapShare(part, el) : 0), 0) >= 0.5
  ));
  const hiddenIn = (phrase: string) => new Set(search(phrase, 'core').filter((match) => isCovered(match, boxes)).map(({ id }) => id));

  const seen = new Map<string, FindMatch>();
  const open: PlaceLeft[] = [];
  // The words under a mark are never still to decide on, also when another mark's phrase finds them; a longer phrase there is.
  const own: FindMatch[] = [];
  const add = (markId: string, places: readonly FindMatch[], ownId: string, isDone: (place: FindMatch) => boolean) => {
    for (const place of places) {
      seen.set(place.id, place);
      if (place.id === ownId) own.push(place);
      else if (!isDone(place)) open.push({ markId, place });
    }
  };

  for (const box of boxes) {
    const found = around(box);
    if (!found) continue;
    const hidden = hiddenIn(found.phrase);
    add(box.id, found.places, found.ownId, (place) => hidden.has(place.id) || isDeleted(place));
  }
  // What goes at each place takes a while to work out, and is the same for every deletion of a phrase.
  const asked = new Set<string>();
  for (const together of deletionsTogether(deletions, past)) {
    const said = phrasePlaces(together, pages, measure, search);
    if (!said || asked.has(said.phrase)) continue;
    asked.add(said.phrase);
    const found = deletedPlaces(said, pages, pieces);
    if (!found) continue;
    const hidden = hiddenIn(said.phrase);
    add(together[0]!.id, found.places, found.ownId, (place) => hidden.has(place.id) || found.pieces.get(place.id)!.every(({ id }) => deletedIds.has(id)));
  }

  const left: PlaceLeft[] = [];
  for (const one of open.sort((a, b) => inOrder(a.place, b.place))) {
    const known = skipped.includes(one.place.id) || own.some((place) => holdsText(place, one.place)) || left.some(({ place }) => sharesText(place, one.place));
    if (!known) left.push(one);
  }
  return { left, seen: [...seen.values()].sort(inOrder) };
}
