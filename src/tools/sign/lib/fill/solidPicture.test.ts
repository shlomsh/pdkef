import { describe, expect, it } from 'vitest';
import { hasSolidBlock } from './solidPicture.ts';

/** A 60 x 20 picture's pixels, solid where `solid` says. */
const pixels = (solid: (x: number, y: number) => boolean, height = 20) => new Uint8ClampedArray(
  Array.from({ length: 60 * height }, (_, i) => [0, 0, 0, solid(i % 60, Math.floor(i / 60)) ? 255 : 0]).flat(),
);

describe('hasSolidBlock', () => {
  it('finds a block wherever it is, and not one a sample too small', () => {
    const block = (left: number, top: number, side: number) => pixels((x, y) => x >= left && x < left + side && y >= top && y < top + side);
    expect(hasSolidBlock(block(0, 0, 12), 60)).toBe(true);
    expect(hasSolidBlock(block(48, 8, 12), 60)).toBe(true);
    expect(hasSolidBlock(block(24, 4, 11), 60)).toBe(false);
  });

  it('does not take many strokes, or a block with a hole in it, for paper', () => {
    expect(hasSolidBlock(pixels((x) => x % 12 !== 0), 60)).toBe(false);
    expect(hasSolidBlock(pixels((x, y) => x < 12 && y < 12 && !(x === 6 && y === 6)), 60)).toBe(false);
  });

  it('a picture lower than the block is paper when it is solid all the way down', () => {
    expect(hasSolidBlock(pixels(() => true, 5), 60)).toBe(true);
    expect(hasSolidBlock(pixels((_, y) => y > 0 && y < 4, 5), 60)).toBe(false);
  });
});
