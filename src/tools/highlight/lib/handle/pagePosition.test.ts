import { describe, expect, it } from 'vitest';
import { positionAt, scrollFor, tickPlaces } from './pagePosition.ts';

// Five pages of different heights, the last too short to reach the top: the scroll ends at 900.
const tops = [100, 300, 400, 800, 950];
const book = { count: 5, topOf: (page: number) => tops[page], end: 900 };

describe('positionAt', () => {
  it.each([
    ['before the first page', 0, 0],
    ['at the first page', 100, 0],
    ['half way down the first page', 200, 0.5],
    ['at a page', 400, 2],
    ['between two pages of another height', 600, 2.5],
    ['at the end of the scroll, on a last page that cannot reach the top', 900, 4],
    ['past the end', 1200, 4],
  ])('%s', (_name, scroll, page) => {
    expect(positionAt(scroll, book)).toBeCloseTo(page);
  });

  it('looks at a few pages only, however long the book', () => {
    let looks = 0;
    const topOf = (page: number) => { looks += 1; return page * 1000; };
    expect(positionAt(612_500, { count: 1000, topOf, end: 999_000 })).toBeCloseTo(612.5);
    expect(looks).toBeLessThan(16);
  });

  it('a book of one page is always at its start', () => {
    expect(positionAt(50, { count: 1, topOf: () => 0, end: 100 })).toBe(0);
  });
});

describe('scrollFor', () => {
  it.each([[0, 100], [0.5, 200], [2, 400], [2.5, 600], [4, 900], [9, 900], [-1, 100]])('page position %s is scroll %s', (page, scroll) => {
    expect(scrollFor(page, book)).toBeCloseTo(scroll);
  });

  it('undoes positionAt', () => {
    for (const scroll of [100, 250, 399, 555, 700]) expect(scrollFor(positionAt(scroll, book), book)).toBeCloseTo(scroll);
  });
});

describe('tickPlaces', () => {
  it('gives each marked page one place along the track, in order', () => {
    expect(tickPlaces([4, 0, 2, 2, 0], 5)).toEqual([0, 0.5, 1]);
  });

  it('merges pages too close to tell apart, so a long book with every page marked stays light', () => {
    const every = Array.from({ length: 1000 }, (_, page) => page);
    expect(tickPlaces(every, 1000).length).toBeLessThanOrEqual(101);
  });

  it('leaves out a page the book does not have', () => {
    expect(tickPlaces([7], 5)).toEqual([]);
  });
});
