/**
 * The promise Redact makes for every cover: nothing in the saved file depends on what was under it.
 *
 * Two pages that differ only under the covers are saved, and their pictures must be the same bytes. Then no software
 * can work the words back, because there is nothing to work from. "It looks unreadable" is not enough: a real blur of
 * a nine digit number looked like a flat smudge and was read back digit for digit, 40 times out of 40.
 *
 * A cover type, a strength or a shape that is added to Redact gets a row in COVERS.
 */
import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, PDFRawStream, StandardFonts, rgb } from '@cantoo/pdf-lib';
import { BLUR_MAX, BLUR_MIN, BLUR_SLIDER_MIN, DEFAULT_BLUR_STRENGTH } from '#editor/model/blurStrength.ts';
import { redactPdf } from './redact.js';

const [W, H] = [300, 200];

/** Words above, beside and below the covered spot, the same on every page, and `secret` in it. */
async function page(doc: PDFDocument, secret: string) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = doc.addPage([W, H]);
  sheet.drawRectangle({ x: 0, y: 0, width: W, height: 60, color: rgb(0.8, 0.9, 1) });
  sheet.drawText('Full name and address', { x: 30, y: 128, size: 11, font });
  sheet.drawText('ID', { x: 30, y: 100, size: 11, font });
  sheet.drawText('Signed today', { x: 30, y: 40, size: 11, font });
  sheet.drawText(secret, { x: 80, y: 100, size: 16, font });
}

const area = { left: 24.33, top: 41.27, width: 51.41, height: 12.13 };
const line = { points: [[27, 47.1], [50, 48], [72, 47.1]], sizePt: 26, left: 22.6, top: 40.6, width: 53.8, height: 13.9 };
const COVERS: [string, object[]][] = [
  ...[BLUR_MIN, BLUR_SLIDER_MIN, DEFAULT_BLUR_STRENGTH, BLUR_MAX].map((strength): [string, object[]] => [`a blur box at ${strength}`, [{ type: 'blur', strength, ...area }]]),
  ['a blur box from before strengths', [{ type: 'blur', ...area }]],
  ['a blur box with round ends', [{ type: 'blur', strength: 0.08, ...area, left: 20, width: 60, roundEnds: [0.05, 0.05] }]],
  ['a blur brush stroke', [{ type: 'blurStroke', strength: 0.08, ...line }]],
  ['two blur boxes that share the words', [{ type: 'blur', strength: 0.08, ...area, width: 24 }, { type: 'blur', strength: 0.08, ...area, left: 44, width: 32 }]],
  ['a blur box beside a blackout', [{ type: 'blur', strength: 0.08, ...area, width: 24 }, { type: 'blackout', ...area, left: 47, width: 29, color: '#000000' }]],
  ['a blackout box', [{ type: 'blackout', ...area, color: '#000000' }]],
  ['a whiteout box', [{ type: 'whiteout', ...area, colorMode: 'auto' }]],
  ['a whiteout brush stroke', [{ type: 'whiteoutStroke', color: '#ffffff', ...line }]],
];

const elementsOf = (cover: object[], pageIndex: number) => cover.map((part, i) => ({ id: `mark-${i}`, pageIndex, ...part })) as unknown as Parameters<typeof redactPdf>[1];

/** The JPEG each page was saved as. */
async function savedPictures(blob: Blob) {
  const doc = await PDFDocument.load(await blob.arrayBuffer());
  return doc.getPages().map((sheet) => {
    const pictures = sheet.node.Resources()!.lookup(PDFName.of('XObject')) as unknown as { keys(): PDFName[]; lookup(key: PDFName): PDFRawStream };
    expect(pictures.keys()).toHaveLength(1);
    return pictures.lookup(pictures.keys()[0]).getContents();
  });
}

describe('what a cover hides', () => {
  it('leaves no trace of itself in the saved page, whatever the cover', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < COVERS.length; i += 1) for (const secret of ['123456789', '', 'WWWWMMMW']) await page(doc, secret);
    const { blob } = await redactPdf(new Blob([await doc.save()]), COVERS.flatMap(([, cover], i) => [0, 1, 2].flatMap((n) => elementsOf(cover, i * 3 + n))));
    const pictures = await savedPictures(blob);
    const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);
    const telling = COVERS.filter((_, i) => !same(pictures[i * 3], pictures[i * 3 + 1]) || !same(pictures[i * 3], pictures[i * 3 + 2])).map(([name]) => name);
    expect(telling).toEqual([]);
    // The pictures are of the covers: two different covers do not save alike.
    expect(same(pictures[0], pictures[3 * (COVERS.length - 3)])).toBe(false);
  });
});
