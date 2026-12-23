/**
 * Where else the words under one box appear, for the note under a freshly
 * drawn box. Pure; no DOM.
 */
import type { PageGlyph } from '../pageGlyphs.ts';
import { wordsUnderBoxes } from '../textLayer.ts';
import { phrasesOf } from '../check/coveredTerms.ts';
import { findMatches, type SearchablePage } from './findMatches.ts';
import { termFinder } from './finders.ts';
import type { MeasureText } from './matchBoxes.ts';
import type { FindMatch, PercentBox } from './types.ts';

interface OtherPlaces {
  /** The words looked for. Never announced, logged or sent anywhere. */
  phrase: string;
  /** Every place the phrase is, the mark's own included, in page then reading order. */
  places: FindMatch[];
  /** The place under the mark itself. */
  ownId: string;
  /** Every other page has the phrase in the same spot (a header, footer or stamp). */
  everyPage: boolean;
}

/** How far apart, in percent of the page, two places still count as the same spot. */
const SAME_SPOT = 1;

const overlaps = (a: PercentBox, b: PercentBox) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

export function otherPlaces(
  mark: { pageIndex: number } & PercentBox,
  pages: readonly SearchablePage[],
  measure?: MeasureText,
): OtherPlaces | null {
  const page = pages.find(({ text }) => text.pageIndex === mark.pageIndex);
  if (!page?.glyphs) return null;
  const words = wordsUnderBoxes(page.glyphs as PageGlyph[], page.geometry, [mark], 'most')[0]!;
  const underMark = (place: FindMatch) => place.pageIndex === mark.pageIndex && place.boxes.some((box) => overlaps(box, mark));

  for (const phrase of phrasesOf(words)) {
    const places = findMatches(pages, termFinder(phrase), measure);
    const own = places.find(underMark);
    if (!own || places.every(underMark)) continue;
    const spot = own.boxes[0]!;
    const inSpot = ({ boxes: [box] }: FindMatch) =>
      Math.abs(box!.left - spot.left) <= SAME_SPOT && Math.abs(box!.top - spot.top) <= SAME_SPOT;
    const everyPage = pages.length >= 3 && pages.every(({ text }) =>
      text.pageIndex === mark.pageIndex || places.some((place) => place.pageIndex === text.pageIndex && inSpot(place)));
    return { phrase, places, ownId: own.id, everyPage };
  }
  return null;
}
