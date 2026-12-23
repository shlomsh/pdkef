import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { solidPart, withBrushEnds } from './brushEnds.ts';
import type { SearchablePage } from './find/findMatches.ts';
import type { PercentBox } from './find/types.ts';
import type { PageGlyph } from './pageGlyphs.ts';

// One percent across is 6pt, one down is 8pt.
const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });
const glyph = (unicode: string, x: number, y = 700): PageGlyph => ({ unicode, isSpace: unicode === ' ', matrix: [10, 0, 0, 10, x, y], width: 0.5 });
const page = (...glyphs: PageGlyph[]): SearchablePage => ({ text: { pageIndex: 0, text: '', items: [] }, geometry, glyphs });
/** Over the letters of `line` that start at 300pt and end at 330pt, 16pt tall. */
const words = { left: 50, top: 11.5, width: 5, height: 2 };
const word = [300, 305, 310, 315, 320, 325].map((x) => glyph('a', x));

const reach = (made: PercentBox) => [((words.left - made.left) / 100) * 600, ((made.left + made.width - words.left - words.width) / 100) * 600];

describe('withBrushEnds', () => {
  it('has a full round end where nothing is beside the words, outside them', () => {
    const made = withBrushEnds(words, page(...word));
    const [before, after] = reach(made);
    expect(before).toBeCloseTo(8);
    expect(after).toBeCloseTo(8);
    expect([made.top, made.height]).toEqual([words.top, words.height]);
  });

  it('stops short of the next character, on either side', () => {
    const [before, after] = reach(withBrushEnds(words, page(glyph('1', 291), glyph(' ', 296), ...word, glyph(' ', 330), glyph('2', 332))));
    // 4pt are free before the words and 2pt after them.
    expect(before).toBeCloseTo(3);
    expect(after).toBeCloseTo(1.5);
  });

  it('has a flat end against a character that touches the words, or is over the edge', () => {
    expect(reach(withBrushEnds(words, page(...word, glyph(':', 330))))[1]).toBeCloseTo(0);
    expect(reach(withBrushEnds(words, page(...word, glyph(':', 328))))[1]).toBeCloseTo(0);
  });

  it('is not held back by the lines above and below', () => {
    expect(reach(withBrushEnds(words, page(...word, glyph('x', 331, 712), glyph('x', 331, 688))))[1]).toBeCloseTo(8);
  });

  it('stays on the page', () => {
    const made = withBrushEnds({ ...words, left: 0 }, page());
    expect(made.left).toBe(0);
    expect(made.roundEnds[0]).toBe(0);
  });

  it('is only the box where the letters are not known, or run up the page', () => {
    expect(withBrushEnds(words, undefined)).toEqual({ ...words, roundEnds: [0, 0] });
    expect(withBrushEnds(words, { ...page(), glyphs: null })).toEqual({ ...words, roundEnds: [0, 0] });
    const upright = { left: 50, top: 10, width: 2, height: 10 };
    expect(withBrushEnds(upright, page())).toEqual({ ...upright, roundEnds: [0, 0] });
  });

  it('never rounds off any of the words: between its ends it is the whole box again', () => {
    for (const next of [330, 331, 334, 340, 400]) {
      const part = solidPart(withBrushEnds(words, page(...word, glyph('2', next))));
      for (const side of ['left', 'top', 'width', 'height'] as const) expect(part[side]).toBeCloseTo(words[side]);
    }
    expect(solidPart(words)).toEqual(words);
  });
});
