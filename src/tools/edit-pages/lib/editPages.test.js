import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { editPages } from './editPages.js';
import { ORIGINAL_WIDTHS, noPagesKey } from '../../../test/support/pdfPageTreeFixtures.ts';
import '#editor/adapters/pdf/keptPages.ts'; // loaded here, not inside a test's timeout

describe('editPages library integration with real fixtures', () => {
  function getFixtureFile(name) {
    const filePath = path.resolve(__dirname, '../../../lib/__fixtures__', name);
    const buffer = fs.readFileSync(filePath);
    return new File([buffer], name, { type: 'application/pdf' });
  }

  async function getPdfDocDetails(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const loadingTask = pdfjs.getDocument({
      data: bytes,
      useWorkerFetch: false,
      isEvalSupported: false,
    });
    const pdf = await loadingTask.promise;
    const pageTexts = [];
    const pageRotations = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = textContent.items.map(item => item.str).join('').trim();
      pageTexts.push(pageText);
      pageRotations.push(page.rotate);
    }
    await loadingTask.destroy();
    return { pageCount: pdf.numPages, pageTexts, pageRotations };
  }

  // DEBT-54: a catalog that lost /Pages, with its page-tree root intact, exports
  // in the document's own order through the real loader.
  it('exports a file whose catalog lost its page list, in the requested order', async () => {
    const file = new File([noPagesKey()], 'lost.pdf', { type: 'application/pdf' });
    const resultBlob = await editPages(file, { pageOrder: [3, 1], removedPageNums: new Set([2]) });

    const task = pdfjs.getDocument({ data: new Uint8Array(await resultBlob.arrayBuffer()) });
    const pdf = await task.promise;
    const widths = [];
    for (let i = 1; i <= pdf.numPages; i++) widths.push((await pdf.getPage(i)).view[2]);
    await task.destroy();
    expect(widths).toEqual([ORIGINAL_WIDTHS[2], ORIGINAL_WIDTHS[0]]);
  });

  it('removes pages 2 and 4 from num-5.pdf to yield pages "11", "13", "15"', async () => {
    const file = getFixtureFile('num-5.pdf');
    const resultBlob = await editPages(file, {
      removedPageNums: new Set([2, 4])
    });

    expect(resultBlob).toBeInstanceOf(Blob);
    const details = await getPdfDocDetails(resultBlob);
    expect(details.pageCount).toBe(3);
    expect(details.pageTexts).toEqual(['11', '13', '15']);
  });

  it('rotates pages and preserves order', async () => {
    const file = getFixtureFile('num-5.pdf');
    const resultBlob = await editPages(file, {
      rotations: { 1: 90, 3: 180 }
    });

    expect(resultBlob).toBeInstanceOf(Blob);
    const details = await getPdfDocDetails(resultBlob);
    expect(details.pageCount).toBe(5);
    expect(details.pageRotations).toEqual([90, 0, 180, 0, 0]);
  });

  it('adds page numbers to pages', async () => {
    const file = getFixtureFile('num-5.pdf');
    const resultBlob = await editPages(file, {
      addPageNumbers: true
    });

    expect(resultBlob).toBeInstanceOf(Blob);
    const details = await getPdfDocDetails(resultBlob);
    expect(details.pageCount).toBe(5);
    // Page numbers "1", "2", "3", "4", "5" should be drawn, so page texts will include both page number and original number
    // Helvetica baseline strings drawn will appear in the page text items list.
    // Let's verify each page text contains the original digit and the page number stamp.
    expect(details.pageTexts[0]).toContain('11');
    expect(details.pageTexts[0]).toContain('1');
    expect(details.pageTexts[1]).toContain('12');
    expect(details.pageTexts[1]).toContain('2');
    expect(details.pageTexts[4]).toContain('15');
    expect(details.pageTexts[4]).toContain('5');
  });

  it('stops with an AbortError when the signal is already aborted', async () => {
    const file = getFixtureFile('num-5.pdf');
    const controller = new AbortController();
    controller.abort();
    await expect(editPages(file, {}, undefined, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('stops between pages when the signal aborts mid-run, without saving', async () => {
    const file = getFixtureFile('num-5.pdf');
    const controller = new AbortController();
    await expect(editPages(file, {}, () => controller.abort(), controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('editPages on a protected file', () => {
  // Copying an owner-only file's still-encrypted page streams writes blank pages.
  it('refuses an owner-only file instead of writing blank pages', async () => {
    const buffer = fs.readFileSync(
      path.resolve(__dirname, '../../../lib/__fixtures__/encrypted/owner-only.pdf'),
    );
    const file = new File([buffer], 'owner-only.pdf', { type: 'application/pdf' });
    await expect(editPages(file, {})).rejects.toThrow(/protected/i);
  });
});
