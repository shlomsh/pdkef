import { blurRadiusPx, type BlurStrength } from '#editor/model/blurStrength.ts';
import type { BlurElement, BlurStrokeElement, RoundEnds } from '#editor/model/editorModel.ts';
import { strokeInPixels } from '#editor/model/strokeGeometry.ts';
import { blurPixels } from './blurPixels.ts';
import { madeUpMarks } from './madeUpMarks.ts';
import type { ExportTrace } from './exportTrace.ts';

/**
 * A blur that nothing can be read back from, because it is never made from what it covers.
 *
 * Blurring the real words is not safe at any strength. A blur mixes neighbouring pixels in a known way, so whoever has
 * the saved file can blur every possible digit the same way and see which one fits. On our own exports, at the default
 * strength, that read 40 of 40 nine digit numbers in 16pt type, out of a smudge no eye could read.
 *
 * So the covered spot is emptied first. It is filled with the colours of the page around it, made-up marks are drawn
 * where the page looks like paper, and that is what gets blurred. The same code paints the screen and the saved file.
 * Guard: coverHidesAll.browser.test.ts. Never read a pixel under a cover here, not even for its average colour.
 */

type BlurCover = BlurElement | BlurStrokeElement;
type StrokeInPixels = ReturnType<typeof strokeInPixels>;
interface Box { x: number; y: number; w: number; h: number }

/** A cover's place on a canvas that holds the whole page. */
export interface CoverShape extends Box { stroke: StrokeInPixels | null; roundEnds?: RoundEnds }

export function shapeOn(element: Box | object, size: { width: number; height: number }, scale: number): CoverShape {
  const el = element as { left: number; top: number; width: number; height: number; roundEnds?: RoundEnds; points?: BlurStrokeElement['points']; sizePt?: number };
  return {
    x: (el.left / 100) * size.width,
    y: (el.top / 100) * size.height,
    w: (el.width / 100) * size.width,
    h: (el.height / 100) * size.height,
    roundEnds: el.roundEnds,
    stroke: Array.isArray(el.points) ? strokeInPixels(el as BlurStrokeElement, size.width, size.height, scale) : null,
  };
}

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  return canvas;
}
const contextOf = (canvas: HTMLCanvasElement) => canvas.getContext('2d', { willReadFrequently: true })!;

/** Gives a canvas's memory back now: an iPhone allows a page only so much, and collects dropped canvases late. */
export function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0;
  canvas.height = 0;
}

/**
 * Fills a cover's shape with the context's fill and stroke colour, the same shape the screen draws (redactionSurface.ts): a
 * box, a box with the round ends of a brush copy, or a round-capped stroke. A stroke of one spot is a filled disc,
 * so a tap is a dot whatever the canvas implementation does with zero-length lines.
 */
