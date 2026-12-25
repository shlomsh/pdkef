// Renders every page of a PDF to an image Blob (PNG or JPEG) using PDF.js.
// Loaded lazily (dynamic import) so it never blocks the initial page paint.
// The worker is a same-origin bundled asset, never fetched from a CDN (see loadPdfjs.js).
import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { canvasToBlob } from '#lib/images/canvasBlob.js';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { codeLoadFacts } from '#lib/telemetry/codeLoadFacts.ts';
import { pdfjsProgress } from '#lib/pdf/pdfjsProgress.ts';
import { parsePageSelector } from '#lib/pages/pageSelector.js';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { pdfjsWithinLimit } from '#lib/pdf/pdfjsImportDeadline.ts';
import { renderPageToCanvas } from '#lib/pdf/renderPage.js';
import { throwIfAborted } from '#lib/output/abort.js';
import { toBytes } from '#lib/output/toBytes.js';
import { clampScaleToCanvas } from '#lib/images/canvasLimits.js';
import { outputBase, withAffixes } from '#lib/output/outputName.ts';

/** "One tall image" would pass the canvas limits, so every page was drawn smaller than asked. */
class ToImageScaleLowered extends DocumentError {
  constructor(facts) {
    super('ToImageScaleLowered', 'one tall image was drawn at a lower scale than asked', facts);
  }
}
// Once per file: the quiet build runs again on every change.
const lowered = new WeakSet();

const EXTENSION_BY_FORMAT = { 'image/png': 'png', 'image/jpeg': 'jpg' };

export const imageExtension = (format) => EXTENSION_BY_FORMAT[format] ?? 'png';

/** The PDF's name without ".pdf"; what every image file is named after. */
export const imageBaseName = (fileName) => outputBase(fileName, { fallback: 'page' });

/** "<base>.<ext>" for a lone image, "<base>-page-<page>.<ext>" when `page` is given (a number, or the heading's literal "N"). */
/** @param {string} baseName @param {string} extension @param {number | string | null} [page] */
export const imageFileName = (baseName, extension, page = null) =>
  withAffixes(baseName, { suffix: page === null ? '' : `-page-${page}`, ext: extension });

function fillWhiteIfJpeg(context, width, height, format) {
  if (format !== 'image/jpeg') return;
  // JPEG has no alpha channel - fill white first so a transparent PDF
  // background doesn't render as black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
}

// The page's own /Rotate plus the turn the person gave it, kept in [0, 360).
const turnedBy = (page, turn = 0) => (((page.rotate + turn) % 360) + 360) % 360;

/**
 * The scale for a stacked image of pages (each `{ width, height }` at scale 1,
 * turned sizes): the chosen scale, lowered uniformly for every page when the
 * combined canvas (widest page by summed heights) would pass the limits.
 */
export function stackedRenderScale(unitSizes, scale) {
  const width = Math.max(...unitSizes.map((p) => p.width));
  const height = unitSizes.reduce((sum, p) => sum + p.height, 0);
  return clampScaleToCanvas(width, height, scale);
}

/** Opens the PDF for reading its pages. pdf.js v6 exposes teardown on the loading task, not the document proxy. */
async function openPdf(file) {
  const bytes = await toBytes(file);
  const lib = await pdfjsWithinLimit(getPdfjs(), { purpose: 'to_image', bytes: bytes.byteLength });
  const loadingTask = lib.getDocument({ data: bytes, wasmUrl: PDFJS_WASM_URL });
  const pdf = await withDeadline(loadingTask.promise, new PdfOpenTimedOut({ purpose: 'to_image', limitMs: 60_000, bytes: bytes.byteLength }), 'pdf_render', 'deadline_to_image_open', {
    progress: pdfjsProgress(loadingTask),
    facts: () => codeLoadFacts('pdfjs_worker'),
  });
  return { pdf, close: () => loadingTask.destroy() };
}

/**
 * Every page's size at scale 1, as the page is shown and in page order: enough for `stackedRenderScale` to say
 * what one tall image will come out at before it is made.
 * @param {File} file
 * @returns {Promise<{ width: number, height: number }[]>}
 */
export async function readPageSizes(file) {
  const { pdf, close } = await openPdf(file);
  try {
    const sizes = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const { width, height } = (await pdf.getPage(n)).getViewport({ scale: 1 });
      sizes.push({ width, height });
    }
    return sizes;
  } finally {
    await close();
  }
}

