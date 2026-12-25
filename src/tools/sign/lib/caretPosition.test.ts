import { describe, it, expect } from 'vitest';
import { caretOutgrowsLine, caretX, type Extent } from './caretPosition.ts';

/**
 * The extents are what Chromium 1248 and WebKit 2370 painted for Arimo at 20px in a 300px box, and the
 * expected places are where each one drew its own caret, read off a screenshot. WebKit rounds outward.
 */
const at = (line: string, direction: 'ltr' | 'rtl', extents: [number, number][], offset: number) => {
  const boxes: Extent[] = extents.map(([left, right]) => ({ left, right }));
  return caretX({
    line,
    offset,
    direction,
    extentOf: (start, end) => ({
      left: Math.min(...boxes.slice(start, end).map((b) => b.left)),
      right: Math.max(...boxes.slice(start, end).map((b) => b.right)),
    }),
    lineExtent: { left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)) },
  });
};

const HEBREW: [number, number][] = [[301, 316], [290, 302], [285, 291], [272, 286]]; // WebKit
const PHONE: [number, number][] = [[253.7, 264.8], [264.8, 276], [276, 287.1], [287.1, 293.8], [293.7, 304.9], [304.9, 316]];
const HEBREW_THEN_NAME: [number, number][] = [
  [301.4, 316], [290.8, 301.4], [285.6, 290.8], [272, 285.6], [266.5, 272],
  [203.1, 216.4], [216.4, 227.6], [227.5, 238.7], [238.7, 244.3], [244.2, 255.4], [255.4, 266.5],
  [197.5, 203.1], [186.4, 197.5], [178.7, 186.5], [166, 178.7],
];
const NAME_THEN_HEBREW: [number, number][] = [
  [24, 37.3], [37.3, 48.5], [48.5, 59.6], [59.6, 65.2],
  [122.3, 136.9], [111.7, 122.3], [106.5, 111.7], [93, 106.5],
];

describe('caretOutgrowsLine', () => {
  it('is true for the tall faces, Gveret Levin included, and false for the plain ones', () => {
    expect(['Gveret Levin', 'Heebo', 'Pacifico', 'Suranna'].map(caretOutgrowsLine)).toEqual([true, true, true, true]);
    expect(['Arimo', 'Tinos', 'Caveat', 'Unknown'].map(caretOutgrowsLine)).toEqual([false, false, false, false]);
  });
});

describe('caretX', () => {
  it('walks Hebrew from right to left', () => {
    expect([0, 1, 2, 3, 4].map((offset) => at('שלום', 'rtl', HEBREW, offset))).toEqual([316, 301.5, 290.5, 285.5, 272]);
  });

  it('starts and ends a phone number in a Hebrew field at the line edges, and walks it left to right between', () => {
    expect(at('054-12', 'rtl', PHONE, 0)).toBe(316);
    expect(at('054-12', 'rtl', PHONE, 1)).toBeCloseTo(264.8);
    expect(at('054-12', 'rtl', PHONE, 6)).toBe(253.7);
  });

  it('stays with the Hebrew on both sides of an English name inside it', () => {
    const line = 'שלום Ann 12 דנה';
    expect(at(line, 'rtl', HEBREW_THEN_NAME, 5)).toBe(266.5);
    expect(at(line, 'rtl', HEBREW_THEN_NAME, 6)).toBeCloseTo(216.4);
    expect(at(line, 'rtl', HEBREW_THEN_NAME, 11)).toBe(203.1);
  });

  it('stays with the English before a Hebrew name, and ends at the right', () => {
    expect(at('Ann שלום', 'ltr', NAME_THEN_HEBREW, 4)).toBe(65.2);
    expect(at('Ann שלום', 'ltr', NAME_THEN_HEBREW, 8)).toBe(136.9);
  });

  it('measures a letter with its nikud, whose mark alone has no width', () => {
    // בָּא: bet, dagesh, kamatz, alef.
    const line: [number, number][] = [[50, 60], [55, 55], [55, 55], [40, 50]];
    expect(at('\u05D1\u05BC\u05B8\u05D0', 'rtl', line, 3)).toBe(50);
  });

  it('keeps to the base direction where letters meet with no space between', () => {
    const line: [number, number][] = [[20, 30], [30, 40], [50, 60], [40, 50]];
    expect(at('abשל', 'ltr', line, 2)).toBe(40);
  });
});
