import { PDFDocument } from '@cantoo/pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#editor/adapters/pdf/pdfjsLoader.js';
import { blurRadiusPx } from '#editor/model/blurStrength.ts';
import { strokeInPixels } from '#editor/model/strokeGeometry.ts';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { backgroundJpegs } from './backgroundJpegs.ts';
import { blurPixels } from './blurPixels.ts';
import { checkBoxesFromElements } from './check/checkBoxes.ts';
import { runSavedFileCheck } from './check/runCheck.ts';
import { paintBoxes, redactPdf } from './redact.js';
import { redactImage } from './redactImage.ts';

// What a blur saves: compared with each mark cut out of the page and blurred here, step by step. Blackout first, every blur from the same copy of the page, no canvas `filter`.

const W = 600;
const H = 800;

type Mark = { id: string; pageIndex: 0; type: 'blackout' | 'blur' | 'blurStroke'; left: number; top: number; width: number; height: number; strength?: number; color?: string; sizePt?: number; points?: [number, number][] };

/** A seeded run of numbers in [0, 1). */
function seeded(seed: number) {
  let state = seed;
  return () => (state = (state * 48271) % 2147483647) / 2147483647;
}

function canvasOf(width: number, height: number, settings?: CanvasRenderingContext2DSettings) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return { canvas, ctx: canvas.getContext('2d', settings)! };
}

/** Small patches of colour all over a white page. */
function seededPage(seed: number) {
  const next = seeded(seed);
  const page = canvasOf(W, H);
  page.ctx.fillStyle = '#ffffff';
  page.ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 2000; i += 1) {
    page.ctx.fillStyle = `rgb(${Math.floor(next() * 256)},${Math.floor(next() * 256)},${Math.floor(next() * 256)})`;
    page.ctx.fillRect(next() * W, next() * H, 1 + next() * 14, 1 + next() * 4);
  }
  return page;
}

/** Boxes and strokes over one another and against the page's edges, in runs of one brush. */
function seededMarks(seed: number): Mark[] {
  const next = seeded(seed + 1000);
  const size = [8, 12, 20, 40][seed % 4];
  return Array.from({ length: 4 + Math.floor(next() * 8) }, (_, i): Mark => {
    const kind = next();
    const left = next() < 0.2 ? 0 : next() * 70;
    const top = next() < 0.2 ? 0 : next() * 80;
    const width = Math.min(100 - left, next() < 0.1 ? 100 : 5 + next() * 40);
    const height = Math.min(100 - top, 1 + next() * 12);
    const base = { id: `m${i}`, pageIndex: 0 as const, left, top, width, height };
    if (kind < 0.1) return { ...base, type: 'blackout', color: '#000000' };
    if (kind < 0.3) return { ...base, type: 'blur', strength: [0.05, 0.18, 0.28, 0.5][Math.floor(next() * 4)] };
    const points = Array.from({ length: 2 + Math.floor(next() * 5) }, (): [number, number] => [left + next() * width, top + next() * height]);
    return { ...base, type: 'blurStroke', points, sizePt: next() < 0.85 ? size : 30, strength: next() < 0.85 ? 0.18 : 0.5 };
  });
}

