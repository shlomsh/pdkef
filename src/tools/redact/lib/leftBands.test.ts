import { describe, expect, it } from 'vitest';
import { markBand, stayBand } from './leftBands.ts';

describe('markBand', () => {
  it.each([[0, '0'], [1, '1'], [2, '2_5'], [5, '2_5'], [6, '6_20'], [20, '6_20'], [21, 'over_20']])('%i marks is %s', (count, band) => {
    expect(markBand(count)).toBe(band);
  });
});

describe('stayBand', () => {
  it.each([[0, 'le10s'], [10_001, 'le30s'], [30_001, 'le2m'], [120_001, 'le10m'], [600_000, 'le10m'], [600_001, 'gt10m']])('%i ms is %s', (ms, band) => {
    expect(stayBand(ms)).toBe(band);
  });
});
