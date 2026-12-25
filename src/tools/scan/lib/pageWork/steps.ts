// A photo's two jobs, the same steps on either side of the thread (SCAN-21): inspecting a new photo
// (its preview and its corners) and processing a page (flattened, given its look, kept as JPEGs). Each
// takes a CanvasKit: the page worker's is OffscreenCanvas and createImageBitmap, the main thread's
// fallback is <img> and <canvas> (scanPipeline.ts). The pixel work in between is pure.
import { guessCorners } from '../edges/index.ts';
import { repairGuess } from '../edges/repair.ts';
import { traceSides, type Pins, type Sides } from '../edges/follow.ts';
import type { Spine } from '#lib/pageEnhance/spine.ts';
import { turnedClockwise } from '#lib/pageEnhance/dewarp/orientation.ts';
import { FULL_QUAD, turnedQuad, unturnedQuad } from '../quad.ts';
import { shortLineCounts } from '../lineEnds.ts';
import { paperLines, sheetQuestion, spineMiddle, turnedSpine } from '../photoSpread.ts';
import type { SplitAxis, SplitQuestion } from '../../state/scanWork.ts';
import { uprightTurns } from './upright.ts';
import { processPixels, splitFromGray, traceGray } from './processPixels.ts';
import type { ScanFilter } from '../filters.ts';
import type { GrayImage, Quad } from '#lib/pageEnhance/quad.ts';

export { OUTPUT_LONG_EDGE } from './processPixels.ts';

/** The photo is read at most this big; a 48 MP photo would not fit a phone's canvas budget. */
export const SOURCE_LONG_EDGE = 3200;
/** The edge guess looks at a small copy; the page's outline survives, the noise does not. */
const GUESS_LONG_EDGE = 320;
const FOLLOW_LONG_EDGE = 1000; // the size edge following was measured at on photos (SCAN-75)
/** The long edge of the gray copy the corner editor's trace reads: the size the edge following was tuned at, where it
 * reproduces the hand-traced borders (at 1000 px two of 22 pages drift by 5 to 7 px; SCAN-75). */
const TRACE_LONG_EDGE = 1536;
/** The spread finder and the per-page read are tuned for a sheet about this big on its long edge. */
const SPLIT_LONG_EDGE = 1000;
/** A processed page is kept at this quality; the PDF is encoded from it. */
const KEEP_QUALITY = 0.92;
/** The corner editor and loupe show this, never the photo itself: 12 MP decodes to 48 MB, and iPhone
 * Safari drops images (they render at zero size) once its decoded-image budget fills. 2.5x of a phone
 * width still has the pixels the loupe needs. */
const PREVIEW_LONG_EDGE = 1600;
const PREVIEW_QUALITY = 0.85;
const THUMB_LONG_EDGE = 480;
const THUMB_QUALITY = 0.8;

export interface ProcessedPage {
  blob: Blob;
  width: number;
  height: number;
  /** A small copy for the page grid: phones drop decoded images once their memory budget fills. */
  thumb: Blob;
  /** The largest distance the dewarp moved any point of the page past what its corners alone did, in
   * output pixels; 0 for a page flattened by its corners alone. */
  bentPx: number;
}
/** What a new photo needs on screen: its corners, its shape, and a preview small enough to decode. */
export interface InspectedPhoto {
  quad: Quad | null;
  width: number;
  height: number;
  preview: Blob;
  /** Quarter turns clockwise that stand the page upright (upright.ts); 0 when no corners were found. */
  turns: number;
  /** The line a spread photo asks about, in the picture as shown (turned by `turns`); null when it shows no sure spine. */
  question: SplitQuestion | null;
}

/** The two pages' (or documents') corners for a line, and the short lines either side of it. */
export interface SplitResult {
  quads: Quad[];
  lines: { left: number; right: number };
}

/** A processed page, and the error measuring its bend threw, if it did: the page is then flattened by
 * its corners alone, and the caller reports the error (a worker cannot). */
export interface ProcessedWithReport { page: ProcessedPage; measureError: unknown }

