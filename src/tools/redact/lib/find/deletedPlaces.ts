/**
 * PDK-227: where else a deleted phrase is, and which pieces of the file would go with it there. Pure; no DOM.
 *
 * A deletion takes out whole pieces, as the file stores them. So each place says what those are, and whether they are the
 * phrase alone or a longer line it sits in.
 */
import type { PageGlyph } from '../pageGlyphs.ts';
import { overlapShare } from '../deleteMarquee.ts';
import { previewTexts, type PreviewObject } from '../deletePreviews.ts';
import { spanKey } from '../spanKey.ts';
import { wordsUnderBoxes } from '../textLayer.ts';
import { findMatches, type SearchablePage } from './findMatches.ts';
import { foldForSearch, termFinder } from './finders.ts';
import type { MeasureText } from './matchBoxes.ts';
import { longEnough, placesAround, type PlacesAround } from './otherPlaces.ts';
import type { FindMatch, PercentBox } from './types.ts';

interface Piece extends PreviewObject { pageIndex: number; preview?: string; rect: PercentBox; start: number; end: number; formPath?: readonly string[] }
type DeletedMark = { pageIndex: number; kind: string; preview?: string } & PercentBox;

interface DeletedPlaces<P> extends PlacesAround {
  /** What a deletion takes out at each place. */
  pieces: ReadonlyMap<string, P[]>;
  /** Everything on the page that leaves with it: a Form drawn twice there goes from both spots. */
  going: ReadonlyMap<string, P[]>;
  /** The places where that is the phrase and nothing else. */
  alone: ReadonlySet<string>;
}

/** A piece belongs to a place when most of the smaller of the two is in the other: the lines above and below only touch. */
const holds = (piece: PercentBox, box: PercentBox) => Math.max(overlapShare(box, piece), overlapShare(piece, box)) >= 0.5;

const letters = (text: string) => foldForSearch(text).folded.replace(/\s+/g, '');

/** Whether the character beside `at` is in a word, looking past vowel points and accents, which are characters of their own. */
function inWord(text: string, at: number, towards: 1 | -1): boolean {
  let i = towards === 1 ? at : at - 1;
  while (/\p{M}/u.test(text[i] ?? '')) i += towards;
  return /[\p{L}\p{N}]/u.test(text[i] ?? '');
}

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

export interface PhrasePlaces { phrase: string; marks: readonly DeletedMark[]; places: FindMatch[] }

/** Where the phrase that `marks`, one deletion, took out is, as whole words. Null when it is nowhere else, or too short to look for. */
export function phrasePlaces(marks: readonly DeletedMark[], pages: readonly SearchablePage[], measure?: MeasureText): PhrasePlaces | null {
  const words = marks.filter(({ kind }) => kind !== 'image');
  const phrase = phraseOf(words, pages);
  if (!longEnough(phrase)) return null;
  const textOf = new Map(pages.map(({ text }) => [text.pageIndex, text.text]));
  const places = findMatches(pages, termFinder(phrase), measure).filter(({ pageIndex, start, end }) => {
    const text = textOf.get(pageIndex)!;
    return !(inWord(text, start, -1) && inWord(text, start, 1)) && !(inWord(text, end, 1) && inWord(text, end, -1));
  });
  return places.length > 1 ? { phrase, marks: words, places } : null;
}

/** What would go at each of those places; `file` is every piece there is. Null when none but the deletion's own can go. */
export function deletedPlaces<P extends Piece>({ phrase, marks, places }: PhrasePlaces, pages: readonly SearchablePage[], file: readonly P[]): DeletedPlaces<P> | null {
  const onPage = new Map([...new Set(places.map(({ pageIndex }) => pageIndex))].map((page) => [page, withWords(file.filter(({ pageIndex }) => pageIndex === page), pages)]));
  const pieces = new Map<string, P[]>();
  const going = new Map<string, P[]>();
  const alone = new Set<string>();
  const deletable = places.filter((place) => {
    const here = onPage.get(place.pageIndex)!;
    const goes = here.filter((piece) => piece.kind !== 'image' && place.boxes.some((box) => holds(piece.rect, box)));
    const spans = new Set(goes.map(spanKey));
    pieces.set(place.id, goes);
    going.set(place.id, here.filter((piece) => spans.has(spanKey(piece))));
    if (goes.every(({ preview }) => preview && letters(phrase).includes(letters(preview)))) alone.add(place.id);
    return goes.length > 0;
  });
  const around = placesAround(deletable, marks, pages);
  return around && { ...around, pieces, going, alone };
}
