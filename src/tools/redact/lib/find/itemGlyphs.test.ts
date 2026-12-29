import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import type { PageGlyph } from '../pageGlyphs.ts';
import { rangesIn } from './findMatches.ts';
import { glyphsBox } from './glyphBoxes.ts';
import { mapItemGlyphs, pageGlyphMap } from './itemGlyphs.ts';
import { matchBoxes } from './matchBoxes.ts';
import type { Finder, FoldedText, PageText, PlacedItem } from './types.ts';

// mulberry32, fixed seed: the same cases on every run.
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SCRIPTS = [
  { chars: 'aAbl.i-1 ', rtl: false },
  { chars: 'שלום(). 12/', rtl: true },
  { chars: 'مرحبا ،3.4ﻻ', rtl: true },
  { chars: 'नमस्ते क', rtl: false },
  { chars: '你好ＡＢ。ﬁ', rtl: false },
  { chars: '.._', rtl: false },
];

/** One item with its glyphs in the page's order: some drawn twice or three times, at, under and over the overprint distance. */
function randomCase(random: () => number) {
  const pick = <T>(list: ArrayLike<T>): T => list[Math.floor(random() * list.length)]!;
  const { chars, rtl } = pick(SCRIPTS);
  const str = Array.from({ length: 1 + Math.floor(random() * 24) }, () => pick(chars)).join('');
  const size = pick([10, 10, 7.5, 24]);
  const angle = pick([0, 0, 0, Math.PI / 4, Math.PI / 2, -0.3, Math.PI]);
  const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
  const at = (along: number, across: number, em: number, unicode: string, width: number): PageGlyph => ({
    unicode,
    isSpace: unicode === ' ',
    matrix: [em * ux, em * uy, -em * uy, em * ux, 100 + along * ux - across * uy, 400 + along * uy + across * ux],
    width,
  });
  const visual = rtl && random() < 0.85 ? [...str].reverse() : [...str];
  const glyphs: PageGlyph[] = [];
  const bold = random() < 0.4;
  let pen = 0;
  for (const ch of visual) {
    const em = random() < 0.15 ? size * pick([0.5, 2]) : size;
    const width = random() < 0.02 ? pick([0.14, 0]) : pick([0.5, 0.3]);
    const unicode = random() < 0.01 ? 'x' : ch;
    glyphs.push(at(pen, 0, em, unicode, width));
    for (let copies = bold ? pick([0, 1, 1, 2]) : 0; copies > 0; copies -= 1) {
      const step = () => pick([0, 0.05, 0.1, -0.1, 0.15, -0.15, 0.05, 0.1, 0.151]) * em * copies;
      const copy = at(pen, 0, em, unicode, width);
      const [a, b, c, d, e, f] = copy.matrix;
      const x = e! + step();
      glyphs.push({ ...copy, matrix: [a!, b!, c!, d!, x, f! + step()] });
    }
    if (random() < 0.01) glyphs.push({ ...at(pen, 0, em, ch, width), matrix: [em, 0, 0, em, NaN, 400] });
    pen += width * size * pick([1, 1, 1, 1.02, 0.6]);
  }
  if (random() < 0.3) glyphs.reverse();
  const item: PlacedItem = { start: 0, end: str.length, transform: [ux * size, uy * size, -uy * size, ux * size, 100, 400], width: Math.max(pen, 1) + pick([0, 2]), height: size, rtl };
  return { item, str, glyphs };
}

