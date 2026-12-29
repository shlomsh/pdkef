import { describe, expect, it, vi } from 'vitest';
import { blurRadiusPx } from '#editor/model/blurStrength.ts';
import { strokeInPixels } from '#editor/model/strokeGeometry.ts';
import { blurPixels } from './blurPixels.ts';
import { paintBoxes } from './redact.js';

// What a blur saves: compared with each mark cut out and blurred on its own, which is how the save worked
// before marks shared blur work. Blackout first, every blur from the same copy of the page, no canvas `filter`.

const W = 600;
const H = 800;
/** Levels of 255. Marks blurred on their own save the same bytes; a shared blur differs by rounding and sub-pixel sampling. */
const MAX_DIFFERENCE = 2;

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

function painted(seed: number, marks: Mark[], scale: number) {
  const { canvas, ctx } = seededPage(seed);
  paintBoxes(ctx, { width: W, height: H, scale }, canvas, marks);
  return ctx.getImageData(0, 0, W, H).data;
}

describe('paintBoxes', () => {
  it('saves what blurring each mark alone would save, on seeded pages', () => {
    let worst = 0;
    for (let seed = 1; seed <= 40; seed += 1) {
      const marks = seededMarks(seed);
      const scale = 1 + (seed % 3) * 0.75;
      const [want, got] = [eachAlone(seed, marks, scale), painted(seed, marks, scale)];
      for (let i = 0; i < want.length; i += 1) worst = Math.max(worst, Math.abs(want[i] - got[i]));
    }
    expect(worst).toBeLessThanOrEqual(MAX_DIFFERENCE);
  });

  // On a graphics card every read of a canvas kept there waits for the card.
  it('reads a page back once, however many blurs it has', () => {
    const marks = Array.from({ length: 20 }, (_, i): Mark => ({ id: `m${i}`, pageIndex: 0, type: 'blur', left: 10, top: i * 4, width: 30, height: 3 }));
    const page = seededPage(1);
    const inMemory = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getContextAttributes().willReadFrequently === true;
    const draws = vi.spyOn(CanvasRenderingContext2D.prototype, 'drawImage');
    const reads = vi.spyOn(CanvasRenderingContext2D.prototype, 'getImageData');
    try {
      paintBoxes(page.ctx, { width: W, height: H, scale: 1 }, page.canvas, marks);
      // A draw from a canvas not in memory into one that is, or a read of a canvas not in memory.
      const readBacks = draws.mock.contexts.filter((context, i) => {
        const from = draws.mock.calls[i][0];
        return from instanceof HTMLCanvasElement && !inMemory(from) && inMemory((context as CanvasRenderingContext2D).canvas);
      }).length + reads.mock.contexts.filter((context) => !inMemory((context as CanvasRenderingContext2D).canvas)).length;
      expect(readBacks).toBe(1);
    } finally {
      draws.mockRestore();
      reads.mockRestore();
    }
  });
});
