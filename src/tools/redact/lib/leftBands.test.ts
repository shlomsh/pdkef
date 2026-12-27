import { describe, expect, it } from 'vitest';
import { ageBand, markBand, opensBand, stayBand } from './leftBands.ts';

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

describe('opensBand', () => {
  it.each([[1, '1'], [2, '2'], [3, '3_5'], [5, '3_5'], [6, 'over_5']])('%i opens is %s', (opens, band) => {
    expect(opensBand(opens)).toBe(band);
  });
});

describe('ageBand', () => {
  const HOUR = 3_600_000;
  // A clock set back reads as just started.
  it.each([[-HOUR, 'le30m'], [HOUR / 2, 'le30m'], [HOUR, 'le1d'], [24 * HOUR, 'le1d'], [25 * HOUR, 'le7d'], [7 * 24 * HOUR + 1, 'gt7d']])('%i ms is %s', (ms, band) => {
    expect(ageBand(ms)).toBe(band);
  });
});
