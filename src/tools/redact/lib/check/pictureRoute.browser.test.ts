/**
 * The check passes a picture page from its own JPEG instead of drawing it with pdf.js (`paintPicture.ts`). That is only
 * right while both give all but the same pixels, which needs a real decoder and a real canvas, so it is proved here: on
 * a real export, and on saved pages that leak by a hair. A pdf.js upgrade that changes how it draws a picture fails here.
 */
import { describe, expect, it, vi } from 'vitest';
import { PDFDocument, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { buildImageOnlyPage } from '#editor/adapters/pdf/rasterPage.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { redactPdf } from '../redact.js';
import { boxSolidity } from './boxSolidity.ts';
import { checkBoxesFromElements } from './checkBoxes.ts';
import { browserDecodePicture, paintPicture } from './paintPicture.ts';
import { wholePagePicture } from './picturePage.ts';
import { paintPage } from './renderBoxes.ts';
import { runSavedFileCheck } from './runCheck.ts';
import type { CheckBox } from './types.ts';

const [WIDTH, HEIGHT] = [595.276, 841.89];
/** Levels the boxes' pixels may differ by: clipping a draw to the boxes moves a few by one or two in Chromium. */
const CLOSE = 2;
const SCALE = 2;
const WHOLE_PAGE = { left: 0, top: 0, width: 100, height: 100 };

const createCanvas = (width: number, height: number) => Object.assign(document.createElement('canvas'), { width, height });

/** Half a page each way: these pages' boxes are what is looked at, and a full page costs four times as much. */
const [HALF_W, HALF_H] = [WIDTH / 2, HEIGHT / 2];

/** A saved file of small picture pages, each drawn by `paint` at the export's pixels per point. */
async function pictureFile(paints: ((ctx: CanvasRenderingContext2D) => void)[]) {
  const doc = await PDFDocument.create();
  for (const paint of paints) {
    const canvas = createCanvas(HALF_W * 2.5, HALF_H * 2.5);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    paint(ctx);
    const jpeg = Uint8Array.from(atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1]!), (c) => c.charCodeAt(0));
    await buildImageOnlyPage(doc, jpeg, HALF_W, HALF_H);
  }
  return doc.save();
}

/** Each page's verdicts by both routes, and how far apart their pixels are: over the whole page, and inside its boxes when only those are drawn. */
async function bothRoutes(bytes: Uint8Array, boxes: CheckBox[]) {
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice(), wasmUrl: PDFJS_WASM_URL });
  const doc = await task.promise;
  const { doc: lib } = await openPdfDoc(bytes, { updateMetadata: false, fast: true });
  const pages = [];
  for (let pageIndex = 0; pageIndex < doc.numPages; pageIndex += 1) {
    const drawn = await paintPage(await doc.getPage(pageIndex + 1), createCanvas);
    const on = boxes.filter((box) => box.pageIndex === pageIndex);
    const picture = wholePagePicture(lib, pageIndex)!;
    const whole = (await paintPicture(picture, [WHOLE_PAGE], SCALE, createCanvas, browserDecodePicture!))!;
    const boxed = (await paintPicture(picture, on, SCALE, createCanvas, browserDecodePicture!))!;
    const verdicts = (page: { data: Uint8ClampedArray; width: number; height: number }) => boxSolidity({ data: page.data, width: page.width, height: page.height, scale: SCALE }, on).map((entry) => entry.solid);
    /** How far apart the two pages' pixels are at most, over the whole pixels inside each area. */
    const apart = (page: { data: Uint8ClampedArray }, areas: readonly { left: number; top: number; width: number; height: number }[]) => {
      let furthest = 0;
      for (const { left, top, width, height } of areas) {
        const [x0, x1] = [Math.ceil((left / 100) * drawn.width), Math.floor(((left + width) / 100) * drawn.width)];
        const [y0, y1] = [Math.ceil((top / 100) * drawn.height), Math.floor(((top + height) / 100) * drawn.height)];
        for (let y = y0; y < y1; y += 1) {
          for (let i = (y * drawn.width + x0) * 4; i < (y * drawn.width + x1) * 4; i += 1) furthest = Math.max(furthest, Math.abs(drawn.data[i]! - page.data[i]!));
        }
      }
      return furthest;
    };
    pages.push({
      sizes: [whole.width - drawn.width, whole.height - drawn.height],
      furthest: [apart(whole, [WHOLE_PAGE]), apart(boxed, on)],
      drawn: verdicts(drawn),
      decoded: verdicts(boxed),
    });
  }
  await task.destroy();
  return pages;
}

