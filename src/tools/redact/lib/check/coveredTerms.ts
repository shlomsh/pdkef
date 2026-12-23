/**
 * RED-17: the words a box covers become `CheckTerm`s so the check can look
 * for them elsewhere in the saved file. Pure; the words themselves come from
 * `wordsUnderBoxes`, the same touch rule a covered page's flatten pass uses
 * to decide what a box hides.
 */
import { wordsUnderBoxes } from '../textLayer.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from '../pageGlyphs.ts';
import type { PercentBox } from '../find/types.ts';
import { termFinder } from '../find/finders.ts';
import type { CheckTerm } from './types.ts';

/** A phrase shorter than this (non-space characters) is too little to search
 * for reliably, so it is dropped rather than turned into a term. */
export const MIN_COVERED_CHARS = 4;

export const longEnough = (phrase: string) => phrase.replace(/\s+/g, '').length >= MIN_COVERED_CHARS;

// Brackets, quotes and full stops, and a dash with a space beside it. Never # @ % or a dash in a number, which are part of the thing itself.
const BEFORE = /^(?:[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'.,;:!?…*،؛؟，。、；：！？]|\p{Pd}*\s)+/u;
const AFTER = /(?:[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'.,;:!?…*،؛؟，。、；：！？]|\s\p{Pd}*)+$/u;

/**
 * The words to look for elsewhere: the name in "(Nomvar," or "Nomvar’s", without what the sentence puts around
 * it, since its other places rarely have the same. Left as they are where that would be too short to look for.
 */
export function barePhrase(phrase: string): string {
  const bare = phrase.replace(BEFORE, '').replace(AFTER, '').replace(/['’]s$/i, '');
  return longEnough(bare) ? bare : phrase;
}

/**
 * One `CheckTerm` per box across `pages`, in page then box order: the words
 * that box covers, joined with a single space (`barePhrase`). A box whose phrase has fewer
 * than `MIN_COVERED_CHARS` non-space characters is skipped, and a phrase
 * already seen (by its label) is skipped too, so the first box to cover a
 * phrase owns its term.
 */
export function coveredTerms(
  pages: { glyphs: PageGlyph[]; geometry: PageGeometry; boxes: PercentBox[] }[],
): CheckTerm[] {
  const terms: CheckTerm[] = [];
  const seen = new Set<string>();

  for (const page of pages) {
    const words = wordsUnderBoxes(page.glyphs, page.geometry, page.boxes);
    for (const boxWords of words) {
      const phrase = barePhrase(boxWords.join(' '));
      if (!longEnough(phrase)) continue;
      if (seen.has(phrase)) continue;
      seen.add(phrase);
      terms.push({ label: phrase, source: 'covered', finder: termFinder(phrase) });
    }
  }

  return terms;
}
