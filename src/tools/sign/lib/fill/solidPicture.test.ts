import { describe, expect, it } from 'vitest';
import { hasSolidBlock } from './solidPicture.ts';

/** A picture's pixels, solid where `solid` says. */
const pixels = (width: number, height: number, solid: (x: number, y: number) => boolean) => {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) rgba[i * 4 + 3] = solid(i % width, Math.floor(i / width)) ? 255 : 0;
  return rgba;
};
const square = (left: number, top: number, side: number) => (x: number, y: number) => (
  x >= left && x < left + side && y >= top && y < top + side
);

describe('hasSolidBlock: paper hides what is under it', () => {
  it.each<[string, number, number, (x: number, y: number) => boolean]>([
    ['the whole picture', 900, 300, () => true],
    ['a long strip', 1200, 90, () => true],
    ['a small picture', 30, 10, () => true],
    ['a shadowed patch left after clearing the rest', 900, 300, (x) => x < 270],
    ['a patch in the last corner', 900, 300, square(720, 120, 180)],
    ['paper with every third pixel of it cleared', 900, 300, (x, y) => (y * 900 + x) % 3 !== 0],
  ])('%s', (_, width, height, solid) => {
    expect(hasSolidBlock(pixels(width, height, solid), width)).toBe(true);
  });
});

describe('hasSolidBlock: ink does not', () => {
  it.each<[string, number, number, (x: number, y: number) => boolean]>([
    ['nothing drawn', 900, 300, () => false],
    ['a thick wave', 900, 300, (x, y) => Math.abs(y - 150 - 110 * Math.sin(x / 90)) < 14],
    ['close strokes', 900, 300, (x) => x % 60 < 24],
    // The dialog keeps 8 clear pixels around the ink; the pen is at most 6 wide, 18 on the densest phones.
    ['one straight stroke of the thickest pen', 1200, 34, (x, y) => x >= 8 && x < 1192 && y >= 8 && y < 26],
    ['a block narrower than a fifth of the picture', 900, 300, square(330, 90, 150)],
  ])('%s', (_, width, height, solid) => {
    expect(hasSolidBlock(pixels(width, height, solid), width)).toBe(false);
  });
});
