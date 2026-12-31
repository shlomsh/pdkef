import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi, beforeAll, beforeEach, afterAll, onTestFinished } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { PDFDocument, PDFName, PDFDict } from '@cantoo/pdf-lib';
import { drawPageAhead, redactPdf, redactPdfAsPictures } from './redact.js';
import { onReportedError } from '#lib/telemetry/errorReport.ts';
import { blurPixels } from './blurPixels.ts';
import { exportTrace } from './exportTrace.ts';
import { createPictureStore, marksKey } from './pictureStore.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { MAX_CANVAS_AREA, RASTER_SCALE, RASTER_JPEG_QUALITY } from '#editor/adapters/pdf/rasterPage.js';
import { pdfLibCannotParse } from '../../../test/support/pdfLibCannotParse.ts';
import { laterRevisionLostPages } from '../../../test/support/pdfPageTreeFixtures.ts';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { EVERY_PLACE, pageWithWordsEverywhere, placesStillIn } from '../../../test/support/pdfWordsEverywhere.js';

// oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's canvas holds no pixels, so what each blur is asked for is the evidence; blurPixels.test.ts blurs real ones.
vi.mock('./blurPixels.ts', () => ({ blurPixels: vi.fn() }));
/** The radius of every blur the last export painted, in order. */
const blurRadii = () => vi.mocked(blurPixels).mock.calls.map(([, radius]) => radius);
beforeEach(() => vi.mocked(blurPixels).mockClear());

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

// The export reads the picture's bytes from a data URL (rasterPage.js).
const jpegDataUrl = () => `data:image/jpeg;base64,${JPEG_1X1_BASE64}`;

