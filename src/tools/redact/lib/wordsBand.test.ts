import { describe, expect, it } from 'vitest';
import { wordsBand } from './wordsBand.ts';

type Page = Parameters<typeof wordsBand>[0][number];
const page = (text: string, glyphs?: { isSpace: boolean }[] | null) => ({ text: { text }, glyphs }) as unknown as Page;
const shown = page('Name: Dana', [{ isSpace: true }, { isSpace: false }]);
const scan = page(' \n');
const ocr = page('Name: Dana', []);

describe('wordsBand', () => {
  it.each([
    ['every_page', [shown, shown]],
    ['some_pages', [shown, scan]],
    ['some_pages', [shown, ocr]],
    ['hidden_layer', [ocr, scan]],
    ['none', [scan, scan]],
    ['every_page', [page('its glyphs were not read', null)]],
  ])('says %s', (band, pages) => {
    expect(wordsBand(pages, false)).toBe(band);
  });

  it('a picture says so, whatever was read', () => {
    expect(wordsBand([scan], true)).toBe('picture');
  });
});
