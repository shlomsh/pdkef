import { describe, expect, it } from 'vitest';
import { createPageGeometry } from '#editor/geometry/coords.ts';
import { textInReadingOrder, wordsUnderBoxes, type PercentBox } from './textLayer.ts';
import type { PageGlyph } from './pageGlyphs.ts';

const geometry = createPageGeometry({ cropBox: { x: 0, y: 0, width: 600, height: 800 } });

/**
 * A line of glyphs at `y` (PDF baseline), font size 10, each `widthEm` wide
 * (default 0.5), spaced by their own advance. `dir` lets a caller lay the pen
 * out backwards; the fixtures for "keeps content order" instead give Hebrew
 * characters in the same left-to-right pen order real PDF producers write,
 * because a PDF's content stream advances the pen in the order the glyphs are
 * drawn, not the order they read in.
 */
function makeLine(
  chars: string,
  { x = 0, y = 400, size = 10, widthEm = 0.5, dir = 1 }: { x?: number; y?: number; size?: number; widthEm?: number; dir?: number } = {},
): PageGlyph[] {
  let pen = x;
  const glyphs: PageGlyph[] = [];
  for (const ch of chars) {
    glyphs.push({
      unicode: ch,
      isSpace: ch === ' ',
      matrix: [size, 0, 0, size, pen, y],
      width: widthEm,
    });
    pen += widthEm * size * dir;
  }
  return glyphs;
}

/** A percent box from viewport-pixel corners, for legible fixtures. */
function box(x0: number, x1: number, y0: number, y1: number): PercentBox {
  return {
    left: (x0 / geometry.width) * 100,
    top: (y0 / geometry.height) * 100,
    width: ((x1 - x0) / geometry.width) * 100,
    height: ((y1 - y0) / geometry.height) * 100,
  };
}

describe('wordsUnderBoxes', () => {
  // Asked box by box after Find's Cover all: rebuilt each time, the lines of a page froze it for seconds.
  it('reads a page into lines once, however many times it is asked about', () => {
    let reads = 0;
    const counted = new Proxy(makeLine('aaa bbb ccc'), {
      get: (target, key, receiver) => { if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1; return Reflect.get(target, key, receiver); },
    });
    wordsUnderBoxes(counted, geometry, [box(18, 37, 390, 405)]);
    const first = reads;
    expect(wordsUnderBoxes(counted, geometry, [box(0, 15, 390, 405)])[0]).toEqual(['aaa']);
    expect(reads).toBe(first);
  });

  it('gives the box over the middle Latin word only that word', () => {
    const glyphs = makeLine('aaa bbb ccc');
    // Covers the three "b" cores (x 20..35) without reaching either neighbour's core.
    const boxes = [box(18, 37, 390, 405)];
    const [words] = wordsUnderBoxes(glyphs, geometry, boxes);
    expect(words).toEqual(['bbb']);
  });

  it('gives a box spanning two words both, in reading order', () => {
    const glyphs = makeLine('aaa bbb ccc');
    // Wide enough to reach both "bbb" and "ccc"'s cores.
    const boxes = [box(18, 60, 390, 405)];
    const [words] = wordsUnderBoxes(glyphs, geometry, boxes);
    expect(words).toEqual(['bbb', 'ccc']);
  });

  it('reads a Hebrew word in logical order although its glyphs sit in visual (reversed) stream order', () => {
    // Content order as a real RTL PDF producer writes it: the pen still
    // advances left to right, but the characters are already the visual
    // (reversed) reading order, so the word's stream order is 'מולש', logical
    // (reversed) order 'שלומ'.
    const glyphs = makeLine('מולש');
    const boxes = [box(0, 100, 390, 405)];
    const [words] = wordsUnderBoxes(glyphs, geometry, boxes);
    expect(words).toEqual(['שלומ']);
  });

  it('reads a Hebrew line in the same logical order whichever order its bytes are stored in', () => {
    // "עולם שלום" drawn left to right as the reader sees it: stored in visual
    // order (pen moving right), and stored in logical order (pen moving left
    // from the right edge). A box over both words reads the same either way.
    const visual = makeLine('םולש םלוע', { x: 0 });
    const logical = makeLine('עולם שלום', { x: 40, dir: -1 });
    const boxes = [box(0, 100, 390, 405)];
    expect(wordsUnderBoxes(visual, geometry, boxes)[0]).toEqual(['עולם', 'שלום']);
    expect(wordsUnderBoxes(logical, geometry, boxes)[0]).toEqual(['עולם', 'שלום']);
  });

  it('keeps Latin words in order on a line that also has a Hebrew word', () => {
    // "Approved by John Smith, מנהל", the Hebrew word stored in visual order.
    // 5 units per glyph: "John " spans 60-85 and "Smith, " 85-120.
    const glyphs = makeLine('Approved by John Smith, להנמ');
    const [words] = wordsUnderBoxes(glyphs, geometry, [box(62, 112, 390, 405)]);
    expect(words).toEqual(['John', 'Smith,']);
  });

  it('splits two words a narrow space apart even when that space opens its line in the stream', () => {
    // The real health declaration's "לאומי" and "לביטחון": a space 0.244 em
    // wide, under the join gap, and stored before the letters of its line.
    const word = makeLine('bbb', { x: 0 });
    const next = makeLine('ccc', { x: 15 + 2.44 });
    const space: PageGlyph = { unicode: ' ', isSpace: false, matrix: [10, 0, 0, 10, 15, 400], width: 0.244 };
    const [words] = wordsUnderBoxes([space, ...word, ...next], geometry, [box(0, 40, 390, 405)]);
    expect(words).toEqual(['bbb', 'ccc']);
  });

  it('reaches the lowest word of a line whose words do not sit level', () => {
    // One line: "low" sits 2 units under "high", and the box touches only what hangs below "high".
    const glyphs = [...makeLine('high'), ...makeLine('low', { x: 40, y: 398 })];
    expect(wordsUnderBoxes(glyphs, geometry, [box(0, 100, 402, 403)])).toEqual([['low']]);
  });

  it('gives one entry per box, empty for a box that reaches no word', () => {
    const glyphs = makeLine('aaa bbb ccc');
    const boxes = [box(18, 37, 390, 405), box(200, 210, 390, 405)];
    const words = wordsUnderBoxes(glyphs, geometry, boxes);
    expect(words).toEqual([['bbb'], []]);
  });
});

