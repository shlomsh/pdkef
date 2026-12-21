import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { PDFDocument, PDFName, PDFDict } from '@cantoo/pdf-lib';
import { redactPdf, redactPdfAsPictures, REDACT_RASTER_SCALE, REDACT_JPEG_QUALITY } from './redact.js';
import { exportTrace } from './exportTrace.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { MAX_CANVAS_AREA } from '#editor/adapters/pdf/rasterPage.js';
import { pdfLibCannotParse } from '../../../test/support/pdfLibCannotParse.ts';
import { laterRevisionLostPages } from '../../../test/support/pdfPageTreeFixtures.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';

beforeAll(() => {
  pointAtLegacyWorker(pdfjs);
});

function getFixtureFile(name) {
  const filePath = path.resolve(__dirname, '../../../lib/__fixtures__', name);
  const buffer = fs.readFileSync(filePath);
  return new File([buffer], name, { type: 'application/pdf' });
}

async function getPdfDocDetails(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const loadingTask = pdfjs.getDocument({
    data: bytes,
    useWorkerFetch: false,
    isEvalSupported: false,
  });
  const pdf = await loadingTask.promise;
  const pageTexts = [];
  const pageSizes = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const textContent = await page.getTextContent();
    pageTexts.push(textContent.items.map((item) => item.str).join('').trim());
    const viewport = page.getViewport({ scale: 1 });
    pageSizes.push([Math.round(viewport.width), Math.round(viewport.height)]);
  }
  await loadingTask.destroy();
  return { pageCount: pdf.numPages, pageTexts, pageSizes };
}

// The pdf.js page and document classes the export uses, so a test can watch every page it reads and lets go.
async function pdfjsProtos() {
  const lib = await getPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(fs.readFileSync(path.resolve(__dirname, '../../../lib/__fixtures__', 'num-5.pdf'))) });
  const doc = await task.promise;
  const protos = { doc: Object.getPrototypeOf(doc), page: Object.getPrototypeOf(await doc.getPage(1)) };
  await task.destroy();
  return protos;
}

// PDK-165: each covered page is let go once its picture is made, before the next page is read, so a long
// export never holds every drawn page's parsed content at once.
function expectEachPageLetGoBeforeTheNext(getPage, cleanup, pageNumbers) {
  const reads = getPage.mock.calls.map(([n], i) => [n, getPage.mock.invocationCallOrder[i]]).filter(([n]) => pageNumbers.includes(n));
  expect(reads.map(([n]) => n)).toEqual(pageNumbers);
  expect(cleanup).toHaveBeenCalledTimes(pageNumbers.length);
  const released = cleanup.mock.invocationCallOrder;
  reads.forEach(([, readAt], i) => {
    expect(released[i]).toBeGreaterThan(readAt);
    if (reads[i + 1]) expect(released[i]).toBeLessThan(reads[i + 1][1]);
  });
}

const JPEG_1X1_BASE64 = '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

// PDK-165: the export reads the picture's bytes from a Blob, not a base64 string.
const jpegBlob = () => new Blob([Buffer.from(JPEG_1X1_BASE64, 'base64')], { type: 'image/jpeg' });

