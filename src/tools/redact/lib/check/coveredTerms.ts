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

const endsLabel = (word: string) => /[:：]$/.test(word);

const longEnough = (phrase: string) => phrase.replace(/\s+/g, '').length >= MIN_COVERED_CHARS;

/**
 * The words a box covers, as the phrases worth looking for: the value in
 * "Patient: Dana Example" is what repeats, not the label with it. Everything
 * up to the first word ending in a colon is a label; a later such word is
 * left out and splits the values. Where that leaves nothing long enough, the
 * words are looked for as they are.
 */
export function phrasesOf(words: readonly string[]): string[] {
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

/**
 * One `CheckTerm` per phrase (`phrasesOf`) of each box across `pages`, in page
 * then box order. A phrase already seen (by its label) is skipped, so the
 * first box to cover a phrase owns its term.
 */
export function coveredTerms(
  pages: { glyphs: PageGlyph[]; geometry: PageGeometry; boxes: PercentBox[] }[],
): CheckTerm[] {
  const terms: CheckTerm[] = [];
  const seen = new Set<string>();

  for (const page of pages) {
    const words = wordsUnderBoxes(page.glyphs, page.geometry, page.boxes);
    for (const phrase of words.flatMap(phrasesOf)) {
      if (seen.has(phrase)) continue;
      seen.add(phrase);
      terms.push({ label: phrase, source: 'covered', finder: termFinder(phrase) });
    }
  }

  return terms;
}