/** The export's painting with a cut, a blur and a paste of its own for every mark. */
function eachAlone(seed: number, marks: Mark[], scale: number) {
  const { canvas, ctx } = seededPage(seed);
  const rect = (mark: Mark) => ({ x: (mark.left / 100) * W, y: (mark.top / 100) * H, w: (mark.width / 100) * W, h: (mark.height / 100) * H });
  const solids = () => {
    for (const mark of marks.filter((m) => m.type === 'blackout')) {
      const { x, y, w, h } = rect(mark);
      ctx.fillStyle = '#000000';
      ctx.fillRect(x, y, w, h);
    }
  };
  solids();
  const source = canvasOf(W, H);
  source.ctx.drawImage(canvas, 0, 0);
  for (const mark of marks.filter((m) => m.type !== 'blackout')) {
    const { x, y, w, h } = rect(mark);
    const stroke = mark.points ? strokeInPixels(mark as Parameters<typeof strokeInPixels>[0], W, H, scale) : null;
    const radius = blurRadiusPx(mark.strength, stroke ? stroke.diameter : h, scale);
    const margin = Math.ceil(3 * radius);
    const sx = Math.max(0, x - margin);
    const sy = Math.max(0, y - margin);
    const sw = Math.ceil(Math.min(W, x + w + margin) - sx);
    const sh = Math.ceil(Math.min(H, y + h + margin) - sy);
    const temp = canvasOf(sw, sh, { willReadFrequently: true });
    temp.ctx.fillStyle = '#ffffff';
    temp.ctx.fillRect(0, 0, sw, sh);
    temp.ctx.drawImage(source.canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    const pixels = temp.ctx.getImageData(0, 0, sw, sh);
    blurPixels(pixels, radius);
    temp.ctx.putImageData(pixels, 0, 0);
    if (!stroke) {
      ctx.drawImage(temp.canvas, x - sx, y - sy, w, h, x, y, w, h);
      continue;
    }
    const piece = canvasOf(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
    piece.ctx.drawImage(temp.canvas, x - sx, y - sy, w, h, 0, 0, w, h);
    piece.ctx.globalCompositeOperation = 'destination-in';
    piece.ctx.lineWidth = stroke.diameter;
    piece.ctx.lineCap = 'round';
    piece.ctx.lineJoin = 'round';
    piece.ctx.beginPath();
    piece.ctx.moveTo(stroke.points[0][0] - x, stroke.points[0][1] - y);
    for (const [px, py] of stroke.points.slice(1)) piece.ctx.lineTo(px - x, py - y);
    piece.ctx.stroke();
    ctx.drawImage(piece.canvas, x, y);
  }
  solids();
  return ctx.getImageData(0, 0, W, H).data;
}

async function painted(seed: number, marks: Mark[], scale: number) {
  const { canvas, ctx } = seededPage(seed);
  await paintBoxes(ctx, { width: W, height: H, scale }, canvas, marks);
  return ctx.getImageData(0, 0, W, H).data;
}

/** The canvases read, drawn from or encoded during `work` that the browser may keep on a graphics card. */
async function waits(work: () => Promise<unknown>) {
  const draws = vi.spyOn(CanvasRenderingContext2D.prototype, 'drawImage');
  const spies = [vi.spyOn(CanvasRenderingContext2D.prototype, 'getImageData'), vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL'), vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')];
  try {
    await work();
    const readFrom = [...draws.mock.calls.map(([from]) => from), ...spies.flatMap((spy) => (spy.mock.contexts as (CanvasRenderingContext2D | HTMLCanvasElement)[]).map((it) => ('canvas' in it ? it.canvas : it)))]
      .filter((from) => from instanceof HTMLCanvasElement);
    expect(readFrom.length).toBeGreaterThan(0);
    return readFrom.filter((canvas) => !canvas.getContext('2d')!.getContextAttributes().willReadFrequently);
  } finally {
    draws.mockRestore();
    spies.forEach((spy) => spy.mockRestore());
  }
}

describe('paintBoxes', () => {
  it('saves what blurring each mark alone would save, and never waits for a graphics card to hand a page over', async () => {
    let worst = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const marks = seededMarks(seed);
      const scale = 1 + (seed % 3) * 0.75;
      const [want, got] = [eachAlone(seed, marks, scale), await painted(seed, marks, scale)];
      for (let i = 0; i < want.length; i += 1) worst = Math.max(worst, Math.abs(want[i] - got[i]));
    }
    expect(worst).toBe(0);

    // On a graphics card every read of a canvas kept there waits for the card (PDK-249): a save and its check have none.
    const drawn = await PDFDocument.create();
    drawn.addPage([W, H]).drawText('Dana Levi 0521234567', { x: 60, y: 700, size: 20 });
    const original = await drawn.save();
    const marks: Mark[] = [
      { id: 'solid', pageIndex: 0, type: 'blackout', left: 5, top: 5, width: 20, height: 4, color: '#000000' },
      { id: 'blur', pageIndex: 0, type: 'blur', left: 10, top: 10, width: 30, height: 4 },
      { id: 'stroke', pageIndex: 0, type: 'blurStroke', left: 10, top: 20, width: 30, height: 4, sizePt: 14, points: [[12, 21], [38, 23]] },
    ];
    const { blob } = await redactPdf(new Blob([original as Uint8Array<ArrayBuffer>]), marks as never);
    expect(await waits(() => redactPdf(new Blob([original as Uint8Array<ArrayBuffer>]), marks as never)), 'a PDF').toEqual([]);
    const png = await new Promise<Blob>((resolve) => { seededPage(1).canvas.toBlob((made) => resolve(made!)); });
    const bytes = await png.arrayBuffer();
    expect(await waits(() => redactImage({ bytes, type: 'image/png' }, marks as never)), 'a picture').toEqual([]);

    const task = (await getPdfjs()).getDocument({ data: original.slice(), wasmUrl: PDFJS_WASM_URL });
    const check = { originalDoc: await task.promise, originalBytes: original, savedBytes: new Uint8Array(await blob.arrayBuffer()), boxes: checkBoxesFromElements(marks.slice(0, 1)), extraTerms: [], picturePages: [0] };
    expect(await waits(() => runSavedFileCheck(check)), 'the check, from the JPEG').toEqual([]);
    expect(await waits(() => runSavedFileCheck({ ...check, decodePicture: async () => null })), 'the check, drawn by pdf.js').toEqual([]);
    await task.destroy();

    // With several covered pages the JPEGs are made in a worker while the next page is drawn. The file is the one made without it.
    const many = await PDFDocument.create();
    for (let i = 0; i < 12; i += 1) many.addPage([W, H]).drawText(`Dana Levi ${i}`, { x: 60, y: 700, size: 20 });
    const long = new Blob([await many.save() as Uint8Array<ArrayBuffer>]);
    const longMarks = Array.from({ length: 12 }, (_, pageIndex) => ({ ...marks[1], id: `b${pageIndex}`, pageIndex }));
    const save = async () => {
      const here = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL');
      const saved = await redactPdf(long, longMarks as never);
      const encodedHere = here.mock.calls.length;
      here.mockRestore();
      return { bytes: new Uint8Array(await saved.blob.arrayBuffer()), encodedHere };
    };
    const Offscreen = globalThis.OffscreenCanvas;
    Reflect.deleteProperty(globalThis, 'OffscreenCanvas');
    const without = await save();
    globalThis.OffscreenCanvas = Offscreen;
    expect(without.encodedHere).toBe(12);
    // Loaded once here, so the save's own worker is ready within its first pages.
    const warm = backgroundJpegs()!;
    await vi.waitFor(async () => expect(await warm.takes(1, 1)).toBe(true));
    warm.close();
    const closed = vi.spyOn(Worker.prototype, 'terminate');
    const withWorker = await save();
    expect(withWorker.encodedHere).toBeLessThan(11);
    // pdf.js's worker, and the one for the JPEGs.
    expect(closed).toHaveBeenCalledTimes(2);
    closed.mockRestore();
    expect(withWorker.bytes).toEqual(without.bytes);

    // A worker that gives a page back: the page is drawn again, and the file is still the same.
    const post = Worker.prototype.postMessage;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real page makes the worker fail, so a real one is sent a size that does not fit its pixels
    const broken = vi.spyOn(Worker.prototype, 'postMessage').mockImplementation(function broke(this: Worker, message: unknown, ...rest: unknown[]) {
      return Reflect.apply(post, this, [message !== null && typeof message === 'object' && 'pixels' in message ? { ...message, width: 1 } : message, ...rest]);
    });
    const afterFailure = await save();
    const handedOver = broken.mock.calls.filter(([message]) => message !== null && typeof message === 'object' && 'pixels' in message).length;
    broken.mockRestore();
    expect(handedOver).toBeGreaterThan(0);
    expect(afterFailure.encodedHere).toBe(12);
    expect(afterFailure.bytes).toEqual(without.bytes);
  });
});
