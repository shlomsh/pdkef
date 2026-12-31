import { describe, expect, it } from 'vitest';
import { offsetOf, placeAt } from './readingPlace.ts';

// Pages of 100px with 20px between them, scrolled so that page 3 starts at 40.
const pages = [-200, -80, 40, 160].map((top) => ({ top, height: 100 }));

describe('the place on a page', () => {
  it.each([
    ['on a page', 90, { page: 2, at: 0.5 }],
    ['in the gap above a page', 30, { page: 2, at: -0.1 }],
    ['above the first page', -250, { page: 0, at: -0.5 }],
    ['under the last page, among the questions', 360, { page: 3, at: 2 }],
  ])('%s', (_name, line, place) => {
    expect(placeAt(pages, line)).toEqual(place);
  });

  it('is as far off as the pages moved, whatever their height is now', () => {
    const place = placeAt(pages, 90)!;
    expect(offsetOf(pages, place, 90)).toBe(0);
    const taller = [0, 220, 440, 660].map((top) => ({ top, height: 200 }));
    expect(offsetOf(taller, place, 90)).toBe(440 + 100 - 90);
  });

  it('waits for its page to be there', () => {
    expect(offsetOf(pages.slice(0, 2), { page: 2, at: 0 }, 90)).toBeNull();
    expect(placeAt([], 90)).toBeNull();
  });
});