// redact.js's destructive path rasterizes a page to a canvas and reads it back
// out with toBlob(); jsdom implements neither canvas drawing nor encoding,
// so both are stubbed here the same way compress.test.js stubs toBlob/getContext
// for the same reason - a page that goes through this path in the real browser
// never gets touched by the mocked-module component tests (PdfRedactTool.test.tsx
// mocks redact.js outright), so this is the only place the real logic runs.
describe('redactPdf library integration with real fixtures', () => {
  let originalToBlob;
  let originalGetContext;
  // Every time a mocked 2D context has `.filter` set, the value lands here in
  // order. Only the blur flatten path in redact.js ever sets `.filter`, so
  // this array's length is exactly the number of blurred canvases built.
  let appliedFilters;
  // Every `fillRect()` call on a mocked 2D context records the fillStyle it
  // was called with, in order. buildBoxBlur's opaque-white fill is the only
  // fillRect on a temp (blur) canvas; a solid redaction box's fillRect lands
  // here too, with its own color.
  let fillRectStyles;
  // Every fillRect and drawImage, in order, with the canvas it landed on,
  // and the canvases the export encoded (the flattened pages).
  let paintOps;
  let encodedCanvases;

  beforeAll(() => {
    originalToBlob = HTMLCanvasElement.prototype.toBlob;
    originalGetContext = HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.toBlob = function toBlob(callback) {
      encodedCanvases.push(this);
      callback(jpegBlob());
    };

    HTMLCanvasElement.prototype.getContext = function getContext() {
      const canvasEl = this;
      const baseContext = {
        canvas: canvasEl,
        fillStyle: '',
        strokeStyle: '',
      };
      return new Proxy(baseContext, {
        get(target, prop) {
          if (prop in target) {
            return target[prop];
          }
          if (prop === 'getTransform') {
            return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
          }
          if (prop === 'fillRect') {
            return () => {
              fillRectStyles.push(target.fillStyle);
              paintOps.push({ canvas: canvasEl, op: 'fill', style: target.fillStyle });
            };
          }
          if (prop === 'drawImage') {
            return (source) => paintOps.push({ canvas: canvasEl, op: 'draw', source });
          }
          return vi.fn();
        },
        set(target, prop, value) {
          target[prop] = value;
          if (prop === 'filter' && value !== 'none') {
            appliedFilters.push(value);
          }
          return true;
        },
      });
    };
  });

  beforeEach(() => {
    appliedFilters = [];
    fillRectStyles = [];
    paintOps = [];
    encodedCanvases = [];
  });

  afterAll(() => {
    HTMLCanvasElement.prototype.toBlob = originalToBlob;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  });

  // DEBT-51: the tool hands over the bytes it read at load time, so a file
  // moved on disk after picking cannot fail the export, and two exports in a
  // row must both find the buffer intact (pdf.js is given a copy).
  it('redacts an ArrayBuffer twice without detaching or changing it', async () => {
    const bytes = await getFixtureFile('num-5.pdf').arrayBuffer();
    const before = new Uint8Array(bytes.slice(0));
    const box = [{ id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' }];
    await redactPdf(bytes, box);
    const { blob } = await redactPdf(bytes, box);
    expect((await getPdfDocDetails(blob)).pageCount).toBe(5);
    expect(bytes.byteLength).toBe(before.length);
    expect(new Uint8Array(bytes)).toEqual(before);
  });

  it('copies pages with no redaction losslessly, keeping their real text layer', async () => {
    const file = getFixtureFile('num-5.pdf');
    const { blob } = await redactPdf(file, []);

    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/pdf');
    const details = await getPdfDocDetails(blob);
    expect(details.pageCount).toBe(5);
    // Untouched by redaction, so still real vector text, not a rasterized image.
    expect(details.pageTexts).toEqual(['11', '12', '13', '14', '15']);
  });

  // A covered page is saved as one picture with no text layer at all, even
  // where a box misses the page's own text entirely (this box sits in the
  // page's upper-left corner; num-5.pdf's "12" glyph core sits much lower).
  // Every other page is still the original lossless copy.
  it('flattens the page carrying a redaction into a picture with no text, whether or not a box reaches the text', async () => {
    const file = getFixtureFile('num-5.pdf');
    const { blob } = await redactPdf(file, [
      { id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' },
    ]);

    const details = await getPdfDocDetails(blob);
    expect(details.pageCount).toBe(5);
    expect(details.pageTexts).toEqual(['11', '', '13', '14', '15']);
  });

  it('preserves the original page dimensions on a flattened page', async () => {
    const file = getFixtureFile('num-5.pdf');
    const untouched = await getPdfDocDetails((await redactPdf(file, [])).blob);
    const flattened = await getPdfDocDetails(
      (
        await redactPdf(file, [
          { id: 'r1', type: 'blackout', pageIndex: 0, left: 0, top: 0, width: 50, height: 50, color: '#000000' },
        ])
      ).blob,
    );

    // The flattened page is rendered at a higher internal scale for crispness,
    // then re-embedded onto a page sized from the ORIGINAL page's point
    // dimensions - so despite the raster round-trip, the page size in the
    // output PDF should be indistinguishable from an untouched page's.
    expect(flattened.pageSizes[0]).toEqual(untouched.pageSizes[0]);
  });

  it('flattens a blur redaction the same destructive way as a solid one', async () => {
    const file = getFixtureFile('num-5.pdf');
    const { blob } = await redactPdf(file, [
      { id: 'r1', type: 'blur', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    const details = await getPdfDocDetails(blob);
    expect(details.pageCount).toBe(5);
    expect(details.pageTexts).toEqual(['11', '12', '13', '', '15']);
  });

  // num-5.pdf's pages render at 400x400px at the export's scale of 2 (PDK-171), so a
  // full-height (100%) box is 400px tall and a half-height (50%) box is
  // 200px tall. blurStrength.ts's factors (light 0.3, medium 0.4, strong 0.5)
  // apply to the box's own height, not the page's.
  it('blurs at UNSET_BLUR_STRENGTH (0.3) when a blur box carries no strength, so an old file exports as it did', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(appliedFilters).toEqual(['blur(120px)']);
  });

  // RED-24: radius = factor x max(box height, 24pt). num-5.pdf's pages are
  // 400x400px at the export's 2x scale, i.e. 200x200pt, so a 5%-tall box is
  // 10pt high - under the 24pt floor. Medium's floor is exactly the old
  // pre-SITE-41 fixed blur (19.2px at this same 2x scale).
  it('floors a small box\'s radius at the old pre-SITE-41 fixed blur', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'medium', pageIndex: 3, left: 0, top: 0, width: 100, height: 5 },
    ]);

    expect(appliedFilters).toHaveLength(1);
    expect(appliedFilters[0]).toMatch(/^blur\(19\.2\d*px\)$/);
  });

  it('blurs at the box\'s own strength, relative to its own height', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'light', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(appliedFilters).toEqual(['blur(120px)']);
  });

  it('exports the slider ends: 0.05 and 0.55 of the box\'s own height (RED-30)', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 0.05, pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
      { id: 'r2', type: 'blur', strength: 0.55, pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(appliedFilters.map((f) => Number.parseFloat(f.slice(5)))).toEqual([expect.closeTo(20, 5), expect.closeTo(220, 5)]);
  });

  it('gives two boxes of different heights different radii', async () => {
    const file = getFixtureFile('num-5.pdf');

    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'strong', pageIndex: 3, left: 0, top: 0, width: 50, height: 50 },
      { id: 'r2', type: 'blur', strength: 'strong', pageIndex: 3, left: 0, top: 50, width: 100, height: 20 },
    ]);

    // r1: 50% of 400px = 200px tall -> strong radius 100px.
    // r2: 20% of 400px = 80px tall -> strong radius 40px.
    expect(appliedFilters).toEqual(['blur(100px)', 'blur(40px)']);
  });

  it('never lets a blur drawn after a blackout paint over it, or sample what it hides', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'b1', type: 'blackout', pageIndex: 3, left: 10, top: 10, width: 40, height: 20, color: '#000000' },
      { id: 'r1', type: 'blur', pageIndex: 3, left: 30, top: 10, width: 40, height: 20 },
    ]);

    const [page] = encodedCanvases;
    const onPage = paintOps.filter((op) => op.canvas === page);
    const firstBlackout = onPage.findIndex((op) => op.op === 'fill' && op.style === '#000000');
    const lastBlackout = onPage.map((op) => op.op === 'fill' && op.style === '#000000').lastIndexOf(true);
    const blurPastes = onPage.map((op, i) => (op.op === 'draw' ? i : -1)).filter((i) => i >= 0);
    // The blackout ends on top of every blur pasted onto the page.
    expect(blurPastes.length).toBeGreaterThan(0);
    expect(lastBlackout).toBeGreaterThan(Math.max(...blurPastes));
    // The blur's source is a copy of the page taken after the blackout was
    // painted, so it never samples the pixels under it.
    const snapshot = paintOps.findIndex((op) => op.op === 'draw' && op.source === page && op.canvas !== page);
    expect(snapshot).toBeGreaterThan(paintOps.indexOf(onPage[firstBlackout]));
  });

  it('fills the temp canvas with opaque white before drawing the blurred region', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(fillRectStyles).toContain('#ffffff');
  });

  it('lets go of each covered page once its picture is made, before reading the next', async () => {
    const protos = await pdfjsProtos();
    const getPage = vi.spyOn(protos.doc, 'getPage');
    const cleanup = vi.spyOn(protos.page, 'cleanup');
    try {
      const box = (pageIndex) => ({ id: `r${pageIndex}`, type: 'blackout', pageIndex, left: 10, top: 10, width: 30, height: 20, color: '#000000' });
      await redactPdf(getFixtureFile('num-5.pdf'), [box(1), box(3)]);
      expectEachPageLetGoBeforeTheNext(getPage, cleanup, [2, 4]);
    } finally {
      getPage.mockRestore();
      cleanup.mockRestore();
    }
  });

  it('reports progress once per page, ending at 1', async () => {
    const file = getFixtureFile('num-5.pdf');
    const progressValues = [];
    await redactPdf(file, [], (fraction) => progressValues.push(fraction));

    expect(progressValues).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('leaves a trace that ends at save, all pages done, with the covered count', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage([200, 200]);
    const trace = exportTrace({ bytes: 1, elements: 1, pictures: false });
    await redactPdf(await doc.save(), [{ id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' }], undefined, { trace });
    expect(trace.facts()).toMatchObject({ phase: 'save', progress_pct: 100, pages: 3, covered_pages: 1 });
  });
});

// A covered page is saved as one picture with no text layer at all
// (2026-09-28); an uncovered page is still the original lossless copy.
describe('redactPdf: a covered page saves with no text layer', () => {
  it('saves a covered page with no text at all, while an uncovered page keeps its own', async () => {
    const file = getFixtureFile('num-5.pdf');
    const { blob } = await redactPdf(file, [
      { id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' },
    ]);

    const details = await getPdfDocDetails(blob);
    // pageIndex 1 (the second page, "12") carried the box: no text at all.
    // pageIndex 0 (uncovered) still has its real, lossless text.
    expect(details.pageTexts[1]).toBe('');
    expect(details.pageTexts[0]).toBe('11');
  });
});

// RED-32: brush strokes. A page with a stroke is a covered page (saved as one
// picture, no text layer), a whiteout stroke is painted with the solids in its
// own colour at the brush diameter, and a blur stroke blurs the post-solids
// snapshot clipped to the stroke.
describe('redactPdf: brush strokes', () => {
  let originalToBlob;
  let originalGetContext;
  let calls;
  let appliedFilters;

  beforeAll(() => {
    originalToBlob = HTMLCanvasElement.prototype.toBlob;
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toBlob = function toBlob(callback, type, quality) {
      calls.push({ canvas: this, op: 'encode', width: this.width, height: this.height, type, quality });
      callback(jpegBlob());
    };
    HTMLCanvasElement.prototype.getContext = function getContext() {
      const canvasEl = this;
      const state = { canvas: canvasEl, fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter' };
      return new Proxy(state, {
        get(t, p) {
          if (p in t) return t[p];
          if (p === 'getTransform') return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
          return (...args) => {
            calls.push({ canvas: canvasEl, op: String(p), args, strokeStyle: t.strokeStyle, fillStyle: t.fillStyle, lineWidth: t.lineWidth, lineCap: t.lineCap, lineJoin: t.lineJoin, composite: t.globalCompositeOperation });
          };
        },
        set(t, p, v) {
          t[p] = v;
          if (p === 'filter' && v !== 'none') appliedFilters.push(v);
          return true;
        },
      });
    };
  });

  beforeEach(() => {
    calls = [];
    appliedFilters = [];
  });

  afterAll(() => {
    HTMLCanvasElement.prototype.toBlob = originalToBlob;
    HTMLCanvasElement.prototype.getContext = originalGetContext;
  });

  const whiteoutStroke = (over = {}) => ({
    id: 's1', type: 'whiteoutStroke', pageIndex: 2, left: 10, top: 40, width: 40, height: 10,
    points: [[20, 45], [40, 45]], sizePt: 20, color: '#dddddd', ...over,
  });

  it('saves a page carrying only a stroke as one picture with no text layer', async () => {
    const { blob } = await redactPdf(getFixtureFile('num-5.pdf'), [whiteoutStroke()]);
    const details = await getPdfDocDetails(blob);
    expect(details.pageTexts).toEqual(['11', '12', '', '14', '15']);
  });

  it('paints a whiteout stroke across the page in its colour at the brush diameter, round-capped', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [whiteoutStroke()]);
    const stroke = calls.find((c) => c.op === 'stroke');
    // num-5.pdf renders at 400 x 400px (200 x 200pt, scale 2).
    expect(stroke).toMatchObject({ strokeStyle: '#dddddd', lineWidth: 40, lineCap: 'round', lineJoin: 'round' });
    const page = stroke.canvas;
    const path = calls.filter((c) => c.canvas === page && (c.op === 'moveTo' || c.op === 'lineTo'));
    expect(path.map((c) => [c.op, ...c.args])).toEqual([['moveTo', 80, 180], ['lineTo', 160, 180]]);
  });

  // RED-57: a 2100pt page at 2x would be 4200px a side, past the canvas cap, so it renders smaller.
  it('lands boxes and strokes where they were drawn on a page rendered below the export scale', async () => {
    const big = await PDFDocument.create();
    big.addPage([2100, 2100]);
    const file = new File([await big.save()], 'big.pdf', { type: 'application/pdf' });
    await redactPdf(file, [
      { id: 'w', type: 'whiteout', pageIndex: 0, left: 10, top: 20, width: 30, height: 10, color: '#f7f1de', colorMode: 'auto' },
      whiteoutStroke({ pageIndex: 0 }),
    ]);
    const { canvas: page, width: W, height: H } = calls.find((c) => c.op === 'encode');
    const scale = W / 2100;
    expect(scale).toBeLessThan(REDACT_RASTER_SCALE);
    expect(W * H).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    const [x, y, w, h] = calls.find((c) => c.op === 'fillRect' && c.canvas === page && c.fillStyle === '#f7f1de').args;
    expect([x / W, y / H, w / W, h / H]).toEqual([expect.closeTo(0.1, 3), expect.closeTo(0.2, 3), expect.closeTo(0.3, 3), expect.closeTo(0.1, 3)]);
    // The brush is 20pt wide, so its pixel width follows the scale the page rendered at.
    const stroke = calls.find((c) => c.op === 'stroke' && c.canvas === page);
    expect(stroke.lineWidth).toBeCloseTo(20 * scale, 1);
  });

  // PDK-171: a covered page is one picture at 2x and JPEG 0.85, lighter than Sign's 2.5x / 0.95.
  it('renders a covered page at the Redact picture scale and encodes it at the Redact quality', async () => {
    expect([REDACT_RASTER_SCALE, REDACT_JPEG_QUALITY]).toEqual([2, 0.85]);
    const doc = await PDFDocument.create();
    doc.addPage([100, 200]);
    const file = new File([await doc.save()], 'small.pdf', { type: 'application/pdf' });
    await redactPdf(file, [{ id: 'w', type: 'whiteout', pageIndex: 0, left: 10, top: 20, width: 30, height: 10, color: '#ffffff', colorMode: 'auto' }]);
    const encode = calls.find((c) => c.op === 'encode');
    expect([encode.width, encode.height]).toEqual([200, 400]);
    expect([encode.type, encode.quality]).toEqual(['image/jpeg', 0.85]);
  });

  it('paints a tap as a disc of the brush diameter', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [whiteoutStroke({ points: [[50, 50]], sizePt: 10, left: 45, top: 45, width: 10, height: 10 })]);
    const arc = calls.find((c) => c.op === 'arc');
    expect(arc.args).toEqual([200, 200, 10, 0, Math.PI * 2]);
    expect(arc.fillStyle).toBe('#dddddd');
  });

  it('paints a whiteout box in its stored colour with no stroke, on a flattened page', async () => {
    const { blob } = await redactPdf(getFixtureFile('num-5.pdf'), [
      { id: 'w', type: 'whiteout', pageIndex: 0, left: 10, top: 20, width: 30, height: 10, color: '#f7f1de', colorMode: 'auto' },
    ]);
    const { canvas: page, width: W, height: H } = calls.find((c) => c.op === 'encode');
    const fill = calls.find((c) => c.op === 'fillRect' && c.canvas === page && c.fillStyle === '#f7f1de');
    expect(fill).toBeTruthy();
    const [x, y, w, h] = fill.args;
    expect(x).toBeCloseTo(0.1 * W);
    expect(y).toBeCloseTo(0.2 * H);
    expect(w).toBeCloseTo(0.3 * W);
    expect(h).toBeCloseTo(0.1 * H);
    expect(calls.filter((c) => c.op === 'strokeRect')).toHaveLength(0);
    expect(calls.filter((c) => c.op === 'stroke' && (c.strokeStyle === '#f7f1de' || c.fillStyle === '#f7f1de'))).toHaveLength(0);
    // Flattened: the covered page is one picture with no text layer.
    const details = await getPdfDocDetails(blob);
    expect(details.pageTexts[0]).toBe('');
    expect(details.pageTexts[1]).toBe('12');
  });

  it('paints a whiteout stroke again after a blur, so a solid always ends on top', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [
      whiteoutStroke(),
      { id: 'b1', type: 'blur', pageIndex: 2, left: 0, top: 0, width: 100, height: 100 },
    ]);
    const strokes = calls.filter((c) => c.op === 'stroke');
    expect(strokes).toHaveLength(2);
    const page = strokes[0].canvas;
    const onPage = calls.filter((c) => c.canvas === page);
    const lastDrawImage = onPage.map((c) => c.op).lastIndexOf('drawImage');
    expect(onPage.indexOf(strokes[1])).toBeGreaterThan(lastDrawImage);
  });

  it('blurs a blur stroke at the rule applied to the brush diameter and clips it to the stroke', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [
      { id: 's2', type: 'blurStroke', pageIndex: 2, left: 10, top: 40, width: 40, height: 10, points: [[20, 45], [40, 45]], sizePt: 40, strength: 'strong' },
    ]);
    // Diameter 40pt = 80px; strong 0.5 of max(diameter, 24pt) = 40px.
    expect(appliedFilters).toEqual(['blur(40px)']);
    const clip = calls.find((c) => c.op === 'stroke' && c.composite === 'destination-in');
    expect(clip).toMatchObject({ lineWidth: 80, lineCap: 'round', lineJoin: 'round' });
    // The piece is pasted at the stroke's bbox on the page canvas.
    const page = calls.find((c) => c.op === 'encode').canvas;
    const paste = calls.filter((c) => c.canvas === page && c.op === 'drawImage' && c.args.length === 3).pop();
    expect(paste.args.slice(1)).toEqual([40, 160]);
  });

  it('gives a small blur stroke the 24pt-floor radius, like a small box', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [
      { id: 's3', type: 'blurStroke', pageIndex: 2, left: 10, top: 40, width: 40, height: 10, points: [[20, 45], [40, 45]], sizePt: 8, strength: 'medium' },
    ]);
    // 8pt brush: medium radius = 0.4 x 24pt = 9.6pt = 19.2px.
    expect(appliedFilters[0]).toMatch(/^blur\(19\.2\d*px\)$/);
  });
  // pdf.js opens it; pdf-lib does not parse it.
  describe('a file pdf.js opens but pdf-lib cannot parse', () => {
    async function headerless() {
      const doc = await PDFDocument.create();
      for (let i = 0; i < 5; i++) doc.addPage([200, 300]);
      return pdfLibCannotParse(await doc.save({ useObjectStreams: false }));
    }

    it('is the fixture shape: openPdfDoc rejects it, pdf.js opens it', async () => {
      const bytes = await headerless();
      await expect(openPdfDoc(bytes, { updateMetadata: false })).rejects.toBeInstanceOf(PdfParseFailed);
      const task = pdfjs.getDocument({ data: bytes.slice(), useWorkerFetch: false, isEvalSupported: false });
      expect((await task.promise).numPages).toBe(5);
      await task.destroy();
    });

    it('fails redactPdf with PdfParseFailed', async () => {
      await expect(redactPdf((await headerless()).buffer, [])).rejects.toBeInstanceOf(PdfParseFailed);
    });

    it('redactPdfAsPictures saves every page, marked or not, as one picture and nothing else', async () => {
      const progress = vi.fn();
      const box = [{ id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' }];
      const { blob } = await redactPdfAsPictures((await headerless()).buffer, box, progress);
      expect(blob.type).toBe('application/pdf');
      expect(progress).toHaveBeenCalledTimes(5);
      expect(progress).toHaveBeenLastCalledWith(1);
      const out = await PDFDocument.load(await blob.arrayBuffer());
      expect(out.getPageCount()).toBe(5);
      for (const page of out.getPages()) {
        const xobjects = page.node.Resources().lookup(PDFName.of('XObject'), PDFDict);
        expect(xobjects.keys()).toHaveLength(1);
      }
      expect((await getPdfDocDetails(blob)).pageTexts).toEqual(['', '', '', '', '']);
      // The marks are painted, onto their own page only.
      const encoded = calls.filter((c) => c.op === 'encode');
      const pages = encoded.map((c) => c.canvas);
      expect(pages).toHaveLength(5);
      const blackouts = (canvas) => calls.filter((c) => c.canvas === canvas && c.op === 'fillRect' && c.fillStyle === '#000000');
      const marked = blackouts(pages[1]);
      expect(marked).toHaveLength(1);
      const [x, y, w, h] = marked[0].args;
      // 10% / 10% of the page, 30% x 20% in size, measured on the canvas as it was encoded.
      expect(x / encoded[1].width).toBeCloseTo(0.1, 5);
      expect(y / encoded[1].height).toBeCloseTo(0.1, 5);
      expect(w / encoded[1].width).toBeCloseTo(0.3, 5);
      expect(h / encoded[1].height).toBeCloseTo(0.2, 5);
      for (const i of [0, 2, 3, 4]) expect(blackouts(pages[i])).toHaveLength(0);
    });

    it('redactPdfAsPictures lets go of each page once its picture is made, before reading the next', async () => {
      const protos = await pdfjsProtos();
      const getPage = vi.spyOn(protos.doc, 'getPage');
      const cleanup = vi.spyOn(protos.page, 'cleanup');
      try {
        await redactPdfAsPictures((await headerless()).buffer, []);
        expectEachPageLetGoBeforeTheNext(getPage, cleanup, [1, 2, 3, 4, 5]);
      } finally {
        getPage.mockRestore();
        cleanup.mockRestore();
      }
    });
  });
});

// DEBT-55: production sends PDFs whose latest revision lost the catalog's /Pages. pdf.js shows them from the earlier
// revision, so Redact opens one; the export repairs pdf-lib's page list and covers the page the person marked.
describe('redactPdf: a PDF whose latest revision lost its page list', () => {
  it('saves every page, the marked one as a picture and the others untouched', async () => {
    const { blob } = await redactPdf(laterRevisionLostPages(), [
      { id: 'r1', type: 'blackout', pageIndex: 1, left: 10, top: 10, width: 30, height: 20, color: '#000000' },
    ]);
    const details = await getPdfDocDetails(blob);
    expect(details.pageSizes).toEqual([[200, 500], [300, 500], [400, 500]]);
    expect(details.pageTexts).toEqual(['Page 1', '', 'Page 3']);
  });
});
