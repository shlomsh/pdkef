import { describe, expect, it } from 'vitest';
import { lineHeightUnder } from './lineUnder.ts';

// Real letters on a real canvas: how tall their ink is, and that lines stay apart, is what jsdom cannot show.
const PAGE = { width: 612, height: 792 };
const PROSE = 'The quick brown fox jumps over the lazy dog';

function page(draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.width * 2;
  canvas.height = PAGE.height * 2;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, PAGE.width, PAGE.height);
  ctx.fillStyle = '#222222';
  draw(ctx);
  return canvas;
}

/** The line measured under a box given in points, in points. */
function lineIn(canvas: HTMLCanvasElement, [x, y, w, h]: number[]) {
  const line = lineHeightUnder(canvas, { left: (x / PAGE.width) * 100, top: (y / PAGE.height) * 100, width: (w / PAGE.width) * 100, height: (h / PAGE.height) * 100 });
  return line === null ? null : (line / 100) * PAGE.height;
}

const lines = (size: number, count: number, tilt = 0) => (ctx: CanvasRenderingContext2D) => {
  ctx.rotate((tilt * Math.PI) / 180);
  ctx.font = `${size}px sans-serif`;
  for (let i = 0; i < count; i += 1) ctx.fillText(PROSE, 60, 200 + i * size * 1.3);
};

describe('lineHeightUnder', () => {
  it.each([
    ['one line of 28pt', lines(28, 1), [55, 172, 400, 36], 28],
    ['a tall box over 11pt', lines(11, 8), [55, 185, 240, 120], 11],
    ['a tilted scan', lines(11, 8, 1.2), [55, 185, 240, 130], 11],
    ['letters taller than the box', lines(60, 1), [55, 170, 300, 18], 60],
    ['a heading over small text', (ctx: CanvasRenderingContext2D) => { lines(11, 6)(ctx); ctx.font = '32px sans-serif'; ctx.fillText('Heading here', 60, 180); }, [55, 145, 300, 140], 32],
  ])('measures the words, not the box: %s', (_, draw, box, size) => {
    const line = lineIn(page(draw), box)!;
    expect(line).toBeGreaterThan(size * 0.95);
    expect(line).toBeLessThan(size * 1.55);
  });

  it('takes the box itself inside a picture, and nothing from blank paper', () => {
    const photo = page((ctx) => { const shade = ctx.createRadialGradient(250, 250, 5, 250, 250, 160); shade.addColorStop(0, '#cc8855'); shade.addColorStop(1, '#112233'); ctx.fillStyle = shade; ctx.fillRect(100, 100, 300, 300); });
    expect(lineIn(photo, [150, 200, 150, 90])).toBeCloseTo(90, -1);
    expect(lineIn(page(() => {}), [150, 200, 150, 90])).toBeNull();
  });
});
