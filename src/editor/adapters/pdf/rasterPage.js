// @ts-check
import { MAX_CANVAS_AREA, MAX_CANVAS_SIDE, clampScaleToCanvas } from '#lib/images/canvasLimits.js';
import { canvasToBlob } from '#lib/images/canvasBlob.js';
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
 * shared scale, lowered so the canvas stays inside the browser's limits. Past
 * them the encode fails and the picture is lost.
 *
 * @param {number} width
 * @param {number} height
 * @returns {number}
 * @testSeam
 */
export function rasterScaleFor(width, height) {
  return clampScaleToCanvas(width, height, RASTER_SCALE);
}

/**
 * The bytes a base64 data URL holds, in a plain loop rather than a callback per byte (PDK-171).
 * @param {string} url
 */
function bytesOfDataUrl(url) {
  const binary = atob(url.slice(url.indexOf(',') + 1));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/**
 * Renders one pdf.js page to a canvas and encodes it as JPEG. `paint(ctx,
 * viewport)` runs after the page render and before encoding, so a caller can
 * draw over the picture.
 *
 * @param {import('pdfjs-dist').PDFPageProxy} pdfjsPage
 * @param {{ paint?: (ctx: CanvasRenderingContext2D | null, viewport: import('pdfjs-dist').PageViewport, canvas: HTMLCanvasElement, renderMs: number) => void | Promise<void>, ahead?: { signal: AbortSignal, pause: () => Promise<void> } }} [options]
 *   `ahead`: nobody waits for this picture yet, so it is made in small steps, with `pause` between them, and given up when `signal` fires. The bytes are the same.
 * @returns {Promise<{ jpeg: Uint8Array, width: number, height: number, renderMs: number, encodeMs: number }>}
 *   width and height are the page's size in PDF points; renderMs is how long pdf.js took to draw it, encodeMs the JPEG encode.
 */
export async function rasterizePageToJpeg(pdfjsPage, { paint, ahead } = {}) {
  const unit = pdfjsPage.getViewport({ scale: 1 });
  const scale = rasterScaleFor(unit.width, unit.height);
  // Paper white behind the page: JPEG has no alpha, a transparent page would come out black.
  const renderStarted = performance.now();
  const canvas = await renderPageToCanvas(pdfjsPage, { scale, offscreen: true, ...ahead });
  const renderMs = performance.now() - renderStarted;
  let jpeg;
  let encodeMs;
  try {
    if (paint) await paint(canvas.getContext('2d'), pdfjsPage.getViewport({ scale }), canvas, renderMs);
    const encodeStarted = performance.now();
    // toDataURL, not toBlob: Chromium leaves a toBlob encode for the main thread's spare time and waits up to 1 s
    // for some, so on a busy computer every page of a download waited that long. Ahead of one, spare time is what we want.
    jpeg = ahead
      ? new Uint8Array(await (await canvasToBlob(canvas, 'image/jpeg', RASTER_JPEG_QUALITY)).arrayBuffer())
      : bytesOfDataUrl(canvas.toDataURL('image/jpeg', RASTER_JPEG_QUALITY));
    encodeMs = performance.now() - encodeStarted;
  } finally {
    // PDK-165: an export draws page after page; the full-size canvas is freed now, not at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
  // An over-limit or failed encode yields "data:,"; never embed that as a page.
  if (jpeg.length < 2 || jpeg[0] !== 0xff || jpeg[1] !== 0xd8) {
    throw new Error('The page picture came back empty.');
  }
  const { width, height } = pageGeometryFromPdfJsPage(pdfjsPage);
  return { jpeg, width, height, renderMs, encodeMs };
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
