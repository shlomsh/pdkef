import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from '../pageGlyphs.ts';
import type { SearchablePage } from './findMatches.ts';
import { otherPlaces } from './otherPlaces.ts';
import { buildPageText } from './pageText.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });

interface Line { str: string; x?: number; y?: number; rtl?: boolean }

/** A page whose text items and glyphs sit in the same places: 12-point letters,
 * 6 points apart, Hebrew drawn in visual order. */
function page(pageIndex: number, ...lines: Line[]): SearchablePage {
  const glyphs: PageGlyph[] = [];
  const items = lines.map(({ str, x = 100, y = 700, rtl }) => {
    (rtl ? [...str].reverse() : [...str]).forEach((ch, i) => {
      glyphs.push({ unicode: ch, isSpace: ch === ' ', matrix: [12, 0, 0, 12, x + i * 6, y], width: 0.5 });
    });
    return { str, transform: [12, 0, 0, 12, x, y], width: str.length * 6, height: 12 };
  });
  return { text: buildPageText(pageIndex, items), geometry, glyphs };
}

/** A mark from `x0` to `x1` around the letters on the baseline `y`. */
const mark = (pageIndex: number, x0: number, x1: number, y = 700) => ({
  pageIndex,
  left: (x0 / 600) * 100,
  top: ((800 - y - 10) / 800) * 100,
  width: ((x1 - x0) / 600) * 100,
  height: (14 / 800) * 100,
});

const nobody = { str: 'Nothing here', y: 500 };
const ids = (result: ReturnType<typeof otherPlaces>) => result?.places.map((place) => place.id);

describe('otherPlaces', () => {
  const named = [
    page(0, { str: 'Dana Example' }),
    page(1, nobody),
    page(2, { str: 'Dana Example', y: 500 }),
    page(3, nobody),
    page(4, { str: 'Dana Example', y: 300 }),
  ];

  it('lists every place of the covered name, its own included', () => {
    const result = otherPlaces(mark(0, 100, 172), named);
    expect(result).toMatchObject({ phrase: 'Dana Example', ownId: '0:0', everyPage: false });
    expect(ids(result)).toEqual(['0:0', '2:0', '4:0']);
  });

  it('looks the mark\'s page up by its page number', () => {
    expect(otherPlaces(mark(2, 100, 172, 500), [...named].reverse())?.ownId).toBe('2:0');
  });

  it('leaves the label out when the box takes it in too', () => {
    const pages = [page(0, { str: 'Patient: Dana Example' }), page(1, { str: 'Dana Example' })];
    const result = otherPlaces(mark(0, 100, 226), pages);
    expect(result?.phrase).toBe('Dana Example');
    expect(ids(result)).toEqual(['0:9', '1:0']);
  });

  it('does not take a neighbouring word the box only clips', () => {
    const pages = [page(0, { str: 'Dana Example arrived' }), page(1, { str: 'Dana Example' })];
    // Reaches into the first two letters of "arrived".
    expect(otherPlaces(mark(0, 100, 190), pages)?.phrase).toBe('Dana Example');
  });

  it('tries the next phrase when the first is nowhere else', () => {
    const pages = [page(0, { str: 'To: Dana Ref: 5550148' }), page(1, { str: '5550148' })];
    expect(otherPlaces(mark(0, 100, 226), pages)?.phrase).toBe('5550148');
  });

  it('is null when the words are nowhere else', () => {
    expect(otherPlaces(mark(0, 100, 172), [page(0, { str: 'Dana Example' }), page(1, nobody)])).toBeNull();
  });

  it('is null for a page without glyphs, or one that is not there', () => {
    expect(otherPlaces(mark(0, 100, 172), [{ ...named[0], glyphs: null }, ...named.slice(1)])).toBeNull();
    expect(otherPlaces(mark(9, 100, 172), named)).toBeNull();
  });

  it('says every page for a header in the same spot on each', () => {
    const pages = [0, 1, 2].map((i) => page(i, { str: 'Dana Example' }, nobody));
    const result = otherPlaces(mark(0, 100, 172), pages);
    expect(result?.everyPage).toBe(true);
    expect(ids(result)).toEqual(['0:0', '1:0', '2:0']);
  });

  it('does not say every page when one page has it elsewhere', () => {
    const pages = [page(0, { str: 'Dana Example' }), page(1, { str: 'Dana Example' }), page(2, { str: 'Dana Example', y: 300 })];
    expect(otherPlaces(mark(0, 100, 172), pages)?.everyPage).toBe(false);
  });

  it('does not say every page for two pages', () => {
    const pages = [page(0, { str: 'Dana Example' }), page(1, { str: 'Dana Example' })];
    expect(otherPlaces(mark(0, 100, 172), pages)?.everyPage).toBe(false);
  });

  it('finds a Hebrew name', () => {
    const pages = [page(0, { str: 'דנה לוי', rtl: true }), page(1, { str: 'דנה לוי', y: 500, rtl: true })];
    const result = otherPlaces(mark(0, 100, 142), pages);
    expect(result?.phrase).toBe('דנה לוי');
    expect(ids(result)).toEqual(['0:0', '1:0']);
  });
});
