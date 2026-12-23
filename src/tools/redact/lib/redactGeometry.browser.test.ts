/**
 * PDK-175: a box drawn in Redact lands on the same spot in the saved file, and nothing under it
 * survives, on a page whose geometry is unusual in every way at once: /Rotate 90, a CropBox shifted
 * inside a MediaBox that does not start at 0,0, and /UserUnit 2. A published review of another
 * redaction tool found black boxes misplaced on exactly these pages.
 *
 * One page, on purpose: a case per oddity took 12 to 15 s on a CI runner and proved nothing more. The
 * export follows pdf.js's viewport whatever the angle, and the only code that tells the angles apart is
 * `coords.ts`, whose own test covers all four in Node. Add a page here only for something neither sees.
 *
 * The box is never computed with our own geometry code (a shared bug would cancel out). Each page
 * draws a red secret, a green marker beside it and a blue marker far away; the original is rendered
 * with pdf.js's default viewport (what Redact shows on screen), the red ink is found in the pixels,
 * and the box is that ink plus a margin, in page percent. Then the real export runs and its saved
 * page is rendered the same way: no red anywhere, the box solid, the markers where they were. The
 * saved-file check (`runSavedFileCheck`) runs unchanged on top.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFNumber, StandardFonts, degrees, rgb, type PDFFont, type PDFPage } from '@cantoo/pdf-lib';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { getPdfRenderContext } from '#lib/pdf/pdfRender.js';
import { paintBoxes, redactPdf } from './redact.js';
import { runSavedFileCheck } from './check/runCheck.ts';
import type { CheckBox } from './check/types.ts';

const SECRET = 'TOPSECRET';
const KEPT = 'KEEPTHISLINE';
const RENDER_SCALE = 1.5;

type Box = [number, number, number, number];
interface Geometry {
  mediaBox: Box;
  cropBox?: Box;
  rotate?: number;
  userUnit?: number;
}

/** Content is placed as fractions of the visible box, in raw user space, off-centre on both axes. */
const at = (g: Geometry, fx: number, fy: number) => {
  const [x0, y0, x1, y1] = g.cropBox ?? g.mediaBox;
  return { x: x0 + fx * (x1 - x0), y: y0 + fy * (y1 - y0) };
};

function drawPage(page: PDFPage, font: PDFFont, g: Geometry, text: string) {
  const [x0, y0, x1] = g.cropBox ?? g.mediaBox;
  const unit = (x1 - x0) / 612;
  const secret = at(g, 0.12, 0.7);
  page.drawText(text, { x: secret.x, y: secret.y, size: 22 * unit, font, color: rgb(1, 0, 0) });
  const green = at(g, 0.12, 0.6);
  page.drawRectangle({ x: green.x, y: green.y, width: 30 * unit, height: 14 * unit, color: rgb(0, 0.7, 0) });
  const blue = at(g, 0.8, 0.12);
  page.drawRectangle({ x: blue.x, y: blue.y, width: 24 * unit, height: 40 * unit, color: rgb(0, 0, 1) });
  if (g.cropBox) {
    // Ink in the cropped-away margin: never shown, so never in the picture either.
    const [mx0, my0] = g.mediaBox;
    page.drawRectangle({ x: (mx0 + x0) / 2 - 4, y: (my0 + y0) / 2 - 4, width: 8, height: 8, color: rgb(1, 0, 1) });
  }
}

function applyGeometry(page: PDFPage, g: Geometry) {
  page.setMediaBox(g.mediaBox[0], g.mediaBox[1], g.mediaBox[2] - g.mediaBox[0], g.mediaBox[3] - g.mediaBox[1]);
  if (g.cropBox) page.setCropBox(g.cropBox[0], g.cropBox[1], g.cropBox[2] - g.cropBox[0], g.cropBox[3] - g.cropBox[1]);
  if (g.rotate) page.setRotation(degrees(g.rotate));
  if (g.userUnit) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(g.userUnit));
}

/** Page 1 carries the secret and gets the box; page 2 has the same geometry, no box, and must come through as it was. */
async function buildPdf(g: Geometry) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of [SECRET, KEPT]) {
    const page = doc.addPage();
    applyGeometry(page, g);
    drawPage(page, font, g, text);
  }
  return doc.save();
}

const openTasks: { destroy: () => Promise<void> }[] = [];
async function openPdf(bytes: Uint8Array) {
  const pdfjs = await getPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  openTasks.push(task);
  return task.promise as Promise<PDFDocumentProxy>;
}
afterEach(async () => {
  await Promise.all(openTasks.splice(0).map((task) => task.destroy()));
});