type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A canvas of either kind, with what the steps need of it. */
interface Surface {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  ctx: Context2D;
  toBlob(type: string, quality: number): Promise<Blob>;
  /** Gives the pixels back at once: a phone holds only so many canvases. */
  free(): void;
}

/** A decoded photo, upright (EXIF orientation applied). */
interface Decoded { source: CanvasImageSource; width: number; height: number; close(): void }

export interface CanvasKit {
  surface(width: number, height: number): Surface;
  decode(blob: Blob): Promise<Decoded>;
}

/** The size `width` x `height` takes with its long edge capped at `longEdge`, then scaled by `scale`. */
function cappedSize(width: number, height: number, longEdge: number, scale = 1): { width: number; height: number } {
  const fit = Math.min(1, longEdge / Math.max(width, height)) * scale;
  return { width: Math.max(1, Math.round(width * fit)), height: Math.max(1, Math.round(height * fit)) };
}

/** The image on a white canvas no longer than `longEdge` (times `scale`). */
export function drawCapped(kit: CanvasKit, image: Decoded, longEdge: number, scale = 1): Surface {
  const { width, height } = cappedSize(image.width, image.height, longEdge, scale);
  const surface = kit.surface(width, height);
  surface.ctx.fillStyle = '#fff';
  surface.ctx.fillRect(0, 0, width, height);
  surface.ctx.drawImage(image.source, 0, 0, width, height);
  return surface;
}

const pixelsOf = ({ canvas, ctx }: Surface): ImageData => ctx.getImageData(0, 0, canvas.width, canvas.height);

