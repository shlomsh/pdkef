/**
 * RED-17: thin adapter that renders one saved page (annotations on, pdf.js's
 * default) and hands the pixels to `boxSolidity`. The caller supplies
 * `createCanvas` so this file never touches the DOM or an OffscreenCanvas
 * constructor directly, matching `pdfRender.js`'s one way to get a 2D
 * context.
 */
import { getPdfRenderContext } from '#lib/pdf/pdfRender.js';
import { boxSolidity } from './boxSolidity.ts';
import type { PdfPage, PdfRenderParameters } from '#lib/pdf/pdfTypes.ts';
import type { BoxSolidity, CheckBox } from './types.ts';

const RENDER_SCALE = 2;

type CreateCanvas = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas;

/** The page as painted, at `RENDER_SCALE` pixels per point. */
export async function paintPage(page: PdfPage, createCanvas: CreateCanvas): Promise<ImageData> {
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = getPdfRenderContext(canvas as HTMLCanvasElement);

  await page.render({ canvasContext: ctx, viewport } as PdfRenderParameters).promise;

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  // Free the page's decoded resources and the canvas's backing store: a
  // check walks every page with a box, one after another.
  page.cleanup();
  canvas.width = 0;
  canvas.height = 0;
  return imageData;
}

export async function checkBoxesOnPage(page: PdfPage, boxes: CheckBox[], createCanvas: CreateCanvas): Promise<BoxSolidity[]> {
  const { data, width, height } = await paintPage(page, createCanvas);
  return boxSolidity({ data, width, height, scale: RENDER_SCALE }, boxes);
}
