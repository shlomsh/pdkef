import { describe, expect, it } from 'vitest';
import { MAX_DRAWN_PAGES_BYTES, drawnPageBytes, drawnPagesBudget, pageCopyPixels, pagesForNow, pagesToDraw } from './pageBudget.ts';

const GB = 1024 ** 3;
const upTo = (count: number, from = 0) => Array.from({ length: count }, (_, i) => from + i);
const sorted = (pages: ReadonlySet<number>) => [...pages].sort((a, b) => a - b);

describe('drawnPagesBudget', () => {
  it.each([
    ['an eighth of the device', 4, GB / 2],
    ['the limit on 8 GB', 8, GB],
    ['never past the limit', 32, GB],
    ['the limit on a computer whose browser does not say', undefined, GB],
    ['the limit for a figure that makes no sense', 0, GB],
  ])('is %s', (_label, memory, budget) => {
    expect(drawnPagesBudget(memory, false)).toBe(budget);
  });

  it('is half the limit on a phone or tablet whose browser does not say, and an eighth, at most the limit, when it does', () => {
    expect(drawnPagesBudget(undefined, true)).toBe(GB / 2);
    expect(drawnPagesBudget(2, true)).toBe(GB / 4);
    expect(drawnPagesBudget(16, true)).toBe(GB);
  });

  it('holds the 1 GB Shlomi set in one constant', () => {
    expect(MAX_DRAWN_PAGES_BYTES).toBe(GB);
  });
});

describe('drawnPageBytes', () => {
  const a4 = { unitWidth: 595, unitHeight: 842 };
  it('grows with the width a page is shown at and with a denser screen', () => {
    const narrow = drawnPageBytes({ ...a4, cssWidth: 900, dpr: 1 });
    expect(drawnPageBytes({ ...a4, cssWidth: 1300, dpr: 1 })).toBeGreaterThan(narrow);
    expect(drawnPageBytes({ ...a4, cssWidth: 900, dpr: 2 })).toBeGreaterThan(narrow * 3);
  });

  it('is about 40 MB for the largest page a screen draws', () => {
    expect(drawnPageBytes({ ...a4, cssWidth: 1300, dpr: 2 }) / 1024 ** 2).toBeCloseTo(40, 0);
  });
});

describe('pageCopyPixels', () => {
  it('keeps the soft copies of every page within an eighth of the limit, however long the file', () => {
    for (const count of [30, 300, 3000]) expect(pageCopyPixels(count, GB / 2) * 4 * count).toBeLessThanOrEqual(GB / 16);
  });

  it('is never larger than a soft copy needs to be', () => {
    expect(pageCopyPixels(2, GB)).toBe(pageCopyPixels(20, GB));
  });
});

describe('pagesToDraw', () => {
  const plan = (over: Partial<Parameters<typeof pagesToDraw>[0]>) =>
    sorted(pagesToDraw({ costs: upTo(100).map(() => 10), shown: { first: 0, last: 0 }, drawn: new Set(), limit: 100, ...over }));

  it('counts the soft copies against the limit', () => {
    const MB = 1024 ** 2;
    const limit = 64 * MB;
    const pages = pagesToDraw({ costs: upTo(100).map(() => MB), shown: { first: 50, last: 50 }, drawn: new Set(upTo(100)), limit });
    expect(pageCopyPixels(100, limit) * 4 * 100).toBeGreaterThan(7 * MB);
    expect(pages.size).toBe(56);
  });

  it('draws every page of a file that fits, wherever the person is', () => {
    expect(plan({ costs: upTo(10).map(() => 10), shown: { first: 7, last: 8 } })).toEqual(upTo(10));
  });

  it('opens a long file with only the pages in view and their neighbours', () => {
    expect(plan({})).toEqual([0, 1, 2]);
    expect(plan({ shown: { first: 50, last: 51 } })).toEqual([48, 49, 50, 51, 52, 53]);
  });

  it('keeps the pages already drawn while they fit', () => {
    expect(plan({ shown: { first: 3, last: 3 }, drawn: new Set([0, 1, 2]) })).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('lets go of the page farthest from the view first', () => {
    const drawn = new Set(upTo(10));
    expect(plan({ shown: { first: 9, last: 9 }, drawn })).toEqual(upTo(10, 2));
  });

  it('counts each page at its own cost', () => {
    const costs = upTo(100).map((page) => (page === 5 ? 60 : 10));
    expect(plan({ costs, shown: { first: 9, last: 9 }, drawn: new Set(upTo(9)) })).toEqual(upTo(6, 6));
  });

  it('always draws the pages on screen and their neighbours, even past the budget', () => {
    expect(plan({ limit: 1, shown: { first: 20, last: 22 }, drawn: new Set([19, 2]) })).toEqual(upTo(7, 18));
  });

  it('asks for the same pages again once they are drawn', () => {
    const shown = { first: 30, last: 31 };
    const once = plan({ shown, drawn: new Set(upTo(25)) });
    expect(plan({ shown, drawn: new Set(once) })).toEqual(once);
  });

  it('stays near the view until the page sizes are known', () => {
    expect(plan({ costs: null, count: 2 })).toEqual([0, 1]);
    expect(plan({ costs: null, count: 40, shown: { first: 5, last: 5 } })).toEqual([3, 4, 5, 6, 7]);
  });
});

describe('pagesForNow', () => {
  const now = (done: number[], first: number, last = first) => sorted(pagesForNow({ wanted: new Set(upTo(20)), done: new Set(done), shown: { first, last } }));

  it('keeps the pages done and adds the two nearest the view, below before above', () => {
    expect(now([], 0)).toEqual([0, 1]);
    expect(now([0, 1, 10], 10)).toEqual([0, 1, 9, 10, 11]);
    expect(now([9, 10, 11], 10)).toEqual([8, 9, 10, 11, 12]);
    expect(now([], 10)).toEqual([10, 11]);
  });

  it('starts every page in view, however many', () => {
    expect(now([], 4, 8)).toEqual([4, 5, 6, 7, 8]);
  });

  it('adds none once every page is done', () => {
    expect(now(upTo(20), 3)).toEqual(upTo(20));
  });
});
