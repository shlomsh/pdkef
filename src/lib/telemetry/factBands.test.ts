import { describe, expect, it } from 'vitest';
import { bandFact, markBand, memoryBand, pageBand, sizeBand, stayBand } from './factBands.ts';

const MiB = 1024 * 1024;

describe('sizeBand', () => {
  it.each([
    [0, 'under_1mb'],
    [MiB - 1, 'under_1mb'],
    [MiB, 'under_10mb'],
    [10 * MiB - 1, 'under_10mb'],
    [10 * MiB, 'under_25mb'],
    [25 * MiB - 1, 'under_25mb'],
    [25 * MiB, 'under_50mb'],
    [50 * MiB - 1, 'under_50mb'],
    [50 * MiB, 'under_100mb'],
    [100 * MiB, 'under_250mb'],
    [250 * MiB, 'under_1gb'],
    [1024 * MiB - 1, 'under_1gb'],
    [1024 * MiB, 'over_1gb'],
  ])('%i bytes is %s', (bytes, band) => {
    expect(sizeBand(bytes)).toBe(band);
  });
});

describe('pageBand', () => {
  it.each([
    [0, '0'],
    [1, '1'],
    [2, '2_10'],
    [10, '2_10'],
    [11, '11_50'],
    [50, '11_50'],
    [51, '51_200'],
    [200, '51_200'],
    [201, 'over_200'],
  ])('%i pages is %s', (count, band) => {
    expect(pageBand(count)).toBe(band);
  });
});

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

describe('bandFact', () => {
  it('bands byte and page keys and leaves the rest', () => {
    expect(bandFact('bytes', 5 * MiB)).toBe('under_10mb');
    expect(bandFact('sheet_bytes', 10)).toBe('under_1mb');
    expect(bandFact('pages', 3)).toBe('2_10');
    expect(bandFact('picture_pages', 300)).toBe('over_200');
    expect(bandFact('elements', 4)).toBe(4);
    expect(bandFact('subpages', 4)).toBe(4);
  });

  it('bands file counts like page counts (PDK-168)', () => {
    expect(bandFact('files', 1)).toBe('1');
    expect(bandFact('files', 12)).toBe('11_50');
    expect(bandFact('skipped_files', 3)).toBe('2_10');
    expect(bandFact('profiles', 4)).toBe(4);
  });
});

describe('memoryBand', () => {
  it.each([
    [0.25, 'up_to_2gb'],
    [2, 'up_to_2gb'],
    [3, 'up_to_4gb'],
    [4, 'up_to_4gb'],
    [6, 'up_to_8gb'],
    [8, 'up_to_8gb'],
    [16, 'up_to_16gb'],
    [32, 'over_16gb'],
  ])('%s GB is %s', (gb, band) => {
    expect(memoryBand(gb)).toBe(band);
  });
});