interface Pixels { width: number; height: number; data: Uint8ClampedArray }

/** pdf.js's default viewport, the page's own rotation: what Redact draws on screen and what a viewer shows. */
async function renderPage(page: PDFPageProxy): Promise<Pixels> {
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = getPdfRenderContext(canvas, { willReadFrequently: true })!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  return { width: canvas.width, height: canvas.height, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
}

type Colour = 'red' | 'green' | 'blue' | 'magenta' | 'black' | 'grey';
const IS: Record<Colour, (r: number, g: number, b: number) => boolean> = {
  grey: (r, g, b) => r > 100 && r < 160 && Math.abs(r - g) < 12 && Math.abs(r - b) < 12,
  black: (r, g, b) => r < 60 && g < 60 && b < 60,
  red: (r, g, b) => r > 150 && g < 110 && b < 110,
  green: (r, g, b) => g > 120 && r < 90 && b < 90,
  blue: (r, g, b) => b > 150 && r < 90 && g < 90,
  magenta: (r, g, b) => r > 150 && b > 150 && g < 90,
};

/** The ink of one colour as a page-percent box, or null when there is none. */
function inkBox(p: Pixels, colour: Colour) {
  let minX = Infinity, minY = Infinity, maxX = -1, maxY = -1;
  for (let y = 0; y < p.height; y++) {
    for (let x = 0; x < p.width; x++) {
      const o = (y * p.width + x) * 4;
      if (!IS[colour](p.data[o], p.data[o + 1], p.data[o + 2])) continue;
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (maxX < 0) return null;
  return {
    left: (minX / p.width) * 100,
    top: (minY / p.height) * 100,
    width: ((maxX + 1 - minX) / p.width) * 100,
    height: ((maxY + 1 - minY) / p.height) * 100,
  };
}

const centre = (b: { left: number; top: number; width: number; height: number }) => [b.left + b.width / 2, b.top + b.height / 2];

const EVERY_ODDITY: Geometry = { mediaBox: [-50, 30, 356, 456], cropBox: [-20, 60, 300, 420], rotate: 90, userUnit: 2 };

/** The real export on one page geometry, checked against the original as shown. */
async function checkGeometry(g: Geometry) {
  const originalBytes = await buildPdf(g);
  const originalDoc = await openPdf(originalBytes);
  const originalPage = await originalDoc.getPage(1);
  const before = await renderPage(originalPage);
  const secretInk = inkBox(before, 'red');
  const greenBefore = inkBox(before, 'green');
  const blueBefore = inkBox(before, 'blue');
  expect(secretInk, 'the secret is visible in the original').not.toBeNull();
  expect(greenBefore).not.toBeNull();
  expect(blueBefore).not.toBeNull();
  expect(inkBox(before, 'magenta'), 'cropped-away ink is not shown in the original').toBeNull();

  // The box a person would draw: the secret's ink plus a small margin, on the page as shown.
  const pad = 0.6;
  const box: CheckBox = {
    pageIndex: 0,
    type: 'blackout',
    color: '#000000',
    left: secretInk!.left - pad,
    top: secretInk!.top - pad,
    width: secretInk!.width + 2 * pad,
    height: secretInk!.height + 2 * pad,
  };
  // The green marker sits just outside the box; if it were inside, the test would prove nothing.
  const overlaps = (a: typeof box, b: typeof box) =>
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
  expect(overlaps(box, { ...box, ...greenBefore! })).toBe(false);

  const { blob } = await redactPdf(originalBytes.buffer.slice(0) as ArrayBuffer, [{ id: 'b1', ...box }], () => {});
  const savedBytes = new Uint8Array(await blob.arrayBuffer());
  const savedDoc = await openPdf(savedBytes);
  const savedPage = await savedDoc.getPage(1);

  // Same size on paper: the saved page is the page as shown, upright.
  const unitBefore = originalPage.getViewport({ scale: 1 });
  const unitAfter = savedPage.getViewport({ scale: 1 });
  expect(unitAfter.width).toBeCloseTo(unitBefore.width, 1);
  expect(unitAfter.height).toBeCloseTo(unitBefore.height, 1);

  const after = await renderPage(savedPage);
  expect(inkBox(after, 'red'), 'no trace of the secret anywhere on the saved page').toBeNull();
  expect(inkBox(after, 'magenta'), 'cropped-away ink stays out of the picture').toBeNull();
  const greenAfter = inkBox(after, 'green');
  const blueAfter = inkBox(after, 'blue');
  expect(greenAfter, 'the marker beside the box survives').not.toBeNull();
  expect(blueAfter).not.toBeNull();
  // The picture sits where the page was: both markers at the same percent position (measured under 0.08%).
  for (const [a, b] of [[greenBefore!, greenAfter!], [blueBefore!, blueAfter!]]) {
    const [ax, ay] = centre(a);
    const [bx, by] = centre(b);
    expect(Math.abs(ax - bx)).toBeLessThan(0.15);
    expect(Math.abs(ay - by)).toBeLessThan(0.15);
  }
  // The black box sits where it was drawn, edge for edge (one pixel here is about 0.1% of the page;
  // measured offsets are under 0.09%, the anti-aliased rim being left out of the black).
  const blackAfter = inkBox(after, 'black');
  expect(blackAfter, 'the box is in the picture').not.toBeNull();
  const edges = (b: { left: number; top: number; width: number; height: number }) => [b.left, b.top, b.left + b.width, b.top + b.height];
  edges(blackAfter!).forEach((edge, i) => expect(Math.abs(edge - edges(box)[i])).toBeLessThan(0.15));
  expect((await savedPage.getTextContent()).items, 'a covered page keeps no text layer').toHaveLength(0);

  // The page without a box is copied as it was: same geometry, text intact.
  const keptBefore = await originalDoc.getPage(2);
  const keptAfter = await savedDoc.getPage(2);
  expect(keptAfter.view).toEqual(keptBefore.view);
  expect(keptAfter.rotate).toBe(keptBefore.rotate);
  expect(keptAfter.userUnit).toBe(keptBefore.userUnit);
  const keptText = (await keptAfter.getTextContent()).items.map((item) => ('str' in item ? item.str : '')).join('');
  expect(keptText).toContain(KEPT);

  // The saved-file check, unchanged: the box comes out solid, it reads the secret as the covered
  // words (so it, too, maps the box onto this geometry), and finds it nowhere in the saved file.
  const outcome = await runSavedFileCheck({
    originalDoc,
    savedBytes,
    originalBytes,
    boxes: [box],
    extraTerms: [],
    picturePages: [0],
  });
  expect(outcome.unsolidPages).toEqual([]);
  const covered = outcome.results.filter((result) => result.term.source === 'covered');
  expect(covered.map((result) => result.term.label)).toEqual([SECRET]);
  expect(covered[0].findings).toEqual([]);
}

/**
 * A brush stroke's width and a blur's strength are set in page points (the person's brush size, the blur's
 * floor). On a /UserUnit 2 page a point of user space is two points on paper; the screen measures the brush
 * on paper, so the export must too. The same page drawn twice, once at UserUnit 1 and once at UserUnit 2
 * with every coordinate halved, looks identical, and must come out identical with the same strokes and boxes.
 */
async function physicalTwin(userUnit: 1 | 2) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const k = 1 / userUnit;
  const page = doc.addPage([612 * k, 792 * k]);
  if (userUnit !== 1) page.node.set(PDFName.of('UserUnit'), PDFNumber.of(userUnit));
  // A red bar 20pt tall on paper, for a 30pt whiteout brush to cover.
  page.drawRectangle({ x: 100 * k, y: 500 * k, width: 300 * k, height: 20 * k, color: rgb(1, 0, 0) });
  // Grey bands 6pt above and below the bar, just out of the brush's reach: a brush too wide paints them out.
  for (const y of [526, 486]) page.drawRectangle({ x: 100 * k, y: y * k, width: 300 * k, height: 8 * k, color: rgb(0.5, 0.5, 0.5) });
  // Small text under a short blur box (under the blur's 24pt floor, where the floor sets the radius).
  page.drawText('BLURME', { x: 100 * k, y: 300 * k, size: 14 * k, font, color: rgb(0, 0, 0) });
  return doc.save();
}

const pct = (v: number, of: number) => (v / of) * 100;
const elements = [
  {
    id: 'stroke',
    pageIndex: 0,
    type: 'whiteoutStroke',
    color: '#ffffff',
    sizePt: 30,
    points: [[pct(100, 612), pct(282, 792)], [pct(400, 612), pct(282, 792)]],
    left: pct(85, 612),
    top: pct(267, 792),
    width: pct(330, 612),
    height: pct(30, 792),
  },
  { id: 'blur', pageIndex: 0, type: 'blur', left: pct(92, 612), top: pct(480, 792), width: pct(70, 612), height: pct(16, 792) },
];

async function exportAndRender(userUnit: 1 | 2) {
  const bytes = await physicalTwin(userUnit);
  const { blob } = await redactPdf(bytes.buffer.slice(0) as ArrayBuffer, elements, () => {});
  const saved = await openPdf(new Uint8Array(await blob.arrayBuffer()));
  return { original: await renderPage(await (await openPdf(bytes)).getPage(1)), saved: await renderPage(await saved.getPage(1)) };
}

/** Mean absolute channel difference between two same-size renders, inside a page-percent box. */
function meanDiff(a: Pixels, b: Pixels, box: { left: number; top: number; width: number; height: number }) {
  const x0 = Math.floor((box.left / 100) * a.width);
  const x1 = Math.ceil(((box.left + box.width) / 100) * a.width);
  const y0 = Math.floor((box.top / 100) * a.height);
  const y1 = Math.ceil(((box.top + box.height) / 100) * a.height);
  let sum = 0;
  let n = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const o = (y * a.width + x) * 4;
      for (let c = 0; c < 3; c++) sum += Math.abs(a.data[o + c] - b.data[o + c]);
      n += 3;
    }
  }
  return sum / n;
}

