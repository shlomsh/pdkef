/**
 * The pixels `renderBoxes.ts`'s `paintPage` would give for a page that is one picture (`picturePage.ts`), with the
 * browser decoding the JPEG and no pdf.js in between. The drawing repeats pdf.js's own steps for such a page: white
 * paper, then the whole image with the canvas's default filter onto the page's rectangle, rounded to whole pixels.
 * Only the areas asked for are drawn and read, by clipping to whole pixels, which changes none of them: resampling a
 * whole page is nearly all the time pdf.js takes over such a page, and a box is a small part of it.
 * The pixels are close to pdf.js's, not promised identical: a level or two from clipping in Chromium, and up to six
 * between the decoders in a browser without `ImageDecoder`. So `renderBoxes.ts` only takes a pass from here.
 * Keep the two in step on a pdf.js upgrade; `pictureRoute.browser.test.ts` compares their pixels.
 */
import { getPdfRenderContext } from '#lib/pdf/pdfRender.js';
import type { PagePicture } from './picturePage.ts';
import type { PercentBox } from '../find/types.ts';

interface DecodedPicture {
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}

/** Null for a JPEG it refuses. */
export type DecodePicture = (jpeg: Uint8Array) => Promise<DecodedPicture | null>;

/**
 * The decoder pdf.js itself picks: `ImageDecoder` where the browser has it for JPEG, `createImageBitmap` otherwise.
 * The two are not interchangeable: Chromium draws an `ImageDecoder` frame and a bitmap of the same JPEG up to 60
 * levels apart along colour edges when it draws without the graphics card.
 */
async function decodeAsPdfjsDoes(jpeg: Uint8Array): Promise<DecodedPicture> {
  const data = jpeg as Uint8Array<ArrayBuffer>;
  if (typeof ImageDecoder !== 'undefined' && await ImageDecoder.isTypeSupported('image/jpeg')) {
    const decoder = new ImageDecoder({ data, type: 'image/jpeg', preferAnimation: false });
    try {
      const { image } = await decoder.decode();
      return { source: image, width: image.displayWidth, height: image.displayHeight, close: () => image.close() };
    } finally {
      decoder.close();
    }
  }
  const bitmap = await createImageBitmap(new Blob([data], { type: 'image/jpeg' }));
  return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
}

/** Undefined where the browser has no decoder, and the check draws every page with pdf.js. */
export const browserDecodePicture: DecodePicture | undefined = typeof createImageBitmap === 'function' ? decodeAsPdfjsDoes : undefined;

/** Canvas pixels per CSS point above which pdf.js stops smoothing a picture: 96/72, times the screen's pixel ratio. */
const smoothsUpTo = () => Math.fround((globalThis.devicePixelRatio || 1) * (96 / 72));

/** The whole pixels an area of the page touches; `boxSolidity` reads inside them. */
function pixelsOf({ left, top, width, height }: PercentBox, pageWidth: number, pageHeight: number) {
  const x = Math.max(0, Math.floor((left / 100) * pageWidth));
  const y = Math.max(0, Math.floor((top / 100) * pageHeight));
  return {
    x,
    y,
    width: Math.min(pageWidth, Math.ceil(((left + width) / 100) * pageWidth)) - x,
    height: Math.min(pageHeight, Math.ceil(((top + height) / 100) * pageHeight)) - y,
  };
}

/**
 * Whether this can draw the picture the way pdf.js does at `scale`. Not when pdf.js would shrink it in steps (more
 * than two image pixels to one) or stop smoothing it (a zoomed-out window): the export writes neither at 100%.
 */
export function drawsAsPdfjsDoes(picture: PagePicture, scale: number): boolean {
  const perPixel = [(picture.pageWidth * scale) / picture.width, (picture.pageHeight * scale) / picture.height];
  return perPixel.every((ratio) => ratio >= 0.5 && ratio <= smoothsUpTo());
}

/**
 * The page at `scale` pixels per point, holding its real pixels inside `areas` and nothing outside them; null when it
 * could not be painted this way and pdf.js should try.
 */
export async function paintPicture(
  picture: PagePicture,
  areas: readonly PercentBox[],
  scale: number,
  createCanvas: (width: number, height: number) => HTMLCanvasElement | OffscreenCanvas,
  decode: DecodePicture,
): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  const pageWidth = picture.pageWidth * scale;
  const pageHeight = picture.pageHeight * scale;
  if (!drawsAsPdfjsDoes(picture, scale)) return null;

  let decoded: DecodedPicture | undefined;
  let canvas: HTMLCanvasElement | OffscreenCanvas | undefined;
  try {
    decoded = (await decode(picture.jpeg)) ?? undefined;
    if (!decoded || decoded.width !== picture.width || decoded.height !== picture.height) return null;
    canvas = createCanvas(Math.ceil(pageWidth), Math.ceil(pageHeight));
    const ctx = getPdfRenderContext(canvas as HTMLCanvasElement);
    if (!ctx) return null;
    const { width, height } = canvas;
    const rects = areas.map((area) => pixelsOf(area, width, height)).filter((rect) => rect.width > 0 && rect.height > 0);
    const data = new Uint8ClampedArray(width * height * 4);
    ctx.beginPath();
    for (const rect of rects) ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(decoded.source, 0, 0, decoded.width, decoded.height, 0, 0, Math.round(pageWidth) || 1, Math.round(pageHeight) || 1);
    for (const rect of rects) {
      const read = ctx.getImageData(rect.x, rect.y, rect.width, rect.height).data;
      for (let row = 0; row < rect.height; row += 1) {
        data.set(read.subarray(row * rect.width * 4, (row + 1) * rect.width * 4), ((rect.y + row) * width + rect.x) * 4);
      }
    }
    return { data, width, height };
  } catch {
    // expected: a picture or canvas the browser refuses; pdf.js draws the page instead, and names its own failure
    return null;
  } finally {
    decoded?.close?.();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
