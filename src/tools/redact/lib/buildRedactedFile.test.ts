import { describe, expect, it, vi } from 'vitest';
import { buildPdf } from '../../../test/support/redactCheckPdfs.test-helper.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { redactPdfAsPictures } from './redact.js';
import { buildRedactedFile } from './buildRedactedFile.ts';

const PICTURES_BLOB = new Blob(['pictures only']);
vi.mock('./redact.js', async (original) => ({
  ...(await original<typeof import('./redact.js')>()),
  redactPdfAsPictures: vi.fn(async () => ({ blob: PICTURES_BLOB })),
}));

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
    const good = await buildPdf([{ lines: ['hello'] }]);
    const source = new Uint8Array([...new TextEncoder().encode('%PDF-'), ...good.slice(8)]).buffer as ArrayBuffer;
    const rest = { picture: null, source, elements: [], removedPlaces: [], details: {}, onProgress: vi.fn() };
    await expect(buildRedactedFile(rest)).rejects.toBeInstanceOf(PdfParseFailed);
    const blob = await buildRedactedFile({ ...rest, pictures: true });
    expect(blob.size).toBe(PICTURES_BLOB.size);
    expect(redactPdfAsPictures).toHaveBeenCalledWith(source, [], rest.onProgress);
  });
});
