/**
 * RED-17: thin adapter that renders one saved page (annotations on, pdf.js's
 * default) and hands the pixels to `boxSolidity`. The caller supplies
 * `createCanvas` so this file never touches the DOM or an OffscreenCanvas
 * constructor directly, matching `pdfRender.js`'s one way to get a 2D
 * context.
 */
import { getPdfRenderContext } from '#lib/pdf/pdfRender.js';
import { stepOnMacrotasks } from '#lib/pdf/renderPage.js';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { boxSolidity } from './boxSolidity.ts';
import { drawsAsPdfjsDoes, paintPicture, type DecodePicture } from './paintPicture.ts';
import type { PagePicture } from './picturePage.ts';
import type { PdfPage, PdfRenderParameters } from '#lib/pdf/pdfTypes.ts';
import type { BoxSolidity, CheckBox } from './types.ts';

const RENDER_SCALE = 2;

type CreateCanvas = (w: number, h: number) => HTMLCanvasElement | OffscreenCanvas;

/** The browser gave no canvas to look at a saved page with. */
class RedactCheckCanvasRefused extends DocumentError {
  constructor(facts: { page: number; canvas_w: number; canvas_h: number; scale: number }) {
    super('RedactCheckCanvasRefused', 'the check had no canvas to draw a saved page on', { bytes: 'unknown', pages: 'unknown', ...facts });
  }
}

/** The page as painted, at `RENDER_SCALE` pixels per point. */
export async function paintPage(page: PdfPage, createCanvas: CreateCanvas): Promise<ImageData> {
  const viewport = page.getViewport({ scale: RENDER_SCALE });
  const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = getPdfRenderContext(canvas as HTMLCanvasElement, { willReadFrequently: true });
  if (!ctx) throw new RedactCheckCanvasRefused({ page: page.pageNumber, canvas_w: canvas.width, canvas_h: canvas.height, scale: RENDER_SCALE });

  // Nobody sees this picture, so pdf.js has no animation frame to wait for between slices.
  const renderTask = page.render({ canvasContext: ctx, viewport } as PdfRenderParameters);
  const stopStepping = stepOnMacrotasks(renderTask);
  try {
    await renderTask.promise;
  } finally {
    stopStepping?.();
  }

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

/**
 * How far from its colour a box may stray for the picture alone to pass it. Under `boxSolidity`'s own 24 by more than
 * the two ways of getting a page's pixels differ (a level or two, see `paintPicture.ts`), so whatever passes here
 * passes pdf.js's drawing too. A flat box in a JPEG strays about 10 at the very most.
 */
const PICTURE_TOLERANCE = 16;

/**
 * `checkBoxesOnPage` for a page that is one picture, read from the picture itself. It only ever says every box is
 * solid; anything less is null, and pdf.js draws the page and gives the verdict. The page must be one
 * `readableFromPicture` took.
 */
export async function checkBoxesOnPicture(picture: PagePicture, boxes: CheckBox[], createCanvas: CreateCanvas, decode: DecodePicture): Promise<BoxSolidity[] | null> {
  const solidBoxes = boxes.filter((box) => box.type !== 'blur');
  const painted = await paintPicture(picture, solidBoxes, RENDER_SCALE, createCanvas, decode);
  if (!painted) return null;
  const solidity = boxSolidity({ ...painted, scale: RENDER_SCALE }, boxes, { tolerance: PICTURE_TOLERANCE });
  return solidity.every((entry) => entry.solid) ? solidity : null;
}

/** Page percent kept between a box and a later mark before the two count as apart. */
const APART = 1;

const meets = (a: CheckBox, b: CheckBox) =>
  a.left < b.left + b.width + APART && b.left < a.left + a.width + APART && a.top < b.top + b.height + APART && b.top < a.top + a.height + APART;

/**
 * Whether `checkBoxesOnPicture` can take this page: its picture draws as pdf.js draws it, and no later mark lies over a
 * box. Where marks overlap, `boxSolidity` judges the blended edge with less room to spare than the two ways of getting
 * pixels may differ by, so those pages, and any with a brush stroke, are left to pdf.js.
 */
export function readableFromPicture(picture: PagePicture, boxes: readonly CheckBox[]): boolean {
  const lieOver = (box: CheckBox, index: number) => boxes.slice(index + 1).some((later) => later.type !== 'blur' && meets(box, later));
  return drawsAsPdfjsDoes(picture, RENDER_SCALE) && !boxes.some((box, index) => box.stroke || (box.type !== 'blur' && lieOver(box, index)));
}
