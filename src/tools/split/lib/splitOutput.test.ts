import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { unzipSync } from 'fflate';
import { buildSplit } from './splitOutput.ts';
import { planForFile, rotateEntry, withIncludedPages } from '#lib/pages/pagePlan.ts';

async function pdf(pages: number, name = 'doc.pdf') {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i += 1) doc.addPage([100 + i, 200]);
  return new File([(await doc.save()) as BlobPart], name, { type: 'application/pdf' });
}

describe('buildSplit', () => {
  it('combined builds one blob with the kept pages, rotated', async () => {
    const plan = rotateEntry(withIncludedPages(planForFile(0, 3), [1, 3]), '0:2', 90);
    const built = await buildSplit(await pdf(3), plan, 'combined');
    expect(built.parts).toBeUndefined();
    expect(built.pageCount).toBe(2);
    const out = await PDFDocument.load(await built.blob.arrayBuffer());
    expect(out.getPageCount()).toBe(2);
    expect(out.getPage(1).getRotation().angle).toBe(90);
  });

  it('separate builds a part per kept page named after its source page', async () => {
    const plan = withIncludedPages(planForFile(0, 4), [2, 4]);
    const built = await buildSplit(await pdf(4, 'report.pdf'), plan, 'separate');
    const names = ['report-page-2.pdf', 'report-page-4.pdf'];
    expect(built.pageCount).toBe(2);
    expect(built.parts?.map((p) => p.filename)).toEqual(names);
    expect(Object.keys(unzipSync(new Uint8Array(await built.blob.arrayBuffer())))).toEqual(names);
  });

  it('separate with one kept page is that page\'s PDF, not a zip', async () => {
    const built = await buildSplit(await pdf(2), withIncludedPages(planForFile(0, 2), [2]), 'separate');
    expect(built.parts).toBeUndefined();
    expect((await PDFDocument.load(await built.blob.arrayBuffer())).getPageCount()).toBe(1);
  });
});
