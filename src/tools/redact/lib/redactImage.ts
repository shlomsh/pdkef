import { canvasToBlob } from '#lib/images/canvasBlob.js';
import { clampScaleToCanvas } from '#lib/images/canvasLimits.js';
import { imageRotation, jpegAsStored, pngAsStored } from '#lib/images/imagePage.js';
import { RASTER_JPEG_QUALITY } from '#editor/adapters/pdf/rasterPage.js';
import { paintBoxes } from './redact.js';
import { isDeleteElement, type RedactElement } from './redactElements.ts';
import type { OnColours } from './unreadColour.ts';
import type { ExportTrace } from './exportTrace.ts';
import type { OnSaveProgress } from './saveWork.ts';
import { createBreather } from './breather.ts';

/**
 * RED-77: draws the opened picture at its own pixel size, paints the Blur, Blackout and Whiteout boxes on it with
 * the same code the PDF export uses, and encodes it as the picture's own type. Uncovered pixels are the picture's
 * own (PNG is lossless); Delete elements are ignored (a picture has no text to remove).
 */
export async function redactImage(source: { bytes: ArrayBuffer | Uint8Array; type: 'image/png' | 'image/jpeg' }, elements: RedactElement[], onColours?: OnColours, trace?: ExportTrace, onProgress?: OnSaveProgress): Promise<Blob> {
  // The editor shows a JPEG upright through its EXIF orientation (as page /Rotate, never mirrored), so decode the
  // pixels as stored and rotate them by the same angle: the saved picture is the one the person marked up. The tag is
  // cleared before decoding because Chrome now reads `imageOrientation: 'none'` as 'from-image' and would turn it twice.
  // A PNG's page is never turned, so its eXIf chunk (which Chrome also follows) goes the same way.
  const angle = imageRotation(source.bytes, source.type);
  const stored = source.type === 'image/jpeg' ? jpegAsStored(source.bytes) : pngAsStored(source.bytes);
  const bitmap = await createImageBitmap(new Blob([stored], { type: source.type }));
  const turned = angle === 90 || angle === 270;
  const shownWidth = turned ? bitmap.height : bitmap.width;
  const shownHeight = turned ? bitmap.width : bitmap.height;

  // A picture past the browser's canvas limit comes back blank, so it is saved smaller (canvasLimits.js), as the PDF export does.
  const scale = clampScaleToCanvas(shownWidth, shownHeight, 1);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(shownWidth * scale));
  canvas.height = Math.max(1, Math.round(shownHeight * scale));
  trace?.drawing({ canvas_w: canvas.width, canvas_h: canvas.height, scale });
  // In memory, as a PDF's page is (`renderPageToCanvas`): the blur and the encode read it back.
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.scale(scale, scale);
  ctx.translate(shownWidth / 2, shownHeight / 2);
  ctx.rotate((angle * Math.PI) / 180);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  bitmap.close();

  const boxes = elements.filter((el) => !isDeleteElement(el));
  const breathe = createBreather();
  let painted = 0;
  const say = () => onProgress?.(painted / (boxes.length + 1), painted < boxes.length ? { step: 'cover', page: 1, box: painted + 1, boxes: boxes.length } : { step: 'write' });
  say();
  await paintBoxes(ctx, { width: canvas.width, height: canvas.height, scale: 1 }, canvas, boxes, onColours, trace, async (count) => {
    painted += count;
    say();
    await breathe();
  });
  return canvasToBlob(canvas, source.type, source.type === 'image/jpeg' ? RASTER_JPEG_QUALITY : undefined);
}