function fillShape(ctx: CanvasRenderingContext2D, { x, y, w, h, stroke, roundEnds }: CoverShape): void {
  if (stroke) {
    const { points, diameter } = stroke;
    const [fx, fy] = points[0];
    ctx.lineWidth = diameter;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (points.every(([px, py]) => px === fx && py === fy)) {
      ctx.arc(fx, fy, diameter / 2, 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.moveTo(fx, fy);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
    ctx.stroke();
  } else if (roundEnds) {
    const [l, r, middle] = [roundEnds[0] * w, roundEnds[1] * w, y + h / 2];
    ctx.beginPath();
    ctx.ellipse(x + l, middle, l, h / 2, 0, Math.PI / 2, Math.PI * 1.5);
    ctx.ellipse(x + w - r, middle, r, h / 2, 0, -Math.PI / 2, Math.PI / 2);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(x, y, w, h);
  }
}

/**
 * Paints a Blackout or Whiteout. A box ends on whole pixels, rounded outwards: a pixel it covered only in part would keep
 * a share of what was there.
 */
export function paintSolid(ctx: CanvasRenderingContext2D, shape: CoverShape, color: string): void {
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  fillShape(ctx, shape.stroke || shape.roundEnds ? shape : onWholePixels(shape));
}

function onWholePixels({ x, y, w, h }: Box): CoverShape {
  const [left, top] = [Math.floor(x), Math.floor(y)];
  return { x: left, y: top, w: Math.ceil(x + w) - left, h: Math.ceil(y + h) - top, stroke: null };
}

/** How far past its edge a cover is emptied, so no pixel its soft edge touches keeps a share of what was there. */
const EDGE_PX = 1.5;

/** Empties a cover's spot: every pixel it touches becomes transparent. */
function emptyShape(ctx: CanvasRenderingContext2D, shape: CoverShape): void {
  if (!shape.stroke) {
    const { x, y, w, h } = onWholePixels(shape);
    ctx.clearRect(x, y, w, h);
    return;
  }
  ctx.save();
  cut(ctx, widened(shape, EDGE_PX), 'destination-out');
  ctx.restore();
}

/** The shape larger by `by` on every side. */
function grown(shape: CoverShape, by: number): CoverShape {
  const { x, y, w, h, stroke } = shape;
  return { ...shape, x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by, stroke: stroke && { ...stroke, diameter: stroke.diameter + 2 * by } };
}

/** The shape with room for its soft edge: a stroke's brush wider by `by` on every side, a box out to whole pixels. */
const widened = (shape: CoverShape, by: number) => (shape.stroke ? grown(shape, by) : onWholePixels(shape));

/** Takes the shape out of what is drawn ('destination-out'), or everything but the shape ('destination-in'). */
function cut(ctx: CanvasRenderingContext2D, shape: CoverShape, how: 'destination-out' | 'destination-in'): void {
  ctx.globalCompositeOperation = how;
  ctx.fillStyle = '#000000';
  ctx.strokeStyle = '#000000';
  fillShape(ctx, shape);
}

/**
 * The picture at half size with its empty spots filled from what surrounds them: each smaller copy averages only the
 * pixels that are there, and is laid under the next larger one.
 */
function surroundings(picture: HTMLCanvasElement): HTMLCanvasElement {
  const copies: HTMLCanvasElement[] = [];
  let from = picture;
  do {
    const half = newCanvas(Math.ceil(from.width / 2), Math.ceil(from.height / 2));
    contextOf(half).drawImage(from, 0, 0, half.width, half.height);
    copies.push(half);
    from = half;
  } while (from.width > 1 || from.height > 1);

  copies.reverse().forEach((copy, i) => {
    const ctx = contextOf(copy);
    ctx.globalCompositeOperation = 'destination-over';
    const smaller = copies[i - 1];
    if (smaller) {
      ctx.drawImage(smaller, 0, 0, copy.width, copy.height);
      releaseCanvas(smaller);
      return;
    }
    // The last pixel is see-through by the share that was empty; laid under itself it becomes solid, in the same colour.
    for (let times = 0; times < 10; times += 1) ctx.drawImage(copy, 0, 0);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, copy.width, copy.height);
  });
  return copies[copies.length - 1];
}

/** How close to the middle brightness counts as the same paper, and how much of the surroundings has to be. */
const [PAPER_SPREAD, PAPER_SHARE] = [6, 0.5];

/**
 * The brightness of the paper around an emptied spot, or null where there is none, as inside a photo. Most of a page
 * around its words is one even colour; a photo is not.
 */
function paperAround({ data }: ImageData): number | null {
  const counts = new Uint32Array(256);
  let total = 0;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < 255) continue;
    counts[Math.round(0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2])] += 1;
    total += 1;
  }
  if (total === 0) return 255;
  let middle = 0;
  for (let seen = counts[0]; seen < total / 2; seen += counts[middle]) middle += 1;
  const alike = counts.slice(Math.max(0, middle - PAPER_SPREAD), middle + PAPER_SPREAD + 1).reduce((sum, n) => sum + n, 0);
  return alike / total >= PAPER_SHARE ? middle : null;
}

/** A finished blur and where it goes on the page. `under` is what to lay beneath its soft edges, a little larger. Release both. */
interface MadeUpBlur { blurred: HTMLCanvasElement; under: HTMLCanvasElement; x: number; y: number }

/** Any mark on a page, as this module reads it. */
export interface Cover { id: string; type: string; left: number; top: number; width: number; height: number; color?: string }
const isBlur = (cover: Cover) => cover.type === 'blur' || cover.type === 'blurStroke';

/**
 * The blur for one cover, cut to its shape. `page` is the whole page's canvas; the covered spot is emptied on a copy
 * before anything is read from it, so `page` may still hold it. `others` are the page's other covers, where `page` does not
 * show them yet: a blur is made from the page as it will be saved, never from words another cover hides. `size` makes it
 * smaller than the page, for the screen: x and y stay the page's, and the canvases are that much smaller.
 */
