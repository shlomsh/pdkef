/**
 * Where else the words under one box appear, for the note under a freshly
 * drawn box. Pure; no DOM.
 */
import type { PageGlyph } from '../pageGlyphs.ts';
import { wordsUnderBoxes } from '../textLayer.ts';
import { MIN_COVERED_CHARS } from '../check/coveredTerms.ts';
import { findMatches, type SearchablePage } from './findMatches.ts';
import { termFinder } from './finders.ts';
import type { MeasureText } from './matchBoxes.ts';
import type { FindMatch, PercentBox } from './types.ts';

interface OtherPlaces {
  /** The words looked for. Never announced, logged or sent anywhere. */
  phrase: string;
  /** Every place the phrase is, the mark's own included, in page then reading order. */
  places: FindMatch[];
  /** The place the mark itself covers. */
  ownId: string;
  /** The places are one on each page, in the same spot (a header, footer or stamp). */
  everyPage: boolean;
}

/** How far apart, in percent of the page, two places still count as the same spot. */
const SAME_SPOT = 1;

/** The area two boxes share, in percent of the page each way. */
const shared = (a: PercentBox, b: PercentBox) =>
  Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left))
  * Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));

export const overlaps = (a: PercentBox, b: PercentBox) => shared(a, b) > 0;

const endsLabel = (word: string) => /[:：]$/.test(word);

const longEnough = (phrase: string) => phrase.replace(/\s+/g, '').length >= MIN_COVERED_CHARS;

/**
 * The words a box covers, as the phrases worth looking for: the value in
 * "Patient: Dana Example" is what repeats, not the label with it. Everything
 * up to the first word ending in a colon is a label; a later such word is
 * left out and splits the values. Where that leaves nothing long enough, the
 * words are looked for as they are.
 */
function phrasesOf(words: readonly string[]): string[] {
  const runs: string[][] = [[]];
  let labelled = false;
  for (const word of words) {
    if (!endsLabel(word)) {
      runs[runs.length - 1]!.push(word);
      continue;
    }
    if (!labelled) runs[0] = [];
    else runs.push([]);
    labelled = true;
  }
  const phrases = runs.map((run) => run.join(' ')).filter(longEnough);
  if (phrases.length > 0) return phrases;
  const whole = words.join(' ');
  return longEnough(whole) ? [whole] : [];
}

export function otherPlaces(
  mark: { pageIndex: number } & PercentBox,
  pages: readonly SearchablePage[],
  measure?: MeasureText,
): OtherPlaces | null {
  const page = pages.find(({ text }) => text.pageIndex === mark.pageIndex);
  if (!page?.glyphs) return null;
  const words = wordsUnderBoxes(page.glyphs as PageGlyph[], page.geometry, [mark], 'most')[0]!;
  // A box over one line often touches the same words on the line above: the place it covers most of is its own.
  const coveredArea = (place: FindMatch) => (
    place.pageIndex === mark.pageIndex ? place.boxes.reduce((sum, box) => sum + shared(box, mark), 0) : 0
  );

  for (const phrase of phrasesOf(words)) {
    const places = findMatches(pages, termFinder(phrase), measure);
    const own = places.reduce<FindMatch | null>((best, place) => (
      coveredArea(place) > (best ? coveredArea(best) : 0) ? place : best
    ), null);
    if (!own || places.length < 2) continue;
    const spot = own.boxes[0]!;
    const inSpot = ({ boxes: [box] }: FindMatch) =>
      Math.abs(box!.left - spot.left) <= SAME_SPOT && Math.abs(box!.top - spot.top) <= SAME_SPOT;
    const everyPage = pages.length >= 3 && places.length === pages.length && pages.every(({ text }) =>
      text.pageIndex === mark.pageIndex || places.some((place) => place.pageIndex === text.pageIndex && inSpot(place)));
    return { phrase, places, ownId: own.id, everyPage };
  }
  return null;
}