const luma = (data: Uint8ClampedArray, width: number, height: number): GrayImage => {
  const gray: GrayImage = { width, height, data: new Uint8ClampedArray(width * height) };
  for (let i = 0, j = 0; j < gray.data.length; i += 4, j += 1) {
    gray.data[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
  }
  return gray;
};

/** A gray copy no longer than `longEdge`, for the edge guess and the edge trace. */
function grayOf(kit: CanvasKit, image: Decoded, longEdge: number): GrayImage {
  const { width, height } = cappedSize(image.width, image.height, longEdge);
  const surface = kit.surface(width, height);
  let data: Uint8ClampedArray;
  try {
    surface.ctx.drawImage(image.source, 0, 0, width, height);
    data = pixelsOf(surface).data;
  } finally {
    surface.free();
  }
  return luma(data, width, height);
}

/** The page's corners as the edge guess sees them in this image, or null when it finds no page. */
export async function guessWith(kit: CanvasKit, image: Blob): Promise<Quad | null> {
  const decoded = await kit.decode(image);
  try {
    const guess = guessCorners(grayOf(kit, decoded, GUESS_LONG_EDGE));
    return guess && repairGuess(guess, grayOf(kit, decoded, FOLLOW_LONG_EDGE));
  } finally {
    decoded.close();
  }
}

/** The paper's edge along each side of `quad` (0 to 1 of the photo); throws when the photo cannot be decoded, as guessWith does. */
export async function traceWith(kit: CanvasKit, image: Blob, quad: Quad, pins: Pins | null = null): Promise<Sides | null> {
  const decoded = await kit.decode(image);
  try {
    return traceSides(grayOf(kit, decoded, TRACE_LONG_EDGE), quad, pins);
  } finally {
    decoded.close();
  }
}

/** A gray copy of `image` no longer than SPLIT_LONG_EDGE, drawn the way the split reads it. */
function splitGray(kit: CanvasKit, image: Decoded): GrayImage {
  const surface = drawCapped(kit, image, SPLIT_LONG_EDGE);
  try {
    return luma(pixelsOf(surface).data, surface.canvas.width, surface.canvas.height);
  } finally {
    surface.free();
  }
}

/** The two pages' corners (left page first, or top document first for a line across) for a line the person placed on the
 * picture as shown, turned `turns` quarters clockwise: each page read on its own, as a sheet split on its own is. Corners are
 * held on the photo as photographed, where the corner editor can reach them, and `lines` counts the short lines either side
 * of a line down (nothing for a line across). */
export async function splitWith(kit: CanvasKit, image: Blob, spine: Spine, turns = 0, axis: SplitAxis = 'x', paper: Quad | null = null): Promise<SplitResult> {
  const decoded = await kit.decode(image);
  let gray: GrayImage;
  try {
    gray = splitGray(kit, decoded);
  } finally {
    decoded.close();
  }
  const shown = turnedClockwise(gray, turns);
  let quads: Quad[];
  let lines = { left: 0, right: 0 };
  if (axis === 'x') {
    quads = splitFromGray(shown, spine);
    // Counted on the paper the person framed (on the photo as photographed), not on the table round it.
    lines = paper ? paperLines(shown, turnedQuad(paper, turns), spine) : shortLineCounts(shown, spineMiddle(spine));
  } else {
    // A line across: turn the picture so it runs down, split, then the top document is the right one.
    quads = splitFromGray(turnedClockwise(shown, 1), turnedSpine(spine)).reverse().map((quad) => unturnedQuad(quad, 1));
  }
  return { quads: quads.map((quad) => unturnedQuad(quad, turns)), lines };
}

/** The spread question of the photo as shown, turned `turns` quarters: read from a small copy of its preview, inside the
 * sheet's corners when they were found. */
async function questionOf(kit: CanvasKit, preview: Blob, turns: number, quad: Quad | null): Promise<SplitQuestion | null> {
  const decoded = await kit.decode(preview);
  try {
    return sheetQuestion(turnedClockwise(splitGray(kit, decoded), turns), quad && turnedQuad(quad, turns));
  } finally {
    decoded.close();
  }
}

/** One decode of a new photo: its corners, its upright size, and the preview the screen shows. The
 * corners are guessed from the preview's own JPEG, exactly as Auto-detect guesses them (guessPage on
 * the same bytes), so the first corners and Auto-detect's are the same corners. */
export async function inspectWith(kit: CanvasKit, photo: Blob): Promise<InspectedPhoto> {
  const decoded = await kit.decode(photo);
  const { width, height } = decoded;
  let surface: Surface;
  try {
    surface = drawCapped(kit, decoded, PREVIEW_LONG_EDGE);
  } finally {
    decoded.close();
  }
  let preview: Blob;
  let pixels: ImageData;
  try {
    preview = await surface.toBlob('image/jpeg', PREVIEW_QUALITY);
    pixels = pixelsOf(surface);
  } finally {
    surface.free();
  }
  const quad = await guessWith(kit, preview);
  const turns = uprightTurns(pixels, quad ?? FULL_QUAD);
  return { quad, width, height, preview, turns, question: await questionOf(kit, preview, turns, quad) };
}

/** One page: flattened to its corners, given its look, kept as a high-quality JPEG and a thumb. */
export async function processWith(kit: CanvasKit, photo: Blob, quad: Quad, filter: ScanFilter, paperEdges = true, pins: Pins | null = null, fine = false): Promise<ProcessedWithReport> {
  const decoded = await kit.decode(photo);
  let source: Surface;
  let traced: ReturnType<typeof traceGray>;
  try {
    traced = traceGray(quad, fine, () => grayOf(kit, decoded, TRACE_LONG_EDGE));
    source = drawCapped(kit, decoded, SOURCE_LONG_EDGE);
  } finally {
    decoded.close();
  }
  let src: ImageData;
  try {
    src = pixelsOf(source);
  } finally {
    source.free();
  }
  const flat = processPixels(src, traced.gray, quad, filter, paperEdges, pins);
  const { width, height } = flat.image;
  const out = kit.surface(width, height);
  const thumbSize = cappedSize(width, height, THUMB_LONG_EDGE);
  const small = kit.surface(thumbSize.width, thumbSize.height);
  try {
    out.ctx.putImageData(new ImageData(flat.image.data as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
    small.ctx.drawImage(out.canvas, 0, 0, thumbSize.width, thumbSize.height);
    const page: ProcessedPage = {
      blob: await out.toBlob('image/jpeg', KEEP_QUALITY),
      width,
      height,
      thumb: await small.toBlob('image/jpeg', THUMB_QUALITY),
      bentPx: flat.bentPx,
    };
    return { page, measureError: flat.measureError ?? traced.error };
  } finally {
    out.free();
    small.free();
  }
}
