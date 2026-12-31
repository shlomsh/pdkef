import { describe, expect, it } from 'vitest';
import { heavyFile } from './heavyFile.ts';

const KB = 1024;
const MB = 1024 * KB;
const LIMIT = 500 * MB;

describe('heavyFile', () => {
  it.each([
    // five copies of the file against the limit
    ['five copies just fit', 100 * MB, 2000, false, null],
    ['one byte over', 100 * MB + 1, 2000, false, 'split'],
    // after the browser killed the tab: 10 MB or 50 pages
    ['killed, under both', 10 * MB - 1, 49, true, null],
    ['killed, 10 MB', 10 * MB, 49, true, 'compress'],
    ['killed, 50 pages', 1 * MB, 50, true, 'split'],
    ['not killed, 10 MB and 50 pages', 10 * MB, 50, false, null],
    // 100 KB a page is pictures
    ['100 KB a page', 2000 * 100 * KB, 2000, false, 'compress'],
    ['just under 100 KB a page', 2000 * 100 * KB - 1, 2000, false, 'split'],
    ['one heavy page', 101 * MB, 1, false, 'compress'],
    ['one page, killed', 10 * MB, 1, true, 'compress'],
    ['pages unknown', 200 * MB, 0, false, null],
  ])('%s', (_name, bytes, pages, killed, expected) => {
    expect(heavyFile({ bytes, pages, limitBytes: LIMIT, killed })).toBe(expected);
  });
});
