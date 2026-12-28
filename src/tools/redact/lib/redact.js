// @ts-check
import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { pdfjsWithinLimit } from '#lib/pdf/pdfjsImportDeadline.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { toBytes } from '#lib/output/toBytes.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { savePace } from '#lib/pdf/pdfLibPace.ts';
import { getElementDefinition } from '#editor/registry/index.ts';
import { dropUnreachable } from './reachability.js';
import { copyKeptPages } from '#editor/adapters/pdf/keptPages.ts';
import { applyDetailEdits, copyDocumentDetails } from './documentTraces.js';
import { rasterizePageToJpeg, buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';
import { pageForColours, paintMadeUpBlurs, paintSolid, releaseCanvas, shapeOn } from './madeUpBlur.ts';
import { followsPage } from '#editor-ui/whiteout/pageColor.ts';
import { sampleRingColor } from '#editor-ui/whiteout/pageSampling.ts';
import { readColours } from './unreadColour.ts';
import { withPage } from './withPage.ts';

/** @typedef {import('./documentTraces.js').DetailEdits} DetailEdits */
/** @typedef {import('pdfjs-dist').PDFPageProxy} PDFPageProxy */
/** @typedef {import('./redactElements.ts').RedactElement} RedactElement */
/** @typedef {import('./unreadColour.ts').OnColours} OnColours */
/** @typedef {{ type: string, pageIndex: number, id?: string, left?: number, top?: number, width?: number, height?: number, color?: string }} PageElement What any element the export is given holds. */
/** @typedef {import('#editor/model/editorModel.ts').EditorElement} EditorElement */
/** @typedef {import('#editor/registry/types.ts').ElementDefinition} ElementDefinition */
/** @typedef {import('#editor/registry/types.ts').SerializeContext} SerializeContext */
/** @typedef {Extract<ReturnType<ElementDefinition['serialize']>, { kind: string }>} RedactionInstruction */

/**
 * Renders one covered page, paints its boxes, and returns the picture as JPEG
 * bytes with the page's geometry.
 * @param {PDFPageProxy} pdfjsPage
 * @param {readonly PageElement[]} pageElements
 * @param {OnColours} [onColours]
 * @param {import('./exportTrace.ts').ExportTrace} [trace] told the page and canvas, for the report of a page that fails
 */
async function flattenPage(pdfjsPage, pageElements, onColours, trace) {
  const size = pdfjsPage.getViewport({ scale: 1 });
  trace?.drawing({ page: pdfjsPage.pageNumber, page_w: Math.round(size.width), page_h: Math.round(size.height) });
  const picture = await rasterizePageToJpeg(pdfjsPage, {
    paint: (ctx, viewport, canvas) => {
      trace?.drawing({ canvas_w: canvas.width, canvas_h: canvas.height, scale: viewport.scale });
      paintBoxes(/** @type {CanvasRenderingContext2D} */ (ctx), viewport, canvas, pageElements, onColours, trace);
    },
  });
  trace?.rendered(picture.renderMs);
  trace?.encoded(picture.encodeMs);
  return picture;
}

/**
 * The colours the page gives its whiteouts: those that have none yet (PDK-165), and those beside a blur, whose colour was
 * read on screen from a page that still shows the words (madeUpBlur.ts, pageForColours).
 * @param {HTMLCanvasElement} canvas
 * @param {readonly RedactElement[]} elements
 * @param {number} scale
 */
function coloursOnPage(canvas, elements, scale) {
  const blurs = elements.filter((el) => el.type === 'blur' || el.type === 'blurStroke');
  const following = elements.filter((el) => el.type !== 'delete' && followsPage(el));
  const beside = pageForColours(canvas, /** @type {import('./madeUpBlur.ts').Cover[]} */ (following), blurs, scale);
  const colours = readColours(elements, (element) => (beside?.again.has(element.id) ? null : sampleRingColor(canvas, element) ?? '#ffffff'));
  if (!beside) return colours;
  for (const element of following) {
    if (beside.again.has(element.id)) colours.set(element.id, sampleRingColor(beside.copy, /** @type {import('#editor-ui/whiteout/pageColor.ts').PercentBox} */ (element)) ?? '#ffffff');
  }
  releaseCanvas(beside.copy);
  return colours;
}

/**
 * Paints the page's redaction boxes onto its rendered canvas. A whiteout placed before its page was ever drawn has no
 * colour yet (PDK-165): it is read here, before anything covers the page, and passed to `onColours`.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ width: number, height: number, scale: number }} viewport
 * @param {HTMLCanvasElement} canvas
 * @param {readonly PageElement[]} pageElements no `delete` elements: callers filter them out
 * @param {OnColours} [onColours]
 * @param {import('./exportTrace.ts').ExportTrace} [trace]
 */
export function paintBoxes(ctx, viewport, canvas, pageElements, onColours, trace) {
  // The page may have rendered below RASTER_SCALE (RED-57 canvas cap).
  const scale = viewport.scale;
  const colours = coloursOnPage(canvas, /** @type {readonly RedactElement[]} */ (pageElements), scale);
  if (colours.size > 0) onColours?.(colours);

  // Each type owns the instruction it contributes to this destructive,
  // page-scoped flatten pass. The registry makes the type decision; this
  // module intentionally only owns PDF-wide canvas/raster orchestration.
  const instructions = /** @type {readonly RedactElement[]} */ (pageElements).map((element) =>
    /** @type {ElementDefinition} */ (getElementDefinition(/** @type {EditorElement['type']} */ (element.type))).serialize(/** @type {EditorElement} */ (colours.has(element.id) ? { ...element, color: colours.get(element.id) } : element), /** @type {SerializeContext} */ ({ redaction: true })),
  );

  const placed = /** @type {RedactionInstruction[]} */ (instructions.filter(Boolean));
  const solids = placed.filter(({ kind }) => kind !== 'blur');
  const paintSolids = () => {
    for (const { element } of solids) {
      paintSolid(ctx, shapeOn(element, viewport, scale), element.color || '#000000');
    }
  };

  // Solid boxes are painted before a blur looks at the page around it and again after every blur, whatever order the
  // boxes were drawn in: a blur only ever sees what the solid boxes left, and a solid box always ends on top.
  paintSolids();
  const blurs = placed.filter(({ kind }) => kind === 'blur');
  if (blurs.length === 0) return;
  paintMadeUpBlurs(ctx, canvas, /** @type {import('#editor/model/editorModel.ts').BlurElement[]} */ (blurs.map(({ element }) => element)), scale, trace);
  paintSolids();
}

/**
 * Writes the output document: untouched pages copied losslessly, covered
 * pages saved as their picture alone, with no text layer. The source's
 * details are copied over as they came (RED-59), then `finish` edits the
 * output and the person's `details` edits are applied.
 *
 * @param {PDFDocument} sourceDoc
 * @param {Map<number, {jpeg: Uint8Array, width: number, height: number}>} covered
 * @param {{ finish?: (doc: PDFDocument) => void, details?: DetailEdits, trace?: import('./exportTrace.ts').ExportTrace }} [options]
 */
export async function assemble(sourceDoc, covered, options = {}) {
  const newDoc = await PDFDocument.create({ updateMetadata: false });
  // The pictures first, so a kept page's link to a covered page lands on its picture (PDK-176).
  const pictures = new Map();
  for (let i = 0; i < sourceDoc.getPageCount(); i++) {
    const page = covered.get(i);
    if (page) pictures.set(i, await buildImageOnlyPage(newDoc, page.jpeg, page.width, page.height));
  }
  copyKeptPages(sourceDoc, newDoc, pictures);
  copyDocumentDetails(sourceDoc, newDoc, { flattened: covered.keys(), edits: options.details });
  options.finish?.(newDoc);
  applyDetailEdits(newDoc, options.details ?? {});
  dropUnreachable(newDoc);
  options.trace?.phase('save');
  return newDoc.save(savePace());
}

/**
 * Applies redactions to a PDF. A page with a Blur, Blackout or Whiteout box
 * or brush stroke is saved as one picture with them painted in, so nothing under a box
 * survives, and with no text layer at all. Pages with no box are copied
 * losslessly.
 *
 * @param {File|Blob|ArrayBuffer} file - The original PDF file, or the bytes the tool read when it was picked (never re-read a File: DEBT-51)
 * @param {PageElement[]} elements - Array of redaction box objects { pageIndex, left, top, width, height } in percentages
 * @param {(progress: number) => void} [onProgress] - Progress callback
 * @param {{ finish?: (doc: PDFDocument) => void, details?: DetailEdits, trace?: import('./exportTrace.ts').ExportTrace, onColours?: import('./unreadColour.ts').OnColours }} [options] see `assemble`
 * @returns {Promise<{ blob: Blob }>} The processed PDF.
 */
export async function redactPdf(file, elements, onProgress, options = {}) {
  options.trace?.phase('parse');
  // repair: a page list the latest revision lost is rebuilt (DEBT-55); the details read already reported it.
  const { doc: sourceDoc, bytes } = await openPdfDoc(file, { updateMetadata: false, repair: true, report: false });

  // We need pdf.js to render pages to an image canvas for flattening
  const pdfjs = await pdfjsWithinLimit(getPdfjs(), { purpose: 'redact_export', bytes: bytes.byteLength });
  options.trace?.phase('pdfjs_open');
  const loadingTask = pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL });
  const pdfjsDoc = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'redact_export', limitMs: 60_000, bytes: bytes.byteLength }), 'pdf_render', 'deadline_redact_export_open', {
    progress: pdfjsProgress(loadingTask),
    facts: () => ({ elements: elements.length, ...codeLoadFacts('pdfjs_worker') }),
  });

  const covered = new Map();
  const pageCount = sourceDoc.getPageCount();
  const coveredCount = new Set(elements.map((el) => el.pageIndex).filter((i) => i >= 0 && i < pageCount)).size;
  options.trace?.pages(pageCount, coveredCount);
  options.trace?.phase('pages');
  for (let i = 0; i < pageCount; i++) {
    const pageElements = elements.filter((el) => el.pageIndex === i);
    if (pageElements.length > 0) {
      const picture = await withPage(pdfjsDoc, i + 1, (pdfjsPage) => flattenPage(pdfjsPage, pageElements, options.onColours, options.trace));
      covered.set(i, picture);
    }
    onProgress?.((i + 1) / pageCount);
    options.trace?.page(i + 1);
  }
  await loadingTask.destroy();

  options.trace?.phase('assemble');
  const redactedBytes = await assemble(sourceDoc, covered, options);

  return { blob: new Blob([redactedBytes], { type: 'application/pdf' }) };
}

