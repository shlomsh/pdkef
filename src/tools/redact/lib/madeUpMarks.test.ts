import { describe, expect, it } from 'vitest';
import { madeUpMarks } from './madeUpMarks.ts';

describe('madeUpMarks', () => {
  it('draws the same marks for the same cover every time, so the screen and the saved file agree', () => {
    expect(madeUpMarks('a', 120, 14, 14)).toEqual(madeUpMarks('a', 120, 14, 14));
    expect(madeUpMarks('a', 120, 14, 14)).not.toEqual(madeUpMarks('b', 120, 14, 14));
  });

  it.each([['one line', 120, 14, 14], ['a paragraph', 300, 90, 90], ['a sliver', 2, 1, 1], ['a long stroke', 300, 60, 20]])('keeps every mark inside %s', (_, width, height, lineHeight) => {
    const marks = madeUpMarks('a', width, height, lineHeight);
    expect(marks.length).toBeGreaterThan(0);
    for (const { x, y, w, h } of marks) {
      expect(Math.min(x, y, w, h)).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(width);
      expect(y + h).toBeLessThanOrEqual(height);
    }
  });

  it('fills a tall cover with lines, and one line of type with one', () => {
    const feet = (height: number) => new Set(madeUpMarks('a', 300, height, height).filter(({ h }) => h > height / 40).map(({ y, h }) => (y + h).toFixed(3)));
    const gaps = (height: number) => madeUpMarks('a', 300, height, height).filter((mark, i, all) => i > 0 && mark.x < all[i - 1].x).length;
    expect(feet(20).size).toBeGreaterThan(0);
    expect(gaps(20)).toBe(0);
    expect(gaps(90)).toBe(4);
  });
});