export function madeUpBlur(page: HTMLCanvasElement, element: BlurCover, scale: number, { strength = element.strength, others = [], size = 1, trace }: {
  strength?: BlurStrength;
  others?: readonly Cover[];
  size?: number;
  trace?: ExportTrace;
} = {}): MadeUpBlur {
  const shape = shapeOn(element, page, scale);
  const lineHeight = shape.stroke ? shape.stroke.diameter : shape.h;
  const radius = blurRadiusPx(strength, lineHeight, scale);
  // A blur draws from what lies beside it, so the copy reaches past the cover on every side.
  const margin = Math.ceil(3 * radius);
  const x = Math.max(0, Math.floor(shape.x - margin));
  const y = Math.max(0, Math.floor(shape.y - margin));
  const width = Math.max(1, Math.min(page.width, Math.ceil(shape.x + shape.w + margin)) - x);
  const height = Math.max(1, Math.min(page.height, Math.ceil(shape.y + shape.h + margin)) - y);

  const [w, h] = [Math.ceil(width * size), Math.ceil(height * size)];
  const blurred = newCanvas(w, h);
  const ctx = contextOf(blurred);
  // A browser that draws on the graphics card does the waiting here, for the page and for its pixels.
  const readStarted = performance.now();
  ctx.setTransform(size, 0, 0, size, -x * size, -y * size);
  ctx.drawImage(page, x, y, width, height, x, y, width, height);
  // One pixel of a smaller copy holds several of the page's, some from under the cover.
  const spill = size < 1 ? 1 / size : 0;
  const near = others.map((cover) => ({ cover, at: grown(shapeOn(cover, page, scale), spill) }))
    .filter(({ at }) => at.x < x + width && at.x + at.w > x && at.y < y + height && at.y + at.h > y);
  for (const { cover, at } of near) if (!isBlur(cover)) paintSolid(ctx, at, cover.color || '#000000');
  for (const { cover, at } of near) if (isBlur(cover)) emptyShape(ctx, at);
  emptyShape(ctx, grown(shape, spill));
  const paper = paperAround(ctx.getImageData(0, 0, w, h));
  trace?.pixelsRead(performance.now() - readStarted);

  const around = surroundings(blurred);
  // Everything from here on is laid beneath what is there, so it shows in the empty spot and nowhere else.
  ctx.globalCompositeOperation = 'destination-over';
  if (paper !== null) {
    ctx.fillStyle = paper > 127 ? 'rgba(0, 0, 0, 0.65)' : 'rgba(255, 255, 255, 0.65)';
    for (const mark of madeUpMarks(element.id, shape.w / scale, shape.h / scale, lineHeight / scale)) {
      ctx.fillRect(shape.x + mark.x * scale, shape.y + mark.y * scale, mark.w * scale, mark.h * scale);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(around, 0, 0, w, h);

  // Never the context's own `filter`: Safari ignores it (PDK-203).
  const pixels = ctx.getImageData(0, 0, w, h);
  const started = performance.now();
  blurPixels(pixels, radius * size);
  trace?.blurred(performance.now() - started);
  ctx.putImageData(pixels, 0, 0);

  ctx.setTransform(size, 0, 0, size, -x * size, -y * size);
  cut(ctx, shape, 'destination-in');

  const under = newCanvas(w, h);
  const underCtx = contextOf(under);
  underCtx.drawImage(around, 0, 0, w, h);
  underCtx.setTransform(size, 0, 0, size, -x * size, -y * size);
  cut(underCtx, widened(shape, 2 * EDGE_PX), 'destination-in');
  releaseCanvas(around);
  return { blurred, under, x, y };
}

/** Paints blur covers onto a page's canvas. Every spot is emptied before the first is painted, so none is made from another's words. */
export function paintMadeUpBlurs(ctx: CanvasRenderingContext2D, page: HTMLCanvasElement, covers: readonly BlurCover[], scale: number, trace?: ExportTrace): void {
  if (covers.length === 0) return;
  for (const cover of covers) emptyShape(ctx, shapeOn(cover, page, scale));
  const source = newCanvas(page.width, page.height);
  source.getContext('2d')!.drawImage(page, 0, 0);
  for (const cover of covers) {
    const { blurred, under, x, y } = madeUpBlur(source, cover, scale, { trace });
    ctx.drawImage(blurred, x, y);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.drawImage(under, x, y);
    ctx.restore();
    releaseCanvas(blurred);
    releaseCanvas(under);
  }
  releaseCanvas(source);
}

/** Whether a whiteout's colour would be read next to a blur, where the page still shows the words. `reach` in pixels. */
function besideBlur(whiteout: CoverShape, blurs: readonly CoverShape[], reach: number): boolean {
  return blurs.some(({ x, y, w, h }) => x < whiteout.x + whiteout.w + reach && x + w > whiteout.x - reach && y < whiteout.y + whiteout.h + reach && y + h > whiteout.y - reach);
}

/** How far around a whiteout its colour may have been read from, on any zoom, in points. */
const COLOUR_REACH_PT = 16;

/**
 * The page to read whiteouts' colours from, and which of `whiteouts` need theirs read again. Beside a blur the page still
 * shows the words, and their colour would be a trace of them, so it is read from a copy with the blurs on it.
 * Null where no whiteout is beside a blur. Release the copy.
 */
export function pageForColours(page: HTMLCanvasElement, whiteouts: readonly Cover[], blurs: readonly BlurCover[], scale: number): { copy: HTMLCanvasElement; again: Set<string> } | null {
  const places = blurs.map((blur) => shapeOn(blur, page, scale));
  const again = new Set(whiteouts.filter((el) => besideBlur(shapeOn(el, page, scale), places, COLOUR_REACH_PT * scale)).map(({ id }) => id));
  if (again.size === 0) return null;
  const copy = newCanvas(page.width, page.height);
  const ctx = contextOf(copy);
  ctx.drawImage(page, 0, 0);
  paintMadeUpBlurs(ctx, copy, blurs, scale);
  return { copy, again };
}