describe('text drawn twice for a bold look (RED-62)', () => {
  const overprint = (chars: string, offset = 0.3) => {
    const first = makeLine(chars);
    const second = makeLine(chars, { x: offset, y: 400 + offset });
    // Stream order as a producer writes it: copy one, then copy two.
    return [...first, ...second];
  };
  const all = box(0, 100, 390, 405);

  it('reads a Latin word drawn twice once', () => {
    expect(textInReadingOrder(overprint('Hello'), geometry)).toBe('Hello');
    expect(wordsUnderBoxes(overprint('Hello'), geometry, [all])).toEqual([['Hello']]);
  });

  it('reads a Hebrew word drawn twice once, in order', () => {
    expect(wordsUnderBoxes(overprint('מולש'), geometry, [all])).toEqual([['שלומ']]);
    expect(textInReadingOrder(overprint('מולש'), geometry)).toBe('שלומ');
  });

  it('keeps the double letter of a word drawn once', () => {
    expect(wordsUnderBoxes(makeLine('Hello'), geometry, [all])).toEqual([['Hello']]);
  });

  it('keeps both copies of a character drawn half an em apart', () => {
    const glyphs = [...makeLine('a'), ...makeLine('a', { x: 5 })];
    expect(wordsUnderBoxes(glyphs, geometry, [all])).toEqual([['aa']]);
  });

  it('reads a word drawn three times in 0.1 em steps once', () => {
    const glyphs = [0, 1, 2].flatMap((step) => makeLine('Employee', { x: step }));
    expect(textInReadingOrder(glyphs, geometry)).toBe('Employee');
    expect(wordsUnderBoxes(glyphs, geometry, [all])).toEqual([['Employee']]);
  });

  it('keeps the glyph list itself untouched', () => {
    const glyphs = overprint('Hello');
    textInReadingOrder(glyphs, geometry);
    expect(glyphs).toHaveLength(10);
  });

  it('does not compare every glyph with every other on a big page', () => {
    // One long line, so only the overprint pass (not line grouping) calls hypot per glyph pair.
    const glyphs: PageGlyph[] = [];
    for (let i = 0; i < 20000; i += 1) {
      glyphs.push({
        unicode: 'abcdefghij'[i % 10],
        isSpace: false,
        matrix: [10, 0, 0, 10, i * 3, 100 + (i % 7) * 0.1],
        width: 0.5,
      });
    }
    // A counting wrapper (not vi.spyOn, which records every call), so a quadratic run fails instead
    // of exhausting memory recording millions of calls.
    const real = Math.hypot;
    let calls = 0;
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a spy keeps every call's arguments, and a quadratic run makes hundreds of millions.
    Math.hypot = (...values: number[]) => {
      calls += 1;
      return real(...values);
    };
    try {
      textInReadingOrder(glyphs, geometry);
      expect(calls).toBeLessThan(200000);
    } finally {
      Math.hypot = real;
    }
  });

  it('reads a page whose single line holds 130,000 glyphs', () => {
    const glyphs = makeLine('a'.repeat(130000), { widthEm: 0.5 });
    expect(textInReadingOrder(glyphs, geometry)).toBe('a'.repeat(130000));
  });
});

