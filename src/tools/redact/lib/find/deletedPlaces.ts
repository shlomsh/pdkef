/**
 * PDK-227: where else a deleted phrase is, and which pieces of the file would go with it there. Pure; no DOM.
 *
 * A deletion takes out whole pieces, as the file stores them. So each place says what those are, and whether they are the
 * phrase alone or a longer line it sits in.
 */
import type { PageGlyph } from '../pageGlyphs.ts';
import { overlapShare } from '../deleteMarquee.ts';
import { wordsUnderBoxes } from '../textLayer.ts';
import { findMatches, type SearchablePage } from './findMatches.ts';
import { foldForSearch, termFinder } from './finders.ts';
import type { MeasureText } from './matchBoxes.ts';
import { longEnough, placesAround, type PlacesAround } from './otherPlaces.ts';
import type { FindMatch, PercentBox } from './types.ts';

interface Piece { id: string; pageIndex: number; kind: string; preview?: string; rect: PercentBox }
type DeletedMark = { pageIndex: number; kind: string; preview?: string } & PercentBox;

export interface DeletedPlaces<P> extends PlacesAround {
  /** What a deletion takes out at each place. */
  pieces: ReadonlyMap<string, P[]>;
  /** The places where that is the phrase and nothing else. */
  alone: ReadonlySet<string>;
}

/** A piece belongs to a place when most of the smaller of the two is in the other: the lines above and below only touch. */
const holds = (piece: PercentBox, box: PercentBox) => Math.max(overlapShare(box, piece), overlapShare(piece, box)) >= 0.5;

const letters = (text: string) => foldForSearch(text).folded.replace(/\s+/g, '');

const inWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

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

/** `marks` is what one deletion took out, `file` every piece there is. Null when the phrase is nowhere else, or too short to look for. */
export function deletedPlaces<P extends Piece>(
  marks: readonly DeletedMark[], pages: readonly SearchablePage[], file: readonly P[], measure?: MeasureText,
): DeletedPlaces<P> | null {
  const words = marks.filter(({ kind }) => kind !== 'image');
  const phrase = phraseOf(words, pages);
  if (!longEnough(phrase)) return null;

  const textOf = new Map(pages.map(({ text }) => [text.pageIndex, text.text]));
  const whole = ({ pageIndex, start, end }: FindMatch) => {
    const text = textOf.get(pageIndex)!;
    return !(inWord(text[start - 1]) && inWord(text[start])) && !(inWord(text[end]) && inWord(text[end - 1]));
  };
  const pieces = new Map<string, P[]>();
  const alone = new Set<string>();
  const places = findMatches(pages, termFinder(phrase), measure).filter((place) => {
    if (!whole(place)) return false;
    const goes = file.filter((piece) => piece.pageIndex === place.pageIndex && piece.kind !== 'image' && place.boxes.some((box) => holds(piece.rect, box)));
    pieces.set(place.id, goes);
    if (goes.every(({ preview }) => preview && letters(phrase).includes(letters(preview)))) alone.add(place.id);
    return goes.length > 0;
  });
  const around = placesAround(places, words, pages);
  return around && { ...around, pieces, alone };
}