/** A UserUnit 2 page exports to the same pixels as its UserUnit 1 twin, brush and blur included. */
async function checkUserUnitTwin() {
  const { original, saved: plain } = await exportAndRender(1);
  const { saved: doubled } = await exportAndRender(2);
  expect([doubled.width, doubled.height]).toEqual([plain.width, plain.height]);
  expect(inkBox(plain, 'red'), 'the brush covers the bar on a plain page').toBeNull();
  expect(inkBox(doubled, 'red'), 'the brush covers the bar on a UserUnit 2 page').toBeNull();
  const [, blur] = elements;
  // The stroke's reach and the grey bands beside it.
  const strokeArea = { left: pct(80, 612), top: pct(252, 792), width: pct(340, 612), height: pct(60, 792) };
  // Both bands survive beside the stroke on a plain page: from the lower band's foot to the upper band's top, 48pt.
  expect(inkBox(plain, 'grey')?.height, 'the bands survive beside a plain stroke').toBeGreaterThan(pct(46, 792));
  // The blur really changed the text, or two unblurred pages would match too.
  expect(meanDiff(original, plain, blur)).toBeGreaterThan(10);
  // Measured 0 for both: the two pictures are the same pixels, so the brush is no wider and the blur no
  // stronger on the UserUnit 2 page.
  expect(meanDiff(plain, doubled, strokeArea)).toBeLessThan(2);
  expect(meanDiff(plain, doubled, blur)).toBeLessThan(2);
}

