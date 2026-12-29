import { describe, expect, it } from 'vitest';
import { wordsBand } from './wordsBand.ts';

type Page = Parameters<typeof wordsBand>[0][number];
const page = (text: string, showing: number | null) => ({ text: { text }, glyphs: showing === null ? null : [...Array(30).fill({ unicode: ' ', isSpace: false }), ...Array(showing).fill({ unicode: 'a', isSpace: false })] }) as unknown as Page;
const LINE = 'Dana Levi lives at 12 Garden Street, Haifa, and signed here';
const FOOTER = 'Scanned with CamScanner';
const shown = page(LINE, 48);
const scan = page(' \n', 0);
const ocr = page(LINE, 0);

describe('wordsBand', () => {
  it.each([
    ['every_page', 'text on both pages', [shown, shown]],
    ['every_page', 'glyphs that were not read', [page(LINE, null)]],
    ['some_pages', 'a scan among them', [shown, scan]],
    ['some_pages', 'a scan read by OCR among them', [shown, ocr]],
    ['hidden_layer', 'a scan read by OCR', [ocr, scan]],
    ['hidden_layer', 'the same with an app footer that shows', [page(`${LINE} ${FOOTER}`, 21)]],
    ['few_words', 'a scan with only the app footer', [page(FOOTER, 21), page(FOOTER, 21)]],
    ['none', 'scans', [scan, scan]],
  ])('says %s for %s', (band, _what, pages) => {
    expect(wordsBand(pages, false)).toBe(band);
  });

  it('a picture says so, whatever was read', () => {
    expect(wordsBand([scan], true)).toBe('picture');
  });
});
