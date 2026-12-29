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
import { barePhrase, longEnough, phraseFinder } from '../find/phrase.ts';
import type { CheckTerm } from './types.ts';

/**
 * One `CheckTerm` per box across `pages`, in page then box order: the words
 * that box covers, joined with a single space (`barePhrase`). A box whose phrase
 * is not `longEnough` is skipped, and a phrase
 * already seen (by its label) is skipped too, so the first box to cover a
 * phrase owns its term.
 */
export function coveredTerms(
  pages: { glyphs: readonly PageGlyph[]; geometry: PageGeometry; boxes: PercentBox[] }[],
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
      terms.push({ label: phrase, source: 'covered', finder: phraseFinder(phrase) });
    }
  }

  return terms;
}
