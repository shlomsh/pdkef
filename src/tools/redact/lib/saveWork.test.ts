import { describe, expect, it } from 'vitest';
import { makingShare } from './saveWork.ts';

const on = (type: string, pages: number, each = 1) => Array.from({ length: pages * each }, (_, i) => ({ type, pageIndex: i % pages }));
const share = (elements: { type: string; pageIndex: number }[], pages: number, over = {}) => makingShare({ elements, pages, pictures: false, picture: false, ...over });

describe('makingShare', () => {
  it('gives making the copy most of the bar when many pages are covered with blurs', () => {
    expect(share(on('blur', 30, 7), 30)).toBeGreaterThan(0.65);
  });

  it('gives the check most of it when one page of a long file is covered', () => {
    expect(share(on('blackout', 1), 100)).toBeLessThan(0.3);
  });

  it('gives making it less of the bar when most pages are used again (PDK-301)', () => {
    const marks = on('blur', 30, 7);
    expect(share(marks, 30, { undrawn: [] })).toBeLessThan(0.15);
    expect(share(marks, 30, { undrawn: marks })).toBe(share(marks, 30));
  });

  it('counts every page as drawn in a file saved as pictures only', () => {
    expect(share(on('blackout', 1), 100, { pictures: true })).toBeGreaterThan(share(on('blackout', 1), 100));
  });

  it('gives a picture, which is not checked, the whole bar', () => {
    expect(share(on('blur', 1), 1, { picture: true })).toBe(1);
  });

  it('stays inside the bar with deletions alone', () => {
    const value = share(on('delete', 2), 2);
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(1);
  });
});
