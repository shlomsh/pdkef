/**
 * RED-17: runs the whole check of a saved file. The one module here that
 * loads pdf.js and reads pages; the island reaches it only through a dynamic
 * import after an export, so nobody who never downloads pays for it.
 *
 * The result keeps its `context` so a term the person types later is checked
 * with the pure `checkSavedFile` alone, without reading the file again.
 */
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readDocumentTraces } from '../documentTraces.js';
import type { DocumentTraces } from '../documentTraces.js';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { readGlyphs } from '../readGlyphs.js';
import { pageGeometryFromPdfJsPage } from '#editor/geometry/coords.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import { PdfOpenTimedOut, PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { readTextItems } from '#lib/pdf/pdfTextItems.ts';
import type { SearchablePage } from '../find/findMatches.ts';
import { GLYPH_BUDGET } from '../find/itemGlyphs.ts';
import type { MeasureText } from '../find/matchBoxes.ts';
import { buildPageText } from '../find/pageText.ts';
import type { TextItemLike } from '../find/types.ts';
import { checkSavedFile } from './checkSavedFile.ts';
import { coveredTerms } from './coveredTerms.ts';
import { uniqueTerms } from './deletedTerms.ts';
import { readSavedFile } from './readSavedFile.ts';
import { readSavedStructure } from './savedStructure.ts';
import { withPage } from '../withPage.ts';
import { checkBoxesOnPage, paintPage } from './renderBoxes.ts';
import { markHolding, stillUndeleted, termInSight } from './inSight.ts';
import type { CheckBox, CheckTerm, SavedFile, SavedStructure, TermResult } from './types.ts';

const NO_TRACES: DocumentTraces = {
  title: null, author: null, subject: null, keywords: null, creator: null, producer: null,
  creationDate: null, modDate: null, otherInfoKeys: [], xmp: { present: false, hasHistory: false },
  attachments: [], scripts: { document: false, pages: [] }, pieceInfo: false, thumbnails: [], pageDetails: [],
};

export interface CheckContext {
  original: SearchablePage[];
  boxes: CheckBox[];
  saved: SavedFile;
  measure?: MeasureText;
}

export interface CheckOutcome {
  context: CheckContext;
  results: TermResult[];
  /** Pages with a Blackout or Whiteout that didn't come out one flat colour. */
  unsolidPages: number[];
  /** RED-59: what the original file said about itself, and what the saved one still does. */
  traces: { original: DocumentTraces; saved: DocumentTraces };
  /** PDK-176: what the saved file is made of: hidden pages, covered pages that hold more than their picture. */
  structure: SavedStructure;
}

const isTextItem = (item: object): item is TextItemLike => typeof (item as TextItemLike).str === 'string';

const createCanvas = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/** PDK-176: the shape is an addition to the check; a file it cannot read reports and shows no shape finding, and the rest of the check stands. */
function readStructure(doc: Parameters<typeof readSavedStructure>[0], picturePages: number[]): SavedStructure {
  try {
    return readSavedStructure(doc, picturePages);
  } catch (err) {
    reportError('redact', err, 'read_saved_structure');
    return { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };
  }
}

/** Pages painted per word to see whether it is in sight. A word on more pages than this is running text, judged by these. */
const SIGHT_PAGES = 20;

/** Of `terms`, those the saved page does not show. A page that cannot be painted shows none: that holds the copy. */
async function unseenOn(pdfjs: Awaited<ReturnType<typeof getPdfjs>>, savedDoc: PDFDocumentProxy, saved: SearchablePage, terms: CheckTerm[], measure?: MeasureText): Promise<Set<CheckTerm>> {
  try {
    // The invisible letters too, so a word is looked for where it really is.
    const [glyphs, painted] = await withPage(savedDoc, saved.text.pageIndex + 1, async (page) => [await readGlyphs(pdfjs, page, { invisibleText: true }), await paintPage(page, createCanvas)] as const);
    return new Set(terms.filter((term) => !termInSight({ ...saved, glyphs }, painted, term, measure)));
  } catch (err) {
    reportError('redact', err, 'paint_saved_page');
    console.error('Redact could not draw a saved page to check it', err);
    return new Set(terms);
  }
}

/** PDK-204: marks which words left in the saved pages' text hold the copy. Each page is painted once for all its words. */
async function withHolds(pdfjs: Awaited<ReturnType<typeof getPdfjs>>, savedDoc: PDFDocumentProxy, { original, saved, measure }: CheckContext, results: TermResult[]): Promise<TermResult[]> {
  const termsOn = new Map<number, CheckTerm[]>();
  for (const { term, findings } of results) {
    for (const { pageIndex } of findings.filter((finding) => finding.kind === 'in-text').slice(0, SIGHT_PAGES)) termsOn.set(pageIndex!, [...(termsOn.get(pageIndex!) ?? []), term]);
  }
  const unseen = new Map<number, Set<CheckTerm>>();
  for (const [pageIndex, terms] of termsOn) unseen.set(pageIndex, await unseenOn(pdfjs, savedDoc, saved.pages[pageIndex]!, terms, measure));
  return markHolding(results, (term, pageIndex) => {
    if (stillUndeleted(term, original[pageIndex], saved.pages[pageIndex]!)) return 'undeleted';
    return unseen.get(pageIndex)?.has(term) ? 'unseen' : undefined;
  });
}

