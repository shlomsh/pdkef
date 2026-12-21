// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFDict, PDFName } from '@cantoo/pdf-lib';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { buildRedactedFile } from './buildRedactedFile.ts';
import { pdfLibCannotParse } from '../../../test/support/pdfLibCannotParse.ts';
import './redactImage.ts';
import './redact.js';
import './applyPageEdits.js';
import './check/removePlaces.ts';

beforeAll(() => { pointAtLegacyWorker(pdfjs); });

const none = { elements: [], removedPlaces: [], details: {} };

describe('buildRedactedFile', () => {
  it('builds a PDF for a PDF source and reports its progress', async () => {
    const onProgress = vi.fn();
    const source = (await buildPdf([{ lines: ['hello'] }])).slice().buffer as ArrayBuffer;
    const blob = await buildRedactedFile({ picture: null, source, ...none, onProgress });
    expect(new TextDecoder().decode((await blob.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(onProgress).toHaveBeenCalled();
  });

  it('takes the picture path for a picture: bytes that are no picture fail, with no progress said', async () => {
    const onProgress = vi.fn();
    const source = new TextEncoder().encode('not a picture').buffer as ArrayBuffer;
    await expect(buildRedactedFile({ picture: 'image/png', source, ...none, onProgress })).rejects.toBeDefined();
    expect(onProgress).not.toHaveBeenCalled();
  });
  it('with pictures: true, takes the picture-only export, which a file pdf-lib cannot parse still gets', async () => {
    // pdf.js opens it; pdf-lib does not parse it.
    const bytes = await buildPdf([1, 2, 3, 4, 5].map((n) => ({ lines: [`page ${n}`] })), { useObjectStreams: false });
    const source = pdfLibCannotParse(bytes).buffer as ArrayBuffer;
    const rest = { picture: null, source, elements: [], removedPlaces: [], details: {}, onProgress: vi.fn() };
    await expect(buildRedactedFile(rest)).rejects.toBeInstanceOf(PdfParseFailed);
    const blob = await buildRedactedFile({ ...rest, pictures: true });
    expect(blob.type).toBe('application/pdf');
    const out = await PDFDocument.load(await blob.arrayBuffer());
    expect(out.getPageCount()).toBe(5);
    for (const page of out.getPages()) {
      expect(page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).keys(), 'one picture per page').toHaveLength(1);
    }
    expect(rest.onProgress).toHaveBeenLastCalledWith(1);
  });
});