describe('mapItemGlyphs and glyphsBox on seeded items of many scripts', () => {
  it('give the recorded results', () => {
    const random = seeded(0xb0b);
    const hash = createHash('sha256');
    let mappedItems = 0;
    let droppedCopies = 0;
    const perScript = { hebrew: 0, arabic: 0 };
    for (let n = 0; n < 4000; n += 1) {
      const { item, str, glyphs } = randomCase(random);
      const mapped = mapItemGlyphs(item, str, glyphs);
      hash.update(JSON.stringify(mapped && mapped.map((glyph) => (glyph ? glyphs.indexOf(glyph) : null))));
      if (!mapped) continue;
      mappedItems += 1;
      const chosen = mapped.filter((glyph): glyph is PageGlyph => glyph !== null);
      if (chosen.length < glyphs.length) {
        droppedCopies += 1;
        if (/\p{Script=Hebrew}/u.test(str)) perScript.hebrew += 1;
        if (/\p{Script=Arabic}/u.test(str)) perScript.arabic += 1;
      }
      const some = chosen.slice(Math.floor(random() * chosen.length));
      for (const shape of ['cover', 'core'] as const) hash.update(JSON.stringify(glyphsBox(some, () => glyphs, shape)));
    }
    expect(mappedItems).toBeGreaterThan(1000);
    expect(droppedCopies).toBeGreaterThan(500);
    expect(perScript.hebrew).toBeGreaterThan(100);
    expect(perScript.arabic).toBeGreaterThan(30);
    expect(hash.digest('hex')).toBe('7dee26ec793926c25ab112173cd7a84a122828e0a2eb08f8a94d491123e97881');
  });
});

/** The same glyph, counting how often its character is read: once or twice for every pair compared. */
function counted(glyph: PageGlyph, reads: { count: number }): PageGlyph {
  const { unicode } = glyph;
  return Object.defineProperty({ ...glyph }, 'unicode', { get: () => { reads.count += 1; return unicode; } });
}

const row = (text: string, step = 5): PageGlyph[] =>
  [...text].map((unicode, i) => ({ unicode, isSpace: false, matrix: [10, 0, 0, 10, i * step, 700], width: step / 10 }));
const itemOver = (text: string, width: number): PlacedItem =>
  ({ start: 0, end: text.length, transform: [10, 0, 0, 10, 0, 700], width, height: 10, rtl: false });

it('drops a second copy that a glyph with no usable place keeps apart from the first', () => {
  const at = (x: number, unicode: string): PageGlyph => ({ unicode, isSpace: false, matrix: [10, 0, 0, 10, x, 700], width: 0.5 });
  // A place that is not a number compares equal to all, so the sort leaves these as they come.
  const [first, nowhere, before, copy] = [at(20, 'a'), at(NaN, 'b'), at(0, 'c'), at(20, 'a')];
  expect(mapItemGlyphs(itemOver('abc', 60), 'abc', [first!, nowhere!, before!, copy!])).toEqual([first, nowhere, before]);
});

describe('the work of comparing glyphs', () => {
  // Dot leaders: one character, many times, close together.
  it.each([['dot leaders', '.'.repeat(400), 2], ['a long line', 'abcdefgh'.repeat(50), 5]])('grows with the length of %s, not its square', (_name, text, step) => {
    const reads = { count: 0 };
    const glyphs = row(text, step).map((glyph) => counted(glyph, reads));
    expect(mapItemGlyphs(itemOver(text, text.length * step), text, glyphs)).not.toBeNull();
    expect(reads.count).toBeLessThan(20 * text.length);
  });

  it('does not rescan a match for every neighbour of it', () => {
    const reads = { count: 0 };
    const glyphs = row('a'.repeat(60)).map((glyph) => counted(glyph, reads));
    glyphsBox(glyphs, () => glyphs);
    expect(reads.count).toBeLessThan(6 * 60 * 60);
  });
});

describe('what is kept per page', () => {
  const page: PageText = { pageIndex: 0, text: 'שָׁלוֹם dana', items: [itemOver('שָׁלוֹם dana', 60)] };

  it('folds a page once for every term looked for in it', () => {
    const folds: FoldedText[] = [];
    const finder: Finder = (_text, fold) => { folds.push(fold!()); return []; };
    rangesIn(page, finder);
    rangesIn(page, finder);
    expect(folds[1]).toBe(folds[0]);
  });

  it('maps a page to its glyphs once', () => {
    const glyphs = row('dana');
    const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
    const map = pageGlyphMap(page, glyphs);
    matchBoxes(page, { start: 0, end: 4 }, geometry, undefined, 'cover', glyphs);
    expect(pageGlyphMap(page, glyphs)).toBe(map);
  });
});
