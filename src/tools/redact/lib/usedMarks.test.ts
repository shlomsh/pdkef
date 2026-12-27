import { describe, expect, it } from 'vitest';
import { placedCount, usedKinds } from './usedMarks.ts';
import { duplicateGroup, repeatCopies } from './repeatGroup.ts';
import type { RedactElement } from './redactElements.ts';

const mark = (id: string, type: RedactElement['type'] = 'blackout', more = {}) => ({ id, pageIndex: 0, type, left: 1, top: 1, width: 5, height: 5, ...more }) as unknown as RedactElement;
const onEveryPage = (source: RedactElement, pages = 30) => {
  let n = 0;
  return [source, ...(repeatCopies(source as never, [source] as never, pages, () => `copy${(n += 1)}`) as RedactElement[])];
};

describe('usedKinds', () => {
  it('names every tool used, strokes with their box', () => {
    expect([...usedKinds([mark('a'), mark('b', 'blurStroke' as never), mark('c', 'delete')]).keys()]).toEqual(['blackout', 'blur', 'delete']);
  });
  it('says which tool has a mark repeated on other pages', () => {
    const used = usedKinds([...onEveryPage(mark('a', 'whiteout')), mark('b')]);
    expect(used.get('whiteout')).toEqual({ repeated: true });
    expect(used.get('blackout')).toEqual({ repeated: false });
  });
  it('does not take a plain duplicate for a repeat', () => {
    const source = mark('a');
    const copy = duplicateGroup([source] as never, 'a', () => 'b') as unknown as RedactElement[];
    expect(usedKinds([source, ...copy]).get('blackout')).toEqual({ repeated: false });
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
