// THROWAWAY (PDK-296 stage 2): the app's runCheck.ts, able to take the saved file already open and pages already looked at.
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
import { readDocumentTraces } from '/src/tools/redact/lib/documentTraces.js';
import type { DocumentTraces } from '/src/tools/redact/lib/documentTraces.js';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { readGlyphs } from '/src/tools/redact/lib/readGlyphs.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { watchStep, withDeadline } from '#lib/telemetry/watchdog.ts';
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import { PdfOpenTimedOut, PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { SearchablePage } from '/src/tools/redact/lib/find/findMatches.ts';
import { readSearchablePage } from '/src/tools/redact/lib/find/readSearchablePage.ts';
import type { MeasureText } from '/src/tools/redact/lib/find/matchBoxes.ts';
import type { CheckPart } from '/src/tools/redact/lib/exportTrace.ts';
import { CHECK_WORK, checkWork, type OnSaveProgress, type SaveDetail } from '/src/tools/redact/lib/saveWork.ts';
import { checkSavedFile } from '/src/tools/redact/lib/check/checkSavedFile.ts';
import { coveredTerms } from '/src/tools/redact/lib/check/coveredTerms.ts';
import { uniqueTerms } from '/src/tools/redact/lib/check/deletedTerms.ts';
import { readSavedFile } from '/src/tools/redact/lib/check/readSavedFile.ts';
import { readSavedStructure } from '/src/tools/redact/lib/check/savedStructure.ts';
import { withPage } from '/src/tools/redact/lib/withPage.ts';
import { checkBoxesOnPage, checkBoxesOnPicture, paintPage, readableFromPicture } from '/src/tools/redact/lib/check/renderBoxes.ts';
import { browserDecodePicture, type DecodePicture } from '/src/tools/redact/lib/check/paintPicture.ts';
import { wholePagePicture } from '/src/tools/redact/lib/check/picturePage.ts';
import { markHolding, stillUndeleted, termInSight } from '/src/tools/redact/lib/check/inSight.ts';
import type { CheckBox, CheckTerm, SavedFile, SavedStructure, TermResult, UnreadParts } from '/src/tools/redact/lib/check/types.ts';

/** A check still running after a minute. */
class RedactCheckStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor(bytes: number, pages: number) {
    super('RedactCheckStalled', 'the check of a saved copy is taking longer than expected', { bytes, pages }, { limitMs: 60_000 });
  }
}

/** Where a check is, for the report of one that fails or stalls. */
type CheckAt = Facts & { stage: string; done_pages: number };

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
  /** PDK-251: what could not be read, for the person to be told; null when everything was. */
  unread: UnreadParts | null;
}

const createCanvas = (width: number, height: number) => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

const NO_STRUCTURE_FINDING: SavedStructure = { hiddenPages: 0, notOnlyPicture: [], undrawnParts: [], unshownFormParts: [] };

/** PDK-176: the shape is an addition to the check; one it cannot read is reported and null, and the rest of the check stands. */
function readStructure(doc: Parameters<typeof readSavedStructure>[0], picturePages: number[], bytes: number): SavedStructure | null {
  try {
    return readSavedStructure(doc, picturePages);
  } catch (err) {
    reportError('redact', documentFailed('RedactCheckSkippedStructure', err, { bytes, pages: doc.getPageCount(), stage: 'saved_structure' }), 'read_saved_structure');
    return null;
  }
}

/** A page's picture, its decode already under way. */
function decodeAhead(savedLib: Parameters<typeof wholePagePicture>[0], boxes: CheckBox[], pageIndex: number | undefined, decode: DecodePicture | undefined) {
  if (!decode || pageIndex === undefined) return null;
  const picture = wholePagePicture(savedLib, pageIndex);
  if (!picture || !readableFromPicture(picture, boxes.filter((box) => box.pageIndex === pageIndex))) return null;
  // expected: a picture the browser refuses is drawn by pdf.js instead, which names its own failure
  const decoded = decode(picture.jpeg).catch(() => null);
  return { picture, decoded };
}

/** Pages painted per word to see whether it is in sight. A word on more pages than this is running text, judged by these. */
const SIGHT_PAGES = 20;

/** Of `terms`, those the saved page does not show. A page that cannot be painted shows none: that holds the copy. */
async function unseenOn(pdfjs: Awaited<ReturnType<typeof getPdfjs>>, savedDoc: PDFDocumentProxy, saved: SearchablePage, terms: CheckTerm[], bytes: number, measure?: MeasureText): Promise<Set<CheckTerm>> {
  try {
    // The invisible letters too, so a word is looked for where it really is.
    const [glyphs, painted] = await withPage(savedDoc, saved.text.pageIndex + 1, async (page) => [await readGlyphs(pdfjs, page, { invisibleText: true }, undefined, { job: 'RedactCheckSkippedSightText', bytes, pages: savedDoc.numPages }), await paintPage(page, createCanvas)] as const);
    return new Set(terms.filter((term) => !termInSight({ ...saved, glyphs }, painted, term, measure)));
  } catch (err) {
    reportError('redact', documentFailed('RedactCheckSkippedPageLook', err, { bytes, pages: savedDoc.numPages, page: saved.text.pageIndex + 1, stage: 'sight', words: terms.length }), 'paint_saved_page');
    console.error('Redact could not draw a saved page to check it', err);
    return new Set(terms);
  }
}

