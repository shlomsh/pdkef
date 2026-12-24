import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PDFDocument } from '@cantoo/pdf-lib';
import { isReported } from '../telemetry/errorReport.ts';
import { imageToPdfBytes } from './imageToPdfBytes.ts';

declare const process: { cwd(): string };

const fixture = (name: string, type: string) => {
  const bytes = new Uint8Array(readFileSync(resolve(process.cwd(), 'src/lib/__fixtures__', name)));
  const file = new File([bytes as BlobPart], name, { type });
  return { file, bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
};

describe('imageToPdfBytes (RED-77)', () => {
  it('makes a one-page PDF exactly the PNG size', async () => {
    const { file, bytes } = fixture('photo-2.png', 'image/png');
    const pdf = await PDFDocument.load(await imageToPdfBytes(file, bytes));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 40, height: 80 });
  });

  it('makes a one-page PDF exactly the JPEG size', async () => {
    const { file, bytes } = fixture('photo-1.jpg', 'image/jpeg');
    const pdf = await PDFDocument.load(await imageToPdfBytes(file, bytes));
    expect(pdf.getPageCount()).toBe(1);
    expect(pdf.getPage(0).getSize()).toEqual({ width: 60, height: 40 });
  });

  it('keeps a JPEG upright through its EXIF orientation as the page rotation', async () => {
    const { file, bytes } = fixture('photo-exif-6.jpg', 'image/jpeg');
    const pdf = await PDFDocument.load(await imageToPdfBytes(file, bytes));
    expect(pdf.getPage(0).getRotation().angle).toBe(90);
  });

  it('throws an error without the file name when the picture cannot be read, already marked as not to report', async () => {
    const file = new File(['not a picture'], 'bad.png', { type: 'image/png' });
    const error: Error = await imageToPdfBytes(file, new TextEncoder().encode('not a picture').buffer as ArrayBuffer).then(() => { throw new Error('opened'); }, (e) => e);
    expect(error.name).toBe('UnreadableImageError');
    expect(error.message).not.toContain('bad');
    expect(isReported(error)).toBe(true);
  });
});
