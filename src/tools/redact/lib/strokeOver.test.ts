import { describe, expect, it } from 'vitest';
import { strokeInPixels } from '#editor/model/strokeGeometry.ts';
import type { RedactStrokeElement } from './redactElements.ts';
import type { PageText } from './find/types.ts';
import { isSlanted, strokeOver } from './strokeOver.ts';

const PAGE = { width: 600, height: 800 };
const drawn = { id: 'mine', type: 'blurStroke', pageIndex: 0, left: 10, top: 10, width: 20, height: 5, points: [[12, 12], [28, 12]], sizePt: 30, strength: 0.3 } as RedactStrokeElement;
const over = (box: { left: number; top: number; width: number; height: number }, stroke: RedactStrokeElement = drawn, slanted = false) => (
  strokeOver(stroke, { id: 'new', pageIndex: 3, box, page: PAGE, slanted })
);
/** How far outside the paint a spot of the page is, in points; 0 or less is painted. */
const outside = (stroke: RedactStrokeElement, x: number, y: number) => {
  const { points: [[x0, y0], [x1, y1]], diameter } = strokeInPixels(stroke, PAGE.width, PAGE.height, 1) as unknown as { points: [[number, number], [number, number]]; diameter: number };
  const [nearX, nearY] = [Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y))];
  return Math.hypot(x - nearX, y - nearY) - diameter / 2;
};

describe('strokeOver: the same brush over the same words somewhere else', () => {
  // 90 x 16 points, at (120, 200).
  const word = { left: 20, top: 25, width: 15, height: 2 };

  it('is a stroke of the same kind and strength, along the words and as thick as their line', () => {
    expect(over(word)).toMatchObject({ id: 'new', type: 'blurStroke', pageIndex: 3, strength: 0.3, sizePt: 16 });
    const { points } = over(word)!;
    expect(points).toHaveLength(2);
    expect(points.map(([, y]) => y)).toEqual([26, 26]);
  });

  it('keeps the colour of a Whiteout brush', () => {
    const white = { ...drawn, type: 'whiteoutStroke', color: '#ffeecc' } as unknown as RedactStrokeElement;
    expect(over(word, white)).toMatchObject({ type: 'whiteoutStroke', color: '#ffeecc' });
  });

  it('hides the first and the last letter, and stays off the word next to them', () => {
    for (const [box, x, y, w, h] of [[word, 120, 200, 90, 16], [{ left: 20, top: 25, width: 1.5, height: 2 }, 120, 200, 9, 16], [{ left: 20, top: 25, width: 2.5, height: 10 }, 120, 200, 15, 80]] as const) {
      const stroke = over(box)!;
      const [thin, isAcross] = [Math.min(w, h), w >= h];
      for (const end of [0, 1]) for (const side of [0.15, 0.85]) {
        expect(outside(stroke, x + w * (isAcross ? end : side), y + h * (isAcross ? side : end))).toBeLessThanOrEqual(0);
      }
      const bbox = strokeInPixels(stroke, PAGE.width, PAGE.height, 1);
      expect(Math.max(x - bbox.x, bbox.x + bbox.w - (x + w), y - bbox.y, bbox.y + bbox.h - (y + h))).toBeLessThanOrEqual(thin / 4);
    }
  });

  it('is left to a box where a stroke would miss letters: slanted words, and ones taller than any brush', () => {
    expect(over(word, drawn, true)).toBeNull();
    expect(over({ left: 0, top: 0, width: 100, height: 30 })).toBeNull();
  });

  it('knows slanted words from level ones, and from ones that run up the page', () => {
    const item = (start: number, transform: number[]) => ({ start, end: start + 5, transform, width: 50, height: 12, rtl: false });
    const text: PageText = { pageIndex: 0, text: 'Level Slant Uphill', items: [item(0, [12, 0, 0, 12, 0, 0]), item(6, [8, 8, -8, 8, 0, 0]), item(12, [0, 12, -12, 0, 0, 0])] };
    expect([0, 6, 12].map((start) => isSlanted(text, { start, end: start + 5 }))).toEqual([false, true, false]);
  });
});