/** PDK-204: marks which words left in the saved pages' text hold the copy. Each page is painted once for all its words. */
async function withHolds(pdfjs: Awaited<ReturnType<typeof getPdfjs>>, savedDoc: PDFDocumentProxy, { original, saved, measure }: CheckContext, results: TermResult[], bytes: number, looked?: Map<number, unknown>): Promise<TermResult[]> {
  const termsOn = new Map<number, CheckTerm[]>();
  for (const { term, findings } of results) {
    for (const { pageIndex } of findings.filter((finding) => finding.kind === 'in-text').slice(0, SIGHT_PAGES)) termsOn.set(pageIndex!, [...(termsOn.get(pageIndex!) ?? []), term]);
  }
  const unseen = new Map<number, Set<CheckTerm>>();
  // every letter left on a page that was looked at makes a difference to how it looks: all its words are in sight
  for (const [pageIndex, terms] of termsOn) if (!looked?.has(pageIndex)) unseen.set(pageIndex, await unseenOn(pdfjs, savedDoc, saved.pages[pageIndex]!, terms, bytes, measure));
  return markHolding(results, (term, pageIndex) => {
    if (stillUndeleted(term, original[pageIndex], saved.pages[pageIndex]!)) return 'undeleted';
    return unseen.get(pageIndex)?.has(term) ? 'unseen' : undefined;
  });
}

/** Runs the check under a time watch; a failure leaves here named, with the stage it was at. */
export async function runSavedFileCheck(input: Parameters<typeof checkCopy>[0]): Promise<CheckOutcome> {
  const { originalDoc, savedBytes, originalBytes, boxes } = input;
  const at: CheckAt = { stage: 'load_pdfjs', done_pages: 0 };
  const facts = () => ({ bytes: savedBytes.byteLength, pages: originalDoc.numPages, original_bytes: originalBytes.byteLength, boxes: boxes.length, ...at });
  const watch = watchStep('redact', 'stall_check', new RedactCheckStalled(savedBytes.byteLength, originalDoc.numPages), undefined, facts);
  try {
    return await checkCopy(input, at);
  } catch (error) {
    throw documentFailed('RedactCheck', error, facts());
  } finally {
    watch.done();
  }
}

