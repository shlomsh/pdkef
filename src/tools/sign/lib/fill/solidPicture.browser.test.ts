import { describe, expect, it } from 'vitest';
import { isSolidPicture } from './solidPicture.ts';

type Draw = (ctx: CanvasRenderingContext2D) => void;

/** A picture as the signature dialog saves one. */
function picture(width: number, height: number, ...layers: Draw[]): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  for (const draw of layers) draw(ctx);
  return canvas.toDataURL('image/png');
}
const paper = (colour: string, share = 1): Draw => (ctx) => {
  ctx.fillStyle = colour;
  ctx.fillRect(0, 0, ctx.canvas.width * share, ctx.canvas.height);
};
const scrawl: Draw = (ctx) => {
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(10, 240);
  ctx.bezierCurveTo(240, -180, 360, 480, 880, 60);
  ctx.stroke();
};
/** Paper near the clearing threshold: every third pixel of it was cleared. */
const speckle: Draw = (ctx) => {
  const image = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  for (let i = 3; i < image.data.length; i += 12) image.data[i] = 0;
  ctx.putImageData(image, 0, 0);
};

describe('isSolidPicture (PDK-208)', () => {
  it.each([
    ['white paper', picture(900, 300, paper('#ffffff'), scrawl)],
    ['grey paper', picture(900, 300, paper('#b4b4b0'), scrawl)],
    ['a long strip of paper', picture(1200, 90, paper('#ffffff'))],
    ['a shadowed patch of paper left after clearing the rest', picture(900, 300, paper('#b4b4b0', 0.3), scrawl)],
    ['speckled paper', picture(900, 300, paper('#d7d7d7'), speckle, scrawl)],
  ])('%s hides what is under it', async (_, dataUrl) => {
    expect(await isSolidPicture(dataUrl)).toBe(true);
  });

  it.each([
    ['a scrawl', picture(900, 300, scrawl)],
    ['one straight stroke of the thickest pen', picture(1200, 34, (ctx) => ctx.fillRect(8, 8, 1184, 18))],
    ['nothing at all', picture(900, 300)],
  ])('%s on a clear ground does not', async (_, dataUrl) => {
    expect(await isSolidPicture(dataUrl)).toBe(false);
  });
});
