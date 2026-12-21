// @ts-check
import { MAX_CANVAS_AREA, MAX_CANVAS_SIDE, clampScaleToCanvas } from '#lib/images/canvasLimits.js';
import { renderPageToCanvas } from '#lib/pdf/renderPage.js';
import { pageGeometryFromPdfJsPage } from '../../geometry/coords.ts';

/**
 * Render scale for a rasterized page: crisp and readable.
 * @testSeam
 */
export const RASTER_SCALE = 2.5;
/**
 * JPEG quality for a rasterized page.
 * @testSeam
 */
export const RASTER_JPEG_QUALITY = 0.95;
/** @testSeam */
export { MAX_CANVAS_AREA, MAX_CANVAS_SIDE };

/**
 * The render scale for a page of the given size at scale 1 (CSS px): the
 * given scale (the shared one by default), lowered so the canvas stays inside
 * the browser's limits. Past them the encode fails and the picture is lost.
 *
 * @param {number} width
 * @param {number} height
 * @param {number} [scale]
 * @returns {number}
 * @testSeam
 */
export function rasterScaleFor(width, height, scale = RASTER_SCALE) {
  return clampScaleToCanvas(width, height, scale);
}

/**
 * Renders one pdf.js page to a canvas and encodes it as JPEG. `paint(ctx,
 * viewport)` runs after the page render and before encoding, so a caller can
 * draw over the picture. `scale` and `quality` default to the shared values;
 * Redact passes lighter ones (PDK-171).
 *
 * @param {import('pdfjs-dist').PDFPageProxy} pdfjsPage
 * @param {{ paint?: (ctx: CanvasRenderingContext2D | null, viewport: import('pdfjs-dist').PageViewport, canvas: HTMLCanvasElement) => void, scale?: number, quality?: number }} [options]
 * @returns {Promise<{ jpeg: Uint8Array, width: number, height: number }>}
 *   width and height are the page's size in PDF points.
 */
export async function rasterizePageToJpeg(pdfjsPage, { paint, scale: wanted = RASTER_SCALE, quality = RASTER_JPEG_QUALITY } = {}) {
  const unit = pdfjsPage.getViewport({ scale: 1 });
  const scale = rasterScaleFor(unit.width, unit.height, wanted);
  // Paper white behind the page: JPEG has no alpha, a transparent page would come out black.
  const canvas = await renderPageToCanvas(pdfjsPage, { scale });
  let jpeg;
  try {
    if (paint) paint(canvas.getContext('2d'), pdfjsPage.getViewport({ scale }), canvas);
    // PDK-165: the bytes come straight from a Blob; a base64 string decoded back cost 7 s of a 300-page export.
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    jpeg = blob ? new Uint8Array(await blob.arrayBuffer()) : new Uint8Array(0);
  } finally {
    // PDK-165: an export draws page after page; the full-size canvas is freed now, not at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
  // An over-limit or failed encode yields no Blob; never embed that as a page.
  if (jpeg.length < 2 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    throw new Error('The page picture came back empty.');
  }
  const { width, height } = pageGeometryFromPdfJsPage(pdfjsPage);
  return { jpeg, width, height };
}

/** Adds a page of the given size (points) holding only the JPEG, edge to edge.
 * @param {import('@cantoo/pdf-lib').PDFDocument} newDoc
 * @param {Uint8Array | ArrayBuffer} jpegBytes
 * @param {number} width
 * @param {number} height
 * @returns {Promise<import('@cantoo/pdf-lib').PDFPage>}
 */
export async function buildImageOnlyPage(newDoc, jpegBytes, width, height) {
  const page = newDoc.addPage([width, height]);
  page.drawImage(await newDoc.embedJpg(jpegBytes), { x: 0, y: 0, width, height });
  return page;
}