/**
 * The picture-only export, for a file pdf.js opens but pdf-lib cannot parse:
 * every page, marked or not, is rendered, painted and saved as one picture in
 * a new document. The source is never parsed with pdf-lib (openPdfDoc would
 * throw). Nothing else is carried over (no metadata, links, annotations or
 * attachments); that is by design, since the source cannot be read.
 *
 * @param {File|Blob|ArrayBuffer} file
 * @param {PageElement[]} elements
 * @param {(progress: number) => void} [onProgress]
 * @param {{ trace?: import('./exportTrace.ts').ExportTrace, onColours?: import('./unreadColour.ts').OnColours }} [options]
 * @returns {Promise<{ blob: Blob }>}
 */
export async function redactPdfAsPictures(file, elements, onProgress, { trace, onColours } = {}) {
  trace?.phase('parse');
  const bytes = await toBytes(file);
  const pdfjs = await pdfjsWithinLimit(getPdfjs(), { purpose: 'redact_pictures', bytes: bytes.byteLength });
  trace?.phase('pdfjs_open');
  const loadingTask = pdfjs.getDocument({ data: bytes.slice(0), wasmUrl: PDFJS_WASM_URL });
  try {
    const pdfjsDoc = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'redact_pictures', limitMs: 60_000, bytes: bytes.byteLength }), 'pdf_render', 'deadline_redact_pictures_open', {
      progress: pdfjsProgress(loadingTask),
      facts: () => ({ elements: elements.length, ...codeLoadFacts('pdfjs_worker') }),
    });
    const newDoc = await PDFDocument.create({ updateMetadata: false });
    const pageCount = pdfjsDoc.numPages;
    trace?.pages(pageCount, pageCount);
    trace?.phase('pages');
    for (let i = 0; i < pageCount; i++) {
      const pageElements = elements.filter((el) => el.pageIndex === i);
      const page = await withPage(pdfjsDoc, i + 1, (pdfjsPage) => flattenPage(pdfjsPage, pageElements, onColours, trace));
      await buildImageOnlyPage(newDoc, page.jpeg, page.width, page.height);
      onProgress?.((i + 1) / pageCount);
      trace?.page(i + 1);
    }
    trace?.phase('save');
    const saved = await newDoc.save(savePace());
    return { blob: new Blob([saved], { type: 'application/pdf' }) };
  } finally {
    await loadingTask.destroy();
  }
}
