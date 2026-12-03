// Subject: finishHandoffs.ts, the next tools Redact's finish offers for each kind of result (RED-79).
import { describe, expect, it } from 'vitest';
import { finishHandoffHref, finishHandoffs } from './finishHandoffs.ts';

describe('finishHandoffs', () => {
  it('offers a picture Compress and Image to PDF, never Sign or PDF to Image', () => {
    expect(finishHandoffs(true)).toEqual(['compress', 'image-to-pdf']);
  });

  it('offers a PDF Compress, Sign and PDF to Image, in that order', () => {
    expect(finishHandoffs(false)).toEqual(['compress', 'sign', 'pdf-to-image']);
  });
});

describe('finishHandoffHref', () => {
  it('sends a picture to Compress Image, which shares the compress key', () => {
    expect(finishHandoffHref('compress', true)).toBe('/compress-image/');
  });

  it.each([
    ['compress', false],
    ['sign', false],
    ['pdf-to-image', false],
    ['image-to-pdf', true],
  ] as const)('leaves %s (picture: %s) on its own page', (tool, picture) => {
    expect(finishHandoffHref(tool, picture)).toBeUndefined();
  });
});