async function checkCopy({
  originalDoc,
  savedBytes,
  originalBytes,
  boxes,
  extraTerms,
  picturePages,
  measure,
  onProgress,
  onPart,
  decodePicture = browserDecodePicture,
  savedTask,
  looked,
  originals,
}: {
  originals?: Promise<SearchablePage>[];
  savedTask?: any;
  looked?: Map<number, Promise<boolean>>;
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
  /** PDK-179: the share of the check done, 0..1, and the page it is on, for the wait before a download. */
  onProgress?: OnSaveProgress;
  /** PDK-249: how long each part took, so a slow save says where in the check the time went. */
  onPart?: (part: CheckPart, ms: number) => void;
  /** Decodes a picture page's JPEG; without one every covered page is drawn by pdf.js. */
  decodePicture?: DecodePicture;
}, at: CheckAt): Promise<CheckOutcome> {
  const pdfjs = await getPdfjs();
  let partStarted = performance.now();
  const took = (part: CheckPart) => {
    const now = performance.now();
    onPart?.(part, now - partStarted);
    partStarted = now;
  };

  // One step per original page, per saved page, per page with a solid box, and one at the end.
  let done = 0;
  let worked = 0;
  let savedPages = originalDoc.numPages;
  let reported = 0;
  const solidBoxPages = [...new Set(boxes.filter((box) => box.type !== 'blur').map((box) => box.pageIndex))];
  const step = (part: keyof typeof CHECK_WORK, detail: SaveDetail = { step: 'check' }) => {
    done += 1;
    worked += CHECK_WORK[part];
    at.done_pages = done;
    // The total firms up once the saved file opens; the share shown never goes back.
    reported = Math.max(reported, Math.min(1, worked / checkWork({ original: originalDoc.numPages, saved: savedPages, solid: solidBoxPages.length })));
    onProgress?.(reported, detail);
  };

  const original: SearchablePage[] = [];
  const coveredPages = [];
  const unreadCovered: number[] = [];
  at.stage = 'read_original';
  for (let pageIndex = 0; pageIndex < originalDoc.numPages; pageIndex += 1) {
    at.page = pageIndex + 1;
    const pageBoxes = boxes.filter((box) => box.pageIndex === pageIndex);
    // RED-15: every page's glyphs (within the budget), so a repeat the check
    // offers to cover is boxed on its real letters, as Find boxes it.
    const page = originals ? await originals[pageIndex]! : await readSearchablePage(pdfjs, originalDoc, pageIndex, {
      needsGlyphs: pageBoxes.length > 0,
      report: { job: 'RedactCheckSkippedPageText', bytes: originalBytes.byteLength, pages: originalDoc.numPages },
    });
    step('original');
    original.push(page);
    if (pageBoxes.length === 0) continue;
    // A page whose text can't be read gives no covered term; its boxes still
    // count for Find's and typed terms, the page was saved as a picture, and the person is told (PDK-251).
    if (page.glyphs) coveredPages.push({ glyphs: page.glyphs, geometry: page.geometry, boxes: pageBoxes });
    else unreadCovered.push(pageIndex);
  }

  took('check_original');
  delete at.page;
  at.stage = 'open_saved';
  const loadingTask = savedTask ?? pdfjs.getDocument({ data: savedBytes.slice(), wasmUrl: PDFJS_WASM_URL });
  try {
    const savedDoc = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'redact_check', limitMs: 60_000, bytes: savedBytes.byteLength }), 'pdf_render', 'deadline_redact_check_open', {
      progress: pdfjsProgress(loadingTask),
      facts: () => ({ original_bytes: originalBytes.byteLength, boxes: boxes.length, ...codeLoadFacts('pdfjs_worker') }),
    });
    savedPages = savedDoc.numPages;
    // Opened once, for the picture pages, the unused parts, the traces and the shape. Our own output: it opens as it is.
    at.stage = 'parse_saved';
    const openLib = async (bytes: Uint8Array, repair = false) => (await openPdfDoc(bytes, { updateMetadata: false, fast: true, repair, report: false })).doc;
    const savedLib = await openLib(savedBytes);
    at.stage = 'read_saved';
    const saved = await readSavedFile(pdfjs, savedDoc, { picturePages, lib: savedLib, onPage: (read) => step('saved', { step: 'check', page: Math.min(read + 1, savedPages), pages: savedPages }) });

    const unsolidPages: number[] = [];
    at.stage = 'box_solidity';
    // The next page's picture decodes off the main thread while this one is read: two are held at most.
    let ahead = decodeAhead(savedLib, boxes, solidBoxPages[0], decodePicture);
    try {
      for (const [order, pageIndex] of solidBoxPages.entries()) {
        at.page = pageIndex + 1;
        const now = ahead;
        ahead = decodeAhead(savedLib, boxes, solidBoxPages[order + 1], decodePicture);
        if (looked?.has(pageIndex)) { if (!(await looked.get(pageIndex))) unsolidPages.push(pageIndex); step('solid'); continue; }
        const pageBoxes = boxes.filter((box) => box.pageIndex === pageIndex);
        // A page that is provably one picture can pass from the saved JPEG; any other, pdf.js draws and judges.
        const solidity = (now && await checkBoxesOnPicture(now.picture, pageBoxes, createCanvas, () => now.decoded))
          || await withPage(savedDoc, pageIndex + 1, (page) => checkBoxesOnPage(page, pageBoxes, createCanvas));
        if (solidity.some((entry) => !entry.solid)) unsolidPages.push(pageIndex);
        step('solid');
      }
    } finally {
      void ahead?.decoded.then((picture) => picture?.close?.()); // reason: left over only when a page above threw, and a failed decode is already null
    }

    took('check_saved');
    delete at.page;
    at.stage = 'match_terms';
    const context = { original, boxes, saved, measure };
    const terms = uniqueTerms([...coveredTerms(coveredPages), ...extraTerms]);
    // The original may have lost its page list (DEBT-55): repair it, quietly, since its open already reported it.
    // A file pdf-lib cannot parse was saved as pictures only; it has no traces to read, so the check runs against the saved file alone.
    at.stage = 'original_traces';
    const originalTraces = await openLib(originalBytes, true).then(readDocumentTraces, (error: unknown) => {
      if (error instanceof PdfParseFailed) return NO_TRACES;
      throw error;
    });
    at.stage = 'saved_traces';
    const traces = { original: originalTraces, saved: readDocumentTraces(savedLib) };
    // The pages the export saved as pictures are the covered ones.
    const structure = readStructure(savedLib, picturePages, savedBytes.byteLength);
    at.stage = 'match';
    const found = checkSavedFile({ ...context, terms });
    took('check_match');
    at.stage = 'sight';
    const results = await withHolds(pdfjs, savedDoc, context, found, savedBytes.byteLength, looked);
    took('check_sight');
    step('end');
    const unread: UnreadParts = { structure: structure === null, unusedParts: saved.unusedPartsUnread === true, coveredWords: unreadCovered };
    const readAll = !unread.structure && !unread.unusedParts && unreadCovered.length === 0;
    return { context, results, unsolidPages, traces, structure: structure ?? NO_STRUCTURE_FINDING, unread: readAll ? null : unread };
  } finally { void loadingTask.destroy(); /* reason: destroy is best effort cleanup after the check has finished */ }
}
