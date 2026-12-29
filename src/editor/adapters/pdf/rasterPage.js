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
 * Whether the bytes are a JPEG: an over-limit or failed encode yields "data:,", never to be embedded as a page.
 * @param {Uint8Array} bytes
 */
export const isJpeg = (bytes) => bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;

/**
 * A drawn page's JPEG, made here and now; throws when the browser gives none.
 * toDataURL, not toBlob: Chromium leaves a toBlob encode for the main thread's spare time and waits up to 1 s
 * for some, so on a busy computer every page of a download waited that long.
 * @param {HTMLCanvasElement} canvas
 */
export function encodeJpeg(canvas) {
  const jpeg = bytesOfDataUrl(canvas.toDataURL('image/jpeg', RASTER_JPEG_QUALITY));
  if (!isJpeg(jpeg)) throw new Error('The page picture came back empty.');
  return jpeg;
}

/**
 * Renders one pdf.js page to a canvas, over which `paint` may draw, and returns what `make` makes of it.
 *
 * @template T
 * @param {import('pdfjs-dist').PDFPageProxy} pdfjsPage
 * @param {{ paint?: (ctx: CanvasRenderingContext2D | null, viewport: import('pdfjs-dist').PageViewport, canvas: HTMLCanvasElement) => void | Promise<void>, make: (canvas: HTMLCanvasElement) => T }} options
 * @returns {Promise<{ made: Awaited<T>, width: number, height: number, renderMs: number, makeMs: number }>}
 *   width and height are the page's size in PDF points; renderMs is how long pdf.js took to draw it, makeMs how long `make` took.
 */
export async function drawPage(pdfjsPage, { paint, make }) {
  const unit = pdfjsPage.getViewport({ scale: 1 });
  const scale = rasterScaleFor(unit.width, unit.height);
  // Paper white behind the page: JPEG has no alpha, a transparent page would come out black.
  const renderStarted = performance.now();
  const canvas = await renderPageToCanvas(pdfjsPage, { scale, offscreen: true });
  const renderMs = performance.now() - renderStarted;
  try {
    if (paint) await paint(canvas.getContext('2d'), pdfjsPage.getViewport({ scale }), canvas);
    const makeStarted = performance.now();
    const made = await make(canvas);
    const makeMs = performance.now() - makeStarted;
    const { width, height } = pageGeometryFromPdfJsPage(pdfjsPage);
    return { made, width, height, renderMs, makeMs };
  } finally {
    // PDK-165: an export draws page after page; the full-size canvas is freed now, not at the next garbage collection.
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * One pdf.js page as a JPEG, with the page's size in PDF points.
 * @param {import('pdfjs-dist').PDFPageProxy} pdfjsPage
 */
export async function rasterizePageToJpeg(pdfjsPage) {
  const { made: jpeg, width, height } = await drawPage(pdfjsPage, { make: encodeJpeg });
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
