import { describe, expect, it } from 'vitest';
import { openPlace, stripAim, stripEnds, stripStep } from './notesStrip';

describe('stripEnds', () => {
  it('knows both ends from a scroll position that runs negative right to left', () => {
    expect(stripEnds(0, 700, 2100)).toEqual({ start: true, end: false });
    expect(stripEnds(700, 700, 2100)).toEqual({ start: false, end: false });
    expect(stripEnds(1400, 700, 2100)).toEqual({ start: false, end: true });
    expect(stripEnds(-1399.5, 700, 2100)).toEqual({ start: false, end: true });
    expect(stripEnds(0, 700, 700)).toEqual({ start: true, end: true });
  });
});

describe('openPlace', () => {
  // Three 200px columns, 20px apart, in a view from 100 to 760: the last 40px show the next column.
  const view = { left: 100, right: 760, pitch: 220 };
  it('grows a note away from the side of the view it sits on', () => {
    expect(openPlace({ left: 100, right: 300 }, view)).toEqual({ shift: 0, side: 'left' });
    expect(openPlace({ left: 320, right: 520 }, view)).toEqual({ shift: 0, side: 'center' });
    expect(openPlace({ left: 540, right: 740 }, view)).toEqual({ shift: 0, side: 'right' });
  });
  it('brings a note that only peeks in by whole columns first', () => {
    expect(openPlace({ left: 760, right: 960 }, view)).toEqual({ shift: 220, side: 'right' });
    expect(openPlace({ left: -120, right: 80 }, view)).toEqual({ shift: -220, side: 'left' });
  });
  it('leaves a note a tilt pushes a few pixels out where it is', () => {
    expect(openPlace({ left: 97, right: 303 }, view).shift).toBe(0);
  });
});

describe('stripStep', () => {
  // Three 205px columns and their 16px gaps in view, and a sliver: a page is three columns of 221.
  it('moves by the whole columns in view, so every stop is a column start', () => {
    expect(stripStep(0, 678, 221, 1)).toBe(663);
    expect(stripStep(663, 678, 221, -1)).toBe(-663);
  });
  it('lands on a column start from the far end, which is not one', () => {
    expect(1292 + stripStep(1292, 678, 221, -1)).toBe(663);
  });
  it('moves at least one column, and by the width in view where there are no columns to measure', () => {
    expect(stripStep(0, 150, 221, 1)).toBe(221);
    expect(stripStep(0, 678, 0, 1)).toBe(678);
  });
});

describe('stripAim', () => {
  const strip = { width: 678, pitch: 221, max: 1292 };
  it('is where a press heads, held inside the strip, so a second press can step from it', () => {
    expect(stripAim(0, strip, 1)).toBe(663);
    expect(stripAim(663, strip, 1)).toBe(1292);
    expect(stripAim(1292, strip, 1)).toBe(1292);
    expect(stripAim(0, strip, -1)).toBe(0);
  });
});
