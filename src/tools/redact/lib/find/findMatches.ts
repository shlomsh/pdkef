import type { PageGlyph } from '../pageGlyphs.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import type { RoundEnds } from '#editor/model/editorModel.ts';
import { solidPart } from '../brushEnds.ts';
import { matchBoxes, type MatchBoxShape, type MeasureText } from './matchBoxes.ts';
import { foldForSearch } from './finders.ts';
import { phraseFinder } from './phrase.ts';
import type { FindMatch, Finder, FoldedText, PageText, PercentBox } from './types.ts';

export interface SearchablePage {
  text: PageText;
  geometry: PageGeometry;
  /** RED-15: the page's glyphs (`readPageGlyphs`), so a match is boxed on its
   * real letters. Absent or null where the page's glyphs were not read or
   * could not be, and the box is then estimated from the text item. */
  glyphs?: readonly PageGlyph[] | null;
}

// Folding is nearly all the work of a search, and the same for every phrase looked for in a page.
const folds = new WeakMap<PageText, FoldedText>();
function foldOf(page: PageText): FoldedText {
  const known = folds.get(page) ?? foldForSearch(page.text);
  folds.set(page, known);
  return known;
}

/** Every range `finder` proposes on every page, in page then reading order,
 * each with its boxes. A range that yields no box (only separators) is dropped. */
export function findMatches(pages: readonly SearchablePage[], finder: Finder, measure?: MeasureText, shape?: MatchBoxShape): FindMatch[] {
  return pages.flatMap(({ text, geometry, glyphs }) => finder(text.text, () => foldOf(text)).flatMap((range) => {
    const boxes = matchBoxes(text, range, geometry, measure, shape, glyphs);
    if (boxes.length === 0) return [];
    return [{
      id: `${text.pageIndex}:${range.start}-${range.end}`,
      pageIndex: text.pageIndex,
      start: range.start,
      end: range.end,
      text: text.text.slice(range.start, range.end),
      boxes,
    }];
  }));
}

/** Where a phrase is in the pages. */
export type PhraseSearch = (phrase: string, shape?: MatchBoxShape) => FindMatch[];

/** Many boxes over the same words ask once. */
export function phraseSearch(pages: readonly SearchablePage[], measure?: MeasureText): PhraseSearch {
  const found = new Map<string, FindMatch[]>();
  return (phrase, shape) => {
    const key = `${shape ?? ''}:${phrase}`;
    const known = found.get(key) ?? findMatches(pages, phraseFinder(phrase), measure, shape);
    found.set(key, known);
    return known;
  };
}

/** Whether `inner` lies inside `outer`, with a small tolerance in percent. */
function contains(outer: PercentBox, inner: PercentBox, slack = 0.2): boolean {
  return inner.left >= outer.left - slack
    && inner.top >= outer.top - slack
    && inner.left + inner.width <= outer.left + outer.width + slack
    && inner.top + inner.height <= outer.top + outer.height + slack;
}

/** Whether every box of `match` already sits under one of `covers` on its page,
 * so the find panel can show it as done instead of proposing it again. */
export function isCovered(
  match: FindMatch,
  covers: readonly ({ pageIndex: number; roundEnds?: RoundEnds } & PercentBox)[],
): boolean {
  return match.boxes.every((box) => covers.some((cover) => cover.pageIndex === match.pageIndex && contains(solidPart(cover), box)));
}

/** The ids of the matches a box already hides, judged on the letters' own
 * extent (`core`), so a tightly drawn box counts.
 * @testSeam */
export function coveredMatchIds(
  pages: readonly SearchablePage[],
  finder: Finder,
  covers: readonly ({ pageIndex: number } & PercentBox)[],
  measure?: MeasureText,
): Set<string> {
  return new Set(findMatches(pages, finder, measure, 'core').filter((match) => isCovered(match, covers)).map((match) => match.id));
}

/**
 * RED-17: the matches no box hides yet, each with its generous cover boxes.
 * Hidden is `coveredMatchIds`' call; a match only partly hidden is still
 * open.
 */
export function uncoveredMatches(
  pages: readonly SearchablePage[],
  finder: Finder,
  covers: readonly ({ pageIndex: number } & PercentBox)[],
  measure?: MeasureText,
): FindMatch[] {
  const hidden = coveredMatchIds(pages, finder, covers, measure);
  return findMatches(pages, finder, measure).filter((match) => !hidden.has(match.id));
}
