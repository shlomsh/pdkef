import { describe, expect, it } from 'vitest';
import { pageBeingMarked, pagesAhead, saveFacts } from './pagesAhead.ts';
import type { RedactElement } from './redactElements.ts';

const mark = (id: string, pageIndex: number, rest: object = {}) => ({ id, type: 'blur', pageIndex, left: 1, top: 1, width: 5, height: 5, strength: 0.3, ...rest }) as unknown as RedactElement;

describe('what there is to draw ahead of Download (PDK-300)', () => {
  it('counts the work as the predicted wait does', () => {
    const marks = [mark('a', 0), mark('b', 0, { type: 'blurStroke' }), mark('c', 3, { type: 'blackout' }), mark('d', 5, { type: 'delete' })];
    expect(saveFacts(marks, 9)).toEqual({ pages: 9, covered: 2, blurs: 2, solids: 1 });
  });

  it('takes the page of the last edit for the one still being marked, however it was edited', () => {
    const [a, b, c] = [mark('a', 0), mark('b', 1), mark('c', 2)];
    expect(pageBeingMarked([a, b], [a, b, c])).toBe(2);
    expect(pageBeingMarked([a, b, c], [a, c])).toBe(1);
    expect(pageBeingMarked([a, b, c], [a, { ...b, left: 9 } as RedactElement, c])).toBe(1);
  });

  it('takes none after an edit on several pages, or with no edit yet', () => {
    const a = mark('a', 0);
    expect(pageBeingMarked([a], [a, mark('b', 1), mark('c', 2)])).toBeNull();
    expect(pageBeingMarked(null, [a])).toBeNull();
    expect(pageBeingMarked([a], [a])).toBeNull();
  });

  it('gives each page with its marks in their order, first page first, without the one being marked', () => {
    const [a, b, c, d] = [mark('a', 4), mark('b', 1), mark('c', 4), mark('d', 2)];
    expect([...pagesAhead([a, b, c, d], 2)]).toEqual([[1, [b]], [4, [a, c]]]);
  });

  it('leaves a page with a whiteout whose colour nobody has read to the save', () => {
    const unread = mark('w', 1, { type: 'whiteout', colorMode: 'auto', color: undefined });
    expect([...pagesAhead([mark('a', 1), unread, mark('b', 2)], null).keys()]).toEqual([2]);
  });
});