// redact.js's destructive path rasterizes a page to a canvas and reads it back
// out with toDataURL(); jsdom implements neither canvas drawing nor encoding,
// so both are stubbed here the same way compress.test.js stubs toBlob/getContext
// for the same reason - a page that goes through this path in the real browser
// never gets touched by the mocked-module component tests (PdfRedactTool.test.tsx
// mocks redact.js outright), so this is the only place the real logic runs.
describe('redactPdf library integration with real fixtures', () => {
  let originalToDataURL;
  let originalGetContext;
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
    originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    originalGetContext = HTMLCanvasElement.prototype.getContext;

    HTMLCanvasElement.prototype.toDataURL = function toDataURL() {
      encodedCanvases.push(this);
      return jpegDataUrl();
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
            return () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0, invertSelf() { return this; } });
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
          return true;
        },
      });
    };
  });

  beforeEach(() => {
    fillRectStyles = [];
    paintOps = [];
    encodedCanvases = [];
  });

  afterAll(() => {
    HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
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

  describe('a second save (PDK-301)', () => {
    const blackout = (id, pageIndex, over = {}) => ({ id, type: 'blackout', pageIndex, left: 10, top: 10, width: 30, height: 20, color: '#000000', ...over });
    let bytes;
    let store;
    /** Saves, and says how many pages were drawn for it. */
    const save = async (elements, options = {}) => {
      encodedCanvases = [];
      const { blob } = await redactPdf(bytes, elements, options.onProgress, { store, ...options });
      return { drawn: encodedCanvases.length, blob };
    };
    beforeEach(async () => {
      bytes = await getFixtureFile('num-5.pdf').arrayBuffer();
      store = createPictureStore(1024 ** 2);
    });

    it('draws nothing when nothing changed, and saves the same file', async () => {
      const marks = [blackout('a', 1), blackout('b', 3)];
      const first = await save(marks);
      const second = await save(marks);
      expect([first.drawn, second.drawn]).toEqual([2, 0]);
      expect(await getPdfDocDetails(second.blob)).toEqual(await getPdfDocDetails(first.blob));
    });

    it('draws only the page whose mark moved', async () => {
      await save([blackout('a', 1), blackout('b', 3)]);
      expect((await save([blackout('a', 1), blackout('b', 3, { left: 12 })])).drawn).toBe(1);
    });

    it('saves a page as it came once its mark was undone, and covers the ones marked since', async () => {
      const all = [0, 1, 2, 3, 4].map((page) => blackout(`p${page}`, page));
      await save(all);
      const { drawn, blob } = await save([all[0], blackout('new', 3, { top: 50 })]);
      expect(drawn).toBe(1);
      const { pageTexts } = await getPdfDocDetails(blob);
      expect(pageTexts.map((text) => text !== '')).toEqual([false, true, true, false, true]);
    });

    it('draws everything again for other bytes, and without a store', async () => {
      await save([blackout('a', 1)]);
      bytes = bytes.slice(0);
      expect((await save([blackout('a', 1)])).drawn).toBe(1);
      store = undefined;
      expect((await save([blackout('a', 1)])).drawn).toBe(1);
    });

    describe('with pages drawn ahead of it (PDK-300)', () => {
      const all = () => [0, 1, 2, 3, 4].map((page) => blackout(`p${page}`, page));
      let paused = 0;
      const pace = () => ({ signal: new AbortController().signal, pause: async () => { paused += 1; } });
      const picture = () => ({ jpeg: new Uint8Array(Buffer.from(JPEG_1X1_BASE64, 'base64')), width: 595, height: 842 });
      const ahead = (marks) => {
        store.open(bytes, marks.map(({ pageIndex }) => pageIndex));
        for (const mark of marks) store.keep(bytes, mark.pageIndex, [mark], picture(), { ahead: true });
      };

      it('draws a page in steps, as a save would, and gives it up when called off', async () => {
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's canvas encodes nothing
        const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob([picture().jpeg])));
        onTestFinished(() => toBlob.mockRestore());
        const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) });
        onTestFinished(() => task.destroy());
        const doc = await task.promise;
        paused = 0;
        const { signal, pause } = pace();
        const made = await drawPageAhead(doc, 1, [blackout('a', 1)], { signal, pause });
        expect([...made.jpeg]).toEqual([...picture().jpeg]);
        expect(paused).toBeGreaterThan(0);
        expect(fillRectStyles).toContain('#000000');
        const stop = new AbortController();
        const late = drawPageAhead(doc, 2, [blackout('a', 2)], { signal: stop.signal, pause: async () => stop.abort() });
        await expect(late).rejects.toMatchObject({ name: 'AbortError' });
        expect(toBlob).toHaveBeenCalledTimes(1);
        // Called off before pdf.js is asked to draw, it never is.
        const render = vi.spyOn(Object.getPrototypeOf(await doc.getPage(1)), 'render');
        onTestFinished(() => render.mockRestore());
        await expect(drawPageAhead(doc, 2, [blackout('a', 2)], { signal: stop.signal, pause })).rejects.toMatchObject({ name: 'AbortError' });
        expect(render).not.toHaveBeenCalled();
      });

      it('draws only the pages it finds no picture of, and counts them apart from an earlier save', async () => {
        const marks = all();
        ahead(marks.slice(0, 3));
        const trace = exportTrace({ bytes: 1, pages: 5, elements: 5, pictures: false });
        const { drawn, blob } = await save(marks, { trace });
        expect(drawn).toBe(2);
        expect((await getPdfDocDetails(blob)).pageTexts).toEqual(['', '', '', '', '']);
        expect(trace.timings()).toMatchObject({ covered: 5, reused: { covered: 0 }, ahead: { covered: 3, blurs: 0, solids: 3 } });
        const again = exportTrace({ bytes: 1, pages: 5, elements: 5, pictures: false });
        await save(marks, { trace: again });
        expect(again.timings()).toMatchObject({ reused: { covered: 5 }, ahead: { covered: 0 } });
      });

      it('uses none for a file that had to be repaired, whose pages on screen may be others', async () => {
        bytes = laterRevisionLostPages().buffer;
        const marks = all().slice(0, 3);
        ahead(marks);
        expect((await save(marks)).drawn).toBe(3);
      });

      it('never uses a picture of other marks, even when the store hands it over, and reports it', async () => {
        const errors = [];
        onTestFinished(onReportedError((error) => errors.push(error)));
        const marks = all();
        ahead(marks);
        const { take } = store;
        // As a mistake in the key would: the picture of the mark before it moved.
        store = { ...store, take: (page) => take(page, marksKey([marks[page]])) };
        const moved = marks.map((mark) => (mark.pageIndex === 2 ? { ...mark, left: 40 } : mark));
        expect((await save(moved)).drawn).toBe(1);
        expect(errors.map(({ name, facts }) => [name, facts.ahead, facts.has_blur])).toEqual([['RedactPictureOutdated', true, false]]);
      });
    });

    it('moves the bar to the end, and says how much was reused', async () => {
      const marks = [blackout('a', 1), blackout('b', 3)];
      await save(marks);
      const seen = [];
      const said = [];
      const trace = exportTrace({ bytes: 1, pages: 5, elements: 3, pictures: false });
      await save([...marks, blackout('c', 4)], { trace, onProgress: (fraction, detail) => { seen.push(fraction); if (detail?.step === 'cover') said.push(`${detail.box} of ${detail.boxes}`); } });
      expect(said).toEqual(['3 of 3']);
      expect(seen).toEqual([...seen].sort((x, y) => x - y));
      expect([seen.at(0), seen.at(-1)]).toEqual([0, 1]);
      expect(trace.timings()).toMatchObject({ covered: 3, reused: { covered: 2, blurs: 0, solids: 2 } });
      // Only the page that was drawn is timed (PDK-249).
      expect(trace.timings().drawn).toEqual([expect.objectContaining({ blurs: 0, parts: { render: expect.any(Number), pause: expect.any(Number), encode: expect.any(Number) } })]);
    });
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

  // The picture is all that is saved of what a covered page holds. The box misses some of the words on purpose: they go too.
  // The file's own details (title, attached files) are kept and listed for the person: exportTraces.test.js.
  it.each([
    ['a blur box', { type: 'blur', left: 10, top: 10, width: 60, height: 20 }],
    ['a blur brush stroke', { type: 'blurStroke', left: 10, top: 10, width: 60, height: 20, points: [[20, 20], [60, 20]], sizePt: 40, strength: 'light' }],
    ['a blackout box', { type: 'blackout', left: 10, top: 10, width: 60, height: 20, color: '#000000' }],
    ['a whiteout box', { type: 'whiteout', left: 10, top: 10, width: 60, height: 20, color: '#ffffff' }],
  ])('leaves nothing behind %s: no text, layer, picture, comment or field', async (_, element) => {
    const source = await pageWithWordsEverywhere();
    expect(await placesStillIn(source), 'the search finds every word that was put in').toEqual(EVERY_PLACE);

    const { blob } = await redactPdf(source, [{ id: 'r1', pageIndex: 0, ...element }]);
    const saved = new Uint8Array(await blob.arrayBuffer());
    expect(await placesStillIn(saved)).toEqual([]);

    const doc = await PDFDocument.load(saved);
    const { node } = doc.getPage(0);
    const pictures = node.Resources().lookup(PDFName.of('XObject'), PDFDict);
    expect(pictures.keys(), 'one picture is the whole page').toHaveLength(1);
    expect(node.lookup(PDFName.of('Annots'))?.size() ?? 0, 'no comment or field').toBe(0);
    expect(doc.catalog.has(PDFName.of('OCProperties')), 'no layers').toBe(false);
  });

  // num-5.pdf's pages render at 500x500px at the export's scale of 2.5, so a
  // full-height (100%) box is 500px tall and a half-height (50%) box is
  // 250px tall. blurStrength.ts's factors (light 0.3, medium 0.4, strong 0.5)
  // apply to the box's own height, not the page's.
  it('blurs at UNSET_BLUR_STRENGTH (0.3) when a blur box carries no strength, so an old file exports as it did', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(blurRadii()).toEqual([150]);
  });

  // RED-24: radius = factor x max(box height, 24pt). num-5.pdf's pages are
  // 500x500px at the export's 2.5x scale, i.e. 200x200pt, so a 5%-tall box is
  // 10pt high - under the 24pt floor. Medium's floor is exactly the old
  // pre-SITE-41 fixed blur (24px at this same 2.5x scale).
  it('floors a small box\'s radius at the old pre-SITE-41 fixed blur', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'medium', pageIndex: 3, left: 0, top: 0, width: 100, height: 5 },
    ]);

    expect(blurRadii()).toEqual([expect.closeTo(24, 5)]);
  });

  it('blurs at the box\'s own strength, relative to its own height', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'light', pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(blurRadii()).toEqual([150]);
  });

  it('exports the slider ends: 0.05 and 0.55 of the box\'s own height (RED-30)', async () => {
    const file = getFixtureFile('num-5.pdf');
    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 0.05, pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
      { id: 'r2', type: 'blur', strength: 0.55, pageIndex: 3, left: 0, top: 0, width: 100, height: 100 },
    ]);

    expect(blurRadii()).toEqual([25, 275]);
  });

  it('gives two boxes of different heights different radii', async () => {
    const file = getFixtureFile('num-5.pdf');

    await redactPdf(file, [
      { id: 'r1', type: 'blur', strength: 'strong', pageIndex: 3, left: 0, top: 0, width: 50, height: 50 },
      { id: 'r2', type: 'blur', strength: 'strong', pageIndex: 3, left: 0, top: 50, width: 100, height: 20 },
    ]);

    // r1: 50% of 500px = 250px tall -> strong radius 125px.
    // r2: 20% of 500px = 100px tall -> strong radius 50px.
    expect(blurRadii()).toEqual([125, 50]);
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

  it('reports every box and the page it is on, moving forward to 1', async () => {
    const box = (id, type, pageIndex, top) => ({ id, type, pageIndex, left: 10, top, width: 30, height: 5, color: '#000000' });
    const seen = [];
    await redactPdf(getFixtureFile('num-5.pdf'), [box('a', 'blur', 1, 10), box('b', 'blur', 1, 30), box('c', 'blackout', 3, 10)], (fraction, detail) => seen.push([fraction, detail]));

    expect(seen.map(([, detail]) => detail)).toEqual([
      { step: 'cover', page: 2, box: 1, boxes: 3 },
      // No solid box on page 2, so still its first.
      { step: 'cover', page: 2, box: 1, boxes: 3 },
      { step: 'cover', page: 2, box: 2, boxes: 3 },
      { step: 'cover', page: 4, box: 3, boxes: 3 },
      { step: 'write' },
      undefined,
    ]);
    const fractions = seen.map(([fraction]) => fraction);
    expect(fractions).toEqual([...fractions].sort((x, y) => x - y));
    expect(fractions.at(0)).toBe(0);
    expect(fractions.at(-1)).toBe(1);
  });

  it.each([
    ['a blur box', { type: 'blur', left: 10, top: 10, width: 30, height: 20 }, 1],
    ['a blur brush stroke', { type: 'blurStroke', left: 10, top: 40, width: 40, height: 10, points: [[20, 45], [40, 45]], sizePt: 40, strength: 'strong' }, 1],
    ['a solid box', { type: 'blackout', left: 10, top: 10, width: 30, height: 20, color: '#000000' }, 0],
  ])('times the blur of %s, and nothing without one', async (_, element, blurred) => {
    const trace = exportTrace({ bytes: 1, pages: 1, elements: 1, pictures: false });
    await redactPdf(getFixtureFile('num-5.pdf'), [{ id: 'r1', pageIndex: 3, ...element }], undefined, { trace });
    expect(blurRadii()).toHaveLength(blurred);
    expect(Object.keys(trace.timings().ms).filter((step) => step === 'blur')).toHaveLength(blurred);
    expect(Object.keys(trace.timings().ms).filter((step) => step === 'pixels')).toHaveLength(blurred);
    expect(trace.timings().ms).toHaveProperty('render');
    expect(trace.timings().drawn).toMatchObject([{ blurs: blurred, canvasMp: expect.any(Number) }]);
  });

  it('leaves a trace that ends at save, all pages done, with the covered count', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) doc.addPage([200, 200]);
    const trace = exportTrace({ bytes: 1, pages: 1, elements: 1, pictures: false });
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
  let originalToDataURL;
  let originalGetContext;
  let calls;

  beforeAll(() => {
    originalToDataURL = HTMLCanvasElement.prototype.toDataURL;
    originalGetContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.toDataURL = function toDataURL(type, quality) {
      calls.push({ canvas: this, op: 'encode', width: this.width, height: this.height, type, quality });
      return jpegDataUrl();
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
          return true;
        },
      });
    };
  });

  beforeEach(() => {
    calls = [];
  });

  afterAll(() => {
    HTMLCanvasElement.prototype.toDataURL = originalToDataURL;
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
    // num-5.pdf renders at 500 x 500px (200 x 200pt, scale 2.5).
    expect(stroke).toMatchObject({ strokeStyle: '#dddddd', lineWidth: 50, lineCap: 'round', lineJoin: 'round' });
    const page = stroke.canvas;
    const path = calls.filter((c) => c.canvas === page && (c.op === 'moveTo' || c.op === 'lineTo'));
    expect(path.map((c) => [c.op, ...c.args])).toEqual([['moveTo', 100, 225], ['lineTo', 200, 225]]);
  });

  // RED-57: a 2000pt page at 2.5x would be 5000px a side, past the canvas cap, so it renders smaller.
  it('lands boxes and strokes where they were drawn on a page rendered below the export scale', async () => {
    const big = await PDFDocument.create();
    big.addPage([2000, 2000]);
    const file = new File([await big.save()], 'big.pdf', { type: 'application/pdf' });
    await redactPdf(file, [
      { id: 'w', type: 'whiteout', pageIndex: 0, left: 10, top: 20, width: 30, height: 10, color: '#f7f1de', colorMode: 'auto' },
      whiteoutStroke({ pageIndex: 0 }),
    ]);
    const { canvas: page, width: W, height: H } = calls.find((c) => c.op === 'encode');
    const scale = W / 2000;
    expect(scale).toBeLessThan(RASTER_SCALE);
    expect(W * H).toBeLessThanOrEqual(MAX_CANVAS_AREA);
    const [x, y, w, h] = calls.find((c) => c.op === 'fillRect' && c.canvas === page && c.fillStyle === '#f7f1de').args;
    expect([x / W, y / H, w / W, h / H]).toEqual([expect.closeTo(0.1, 3), expect.closeTo(0.2, 3), expect.closeTo(0.3, 3), expect.closeTo(0.1, 3)]);
    // The brush is 20pt wide, so its pixel width follows the scale the page rendered at.
    const stroke = calls.find((c) => c.op === 'stroke' && c.canvas === page);
    expect(stroke.lineWidth).toBeCloseTo(20 * scale, 1);
  });

  // PDK-171: Redact keeps the shared picture settings; 2x / 0.85 rang 28 levels in Firefox, past the saved-file check.
  it('renders a covered page at the shared scale and encodes it at the shared quality', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 200]);
    const file = new File([await doc.save()], 'small.pdf', { type: 'application/pdf' });
    await redactPdf(file, [{ id: 'w', type: 'whiteout', pageIndex: 0, left: 10, top: 20, width: 30, height: 10, color: '#ffffff', colorMode: 'auto' }]);
    const encode = calls.find((c) => c.op === 'encode');
    expect([encode.width, encode.height]).toEqual([100 * RASTER_SCALE, 200 * RASTER_SCALE]);
    expect([encode.type, encode.quality]).toEqual(['image/jpeg', RASTER_JPEG_QUALITY]);
  });

  // num-5.pdf renders at 500 x 500px, so this box is 200 x 100px at 50,100: round over 20px on the left and 50px on the right.
  const brushCopy = (over) => ({ id: 'copy', pageIndex: 0, left: 10, top: 20, width: 40, height: 20, roundEnds: [0.1, 0.25], ...over });
  const ENDS = [[70, 150, 20, 50, 0, Math.PI / 2, Math.PI * 1.5], [200, 150, 50, 50, 0, -Math.PI / 2, Math.PI / 2]];

  it('paints a whiteout copy of a stroke with round ends, never as the whole box', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [brushCopy({ type: 'whiteout', color: '#f7f1de' })]);
    const painted = calls.filter((c) => c.fillStyle === '#f7f1de');
    expect(painted.map((c) => c.op)).toEqual(['beginPath', 'ellipse', 'ellipse', 'closePath', 'fill']);
    expect(painted.filter((c) => c.op === 'ellipse').map((c) => c.args)).toEqual(ENDS);
  });

  it('cuts a blur copy of a stroke to the same shape, and only that one', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [brushCopy({ type: 'blur' }), brushCopy({ type: 'blur', id: 'drawn', top: 60, roundEnds: undefined })]);
    const { canvas: page } = calls.find((c) => c.op === 'encode');
    const ops = calls.filter((c) => c.canvas === page && ['save', 'ellipse', 'clip', 'drawImage', 'restore'].includes(c.op));
    const from = ops.findIndex((c) => c.op === 'clip') - 3;
    expect(ops.slice(from).map((c) => c.op)).toEqual(['save', 'ellipse', 'ellipse', 'clip', 'drawImage', 'restore', 'save', 'drawImage', 'restore']);
    expect(ops.filter((c) => c.op === 'ellipse').map((c) => c.args)).toEqual(ENDS);
  });

  it('paints a tap as a disc of the brush diameter', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [whiteoutStroke({ points: [[50, 50]], sizePt: 10, left: 45, top: 45, width: 10, height: 10 })]);
    const arc = calls.find((c) => c.op === 'arc');
    expect(arc.args).toEqual([250, 250, 12.5, 0, Math.PI * 2]);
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
    // Diameter 40pt = 100px; strong 0.5 of max(diameter, 24pt) = 50px.
    expect(blurRadii()).toEqual([50]);
    const clip = calls.find((c) => c.op === 'stroke' && c.composite === 'destination-in');
    expect(clip).toMatchObject({ lineWidth: 100, lineCap: 'round', lineJoin: 'round' });
    // The piece is pasted at the stroke's bbox on the page canvas.
    const page = calls.find((c) => c.op === 'encode').canvas;
    const paste = calls.filter((c) => c.canvas === page && c.op === 'drawImage' && c.args.length === 3).pop();
    expect(paste.args.slice(1)).toEqual([50, 200]);
  });

  it('gives a small blur stroke the 24pt-floor radius, like a small box', async () => {
    await redactPdf(getFixtureFile('num-5.pdf'), [
      { id: 's3', type: 'blurStroke', pageIndex: 2, left: 10, top: 40, width: 40, height: 10, points: [[20, 45], [40, 45]], sizePt: 8, strength: 'medium' },
    ]);
    // 8pt brush: medium radius = 0.4 x 24pt = 9.6pt = 24px.
    expect(blurRadii()).toEqual([expect.closeTo(24, 5)]);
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
      expect(progress.mock.calls.map(([, detail]) => detail)).toEqual([
        { step: 'draw', page: 1, pages: 5 }, { step: 'cover', page: 2, box: 1, boxes: 1 }, ...[3, 4, 5].map((page) => ({ step: 'draw', page, pages: 5 })), { step: 'write' }, undefined,
      ]);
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