export async function runSavedFileCheck({
  originalDoc,
  savedBytes,
  originalBytes,
  boxes,
  extraTerms,
  picturePages,
  measure,
  onProgress,
}: {
  originalDoc: PDFDocumentProxy;
  savedBytes: Uint8Array;
  originalBytes: Uint8Array;
  boxes: CheckBox[];
  /** Words the person deleted. */
  extraTerms: CheckTerm[];
  /** Pages the export saved as pictures. */
  picturePages: number[];
  /** Find's text measurement, so match positions agree with Find's. */
  measure?: MeasureText;
  /** PDK-179: the share of the check done, 0..1, so the wait before a download shows a percent. */
  onProgress?: (fraction: number) => void;
}): Promise<CheckOutcome> {
  const pdfjs = await getPdfjs();

  // One step per original page, per saved page, per page with a solid box, and one at the end.
  let done = 0;
  let savedPages = originalDoc.numPages;
  let reported = 0;
  const solidBoxPages = [...new Set(boxes.filter((box) => box.type !== 'blur').map((box) => box.pageIndex))];
  const step = () => {
    done += 1;
    // The total firms up once the saved file opens; the share shown never goes back.
    reported = Math.max(reported, Math.min(1, done / (originalDoc.numPages + savedPages + solidBoxPages.length + 1)));
    onProgress?.(reported);
  };

  const original: SearchablePage[] = [];
  const coveredPages = [];
  let glyphsKept = 0;
  for (let pageIndex = 0; pageIndex < originalDoc.numPages; pageIndex += 1) {
    const { geometry, items, glyphs } = await withPage(originalDoc, pageIndex + 1, async (page) => {
      const pageGeometry = pageGeometryFromPdfJsPage(page);
      const pageItems = (await readTextItems(page)).filter(isTextItem);
      // RED-15: every page's glyphs (within the budget), so a repeat the check
      // offers to cover is boxed on its real letters, as Find boxes it.
      const pageGlyphs = glyphsKept < GLYPH_BUDGET || boxes.some((box) => box.pageIndex === pageIndex) ? await readGlyphs(pdfjs, page) : null;
      return { geometry: pageGeometry, items: pageItems, glyphs: pageGlyphs };
    });
    step();
    glyphsKept += glyphs?.length ?? 0;
    original.push({ text: buildPageText(pageIndex, items), geometry, glyphs });
    const pageBoxes = boxes.filter((box) => box.pageIndex === pageIndex);
    if (pageBoxes.length === 0) continue;
    // A page whose text can't be read gives no covered term; its boxes still
    // count for Find's and typed terms, and the page was saved as a picture.
    if (glyphs) coveredPages.push({ glyphs, geometry, boxes: pageBoxes });
  }

  const loadingTask = pdfjs.getDocument({ data: savedBytes.slice(), wasmUrl: PDFJS_WASM_URL });
  try {
    const savedDoc = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'redact_check', limitMs: 60_000, bytes: savedBytes.byteLength }), 'pdf_render', 'deadline_redact_check_open', {
      progress: pdfjsProgress(loadingTask),
      facts: () => ({ original_bytes: originalBytes.byteLength, boxes: boxes.length, ...codeLoadFacts('pdfjs_worker') }),
    });
    savedPages = savedDoc.numPages;
    const saved = await readSavedFile(pdfjs, savedDoc, { picturePages, bytes: savedBytes, onPage: step });

    const unsolidPages: number[] = [];
    for (const pageIndex of solidBoxPages) {
      const solidity = await withPage(savedDoc, pageIndex + 1, (page) => checkBoxesOnPage(page, boxes.filter((box) => box.pageIndex === pageIndex), createCanvas));
      if (solidity.some((entry) => !entry.solid)) unsolidPages.push(pageIndex);
      step();
    }

    const context = { original, boxes, saved, measure };
    const terms = uniqueTerms([...coveredTerms(coveredPages), ...extraTerms]);
    // The original may have lost its page list (DEBT-55): repair it, quietly, since its open already reported it.
    // The saved file is our own output and opens as it is.
    const openLib = async (bytes: Uint8Array, repair = false) => (await openPdfDoc(bytes, { updateMetadata: false, fast: true, repair, report: false })).doc;
    // A file pdf-lib cannot parse was saved as pictures only; it has no traces to read, so the check runs against the saved file alone.
    const originalTraces = await openLib(originalBytes, true).then(readDocumentTraces, (error: unknown) => {
      if (error instanceof PdfParseFailed) return NO_TRACES;
      throw error;
    });
    const savedLib = await openLib(savedBytes);
    const traces = { original: originalTraces, saved: readDocumentTraces(savedLib) };
    // The pages the export saved as pictures are the covered ones.
    const structure = readStructure(savedLib, picturePages);
    const results = await withHolds(pdfjs, savedDoc, context, checkSavedFile({ ...context, terms }));
    step();
    return { context, results, unsolidPages, traces, structure };
  } finally { void loadingTask.destroy(); /* reason: destroy is best effort cleanup after the check has finished */ }
}
