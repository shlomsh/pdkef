// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isPdfLibUnreadable } from './pdfLibReadable.ts';

async function build(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  return doc.save({ useObjectStreams: false });
}
const cutHeader = (bytes: Uint8Array) =>
  Uint8Array.from(new TextDecoder('latin1').decode(bytes).replace(/^%PDF-\d\.\d/, '%PDF-'), (c) => c.charCodeAt(0));

describe('isPdfLibUnreadable', () => {
  it('is true for a file whose header lost its version', async () => {
    expect(await isPdfLibUnreadable(cutHeader(await build()))).toBe(true);
  });
  it('is false for a file pdf-lib opens', async () => {
    expect(await isPdfLibUnreadable(await build())).toBe(false);
  });
  it('rethrows a failure that is not a parse failure', async () => {
    await expect(isPdfLibUnreadable(new Uint8Array(0))).rejects.toBeDefined();
    await expect(isPdfLibUnreadable(new Uint8Array(0))).rejects.not.toMatchObject({ name: 'PdfParseFailed' });
  });
});
