import { describe, expect, it } from 'vitest';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { exportsAsPictures, picturesOfferFor } from './picturesOffer.ts';

const box = { type: 'blackout' };
const del = { type: 'delete' };
const parseFailed = new PdfParseFailed({ bytes: new Uint8Array([1]), cause: new Error('bad xref') });

describe('picturesOfferFor', () => {
  it('offers the export that failed, for download and share', () => {
    expect(picturesOfferFor({ error: parseFailed, action: 'download', pictures: false, elements: [box] })).toBe('download');
    expect(picturesOfferFor({ error: parseFailed, action: 'share', pictures: false, elements: [box] })).toBe('share');
  });
  it('makes no offer for a hand-off, another error, a run already in pictures, or a deletion', () => {
    expect(picturesOfferFor({ error: parseFailed, action: 'handoff', pictures: false, elements: [box] })).toBeNull();
    expect(picturesOfferFor({ error: new Error('x'), action: 'download', pictures: false, elements: [box] })).toBeNull();
    expect(picturesOfferFor({ error: parseFailed, action: 'download', pictures: true, elements: [box] })).toBeNull();
    expect(picturesOfferFor({ error: parseFailed, action: 'download', pictures: false, elements: [box, del] })).toBeNull();
  });
});

describe('exportsAsPictures', () => {
  it('is asked for, or known at open', () => {
    expect(exportsAsPictures({ asked: true, picturesOnly: false, elements: [box] })).toBe(true);
    expect(exportsAsPictures({ picturesOnly: true, elements: [box] })).toBe(true);
    expect(exportsAsPictures({ picturesOnly: false, elements: [box] })).toBe(false);
  });
  it('never, with a deletion among the marks', () => {
    expect(exportsAsPictures({ asked: true, picturesOnly: true, elements: [box, del] })).toBe(false);
  });
});
