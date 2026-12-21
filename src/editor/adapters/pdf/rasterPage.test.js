// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import {
  RASTER_SCALE,
  RASTER_JPEG_QUALITY,
  MAX_CANVAS_AREA,
  MAX_CANVAS_SIDE,
  rasterScaleFor,
  rasterizePageToJpeg,
} from './rasterPage.js';

// A real PDF page of the given size, opened by the real pdf.js (no document is kept: tests are short).
async function pageOf(w, h) {
  const { PDFDocument } = await getPdfLib();
  const doc = await PDFDocument.create();
  doc.addPage([w, h]);
  const bytes = new Uint8Array(await doc.save());
  const task = pdfjs.getDocument({ data: bytes, useWorkerFetch: false, isEvalSupported: false });
  return (await task.promise).getPage(1);
}

beforeAll(() => pointAtLegacyWorker(pdfjs));

// PDK-165: the picture's bytes come from the real toBlob, never a base64 string through toDataURL.
const observeToBlob = () => vi.spyOn(HTMLCanvasElement.prototype, 'toBlob');

describe('rasterScaleFor', () => {
  it('keeps the shared scale for a normal page', () => {
    expect(rasterScaleFor(100, 200)).toBe(RASTER_SCALE);
  });
  it('shrinks to fit the canvas area and side limits', () => {
    const s = rasterScaleFor(10000, 10000);
    expect(s).toBeLessThan(RASTER_SCALE);
    expect(10000 * s * 10000 * s).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    const thin = rasterScaleFor(20, 100000);
    expect(100000 * thin).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
  });
  it('clamps a scale the caller gives (PDK-171)', () => {
    expect(rasterScaleFor(100, 200, 2)).toBe(2);
    expect(rasterScaleFor(10000, 10000, 2)).toBeLessThan(2);
  });
});

describe('rasterizePageToJpeg', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders at the shared scale, paints between render and encode, returns bytes and point size', async () => {
    const page = await pageOf(100, 200);
    const render = vi.spyOn(page, 'render');
    const encode = observeToBlob();
    const paint = vi.fn();
    const out = await rasterizePageToJpeg(page, { paint });
    const at = (spy) => spy.mock.invocationCallOrder[0];
    expect(at(render)).toBeLessThan(at(paint));
    expect(at(paint)).toBeLessThan(at(encode));
    expect(paint.mock.calls[0][1].width).toBe(100 * RASTER_SCALE);
    // No options: Sign's picture rebuild keeps 2.5x / 0.95 (PDK-171).
    expect([RASTER_SCALE, RASTER_JPEG_QUALITY]).toEqual([2.5, 0.95]);
    expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', RASTER_JPEG_QUALITY);
    const bytes = Array.from(out.jpeg);
    expect(bytes.slice(0, 3)).toEqual([0xff, 0xd8, 0xff]);
    expect(bytes.slice(-2)).toEqual([0xff, 0xd9]);
    expect([out.width, out.height]).toEqual([100, 200]);
  });

  it('renders and encodes at the scale and quality the caller gives (PDK-171)', async () => {
    const encode = observeToBlob();
    const paint = vi.fn();
    await rasterizePageToJpeg(await pageOf(100, 200), { paint, scale: 2, quality: 0.85 });
    expect(paint.mock.calls[0][1].width).toBe(200);
    expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });

  it('never goes through a base64 data URL (PDK-165)', async () => {
    const dataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL');
    await rasterizePageToJpeg(await pageOf(100, 200));
    expect(dataUrl).not.toHaveBeenCalled();
  });

  it('caps the canvas of a huge page and paints with the scale it rendered at', async () => {
    // The canvas is let go once encoded, so its size is read while it is painted.
    const painted = [];
    const paint = (_ctx, viewport, canvas) => painted.push({ scale: viewport.scale, width: canvas.width, height: canvas.height });
    const page = await pageOf(10000, 10000);
    const getViewport = vi.spyOn(page, 'getViewport');
    await rasterizePageToJpeg(page, { paint });
    const [{ width, height, scale }] = painted;
    expect(width * height).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    expect(Math.max(width, height)).toBeLessThanOrEqual(MAX_CANVAS_SIDE);
    expect(scale).toBe(getViewport.mock.calls.at(-1)[0].scale);
  });

  // PDK-165: an export draws many pages in a row; each full-size canvas is let go once its picture is made,
  // not whenever the browser next collects garbage.
  it('lets go of the drawing surface once the picture is made', async () => {
    const create = vi.spyOn(document, 'createElement');
    await rasterizePageToJpeg(await pageOf(100, 200));
    const canvases = create.mock.results.map((r) => r.value).filter((el) => el.tagName === 'CANVAS');
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[0, 0]]);
  });

  it('lets go of the drawing surface when painting it fails too', async () => {
    const create = vi.spyOn(document, 'createElement');
    const paint = () => {
      throw new Error('paint failed');
    };
    await expect(rasterizePageToJpeg(await pageOf(100, 200), { paint })).rejects.toThrow('paint failed');
    const canvases = create.mock.results.map((r) => r.value).filter((el) => el.tagName === 'CANVAS');
    expect(canvases.map((c) => [c.width, c.height])).toEqual([[0, 0]]);
  });

  it('throws instead of returning empty bytes when the browser cannot encode', async () => {
    // A page too small to have a pixel: the real canvas hands back no Blob.
    await expect(rasterizePageToJpeg(await pageOf(0.1, 0.1))).rejects.toThrow('The page picture came back empty.');
  });
});
