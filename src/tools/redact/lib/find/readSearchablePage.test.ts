// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { PDFJS_WASM_URL } from '#lib/pdf/pdfjsWasm.js';
import { buildPdf, openOriginal } from '../../../../test/support/redactCheckPdfs.test-helper.ts';
import { GLYPH_BUDGET } from './itemGlyphs.ts';
import { readSearchablePage } from './readSearchablePage.ts';

let close: (() => Promise<void>) | undefined;
afterEach(async () => { await close?.(); close = undefined; });

async function open(pages: Parameters<typeof buildPdf>[0]) {
  const opened = await openOriginal(await buildPdf(pages), PDFJS_WASM_URL);
  close = opened.close as () => Promise<void>;
  return { pdfjs: await getPdfjs(), doc: opened.doc, getPage: vi.spyOn(opened.doc, 'getPage') };
}

describe('readSearchablePage', () => {
  it('reads a page once, however many ask for it, also while it is being read', async () => {
    const { pdfjs, doc, getPage } = await open([{ lines: ['Secret Alpha'] }]);
    const [first, second] = await Promise.all([readSearchablePage(pdfjs, doc, 0), readSearchablePage(pdfjs, doc, 0)]);
    const third = await readSearchablePage(pdfjs, doc, 0, { needsGlyphs: true });
    expect(first.text.text).toContain('Secret Alpha');
    expect(first.glyphs?.length).toBeGreaterThan(0);
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(getPage).toHaveBeenCalledTimes(1);
  });

  it('keeps each document apart', async () => {
    const one = await open([{ lines: ['Secret Alpha'] }]);
    const closeOne = close!;
    const two = await open([{ lines: ['Other Words'] }]);
    expect((await readSearchablePage(one.pdfjs, one.doc, 0)).text.text).toContain('Secret Alpha');
    expect((await readSearchablePage(two.pdfjs, two.doc, 0)).text.text).toContain('Other Words');
    await closeOne();
  });

  it('leaves the letters of a page past the budget unread until someone needs them', async () => {
    const { pdfjs, doc } = await open([{ glyphRun: GLYPH_BUDGET + 1 }, { lines: ['Secret Alpha'] }]);
    await readSearchablePage(pdfjs, doc, 0);
    const past = await readSearchablePage(pdfjs, doc, 1);
    expect(past.glyphs).toBeNull();
    const needed = await readSearchablePage(pdfjs, doc, 1, { needsGlyphs: true });
    expect(needed.glyphs?.length).toBeGreaterThan(0);
    // The same text, so what was worked out from it still counts.
    expect(needed.text).toBe(past.text);
    expect(await readSearchablePage(pdfjs, doc, 1)).toBe(needed);
  });

  it('reads a page again after a read that failed', async () => {
    const { pdfjs, doc, getPage } = await open([{ lines: ['Secret Alpha'] }]);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a page that fails to read once cannot be provoked from a real file
    getPage.mockRejectedValueOnce(new Error('worker gone'));
    await expect(readSearchablePage(pdfjs, doc, 0)).rejects.toThrow('worker gone');
    expect((await readSearchablePage(pdfjs, doc, 0)).text.text).toContain('Secret Alpha');
  });
});