/** A real export: the very pixels, and every box solid by both routes. */
async function realExport() {
  const original = await PDFDocument.create();
  const page = original.addPage([WIDTH, HEIGHT]);
  const font = await original.embedFont(StandardFonts.Helvetica);
  page.drawRectangle({ x: 30, y: 600, width: 400, height: 60, color: rgb(0.9, 0.1, 0.1) });
  for (let line = 0; line < 30; line += 1) {
    page.drawText('Dana Levi 0521234567 secret words '.repeat(2), { x: 40, y: 780 - line * 20, size: 11, font, color: line % 2 ? rgb(0, 0.3, 0.8) : rgb(0.85, 0.85, 0.85) });
  }
  const elements = [
    { id: 'a', type: 'blackout', pageIndex: 0, left: 5, top: 5, width: 40, height: 5 },
    { id: 'b', type: 'whiteout', pageIndex: 0, left: 5, top: 15, width: 40, height: 5, color: '#ffffff' },
    { id: 'c', type: 'blackout', pageIndex: 0, left: 8, top: 22, width: 40, height: 8, color: '#d81b1b' },
    { id: 'd', type: 'whiteout', pageIndex: 0, left: 20, top: 25, width: 40, height: 8, color: '#ffffff' },
    { id: 'e', type: 'whiteoutStroke', pageIndex: 0, left: 8, top: 40, width: 60, height: 3, color: '#ffffff', sizePt: 14, points: [[10, 41], [40, 42], [66, 41]] as [number, number][] },
  ];
  const { blob } = await redactPdf(new Blob([(await original.save()) as Uint8Array<ArrayBuffer>]), elements as never);
  const [result] = await bothRoutes(new Uint8Array(await blob.arrayBuffer()), checkBoxesFromElements(elements));
  expect(result).toMatchObject({ sizes: [0, 0], drawn: [true, true, true, true], decoded: [true, true, true, true] });
  expect(result!.furthest[0]).toBe(0);
  expect(result!.furthest[1]).toBeLessThanOrEqual(CLOSE);
}

/** Leaks down to a hair: both routes give the same verdict on each. */
async function toAHair() {
  const rect = { pageIndex: 0, left: 10, top: 10, width: 40, height: 10 };
  const px = (percent: number, side: number) => (percent / 100) * side * 2.5;
  const covered = (ctx: CanvasRenderingContext2D, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(px(10, HALF_W), px(10, HALF_H), px(40, HALF_W), px(10, HALF_H));
  };
  const speck = (colour: string, fill: string, w: number, h: number) => (ctx: CanvasRenderingContext2D) => {
    covered(ctx, fill);
    ctx.fillStyle = colour;
    ctx.fillRect(px(25, HALF_W), px(15, HALF_H), w, h);
  };
  const cases: [string, 'blackout' | 'whiteout', (ctx: CanvasRenderingContext2D) => void, boolean][] = [
    ['a flat black box', 'blackout', (ctx) => covered(ctx, '#000000'), true],
    ['a thin light line through black', 'blackout', speck('#ffffff', '#000000', 150, 1), false],
    ['a small light speck in black', 'blackout', speck('#808080', '#000000', 3, 3), false],
    ['light text under a whiteout', 'whiteout', (ctx) => { ctx.fillStyle = '#d8d8d8'; ctx.font = '20px serif'; ctx.fillText('0521234567', px(12, HALF_W), px(16, HALF_H)); }, false],
    // Both sides of the tolerance of 24, on a patch large enough for JPEG to keep its level.
    ['a grey just past the tolerance', 'whiteout', speck('rgb(228,228,228)', '#ffffff', 40, 40), false],
    ['a grey just inside the tolerance', 'whiteout', speck('rgb(234,234,234)', '#ffffff', 40, 40), true],
    ['a coloured speck on a whiteout', 'whiteout', speck('#ffd0d0', '#ffffff', 4, 4), false],
  ];
  const boxes: CheckBox[] = cases.map(([, type], pageIndex) => ({ ...rect, pageIndex, type }));
  const pages = await bothRoutes(await pictureFile(cases.map(([, , paint]) => paint)), boxes);
  cases.forEach(([name, , , solid], i) => {
    expect([name, pages[i]]).toMatchObject([name, { sizes: [0, 0], drawn: [solid], decoded: [solid] }]);
    expect(pages[i]!.furthest[0]).toBe(0);
    expect(pages[i]!.furthest[1]).toBeLessThanOrEqual(CLOSE);
  });
}

/** The whole check of a page painted one colour: a pass draws nothing with pdf.js, a failure is pdf.js's to give. */
async function wholeCheck(painted: string, unsolid: number[], renders: number) {
  const savedBytes = await pictureFile([(ctx) => { ctx.fillStyle = painted; ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height); }]);
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({ data: savedBytes.slice(), wasmUrl: PDFJS_WASM_URL });
  const originalDoc = await task.promise;
  const render = vi.spyOn(Object.getPrototypeOf(await originalDoc.getPage(1)), 'render');
  const out = await runSavedFileCheck({ originalDoc, originalBytes: savedBytes, savedBytes, boxes: [{ pageIndex: 0, type: 'blackout', left: 10, top: 10, width: 40, height: 10 }], extraTerms: [], picturePages: [0] });
  expect(out.unsolidPages).toEqual(unsolid);
  expect(render).toHaveBeenCalledTimes(renders);
  render.mockRestore();
  await task.destroy();
}

describe('a picture page read from its JPEG', () => {
  // One test in four parts: the browser layer stays small (docs/landmines/no-test-doubles.md).
  it('has the pixels pdf.js draws, flags what its drawing flags, and spares it only on a pass', async () => {
    await realExport();
    await toAHair();
    await wholeCheck('#000000', [], 0);
    await wholeCheck('#ffffff', [0], 1);
  });
});
