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
import { blurRadiusPx } from '#editor/model/blurStrength.ts';
import { dropUnreachable } from './reachability.js';
import { copyKeptPages } from '#editor/adapters/pdf/keptPages.ts';
import { applyDetailEdits, copyDocumentDetails } from './documentTraces.js';
import { rasterizePageToJpeg, buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';
import { strokeInPixels } from '#editor/model/strokeGeometry.ts';
import { blurPixels } from './blurPixels.ts';
import { sampleRingColor } from '#editor-ui/whiteout/pageSampling.ts';
import { readColours } from './unreadColour.ts';
import { readBases, withBases } from './blurBasis.ts';
import { blurBasisUnder } from './blurBasisUnder.ts';
import { withPage } from './withPage.ts';

/** @typedef {import('./documentTraces.js').DetailEdits} DetailEdits */
/** @typedef {import('pdfjs-dist').PDFPageProxy} PDFPageProxy */
/** @typedef {import('./redactElements.ts').RedactElement} RedactElement */
/** @typedef {import('./unreadColour.ts').OnColours} OnColours */
/** @typedef {ReturnType<typeof strokeInPixels>} StrokeInPixels */
/** @typedef {{ type: string, pageIndex: number, id?: string, left?: number, top?: number, width?: number, height?: number, color?: string }} PageElement What any element the export is given holds. */
/** @typedef {import('#editor/model/editorModel.ts').EditorElement} EditorElement */
/** @typedef {import('#editor/registry/types.ts').ElementDefinition} ElementDefinition */
/** @typedef {import('#editor/registry/types.ts').SerializeContext} SerializeContext */
/** @typedef {Extract<ReturnType<ElementDefinition['serialize']>, { kind: string }>} RedactionInstruction */

/**
 * Builds a blurred copy of one box's source region, opaque even where the
 * blur reaches past the page edge.
 *
 * The radius depends on the box's own height (see blurStrength.ts), so each
 * box needs its own blurred canvas rather than one shared per-page blur. The
 * source rect is grown by a margin on every side because a blur needs
 * surrounding pixels to draw from; without the margin the box's edges would
 * ignore what lies beside them. The temp canvas is filled opaque white before
 * drawing and the blur writes opaque pixels, so nothing of the (unblurred)
 * page underneath shows through the pasted result.
 * @param {HTMLCanvasElement} original
 * @param {number} x
 * @param {number} y
 * @param {number} w
 * @param {number} h
 * @param {number} radius
 * @param {import('./exportTrace.ts').ExportTrace} [trace] told how long reading the pixels and the blur itself took
 */
function buildBoxBlur(original, x, y, w, h, radius, trace) {
  const margin = Math.ceil(3 * radius);
  const sx = Math.max(0, x - margin);
  const sy = Math.max(0, y - margin);
  const sw = Math.ceil(Math.min(original.width, x + w + margin) - sx);
  const sh = Math.ceil(Math.min(original.height, y + h + margin) - sy);

  const temp = document.createElement('canvas');
  temp.width = sw;
  temp.height = sh;
  const tctx = /** @type {CanvasRenderingContext2D} */ (temp.getContext('2d', { willReadFrequently: true }));
  tctx.fillStyle = '#ffffff';
  tctx.fillRect(0, 0, sw, sh);
  // A browser that draws on the graphics card does the waiting here, for the page and for its pixels.
  const readStarted = performance.now();
  tctx.drawImage(original, sx, sy, sw, sh, 0, 0, sw, sh);
  // Never the context's own `filter`: Safari ignores it and the words are saved sharp (PDK-203).
  const pixels = tctx.getImageData(0, 0, sw, sh);
  const started = performance.now();
  trace?.pixelsRead(started - readStarted);
  blurPixels(pixels, radius);
  trace?.blurred(performance.now() - started);
  tctx.putImageData(pixels, 0, 0);

  return { canvas: temp, sx, sy };
}

/**
 * Gives a canvas's memory back now: an iPhone allows a page only so much, and collects dropped canvases late.
 * @param {HTMLCanvasElement} canvas
 */
function releaseCanvas(canvas) {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Traces a brush stroke on a 2D context: round caps and joins at the brush
 * diameter, the same shape the screen draws (redactionSurface.ts). `dx`/`dy`
 * shift the path, for painting into a piece canvas cut from the page. A
 * stroke of one spot (or every point the same) is a filled disc, so a tap is
 * a dot whatever the canvas implementation does with zero-length lines.
 * @param {CanvasRenderingContext2D} ctx
 * @param {StrokeInPixels} stroke
 */
function traceStroke(ctx, stroke, dx = 0, dy = 0) {
  const { points, diameter } = stroke;
  ctx.lineWidth = diameter;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const [fx, fy] = points[0];
  if (points.every(([px, py]) => px === fx && py === fy)) {
    ctx.beginPath();
    ctx.arc(fx + dx, fy + dy, diameter / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(fx + dx, fy + dy);
  for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0] + dx, points[i][1] + dy);
  ctx.stroke();
}

/**
 * A box's outline: square, or with the round ends of a brush copy, the shape `border-radius` gives it on screen (redactionSurface.ts).
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ x: number, y: number, w: number, h: number }} box
 * @param {import('#editor/model/editorModel.ts').RoundEnds} ends
 */
function traceBox(ctx, { x, y, w, h }, [left, right]) {
  const [l, r, middle] = [left * w, right * w, y + h / 2];
  ctx.beginPath();
  ctx.ellipse(x + l, middle, l, h / 2, 0, Math.PI / 2, Math.PI * 1.5);
  ctx.ellipse(x + w - r, middle, r, h / 2, 0, -Math.PI / 2, Math.PI / 2);
  ctx.closePath();
}

/**
 * Builds a stroke's blur: the blurred source clipped to the stroke shape, in
 * a piece canvas the size of the stroke's bbox. The radius is the blur rule
 * applied to the brush diameter, as on screen.
 * @param {HTMLCanvasElement} source
 * @param {StrokeInPixels} stroke
 * @param {unknown} strength
 * @param {number} scale
 * @param {import('./exportTrace.ts').ExportTrace} [trace]
 */
function buildStrokeBlur(source, stroke, strength, scale, trace) {
  const { x, y, w, h } = stroke;
  const radius = blurRadiusPx(strength, stroke.diameter, scale);
  const { canvas: blurred, sx, sy } = buildBoxBlur(source, x, y, w, h, radius, trace);
  const piece = document.createElement('canvas');
  piece.width = Math.max(1, Math.ceil(w));
  piece.height = Math.max(1, Math.ceil(h));
  const pctx = /** @type {CanvasRenderingContext2D} */ (piece.getContext('2d'));
  pctx.drawImage(blurred, x - sx, y - sy, w, h, 0, 0, w, h);
  releaseCanvas(blurred);
  // Keep the blurred pixels only where the brush passed.
  pctx.globalCompositeOperation = 'destination-in';
  pctx.fillStyle = '#000000';
  pctx.strokeStyle = '#000000';
  traceStroke(pctx, stroke, -x, -y);
  return piece;
}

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
  const colours = readColours(/** @type {readonly RedactElement[]} */ (pageElements), (element) => sampleRingColor(canvas, element) ?? '#ffffff');
  if (colours.size > 0) onColours?.(colours);
  // A blur on a page never drawn on screen is measured here too, before anything covers the page.
  const boxes = withBases(/** @type {readonly RedactElement[]} */ (pageElements), readBases(/** @type {readonly RedactElement[]} */ (pageElements), (_page, box) => blurBasisUnder(canvas, box)));
  // The page may have rendered below RASTER_SCALE (RED-57 canvas cap).
  const scale = viewport.scale;

  // Each type owns the instruction it contributes to this destructive,
  // page-scoped flatten pass. The registry makes the type decision; this
  // module intentionally only owns PDF-wide canvas/raster orchestration.
  const instructions = boxes.map((element) =>
    /** @type {ElementDefinition} */ (getElementDefinition(/** @type {EditorElement['type']} */ (element.type))).serialize(/** @type {EditorElement} */ (colours.has(element.id) ? { ...element, color: colours.get(element.id) } : element), /** @type {SerializeContext} */ ({ redaction: true })),
  );

  const placed = /** @type {RedactionInstruction[]} */ (instructions.filter(Boolean)).map((instruction) => {
    const { element } = instruction;
    // RED-32: a brush stroke carries its points; every other element is a box.
    const stroke = Array.isArray(element.points)
      ? strokeInPixels(/** @type {Parameters<typeof strokeInPixels>[0]} */ (element), viewport.width, viewport.height, scale)
      : null;
    return {
      instruction,
      stroke,
      x: (element.left / 100) * viewport.width,
      y: (element.top / 100) * viewport.height,
      w: (element.width / 100) * viewport.width,
      h: (element.height / 100) * viewport.height,
    };
  });
  const solids = placed.filter(({ instruction }) => instruction.kind !== 'blur');
  const blurs = placed.filter(({ instruction }) => instruction.kind === 'blur');
  const paintSolids = () => {
    for (const { instruction, stroke, x, y, w, h } of solids) {
      const color = instruction.element.color || '#000000';
      ctx.fillStyle = color;
      if (stroke) {
        ctx.strokeStyle = color;
        traceStroke(ctx, stroke);
      } else if (instruction.element.roundEnds) {
        traceBox(ctx, { x, y, w, h }, instruction.element.roundEnds);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, w, h);
      }
    }
  };

  // Solid boxes are painted before a blur samples the page and again after
  // every blur, whatever order the boxes were drawn in. A blur overlapping a
  // Blackout used to paste the original, blurred, back over it: it sampled
  // the page before any box, secret included. Now a blur only ever sees
  // what the solid boxes left, and a solid box always ends on top.
  paintSolids();
  if (blurs.length > 0) {
    // A blur box's radius follows the words it covers, or its OWN height (blurStrength.ts),
    // so boxes can't share one page-wide blurred canvas. One snapshot, taken
    // after the solid boxes and before any blur, is every blur's source, so
    // overlapping blurs don't blur each other twice.
    const source = document.createElement('canvas');
    source.width = canvas.width;
    source.height = canvas.height;
    /** @type {CanvasRenderingContext2D} */ (source.getContext('2d')).drawImage(canvas, 0, 0);
    for (const { instruction, stroke, x, y, w, h } of blurs) {
      if (stroke) {
        const piece = buildStrokeBlur(source, stroke, instruction.element.strength, scale, trace);
        ctx.drawImage(piece, x, y);
        releaseCanvas(piece);
        continue;
      }
      const { strength, blurBasis } = /** @type {import('#editor/model/editorModel.ts').BlurElement} */ (instruction.element);
      const radius = blurRadiusPx(strength, h, scale, typeof blurBasis !== 'number' ? h : (blurBasis / 100) * viewport.height);
      const { canvas: blurred, sx, sy } = buildBoxBlur(source, x, y, w, h, radius, trace);
      ctx.save();
      if (instruction.element.roundEnds) {
        traceBox(ctx, { x, y, w, h }, instruction.element.roundEnds);
        ctx.clip();
      }
      ctx.drawImage(blurred, x - sx, y - sy, w, h, x, y, w, h);
      ctx.restore();
      releaseCanvas(blurred);
    }
    releaseCanvas(source);
    paintSolids();
  }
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
