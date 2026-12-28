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
import { redactImage } from './redactImage.ts';
import type { RedactElement } from './redactElements.ts';

const [W, H] = [300, 200];

/** Words above, beside and below the covered spot, the same on every page, and `secret` in it. */
async function page(doc: PDFDocument, secret: string, colour: ReturnType<typeof rgb>, full?: Area) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const sheet = doc.addPage([W, H]);
  sheet.drawRectangle({ x: 0, y: 0, width: W, height: 60, color: rgb(0.8, 0.9, 1) });
  sheet.drawText('Full name and address', { x: 30, y: 128, size: 11, font });
  sheet.drawText('ID', { x: 30, y: 100, size: 11, font });
  sheet.drawText('Signed today', { x: 30, y: 40, size: 11, font });
  // To the very edge of a square cover, which falls between pixels: what is there differs on every page too.
  if (full) sheet.drawRectangle({ x: (full.left / 100) * W, y: H - ((full.top + full.height) / 100) * H, width: (full.width / 100) * W, height: (full.height / 100) * H, color: colour });
  sheet.drawText(secret, { x: 80, y: 100, size: 16, font });
}
interface Area { left: number; top: number; width: number; height: number }

const FROM_THE_WORDS = 'from the words';
const area = { left: 24.33, top: 41.27, width: 51.41, height: 12.13 };
const line = { points: [[27, 47.1], [50, 48], [72, 47.1]], sizePt: 26, left: 22.6, top: 40.6, width: 53.8, height: 13.9 };
const whole = { left: 0, top: 0, width: 100, height: 100 };
/** The cover, and the part of the page it hides right up to its edges (none for a shape that is not square). */
const COVERS: [string, object[], Area?][] = [
  ...[BLUR_MIN, BLUR_SLIDER_MIN, DEFAULT_BLUR_STRENGTH, BLUR_MAX].map((strength): [string, object[], Area] => [`a blur box at ${strength}`, [{ type: 'blur', strength, ...area }], area]),
  ['a blur box from before strengths', [{ type: 'blur', ...area }], area],
  ['a blur box over the whole page', [{ type: 'blur', strength: 0.08, ...whole }], whole],
  ['a blur box with round ends', [{ type: 'blur', strength: 0.08, ...area, left: 20, width: 60, roundEnds: [0.05, 0.05] }]],
  ['a blur brush stroke', [{ type: 'blurStroke', strength: 0.08, ...line }]],
  ['two blur boxes that share the words', [{ type: 'blur', strength: 0.08, ...area, width: 24 }, { type: 'blur', strength: 0.08, ...area, left: 44, width: 31.74 }], area],
  ['a blur box beside a blackout', [{ type: 'blur', strength: 0.08, ...area, width: 24 }, { type: 'blackout', ...area, left: 47, width: 28.74, color: '#000000' }], area],
  ['a whiteout in a blur box, whose colour came from the words', [{ type: 'blur', strength: 0.08, ...area }, { type: 'whiteout', left: 40, top: 45, width: 10, height: 4, colorMode: 'auto', color: FROM_THE_WORDS }], area],
  ['a whiteout in a blur box, with no colour yet', [{ type: 'blur', strength: 0.08, ...area }, { type: 'whiteout', left: 40, top: 45, width: 10, height: 4, colorMode: 'auto' }], area],
  ['a whiteout box', [{ type: 'whiteout', ...area, colorMode: 'auto' }], area],
  ['a whiteout brush stroke', [{ type: 'whiteoutStroke', color: '#ffffff', ...line }]],
  ['a blackout box', [{ type: 'blackout', ...area, color: '#000000' }], area],
];
/** What is hidden, three ways: the words, and the colour behind them. */
const SECRETS: [string, [number, number, number], string][] = [['123456789', [1, 1, 1], '#ffffff'], ['', [0.9, 0.2, 0.2], '#e63333'], ['WWWWMMMW', [0, 0.1, 0.4], '#001a66']];

const elementsOf = (cover: object[], pageIndex: number, colour: string) => cover.map((part, i) => {
  const element = { id: `mark-${i}`, pageIndex, ...part } as unknown as RedactElement;
  return 'color' in element && element.color === FROM_THE_WORDS ? { ...element, color: colour } : element;
});
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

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
    for (const [, , full] of COVERS) for (const [words, colour] of SECRETS) await page(doc, words, rgb(...colour), full);
    const elements = COVERS.flatMap(([, cover], i) => SECRETS.flatMap(([, , colour], n) => elementsOf(cover, i * SECRETS.length + n, colour)));
    const { blob } = await redactPdf(new Blob([await doc.save()]), elements);
    const pictures = await savedPictures(blob);
    const telling = COVERS.filter((_, i) => !same(pictures[i * 3], pictures[i * 3 + 1]) || !same(pictures[i * 3], pictures[i * 3 + 2])).map(([name]) => name);
    expect(telling).toEqual([]);
    // The pictures are of the covers: a blur box and a blackout do not save alike.
    expect(same(pictures[0], pictures[pictures.length - 1])).toBe(false);

    // The same for a picture, whose see-through parts beside the cover stay see-through.
    const saved = await Promise.all(['#ffffff', '#e63333'].map(async (secret) => {
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [200, 100];
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#203040';
      ctx.fillRect(0, 0, 200, 40);
      ctx.fillStyle = secret;
      ctx.fillRect(60, 30, 60, 20);
      const png = await new Promise<Blob>((resolve) => canvas.toBlob((made) => resolve(made!)));
      return redactImage({ bytes: await png.arrayBuffer(), type: 'image/png' }, elementsOf([{ type: 'blur', strength: 0.28, left: 30, top: 30, width: 30, height: 20 }], 0, secret));
    }));
    const [one, other] = await Promise.all(saved.map(async (made) => new Uint8Array(await made.arrayBuffer())));
    expect(same(one, other)).toBe(true);
    const shown = document.createElement('canvas');
    [shown.width, shown.height] = [200, 100];
    const ctx = shown.getContext('2d')!;
    ctx.drawImage(await createImageBitmap(saved[0]), 0, 0);
    expect([[90, 45], [90, 53], [55, 45]].map(([x, y]) => ctx.getImageData(x, y, 1, 1).data[3])).toEqual([255, 0, 0]);
  });
});
