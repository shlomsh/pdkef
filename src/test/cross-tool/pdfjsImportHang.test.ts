import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { getPdfjs } from '#lib/pdf/loadPdfjs.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { PdfOpenTimedOut } from '#lib/pdf/pdfErrors.ts';
import { PDFJS_IMPORT_LIMIT_MS } from '#lib/pdf/pdfjsImportDeadline.ts';
import { probeEncryption } from '#lib/pdf/pdfEncryption.ts';
import { openThumbnailSource, renderThumbnailWithMeta } from '#lib/pdf/thumbnails.js';
import { compressPdf, compressPdfToTarget } from '../../tools/compress/lib/compress.js';
import { convertPdfToImages } from '../../tools/to-image/lib/toImage.js';
import { openPdfSheetReader } from '../../tools/scan/lib/pdfSheetReader.ts';
import { redactPdf, redactPdfAsPictures } from '../../tools/redact/lib/redact.js';

// A stuck download of pdf.js's own code (PDK-170 follow-up): every tool that opens a file with pdf.js waits on its
// import first. That wait reaches the tool's own time limit and report, as the open timing out at `pdfjs_import`,
// rather than hanging with nothing on screen and nothing reported. Redact's adapter path re-exports the same loader.
vi.mock('#lib/pdf/loadPdfjs.js', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

// A real PDF, built on the real clock (pdf-lib yields on a 0 ms timer).
let pdf: File;
beforeAll(async () => {
  const doc = await PDFDocument.create();
  doc.addPage([200, 200]);
  pdf = new File([await doc.save()], 'hang.pdf', { type: 'application/pdf' });
});

beforeEach(() => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real download can be held open under Node, and the hang is the subject
  vi.mocked(getPdfjs).mockImplementation(() => new Promise(() => {}));
  vi.mocked(reportError).mockClear();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.mocked(getPdfjs).mockReset();
});

const ELEMENTS = [{ id: 'a', type: 'blackout', pageIndex: 0, left: 10, top: 10, width: 20, height: 20 }];

const OPENS: [string, string, () => Promise<unknown>][] = [
  ['Compress', 'compress', () => compressPdf(pdf)],
  ['Compress to a size', 'compress_reopen', () => compressPdfToTarget(pdf, { targetKB: 0 })],
  ['PDF to Image', 'to_image', () => convertPdfToImages(pdf)],
  ['Scan from a PDF', 'scan_sheets', () => openPdfSheetReader(pdf)],
  ['a thumbnail', 'thumbnails', () => renderThumbnailWithMeta(pdf)],
  ['a page grid', 'thumbnail_source', () => openThumbnailSource(pdf)],
  ['Redact export', 'redact_export', () => redactPdf(pdf, ELEMENTS, () => {})],
  ['Redact export as pictures', 'redact_pictures', () => redactPdfAsPictures(pdf, ELEMENTS, () => {})],
  ['the protection check every page tool opens with', 'encryption_check', async () => probeEncryption(await pdf.arrayBuffer())],
];

describe('a pdf.js import that never arrives', () => {
  it.each(OPENS)('in %s fails as its open timing out, at pdfjs_import, and is reported once', async (_tool, purpose, open) => {
    const settled = open().then(() => 'resolved', (error: unknown) => error);
    await vi.advanceTimersByTimeAsync(PDFJS_IMPORT_LIMIT_MS);

    const error = await settled;
    expect(error).toBeInstanceOf(PdfOpenTimedOut);
    expect((error as PdfOpenTimedOut).facts).toMatchObject({ purpose, stage: 'pdfjs_import' });
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![1]).toBe(error);
  });
});
