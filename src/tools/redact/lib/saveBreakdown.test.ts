import { describe, expect, it } from 'vitest';
import type { SaveTimings } from './exportTrace.ts';
import { saveBreakdown } from './saveBreakdown.ts';

const drawn = (ms: number, imagesMp = 0): SaveTimings['drawn'][number] => ({ ms, parts: { render: ms / 2, encode: ms / 4 }, blurs: 2, canvasMp: 3.1, imagesMp });
const save = (rest: Partial<SaveTimings> = {}): SaveTimings => ({
  ms: { load: 100, open: 250, draw: 3000, render: 1500, pixels: 200, blur: 300, pause: 50, encode: 750, finish: 400, check_original: 10, check_open: 60, check_boxes: 40, check_saved: 300, check_details: 20, check_match: 80, check_sight: 5 },
  phases: { import: 100, parse: 50, pdfjs_open: 200, pages: 3000, delete: 150, assemble: 100, save: 150 },
  drawn: [drawn(900.4), drawn(400), drawn(1600, 9)],
  bytes: 7_654_321, pages: 137, covered: 3, canvasMp: 3.1, boxes: 6, marked: 3, blurs: 6, solids: 0, reused: { covered: 0, blurs: 0, solids: 0 }, ahead: { covered: 0, blurs: 0, solids: 0 }, pageMs: null, blur: true, deleted: false, pictures: false, hidden: false, ...rest,
});
type Times = Record<string, number | undefined>;
const sum = (times: Times) => Object.values(times).reduce<number>((all, ms) => all + (ms ?? 0), 0);

describe('saveBreakdown', () => {
  it('names every millisecond: the parts of each level add up to it', () => {
    const { total, load, open, draw, write, check } = saveBreakdown(save(), 450);
    expect(total).toBe(4200);
    expect(sum({ load, ...open, draw: draw?.total, ...write, check: check.total })).toBe(total);
    for (const { total: whole, ...parts } of [draw!, check]) expect(sum(parts)).toBe(whole);
    expect(draw?.other).toBe(200);
    expect(check).toMatchObject({ open: 60, read: 200, boxes: 40, details: 20, match: 60, other: 55 });
  });

  it('shows the slowest page beside the first and the middle one, and never which page it was', () => {
    expect(saveBreakdown(save(), 0).pages).toEqual({
      first: 900, middle: 900, with_images: 'some',
      slowest: { total: 1600, render: 800, encode: 400, other: 400, blurs: 2, canvas_mp: 3.1, images: '4_16mp' },
    });
  });

  it.each([[0, 'none'], [0.4, 'under_1mp'], [4, '1_4mp'], [16, '4_16mp'], [17, 'over_16mp']])('says pictures of %s megapixels only as %s', (mp, band) => {
    expect(saveBreakdown(save({ drawn: [drawn(100, mp)] }), 0).pages?.slowest.images).toBe(band);
  });

  it('adds up with fractions of a millisecond too', () => {
    const { total, load, open, draw, write, check } = saveBreakdown(save({
      ms: { draw: 3000.6, render: 1500.6, pixels: 200.6, blur: 300.6, encode: 900.6, check_original: 10.6, check_open: 60.6, check_boxes: 40.6, check_saved: 300.6, check_match: 80.6 },
      phases: { import: 100.6, parse: 50.6, pages: 3000.6, save: 150.6 },
    }), 392.4);
    expect(sum({ load, ...open, draw: draw?.total, ...write, check: check.total })).toBe(total);
    for (const { total: whole, ...parts } of [draw!, check]) expect(sum(parts)).toBe(whole);
  });

  it('shows the page a failed save was on, and no drawing where nothing was drawn', () => {
    expect(saveBreakdown(save({ drawn: [], unfinished: drawn(500) }), 0)).toMatchObject({ pages: undefined, unfinished_page: { total: 500, render: 250, other: 125 } });
    expect(saveBreakdown(save({ ms: {}, phases: { parse: 100 }, drawn: [] }), 100).draw).toBeUndefined();
  });
});
