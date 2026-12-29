import type { PDFDocumentProxy } from 'pdfjs-dist';
import { pageGeometryFromPdfJsPage } from '#editor/geometry/coords.ts';
import type { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { readTextItems } from '#lib/pdf/pdfTextItems.ts';
import { readGlyphs } from '../readGlyphs.js';
import { withPage } from '../withPage.ts';
import type { SearchablePage } from './findMatches.ts';
import { GLYPH_BUDGET } from './itemGlyphs.ts';
import { buildPageText } from './pageText.ts';
import type { TextItemLike } from './types.ts';

type Pdfjs = Awaited<ReturnType<typeof getPdfjs>>;

interface Options {
  /** Reads the page's letters even past the budget. */
  needsGlyphs?: boolean;
  /** Names a look at the letters that failed, and the file it was on. */
  report?: Parameters<typeof readGlyphs>[4];
}

// What was read of each open document goes when the document does.
const reads = new WeakMap<PDFDocumentProxy, { pages: Map<number, Promise<SearchablePage>>; glyphsKept: number }>();

const isTextItem = (item: object): item is TextItemLike => typeof (item as TextItemLike).str === 'string';

/** Whether a page of this document was asked for already, and its read did not fail. */
export const hasReadPage = (doc: PDFDocumentProxy, pageIndex: number): boolean => reads.get(doc)?.pages.has(pageIndex) ?? false;

/**
 * One page's searchable text and letters, read once per open document (PDK-249): the pages are read while the person
 * marks, for the note under a box and for Find, and the check of the saved copy used to read every one again while
 * they waited for the download. Letters past `GLYPH_BUDGET` are left out (null) until someone needs them. A read that
 * failed is not kept, and whoever was waiting on someone else's reads the page again.
 */
export function readSearchablePage(pdfjs: Pdfjs, doc: PDFDocumentProxy, pageIndex: number, { needsGlyphs = false, report }: Options = {}): Promise<SearchablePage> {
  const read = reads.get(doc) ?? { pages: new Map<number, Promise<SearchablePage>>(), glyphsKept: 0 };
  reads.set(doc, read);
  const { pages } = read;

  let lettersFailed = false;
  const lettersOf = async (page: Parameters<typeof readGlyphs>[1]) => {
    const glyphs = await readGlyphs(pdfjs, page, undefined, undefined, report);
    lettersFailed = !glyphs;
    read.glyphsKept += glyphs?.length ?? 0;
    return glyphs;
  };
  const keep = (reading: Promise<SearchablePage>) => {
    pages.set(pageIndex, reading);
    const drop = () => { if (pages.get(pageIndex) === reading) pages.delete(pageIndex); };
    // expected: whoever asked hears of a failure from `reading`; here it is only not kept, so the next read starts afresh.
    reading.then(() => { if (lettersFailed) drop(); }, drop);
    return reading;
  };
  const readPage = () => keep(withPage(doc, pageIndex + 1, async (page) => {
    const geometry = pageGeometryFromPdfJsPage(page);
    const items = (await readTextItems(page)).filter(isTextItem);
    const glyphs = needsGlyphs || read.glyphsKept < GLYPH_BUDGET ? await lettersOf(page) : null;
    return { text: buildPageText(pageIndex, items), geometry, glyphs };
  }));

  const known = pages.get(pageIndex);
  if (!known) return readPage();
  const shared = needsGlyphs
    ? keep(known.then(async (page) => (page.glyphs ? page : { ...page, glyphs: await withPage(doc, pageIndex + 1, lettersOf) })))
    : known;
  // expected: a read someone else began and that failed is theirs to report; this caller reads the page itself.
  return shared.catch(readPage);
}