describe("wordsUnderBoxes with reach 'most'", () => {
  // "aaa" cores end at x 13.5; "bbbb" has cores at 21.5, 26.5, 31.5 and 36.5.
  const glyphs = makeLine('aaa bbbb');

  it('takes a word only when more than half of its letters are under the box', () => {
    const half = box(0, 27, 390, 405);
    expect(wordsUnderBoxes(glyphs, geometry, [half])[0]).toEqual(['aaa', 'bbbb']);
    expect(wordsUnderBoxes(glyphs, geometry, [half], 'most')[0]).toEqual(['aaa']);
    expect(wordsUnderBoxes(glyphs, geometry, [box(0, 34, 390, 405)], 'most')[0]).toEqual(['aaa', 'bbbb']);
  });
});

// Recorded from the reading before its speed-up (2026-12-29): the same words, in the same order.
describe('a rich page reads the same', () => {
  const at = (x0: number, x1: number, y0: number, y1: number) => box(x0, x1, y0, y1);
  const page: PageGlyph[] = [
    // Stored bottom line first: lines are ordered by position.
    ...makeLine('Paid in full', { y: 300 }),
    ...[0, 0.4, 0.8].flatMap((step) => makeLine('Total due: 4200', { x: step, y: 400 + step })),
    ...makeLine('Dana Levi, להנמ', { y: 370 }),
    ...makeLine('םולש םלוע', { y: 420 }),
    // A blank first in the stream of its line.
    { unicode: ' ', isSpace: false, matrix: [10, 0, 0, 10, 15, 340], width: 0.244 },
    ...makeLine('bbb', { y: 340 }),
    ...makeLine('ccc', { x: 17.44, y: 340 }),
    // Two baselines 3 units apart and a glyph between them that both accept.
    ...makeLine('upper', { x: 200, y: 251.5 }),
    ...makeLine('lower', { x: 200, y: 248.5 }),
    ...makeLine('q', { x: 226, y: 250 }),
    ...makeLine('Big Title', { y: 500, size: 24 }),
    // A glyph with no usable width shares its line with good ones.
    { unicode: 'n', isSpace: false, matrix: [10, 0, 0, 10, 300, 200], width: Number.NaN },
    ...makeLine('ok', { x: 305, y: 200 }),
  ];
  const boxes = [
    at(0, 62, 390, 405), // words partly covered
    at(32, 48, 362, 404), // across two lines
    at(0, 100, 376, 389),
    at(0, 40, 452, 470),
    at(33.5, 33.5, 425, 431), // no width, on a core's edge
    at(0, 300, 540, 560),
    at(0, 400, 290, 510),
    at(190, 260, 540, 556),
    at(280, 340, 590, 605),
    at(500, 510, 100, 110), // nothing there
    at(0, 26, 390, 400),
    at(0, 600, 0, 800),
    at(0, 23, 393, 393), // no height, on a core's top edge
  ];
  const all = ['Big', 'Title', 'עולם', 'שלום', 'Total', 'due:', '4200', 'Dana', 'Levi,', 'מנהל', 'bbb', 'ccc', 'Paid', 'in', 'full'];
  const everything = [...all, 'upperq', 'lower', 'nok'];

  it('in reading order', () => {
    expect(textInReadingOrder(page, geometry))
      .toBe('Big Title עולם שלום Total due: 4200 Dana Levi, מנהל bbb ccc Paid in full upperq lower nok');
  });

  it('under boxes that touch', () => {
    expect(wordsUnderBoxes(page, geometry, boxes)).toEqual([
      ['Total', 'due:', '4200'], ['עולם', 'due:'], ['עולם', 'שלום'], ['bbb', 'ccc'], ['Levi,'], ['upperq', 'lower'],
      all, ['upperq', 'lower'], ['nok'], [], ['Total'], everything, ['Total'],
    ]);
  });

  it('under boxes that take most of a word', () => {
    expect(wordsUnderBoxes(page, geometry, boxes, 'most')).toEqual([
      ['Total', 'due:'], ['עולם', 'due:'], ['עולם', 'שלום'], ['bbb', 'ccc'], [], ['upperq', 'lower'],
      all, ['upperq', 'lower'], ['nok'], [], ['Total'], everything, [],
    ]);
  });
});

describe('the cost of asking about several boxes', () => {
  // Each glyph's core is read off its place once; per box per glyph it was seconds on a long marked file.
  it('works out each glyph place once, however many boxes and questions', () => {
    let reads = 0;
    const counted = new Proxy(geometry, {
      get: (target, key, receiver) => { if (key === 'pdfToViewport') reads += 1; return Reflect.get(target, key, receiver); },
    });
    const glyphs = [400, 380, 360, 340].flatMap((y) => makeLine('aaaa bbbb cccc dddd', { y }));
    const placed = glyphs.filter((glyph) => !glyph.isSpace).length;
    const boxes = [0, 100, 200, 300, 500].map((y) => box(200, 210, y, y + 10));
    wordsUnderBoxes(glyphs, counted, boxes);
    wordsUnderBoxes(glyphs, counted, [box(0, 100, 390, 405)], 'most');
    expect(reads).toBe(placed);
  });
});
