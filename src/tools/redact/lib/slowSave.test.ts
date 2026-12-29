import { beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { SaveTimings } from './exportTrace.ts';
import { reportSlowSave } from './slowSave.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

const save = (ms: SaveTimings['ms'], rest: Partial<SaveTimings> = {}): SaveTimings =>
  ({ ms, bytes: 7_654_321, pages: 137, covered: 3, canvasMp: 3.1, blurMp: 0, boxes: 4, deleted: false, pictures: false, hidden: false, ...rest });
const sent = () => vi.mocked(reportError).mock.calls.map(([area, error, step]) => ({ area, name: (error as Error).name, step, facts: diagnosisOf(error)?.facts }));

describe('reportSlowSave', () => {
  beforeEach(() => vi.mocked(reportError).mockClear());

  it('says nothing at 4 seconds, the parts of the drawing not added, or when the tab was hidden', () => {
    reportSlowSave(save({ load: 500, open: 500, draw: 1500, render: 1500, pixels: 1500, encode: 1400, blur: 1300, finish: 500 }), 1000);
    reportSlowSave(save({ draw: 9000 }, { hidden: true }), 1000);
    expect(sent()).toEqual([]);
  });

  it.each([
    ['RedactCodeLoadSlow', { load: 5000 }, 100],
    ['RedactOpenSlow', { open: 5000 }, 100],
    ['RedactDrawSlow', { draw: 5000, encode: 2500 }, 100],
    ['RedactEncodeSlow', { draw: 5000, encode: 2501 }, 100],
    ['RedactWriteSlow', { finish: 5000 }, 100],
    ['RedactCheckSlow', { draw: 100 }, 5000],
  ])('is named %s by its slowest step', (name, ms, checkMs) => {
    reportSlowSave(save(ms), checkMs);
    expect(sent()).toMatchObject([{ area: 'redact', name, step: 'slow_save' }]);
  });

  it('carries bands, counts and flags, never a raw time, size or page count', () => {
    reportSlowSave(save({ load: 250, open: 251, draw: 12_345 }), 900);
    expect(Object.entries(sent()[0].facts ?? {})).toEqual([
      ['t_total', 'le30s'], ['t_load', 'le250ms'], ['t_open', 'le1s'], ['t_draw', 'le30s'], ['t_check', 'le1s'],
      ['bytes', 'under_10mb'], ['pages', '51_200'], ['covered_pages', '2_10'], ['canvas_mp', 3.1], ['elements', 4],
      ['pictures', false], ['has_delete', false],
    ]);
  });

  it('says how much of the drawing was the page, its pixels, the encode and the blur, and keeps the name of the step', () => {
    reportSlowSave(save({ draw: 9000, render: 3000, pixels: 1500, pixels_first: 1200, encode: 900, blur: 2000 }), 100);
    expect(sent()).toMatchObject([{ name: 'RedactDrawSlow', facts: { t_draw: 'le10s', t_render: 'le4s', t_pixels: 'le2.5s', t_pixels_first: 'le2.5s', t_encode: 'le1s', t_blur: 'le2.5s' } }]);
  });

  it('says how many pixels the blur worked over, unless loading our code was the slowest', () => {
    reportSlowSave(save({ draw: 9000, render: 1000, blur: 7000 }, { blurMp: 62 }), 100);
    reportSlowSave(save({ draw: 9000, render: 1000 }), 100);
    reportSlowSave(save({ load: 20_000, draw: 1000, render: 100, blur: 700 }, { blurMp: 6 }), 100);
    expect(sent().map(({ facts }) => facts?.blur_mp)).toEqual([62, undefined, undefined]);
  });

  it('says how much of the drawing none of its four parts counted, so their bands need not be added up', () => {
    reportSlowSave(save({ draw: 4000, render: 500, pixels: 300, encode: 500, blur: 300 }), 500);
    reportSlowSave(save({ draw: 4000, render: 1000, pixels: 1000, encode: 1000, blur: 999 }), 500);
    expect(sent().map(({ facts }) => facts?.t_other)).toEqual(['le2.5s', 'le250ms']);
  });

  it('says which part of the check took the time', () => {
    reportSlowSave(save({ check_original: 200, check_saved: 3000, check_match: 900, check_sight: 2000 }), 6100);
    expect(sent()).toMatchObject([{ name: 'RedactCheckSlow', facts: { t_check: 'le10s', t_check_original: 'le250ms', t_check_saved: 'le4s', t_check_match: 'le1s', t_check_sight: 'le2.5s' } }]);
  });

  it('keeps every fact of the fullest report, which is at the cap on facts', () => {
    reportSlowSave(save({ load: 20_000, open: 500, draw: 9000, render: 3000, pixels: 1500, pixels_first: 1200, encode: 900, blur: 2000, finish: 500, check_original: 200, check_saved: 3000, check_match: 900, check_sight: 2000 }, { pictures: true, deleted: true, blurMp: 62 }), 6100);
    expect(sent()[0].name).toBe('RedactCodeLoadSlow');
    expect(Object.keys(sent()[0].facts ?? {})).toEqual([
      't_total', 't_load', 't_open', 't_draw', 't_render', 't_pixels', 't_pixels_first', 't_encode', 't_blur', 't_finish', 't_check',
      't_check_original', 't_check_saved', 't_check_match', 't_check_sight', 't_other',
      'bytes', 'pages', 'covered_pages', 'canvas_mp', 'elements', 'pictures', 'has_delete', 'asset',
    ]);
  });

  it('tells a save of half a minute from one of a minute and longer', () => {
    for (const draw of [30_000, 55_000, 60_001]) reportSlowSave(save({ draw }), 0);
    expect(sent().map(({ facts }) => facts?.t_draw)).toEqual(['le30s', 'le60s', 'gt60s']);
  });
});
