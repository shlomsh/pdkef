import { describe, expect, it } from 'vitest';
import { NumberParsingError, PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { openPdfDoc } from './openPdfDoc';
import { PdfParseFailed } from './pdfErrors';
import { pointAtLegacyWorker } from '../../test/support/realPdfjs';
import { pdfLibCannotParse } from '../../test/support/pdfLibCannotParse';

pointAtLegacyWorker(pdfjs);

async function makePdf(useObjectStreams: boolean) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([200, 200]).drawText('Hello broken', { x: 20, y: 100, font });
  doc.addPage([200, 200]);
  return doc.save({ useObjectStreams });
}

describe('pdfLibCannotParse', () => {
  it('breaks pdf-lib and openPdfDoc, while pdf.js still reads every page and its text', async () => {
    const broken = pdfLibCannotParse(await makePdf(false));
    await expect(PDFDocument.load(broken)).rejects.toBeInstanceOf(NumberParsingError);
    await expect(openPdfDoc(broken)).rejects.toBeInstanceOf(PdfParseFailed);
    const pdf = await pdfjs.getDocument({ data: broken.slice() }).promise;
    expect(pdf.numPages).toBe(2);
    const content = await (await pdf.getPage(1)).getTextContent();
    expect(content.items.map((i) => ('str' in i ? i.str : '')).join('')).toContain('Hello broken');
  });

  it('refuses a file with no classic xref table', async () => {
    expect(() => pdfLibCannotParse(new Uint8Array([37, 80, 68, 70]))).toThrow(/xref/);
  });
});
