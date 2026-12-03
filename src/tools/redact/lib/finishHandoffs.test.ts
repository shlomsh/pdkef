// Subject: finishHandoffs.ts, the next tools Redact's finish offers for each kind of result (RED-79).
import { describe, expect, it } from 'vitest';
import { finishHandoffHref, finishHandoffs } from './finishHandoffs.ts';

describe('finishHandoffs', () => {
  it('offers a picture Compress and Image to PDF, never Sign', () => {
    expect(finishHandoffs(true)).toEqual(['compress', 'image-to-pdf']);
  });

  // Shlomi, 2026-12-03: a third hand-off (Save as images) does not fit one row at 375px, so a PDF keeps two.
  it('offers a PDF Compress and Sign, in that order', () => {
    expect(finishHandoffs(false)).toEqual(['compress', 'sign']);
  });
});

describe('finishHandoffHref', () => {
  it('sends a picture to Compress Image, which shares the compress key', () => {
    expect(finishHandoffHref('compress', true)).toBe('/compress-image/');
  });

  it.each([
    ['compress', false],
    ['sign', false],
    ['image-to-pdf', true],
  ] as const)('leaves %s (picture: %s) on its own page', (tool, picture) => {
    expect(finishHandoffHref(tool, picture)).toBeUndefined();
  });
});
