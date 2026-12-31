import type { PageGlyph } from '../pageGlyphs.ts';
import type { PageGeometry } from '#editor/geometry/coords.ts';
import type { RoundEnds } from '#editor/model/editorModel.ts';
import { solidPart } from '../brushEnds.ts';
import { pageGlyphMap } from './itemGlyphs.ts';
import { matchBoxes, type MatchBoxShape, type MeasureText } from './matchBoxes.ts';
import { foldForSearch } from './finders.ts';
import { phraseFinder } from './phrase.ts';
import type { FindMatch, Finder, FoldedText, PageText, PercentBox, TextRange } from './types.ts';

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

/** Does ahead what the first search of a page has to do: folds its text, and finds which letter is which. Both are kept. */
export function readyPage({ text, glyphs }: SearchablePage): void {
  foldOf(text);
  if (glyphs) pageGlyphMap(text, glyphs);
}

/** The ranges `finder` proposes in one page's text, folded once however many words are looked for in it. */
export const rangesIn = (page: PageText, finder: Finder): TextRange[] => finder(page.text, () => foldOf(page));

/** Every range `finder` proposes on every page, in page then reading order,
 * each with its boxes. A range that yields no box (only separators) is dropped. */
export function findMatches(pages: readonly SearchablePage[], finder: Finder, measure?: MeasureText, shape?: MatchBoxShape): FindMatch[] {
  return pages.flatMap(({ text, geometry, glyphs }) => rangesIn(text, finder).flatMap((range) => {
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
export type PhraseSearch = (phrase: string) => FindMatch[];

/** Many boxes over the same words ask once. */
export function phraseSearch(pages: readonly SearchablePage[], measure?: MeasureText): PhraseSearch {
  const found = new Map<string, FindMatch[]>();
  return (phrase) => {
    const known = found.get(phrase) ?? findMatches(pages, phraseFinder(phrase), measure);
    found.set(phrase, known);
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

type Cover = { pageIndex: number; roundEnds?: RoundEnds } & PercentBox;

/** Whether `covers` hide all the words of a place. */
export type HiddenBy = (place: Pick<FindMatch, 'id' | 'pageIndex' | 'start' | 'end'>, covers: readonly Cover[]) => boolean;

/**
 * Judged on the letters' own extent (`core`), not on the taller box a place is covered with, so one drawn just as tall
 * as the letters counts. Each place is measured once.
 */
export function hiddenBy(pages: readonly SearchablePage[], measure?: MeasureText): HiddenBy {
  const pageAt = new Map(pages.map((page) => [page.text.pageIndex, page]));
  const known = new Map<string, PercentBox[]>();
  const letters = ({ id, pageIndex, start, end }: Parameters<HiddenBy>[0]) => {
    const page = pageAt.get(pageIndex);
    const boxes = known.get(id) ?? (page ? matchBoxes(page.text, { start, end }, page.geometry, measure, 'core', page.glyphs) : []);
    known.set(id, boxes);
    return boxes;
  };
  return (place, covers) => {
    const onPage = covers.filter(({ pageIndex }) => pageIndex === place.pageIndex).map(solidPart);
    if (onPage.length === 0) return false;
    const boxes = letters(place);
    return boxes.length > 0 && boxes.every((box) => onPage.some((cover) => contains(cover, box)));
  };
}

/** RED-17: the matches no box hides yet, each with its generous cover boxes. A match only partly hidden is still open. */
export function uncoveredMatches(
  pages: readonly SearchablePage[],
  finder: Finder,
  covers: readonly Cover[],
  measure?: MeasureText,
): FindMatch[] {
  const isHidden = hiddenBy(pages, measure);
  return findMatches(pages, finder, measure).filter((match) => !isHidden(match, covers));
}