// One browser test for both: the browser layer only shrinks (docs/landmines/no-test-doubles.md).
describe('Redact on unusual page geometry (PDK-175)', () => {
  it('boxes, brush and blur land where they were drawn and nothing under them survives', async () => {
    await checkGeometry(EVERY_ODDITY);
    await checkUserUnitTwin();
  });
});

describe('paintBoxes, a copy of a brush stroke (PDK-186)', () => {
  // Black page, so what is not painted stays black.
  const paint = (type: 'whiteout' | 'blur') => {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 100;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillRect(0, 0, 200, 100);
    ctx.fillStyle = '#ffffff';
    // White stripes for a blur to turn grey.
    if (type === 'blur') for (let x = 0; x < 200; x += 4) ctx.fillRect(x, 0, 2, 100);
    const before = ctx.getImageData(0, 0, 200, 100).data;
    // 100 by 40 pixels at 50,30: round over 10 on the left and 20 on the right.
    paintBoxes(ctx, { width: 200, height: 100, scale: 1 }, canvas, [{ id: 'copy', type, pageIndex: 0, left: 25, top: 30, width: 50, height: 40, color: '#ffffff', strength: 0.5, roundEnds: [0.1, 0.2] } as never]);
    const after = ctx.getImageData(0, 0, 200, 100).data;
    return (x: number, y: number) => before[(y * 200 + x) * 4] !== after[(y * 200 + x) * 4] || before[(y * 200 + x + 1) * 4] !== after[(y * 200 + x + 1) * 4];
  };

  it.each(['whiteout', 'blur'] as const)('%s: every pixel between its ends is painted, and the page shows around them', (type) => {
    const isPainted = paint(type);
    for (const x of [61, 90, 128]) for (const y of [31, 50, 68]) expect(isPainted(x, y), `${x},${y}`).toBe(true);
    expect(isPainted(53, 50)).toBe(true);
    expect(isPainted(145, 50)).toBe(true);
    for (const [x, y] of [[51, 31], [51, 68], [147, 31], [147, 68], [46, 50], [152, 50]] as const) expect(isPainted(x, y), `${x},${y}`).toBe(false);
  });
});
