import { resolveFontFamily, textBoxPaddingEm } from '#editor/text/fonts.js';
import { DEFAULT_LINE_HEIGHT_EM } from '#editor/model/signGeometry.js';
import { encodeSignatureCanvas, typedSignatureFontPx, TYPED_SIGNATURE_MIN_FONT_PX } from './signatureImagePolicy.ts';

// Helper to remove solid white or light backgrounds
export function removeWhiteBackground(ctx: CanvasRenderingContext2D, width: number, height: number) {
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    if (r > 215 && g > 215 && b > 215) {
      data[i + 3] = 0; // Set alpha to transparent
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

/** Where the ink is in RGBA pixels, plus a margin kept inside the canvas; null when nothing is drawn. @testSeam */
export function inkBox(data: Uint8ClampedArray, width: number, height: number, margin: number) {
  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 8) { // opacity threshold
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const x = Math.max(0, minX - margin);
  const y = Math.max(0, minY - margin);
  return {
    x,
    y,
    width: Math.min(width - x, (maxX - minX) + margin * 2),
    height: Math.min(height - y, (maxY - minY) + margin * 2),
  };
}

// Helper to trim empty space around drawings/typed text
export function trimCanvas(canvas: HTMLCanvasElement, margin = 8) {
  const { width, height } = canvas;
  const box = inkBox(canvas.getContext('2d')!.getImageData(0, 0, width, height).data, width, height, margin);
  if (!box) {
    const encoded = encodeSignatureCanvas(canvas);
    return { dataUrl: encoded.dataUrl, aspectRatio: encoded.height / encoded.width };
  }

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = box.width;
  croppedCanvas.height = box.height;
  croppedCanvas.getContext('2d')!.drawImage(canvas, box.x, box.y, box.width, box.height, 0, 0, box.width, box.height);

  const encoded = encodeSignatureCanvas(croppedCanvas);
  return { dataUrl: encoded.dataUrl, aspectRatio: encoded.height / encoded.width };
}

/** Make a copy of drawing to trim (because trimming directly affects scaling coordinates) */
export function copyOfDrawing(canvas: HTMLCanvasElement) {
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = canvas.width;
  tempCanvas.height = canvas.height;
  const tempCtx = tempCanvas.getContext('2d')!;
  tempCtx.drawImage(canvas, 0, 0);
  return tempCanvas;
}

/** The typed name drawn in the picked handwriting face, trimmed and encoded. */
export async function drawTypedSignature(typedName: string, typeFont: string) {
  // Same substitution the editor and exporter use (SIGN-08), so a Hebrew
  // signature renders identically everywhere instead of taking whichever
  // Hebrew face the viewer's own OS happens to fall back to.
  const family = resolveFontFamily(typeFont, typedName);
  const referenceFontPx = 100;
  const referenceFontSpec = `${referenceFontPx}px '${family}', cursive`;
  // The face loads lazily via @font-face; drawing before it has actually
  // been fetched and parsed silently falls back to the generic 'cursive'
  // font, so the saved signature could look nothing like the preview the
  // user just picked. document.fonts.load() (unlike .check(), which only
  // reports whether the matched faces are already loaded, so it cannot
  // answer this) actually triggers the fetch and resolves once the
  // real face is ready to draw with. Load before measuring, so the
  // reference-size measurement below already sees the real face.
  if (document.fonts) {
    try {
      await document.fonts.load(referenceFontSpec, typedName);
    } catch {
      // expected: offline or slow font, draw with what is already loaded
    }
  }

  // Measure once at a reference size to get the canvas's size per 1px of
  // font size, then pick the largest font size that keeps the canvas
  // within the saved-signature pixel budget (SIGN-37): the image is
  // saved to the library before placement and can be resized up to 90%
  // of the page, so its resolution is fixed here rather than guessed at
  // a flat size that comes out blurry once stretched to a placed box.
  const paddingEm = textBoxPaddingEm(family);
  const measureCanvas = document.createElement('canvas');
  const measureCtx = measureCanvas.getContext('2d')!;
  measureCtx.font = referenceFontSpec;
  const textWidth100 = Math.max(1, Math.ceil(measureCtx.measureText(typedName).width));
  const widthPerPx = textWidth100 / referenceFontPx + paddingEm * 4;
  const heightPerPx = DEFAULT_LINE_HEIGHT_EM + paddingEm * 2;
  const fontSizePx = typedSignatureFontPx({ widthPerPx, heightPerPx });
  const fontSpec = `${fontSizePx}px '${family}', cursive`;

  // Sized from the resolved font's own vertical metrics (fonts.js) -
  // the same padding rule the editor's text boxes use to fit a tall
  // ascender/descender (Gveret Levin's loops, Heebo's Hebrew) without
  // clipping. A fixed 600x180 canvas clipped a long typed name
  // horizontally and could clip a tall face vertically; both dimensions
  // are now measured instead of guessed.
  measureCtx.font = fontSpec;
  const textWidth = Math.max(1, Math.ceil(measureCtx.measureText(typedName).width));
  const canvasHeight = Math.ceil(fontSizePx * (DEFAULT_LINE_HEIGHT_EM + paddingEm * 2));
  const horizontalPadding = Math.ceil(fontSizePx * paddingEm * 2);
  const canvas = document.createElement('canvas');
  canvas.width = textWidth + horizontalPadding * 2;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = fontSpec;
  ctx.fillText(typedName, canvas.width / 2, canvas.height / 2);

  const margin = Math.round((8 * fontSizePx) / TYPED_SIGNATURE_MIN_FONT_PX);
  return trimCanvas(canvas, margin);
}
