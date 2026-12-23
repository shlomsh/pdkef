import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { SearchablePage } from './findMatches.ts';
import { buildPageText } from './pageText.ts';
import { picturePlaces, readsPictures, type Picture } from './picturePlaces.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
const pages = [0, 1, 2].map((pageIndex): SearchablePage => ({ text: buildPageText(pageIndex, []), geometry, glyphs: [] }));

const LOGO = { left: 10, top: 5, width: 20, height: 10 };
const picture = (id: string, pageIndex: number, rect = LOGO, imageRef = '5 0 R'): Picture => ({ id, pageIndex, rect, imageRef });
const box = { pageIndex: 0, left: 9, top: 4, width: 22, height: 12 };
const ids = (pictures: Picture[], mark = box) => picturePlaces(mark, pictures, pages)?.places.map(({ id }) => id);

describe('picturePlaces', () => {
  it('finds the same picture on the other pages, in page then reading order', () => {
    const found = picturePlaces(box, [picture('c', 2), picture('a', 0), picture('b', 1, { ...LOGO, top: 60 })], pages);
    expect(found).toMatchObject({ ownId: 'a', everyPage: false });
    expect(found?.places.map(({ id, boxes }) => [id, boxes[0]!.top])).toEqual([['a', 5], ['b', 60], ['c', 5]]);
  });

  it('knows a letterhead, the same picture in one spot of every page', () => {
    expect(picturePlaces(box, [picture('a', 0), picture('b', 1), picture('c', 2)], pages)?.everyPage).toBe(true);
  });

  it('says nothing for another picture, or one that is nowhere else', () => {
    expect(ids([picture('a', 0), picture('b', 1, LOGO, '6 0 R')])).toBeUndefined();
  });

  it('is about a picture the box covers most of: not a corner of a scanned page', () => {
    const page = { left: 0, top: 0, width: 100, height: 100 };
    expect(ids([picture('a', 0, page), picture('b', 1, page)])).toBeUndefined();
  });

  it('is about a picture that is most of what the box is over: not the bullet beside a covered line', () => {
    const bullet = { left: 10, top: 5, width: 1, height: 1 };
    expect(ids([picture('a', 0, bullet), picture('b', 1, bullet)])).toBeUndefined();
  });

  it('counts a picture drawn twice in one spot once', () => {
    const twice = [0, 1, 2].flatMap((page) => [picture(`a${page}`, page), picture(`b${page}`, page, { ...LOGO, left: 10.2 })]);
    expect(picturePlaces(box, twice, pages)).toMatchObject({ everyPage: true, places: [{ id: 'a0' }, { id: 'a1' }, { id: 'a2' }] });
    expect(ids(twice.slice(0, 2))).toBeUndefined();
  });

  it('is about the part on the page of a picture that runs off it', () => {
    const bleeding = { left: -3, top: -2, width: 23, height: 12 };
    const found = picturePlaces({ pageIndex: 0, left: 0, top: 0, width: 21, height: 11 }, [picture('a', 0, bleeding), picture('b', 1, bleeding)], pages);
    expect(found?.places.map(({ boxes }) => boxes[0])).toEqual(Array(2).fill({ left: 0, top: 0, width: 20, height: 10 }));
  });

  it('says nothing when the file draws it in spots nobody lists: a Form drawn more than once on a page', () => {
    expect(ids([picture('a', 0), { ...picture('b', 1), repeatDepth: 1 }])).toBeUndefined();
  });

  it('takes the biggest of two that are both elsewhere', () => {
    const stamp = { left: 10, top: 5, width: 11, height: 10 };
    expect(ids([picture('s', 0, stamp, '7 0 R'), picture('t', 1, stamp, '7 0 R'), picture('a', 0), picture('b', 1)])).toEqual(['a', 'b']);
  });
});

it('reads the pictures of a file a phone has room for, with more than one page', () => {
  const MB = 1024 * 1024;
  expect([[3, MB], [50, 20 * MB]].map(([numPages, bytes]) => readsPictures(numPages!, bytes!))).toEqual([true, true]);
  expect([[1, MB], [51, MB], [3, 20 * MB + 1]].map(([numPages, bytes]) => readsPictures(numPages!, bytes!))).toEqual([false, false, false]);
});
