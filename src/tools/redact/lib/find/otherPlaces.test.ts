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
    expect(result).toMatchObject({ phrase: 'Dana Example', ownId: '0:0-12', everyPage: false });
    expect(ids(result)).toEqual(['0:0-12', '2:0-12', '4:0-12']);
  });

  it('looks the mark\'s page up by its page number', () => {
    expect(otherPlaces(mark(2, 100, 172, 500), [...named].reverse())?.ownId).toBe('2:0-12');
  });

  it('leaves the label out when the box takes it in too', () => {
    const pages = [page(0, { str: 'Patient: Dana Example' }), page(1, { str: 'Dana Example' })];
    const result = otherPlaces(mark(0, 100, 226), pages);
    expect(result?.phrase).toBe('Dana Example');
    expect(ids(result)).toEqual(['0:9-21', '1:0-12']);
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

  it('takes a name beside a comma as its own place without the comma', () => {
    const pages = [page(0, { str: 'Dear Nomvar,' }), page(1, { str: 'Signed by Nomvar.' })];
    const result = otherPlaces(mark(0, 130, 166), pages);
    expect(result).toMatchObject({ phrase: 'Nomvar', ownId: '0:5-11' });
    expect(ids(result)).toEqual(['0:5-11', '1:10-16']);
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
    expect(ids(result)).toEqual(['0:0-12', '1:0-12', '2:0-12']);
  });

  it('does not say every page when one page has it elsewhere', () => {
    const pages = [page(0, { str: 'Dana Example' }), page(1, { str: 'Dana Example' }), page(2, { str: 'Dana Example', y: 300 })];
    expect(otherPlaces(mark(0, 100, 172), pages)?.everyPage).toBe(false);
  });

  it('does not say every page for two pages', () => {
    const pages = [page(0, { str: 'Dana Example' }), page(1, { str: 'Dana Example' })];
    expect(otherPlaces(mark(0, 100, 172), pages)?.everyPage).toBe(false);
  });

  it('takes the copy the box covers as its own, not one on the line above that it only touches', () => {
    const rows = page(0, { str: 'Dana Example' }, { str: 'Dana Example', y: 686 });
    // On the lower row, tall enough to reach the feet of the upper one.
    const lower = { ...mark(0, 100, 172, 686), top: (99 / 800) * 100, height: (20 / 800) * 100 };
    const result = otherPlaces(lower, [rows, page(1, { str: 'Dana Example' })]);
    expect(ids(result)).toEqual(['0:0-12', '0:13-25', '1:0-12']);
    expect(result?.ownId).toBe('0:13-25');
    expect(otherPlaces(lower, [rows, page(1, nobody)])?.ownId).toBe('0:13-25');
  });

  it('does not say every page when a page also has it in its text', () => {
    const pages = [0, 1, 2].map((i) => page(i, { str: 'Dana Example' }, i === 1 ? { str: 'Dana Example', y: 500 } : nobody));
    const result = otherPlaces(mark(0, 100, 172), pages);
    expect(result?.everyPage).toBe(false);
    expect(ids(result)).toHaveLength(4);
  });

  it('finds a Hebrew name', () => {
    const pages = [page(0, { str: 'דנה לוי', rtl: true }), page(1, { str: 'דנה לוי', y: 500, rtl: true })];
    const result = otherPlaces(mark(0, 100, 142), pages);
    expect(result?.phrase).toBe('דנה לוי');
    expect(ids(result)).toEqual(['0:0-7', '1:0-7']);
  });
});

describe('the words it looks for', () => {
  /** What is looked for with a box over the whole of `str`, when `elsewhere` is on another page. */
  const looksFor = (str: string, elsewhere: string, rtl = false) => (
    otherPlaces(mark(0, 100, 100 + str.length * 6), [page(0, { str, rtl }), page(1, { str: elsewhere, rtl })])?.phrase
  );

  it.each([
    ['Name of patient: Dana Example Phone: 555 0148', 'Dana Example'],
    ['Name of patient: Dana Example Phone: 555 0148', '555 0148'],
    ['Patient:', 'Patient'],
    ['at 10:30', 'at 10:30'],
    ['ID: 42', 'ID: 42'],
  ])('in "%s": "%s"', (str, phrase) => {
    expect(looksFor(str, phrase)).toBe(phrase);
  });

  it('leaves out a Hebrew label, its colon the wide one', () => {
    expect(looksFor('שם： דנה לוי', 'דנה לוי', true)).toBe('דנה לוי');
  });

  // The comma, bracket or full stop beside a name is the sentence's, not the name's: the other places rarely have it.
  it.each([
    ['Nomvar,', 'Nomvar'],
    ['Nomvar.', 'Nomvar'],
    ['(Nomvar,', 'Nomvar'],
    ['“Dana Example”', 'Dana Example'],
    ['Dana Example –', 'Dana Example'],
    ['Nomvar’s', 'Nomvar'],
    ['Nomvar:', 'Nomvar'],
    ['Dan,', 'Dan,'],
    ['#4021', '#4021'],
    ['5550-148', '5550-148'],
    ['dana@example.com.', 'dana@example.com'],
  ])('for "%s": "%s"', (str, phrase) => {
    expect(looksFor(str, phrase)).toBe(phrase);
  });

  it('a Hebrew name without its bracket and comma', () => {
    expect(looksFor('(כהן לוי,', 'כהן לוי', true)).toBe('כהן לוי');
  });

  // Hebrew and Arabic write few vowels, so three letters are a whole surname there, looked for as a word of its own.
  it.each([['כהן', 'כהן'], ['(כהן,', 'כהן'], ['علي', 'علي']])('for the short name in "%s": "%s"', (str, phrase) => {
    expect(looksFor(str, phrase, true)).toBe(phrase);
  });

  it('a short Hebrew name never inside a longer word', () => {
    expect(looksFor('לוי', 'מלוית', true)).toBeUndefined();
    expect(looksFor('לוי', 'משפחת לוי.', true)).toBe('לוי');
  });

  it('no short word in letters that write their vowels', () => {
    expect(looksFor('the', 'the')).toBeUndefined();
    expect(looksFor('אב', 'אב', true)).toBeUndefined();
  });

  it('nothing under four letters', () => {
    expect(looksFor('a b', 'a b')).toBeUndefined();
  });
});
