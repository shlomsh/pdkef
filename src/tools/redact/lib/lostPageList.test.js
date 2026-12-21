// DEBT-55: a PDF whose latest revision lost its catalog's /Pages. pdf.js shows it (from the earlier revision), so
// Redact opens it; every pdf-lib read of the source must then repair the page list rather than throw at getPageCount().
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { laterRevisionLostPages } from '../../../test/support/pdfPageTreeFixtures.ts';

vi.mock('#lib/telemetry/maintenanceTelemetry.ts', { spy: true });

import { reportMaintenanceEvent } from '#lib/telemetry/maintenanceTelemetry.ts';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { buildDeletePreviewPage, deleteObjectsFromPdf, listDeletableObjects, openPreviewSource } from './deleteObjects.js';
import { readDetails } from './details/readDetails.ts';
import '#lib/pdf/openPdfDoc.ts';
import './documentTraces.js';

beforeAll(() => pointAtLegacyWorker(pdfjs));
beforeEach(() => vi.mocked(reportMaintenanceEvent).mockClear());

const pageTreeEvents = () => vi.mocked(reportMaintenanceEvent).mock.calls.map(([event]) => event).filter((event) => event.name === 'pdf_page_tree');

/** What pdf.js shows of a file: each page's width and text. */
async function shown(bytes) {
  const task = pdfjs.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const text = (await page.getTextContent()).items.map((item) => item.str).join('').trim();
    pages.push({ width: page.view[2], text });
  }
  await task.destroy();
  return pages;
}

const ORIGINAL = [
  { width: 200, text: 'Page 1' },
  { width: 300, text: 'Page 2' },
  { width: 400, text: 'Page 3' },
];

describe('Redact on a PDF whose latest revision lost its page list', () => {
  it('is the shape production sends: pdf.js shows every page, a plain pdf-lib read throws', async () => {
    expect(await shown(laterRevisionLostPages())).toEqual(ORIGINAL);
    const { doc } = await openPdfDoc(laterRevisionLostPages());
    expect(() => doc.getPageCount()).toThrow();
  });

  it('lists the deletable objects of every page, each on the page pdf.js shows it', async () => {
    const objects = await listDeletableObjects(laterRevisionLostPages());
    expect([...new Set(objects.map((o) => o.pageIndex))]).toEqual([0, 1, 2]);
  });

  it('deletes from the page the person marked, and keeps the other pages as they were', async () => {
    const objects = await listDeletableObjects(laterRevisionLostPages());
    const target = objects.find((o) => o.pageIndex === 1);
    const blob = await deleteObjectsFromPdf(laterRevisionLostPages(), [target]);
    expect(await shown(new Uint8Array(await blob.arrayBuffer()))).toEqual([ORIGINAL[0], { width: 300, text: '' }, ORIGINAL[2]]);
  });

  it('builds a delete preview of the marked page', async () => {
    const objects = await listDeletableObjects(laterRevisionLostPages());
    const target = objects.find((o) => o.pageIndex === 2);
    const preview = await buildDeletePreviewPage(await openPreviewSource(laterRevisionLostPages()), 2, [target]);
    expect(await shown(preview)).toEqual([{ width: 400, text: '' }]);
  });

  it('reads the file\'s details', async () => {
    await expect(readDetails(laterRevisionLostPages().buffer)).resolves.toBeTruthy();
  });

  it('counts the repair once per open: the details read reports it, the other reads do not', async () => {
    const bytes = laterRevisionLostPages();
    await readDetails(bytes.slice().buffer);
    const objects = await listDeletableObjects(bytes);
    await openPreviewSource(bytes);
    await deleteObjectsFromPdf(bytes, [objects[0]]);
    expect(pageTreeEvents()).toEqual([{ name: 'pdf_page_tree', properties: { outcome: 'repaired', shape: 'no_pages_key', roots: 'one' } }]);
  });
});
