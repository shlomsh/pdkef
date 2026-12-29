import type { SearchablePage } from './find/findMatches.ts';

/**
 * PDK-281: whether a document has words that can be picked out one by one. `every_page` and `some_pages` have words that
 * show; `hidden_layer` has only invisible ones, as a scan read by OCR; `none` is a PDF with nothing to read, mostly a scan;
 * `picture` is a PNG or JPG.
 */
export const WORDS_BANDS = ['every_page', 'some_pages', 'hidden_layer', 'none', 'picture'] as const;
export type WordsBand = (typeof WORDS_BANDS)[number];

/** Pure. A page whose glyphs were not read goes by its text alone. */
export function wordsBand(pages: readonly Pick<SearchablePage, 'text' | 'glyphs'>[], isPicture: boolean): WordsBand {
  if (isPicture) return 'picture';
  const worded = pages.filter(({ text }) => text.text.trim() !== '');
  if (worded.length === 0) return 'none';
  const shown = worded.filter(({ glyphs }) => !glyphs || glyphs.some(({ isSpace }) => !isSpace)).length;
  if (shown === 0) return 'hidden_layer';
  return shown === pages.length ? 'every_page' : 'some_pages';
}
