/**
 * PDK-227: where else a deleted phrase is, and which pieces of the file would go with it there. Pure; no DOM.
 *
 * A deletion takes out whole pieces, as the file stores them. So each place says what those are, and whether they are the
 * phrase alone or a longer line it sits in.
 */
import type { ActionHistoryEntry } from '#editor/model/actionHistory.ts';
import type { DeleteElement } from '#editor/registry/draftValidation.ts';
import type { PageGlyph } from '../pageGlyphs.ts';
import type { RedactElement } from '../redactElements.ts';
import { overlapShare } from '../deleteMarquee.ts';
import { previewTexts, type PreviewObject } from '../deletePreviews.ts';
import { wordsUnderBoxes } from '../textLayer.ts';
import { phraseSearch, type PhraseSearch, type SearchablePage } from './findMatches.ts';
import { foldForSearch } from './finders.ts';
import type { MeasureText } from './matchBoxes.ts';
import { placesAround, type PlacesAround } from './otherPlaces.ts';
import { barePhrase, cutsWord, longEnough } from './phrase.ts';
import type { FindMatch, PercentBox } from './types.ts';

export interface Piece extends PreviewObject { pageIndex: number; preview?: string; rect: PercentBox }
type DeletedMark = { pageIndex: number; kind: string; preview?: string } & PercentBox;

export interface DeletedPlaces<P> extends PlacesAround {
  /** What a deletion takes out at each place. */
  pieces: ReadonlyMap<string, P[]>;
  /** The places where that is the phrase and nothing else. */
  alone: ReadonlySet<string>;
}

/** A piece belongs to a place when most of the smaller of the two is in the other: the lines above and below only touch. */
const holds = (piece: PercentBox, box: PercentBox) => Math.max(overlapShare(box, piece), overlapShare(piece, box)) >= 0.5;

const letters = (text: string) => foldForSearch(text).folded.replace(/[^\p{L}\p{N}\p{M}]+/gu, '');

/** One page's pieces, each with its words: the Delete tool reads them page by page, and stops in a very long file. */
function withWords<P extends Piece>(onPage: readonly P[], pages: readonly SearchablePage[]): readonly P[] {
  const page = pages.find(({ text }) => text.pageIndex === onPage[0]?.pageIndex);
  if (!page?.glyphs || onPage.every(({ kind, preview }) => kind === 'image' || preview)) return onPage;
  const read = previewTexts(onPage, page.glyphs as PageGlyph[], page.geometry);
  return onPage.map((piece) => (piece.preview || !read.has(piece.id) ? piece : { ...piece, preview: read.get(piece.id) }));
}

/** The phrase that was deleted: the piece's own words, or what several pieces deleted together read as. */
function phraseOf(marks: readonly DeletedMark[], pages: readonly SearchablePage[]): string {
  if (marks.length < 2) return marks[0]?.preview?.trim() ?? '';
  const page = pages.find(({ text }) => text.pageIndex === marks[0]!.pageIndex);
  if (!page?.glyphs) return '';
  const left = Math.min(...marks.map((mark) => mark.left));
  const top = Math.min(...marks.map((mark) => mark.top));
  const around = {
    left, top,
    width: Math.max(...marks.map((mark) => mark.left + mark.width)) - left,
    height: Math.max(...marks.map((mark) => mark.top + mark.height)) - top,
  };
  return wordsUnderBoxes(page.glyphs as PageGlyph[], page.geometry, [around], 'most')[0]!.join(' ');
}

/** Dragging across several pieces is one deletion, and one phrase; on another page it is another one. */
export function deletionsTogether(deletions: readonly DeleteElement[], past: readonly ActionHistoryEntry<RedactElement>[]): DeleteElement[][] {
  const together = new Map<string, DeleteElement[]>();
  for (const el of deletions) {
    const step = past.find((entry) => entry.operation === 'add' && entry.elements.some(({ element }) => element.id === el.id));
    const key = `${step?.id ?? el.id}:${el.pageIndex}`;
    together.set(key, [...(together.get(key) ?? []), el]);
  }
  return [...together.values()];
}

export interface PhrasePlaces { phrase: string; marks: readonly DeletedMark[]; places: FindMatch[] }

/** Where the phrase that `marks`, one deletion, took out is, as whole words. Null when it is nowhere else, or too short to look for. */
export function phrasePlaces(marks: readonly DeletedMark[], pages: readonly SearchablePage[], measure?: MeasureText, search: PhraseSearch = phraseSearch(pages, measure)): PhrasePlaces | null {
  const words = marks.filter(({ kind }) => kind !== 'image');
  const phrase = barePhrase(phraseOf(words, pages));
  if (!longEnough(phrase)) return null;
  const textOf = new Map(pages.map(({ text }) => [text.pageIndex, text.text]));
  const places = search(phrase).filter((place) => !cutsWord(textOf.get(place.pageIndex)!, place));
  return places.length > 1 ? { phrase, marks: words, places } : null;
}

/** What would go at each of those places; `file` is every piece there is. Null when none but the deletion's own can go. */
export function deletedPlaces<P extends Piece>({ phrase, marks, places }: PhrasePlaces, pages: readonly SearchablePage[], file: readonly P[]): DeletedPlaces<P> | null {
  const onPage = new Map([...new Set(places.map(({ pageIndex }) => pageIndex))].map((page) => [page, withWords(file.filter(({ pageIndex }) => pageIndex === page), pages)]));
  const pieces = new Map<string, P[]>();
  const alone = new Set<string>();
  const deletable = places.filter((place) => {
    const here = onPage.get(place.pageIndex)!;
    const goes = here.filter((piece) => piece.kind !== 'image' && place.boxes.some((box) => holds(piece.rect, box)));
    pieces.set(place.id, goes);
    if (goes.every(({ preview }) => preview && letters(phrase).includes(letters(preview)))) alone.add(place.id);
    return goes.length > 0;
  });
  const around = placesAround(deletable, marks, pages);
  return around && { ...around, pieces, alone };
}
