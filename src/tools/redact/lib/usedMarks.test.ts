import { describe, expect, it } from 'vitest';
import { placedCount, usedMarks } from './usedMarks.ts';
import { duplicateGroup, repeatCopies } from './repeatGroup.ts';
import type { RedactElement } from './redactElements.ts';

const mark = (id: string, type: RedactElement['type'] = 'blackout', more = {}) => ({ id, pageIndex: 0, type, left: 1, top: 1, width: 5, height: 5, ...more }) as unknown as RedactElement;
const onEveryPage = (source: RedactElement, pages = 30) => {
  let n = 0;
  return [source, ...(repeatCopies(source as never, [source] as never, pages, () => `copy${(n += 1)}`) as RedactElement[])];
};

describe('usedMarks', () => {
  it('names every tool used once for each way of using it, and no way for a deletion', () => {
    expect(usedMarks([mark('a', 'blur'), mark('b', 'blurStroke'), mark('c', 'blurStroke'), mark('d', 'whiteoutStroke'), mark('e', 'blackout'), mark('f', 'delete')])).toEqual([
      { kind: 'blur', way: 'box', repeated: false },
      { kind: 'blur', way: 'brush', repeated: false },
      { kind: 'whiteout', way: 'brush', repeated: false },
      { kind: 'blackout', way: 'box', repeated: false },
      { kind: 'delete', repeated: false },
    ]);
  });
  it('says which tool has a mark repeated on other pages', () => {
    expect(usedMarks([...onEveryPage(mark('a', 'whiteout')), mark('b')])).toEqual([
      { kind: 'whiteout', way: 'box', repeated: true },
      { kind: 'blackout', way: 'box', repeated: false },
    ]);
  });
  it('does not take a plain duplicate for a repeat', () => {
    const source = mark('a');
    const copy = duplicateGroup([source] as never, 'a', () => 'b') as unknown as RedactElement[];
    expect(usedMarks([source, ...copy])).toEqual([{ kind: 'blackout', way: 'box', repeated: false }]);
  });
});

describe('placedCount', () => {
  it('counts a mark repeated on 30 pages once', () => {
    expect(placedCount(onEveryPage(mark('a')))).toBe(1);
  });
  it('counts what one Find covered once, and separate marks each', () => {
    expect(placedCount([mark('a', 'blackout', { findSetId: 'f' }), mark('b', 'blackout', { findSetId: 'f' }), mark('c'), mark('d', 'delete')])).toBe(3);
    expect(placedCount([])).toBe(0);
  });
});