// A PNG keeps the page's transparency; a JPEG has no alpha, so it gets paper white.
const renderPage = (page, scale, format, turn) =>
  renderPageToCanvas(page, {
    scale,
    rotation: turnedBy(page, turn),
    background: format === 'image/jpeg' ? '#ffffff' : null,
  });

// Stacks per-page canvases into a single tall canvas, centering narrower
// pages horizontally. Browsers cap canvas height (commonly ~32,767px) and
// total pixel area, so very long or high-scale documents may need a lower
// scale to stay within that ceiling.
function stackCanvases(canvases, format) {
  const width = Math.max(...canvases.map((c) => c.width));
  const height = canvases.reduce((sum, c) => sum + c.height, 0);

  const combined = document.createElement('canvas');
  combined.width = width;
  combined.height = height;
  const context = combined.getContext('2d');
  fillWhiteIfJpeg(context, width, height, format);

  let y = 0;
  for (const canvas of canvases) {
    const x = Math.round((width - canvas.width) / 2);
    context.drawImage(canvas, x, y);
    y += canvas.height;
  }
  return combined;
}

// Converts a PDF File into image Blob(s) using PDF.js.
// format: 'image/png' | 'image/jpeg'.
// scale: render multiplier (1 = ~72dpi, 2 = ~144dpi, 3 = ~216dpi).
// layout: 'separate' (one image per page, default) | 'concatenated' (all
// pages stacked into a single tall image).
// rotations: extra quarter turns by 1-based page number ({ 2: 90 }), added to
// each page's own rotation; the tall image stacks the turned sizes.
// signal: an AbortSignal checked between pages; an abort throws an AbortError
// DOMException (the quiet-time prepare cancels a superseded build this way).
/**
 * @param {File} file
 * @param {{ format?: string, scale?: number, quality?: number, layout?: string, pages?: string,
 *   rotations?: Record<number, number>, onProgress?: (fraction: number) => void, signal?: AbortSignal }} [options]
 * @returns {Promise<{ pageNumber: number, blob: Blob, filename: string }[]>}
 */
export async function convertPdfToImages(
  file,
  {
    format = 'image/png',
    scale = 2,
    quality = 0.92,
    layout = 'separate',
    pages = '',
    rotations = {},
    onProgress,
    signal,
  } = {},
) {
  throwIfAborted(signal);
  const { pdf, close } = await openPdf(file);
  const baseName = imageBaseName(file.name);
  const extension = imageExtension(format);
  const pageNumbers = parsePageSelector(pages, pdf.numPages);

  try {
    const stacked = layout === 'concatenated' && pageNumbers.length > 1;
    // A stack renders every page at one scale chosen from the combined size.
    let renderScale = scale;
    if (stacked) {
      const unitSizes = [];
      for (const pageNumber of pageNumbers) {
        const page = await pdf.getPage(pageNumber);
        unitSizes.push(page.getViewport({ scale: 1, rotation: turnedBy(page, rotations[pageNumber]) }));
      }
      renderScale = stackedRenderScale(unitSizes, scale);
      if (renderScale < scale && !lowered.has(file)) {
        lowered.add(file);
        reportError('pdf_render', new ToImageScaleLowered({ bytes: file.size, pages: pageNumbers.length, asked_scale: scale, used_scale: Math.round(renderScale * 100) / 100 }), 'stack_scale');
      }
    }
    const canvases = [];
    const images = [];
    for (let i = 0; i < pageNumbers.length; i += 1) {
      throwIfAborted(signal);
      const page = await pdf.getPage(pageNumbers[i]);
      const canvas = await renderPage(page, renderScale, format, rotations[pageNumbers[i]]);
      if (stacked) {
        canvases.push(canvas);
      } else {
        // Separate pages: encode now and free the bitmap before the next page,
        // so only one page canvas is alive at a time.
        throwIfAborted(signal);
        let blob;
        try {
          blob = await canvasToBlob(canvas, format, quality);
        } finally {
          canvas.width = 0;
          canvas.height = 0;
        }
        const filename = imageFileName(baseName, extension, pageNumbers.length === 1 ? null : pageNumbers[i]);
        images.push({ pageNumber: pageNumbers[i], blob, filename });
      }
      onProgress?.((i + 1) / pageNumbers.length);
    }

    throwIfAborted(signal);
    if (stacked) {
      const combined = stackCanvases(canvases, format);
      const blob = await canvasToBlob(combined, format, quality);
      return [{ pageNumber: pageNumbers[0], blob, filename: imageFileName(baseName, extension) }];
    }
    return images;
  } finally {
    await close();
  }
}
