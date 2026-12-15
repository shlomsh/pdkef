// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFDict, PDFName, degrees } from '@cantoo/pdf-lib';
import { pointAtLegacyWorker } from '../../../test/support/realPdfjs.ts';
import { pageGeometryFromPdfJsPage } from '#editor/geometry/coords.ts';
import { isPdfLibUnreadable } from './pdfLibReadable.ts';
import { rebuildAsPicturePdf } from './rebuildAsPicturePdf.ts';

beforeAll(() => { pointAtLegacyWorker(pdfjs); });

async function source(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.addPage([200, 300]);
  doc.addPage([400, 250]).setRotation(degrees(90));
  const cropped = doc.addPage([500, 500]);
  cropped.setCropBox(50, 60, 220, 130);
  return doc.save({ useObjectStreams: false });
}
const cutHeader = (bytes: Uint8Array) =>
  Uint8Array.from(new TextDecoder('latin1').decode(bytes).replace(/^%PDF-\d\.\d/, '%PDF-'), (c) => c.charCodeAt(0));

async function displayedSizes(bytes: Uint8Array) {
  const task = pdfjs.getDocument({ data: bytes.slice(0) });
  const doc = await task.promise;
  const sizes = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const { width, height } = pageGeometryFromPdfJsPage(await doc.getPage(i));
    sizes.push({ width, height });
  }
  await task.destroy();
  return sizes;
}

describe('rebuildAsPicturePdf', () => {
  it('turns a file pdf-lib cannot read into one picture per page at the displayed size', async () => {
    const original = await source();
    const cut = cutHeader(original);
    expect(await isPdfLibUnreadable(cut)).toBe(true);
    const onProgress = vi.fn();
    const out = await rebuildAsPicturePdf(cut, { onProgress });
    const rebuilt = await PDFDocument.load(out);
    expect(rebuilt.getPageCount()).toBe(3);
    const expected = await displayedSizes(original);
    expect(expected[1]).toEqual({ width: 250, height: 400 });
    expect(expected[2]).toEqual({ width: 220, height: 130 });
    rebuilt.getPages().forEach((page, i) => {
      expect(page.node.Resources()!.lookup(PDFName.of('XObject'), PDFDict).keys(), `page ${i} pictures`).toHaveLength(1);
      expect(page.getSize()).toEqual(expected[i]);
    });
    expect(onProgress).toHaveBeenLastCalledWith(1);
    expect(await isPdfLibUnreadable(out)).toBe(false);
  });

  it('rejects when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(rebuildAsPicturePdf(cutHeader(await source()), { signal: controller.signal })).rejects.toBeDefined();
  });
});
