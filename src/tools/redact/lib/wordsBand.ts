import type { SearchablePage } from './find/findMatches.ts';

/**
 * PDK-281: whether a document has words that can be picked out one by one. `every_page` and `some_pages` have text that
 * shows; `hidden_layer` has text only out of sight, as a scan read by OCR; `few_words` is a line or so at most, as the
 * footer a scanning app adds; `none` is a PDF with nothing to read, mostly a scan; `picture` is a PNG or JPG.
 */
export const WORDS_BANDS = ['every_page', 'some_pages', 'hidden_layer', 'few_words', 'none', 'picture'] as const;
export type WordsBand = (typeof WORDS_BANDS)[number];

/** Letters that make a page one of text: more than "Scanned with CamScanner" or a stamped number. */
const ENOUGH = 40;

/** Pure. A page whose glyphs were not read goes by its text alone. */
export function wordsBand(pages: readonly Pick<SearchablePage, 'text' | 'glyphs'>[], isPicture: boolean): WordsBand {
  if (isPicture) return 'picture';
  const letters = pages.map(({ text }) => text.text.replace(/\s/g, '').length);
  const shown = pages.filter(({ glyphs }, i) => (glyphs ? glyphs.filter(({ unicode }) => unicode.trim() !== '').length : letters[i]) >= ENOUGH).length;
  if (shown > 0) return shown === pages.length ? 'every_page' : 'some_pages';
  if (letters.some((count) => count >= ENOUGH)) return 'hidden_layer';
  return letters.some((count) => count > 0) ? 'few_words' : 'none';
}
