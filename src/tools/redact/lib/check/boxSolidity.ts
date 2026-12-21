/**
 * RED-17: proves a saved Blackout or Whiteout box is one flat colour. Pure;
 * no DOM, no pdf.js import. The image is one rendered page (RGBA), boxes are
 * that page's boxes in page-percent units (see `types.ts`). A box's area is
 * inset on every side before checking, because an anti-aliased edge is
 * expected to blend with what is underneath; the inset margin is not.
 *
 * PDK-182: where a solid mark drawn later lies over the box, the pixel must be
 * that mark's colour, the topmost one's, and the box's own is wrong there: a
 * black box under a white stroke must not let black ink on white paper pass.
 * Along a later mark's edge the two paints blend, so there any mix of their
 * colours is right. A later blur excuses nothing: the export paints every
 * solid mark again after the blurs (`redact.js`).
 *
 * Blur boxes are never checked: RED-24's default strength is medium, and a
 * person who picked light chose it knowingly. There is no "solid enough"
 * verdict for a blur.
 */
import type { BoxSolidity, CheckBox } from './types.ts';

interface PageImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  /** Pixels per page point, for a brush stroke's width. */
  scale: number;
}

interface SolidityOptions {
  /** Pixels inset from each edge of the box before checking. */
  insetPx?: number;
  /** Max per-channel deviation from the fill colour still counted as solid. */
  tolerance?: number;
}

const DEFAULT_INSET_PX = 2;
const DEFAULT_TOLERANCE = 24;
/** The side of a tile in a stroke's lookup; a pixel is under one tile side from its tile's centre. */
const TILE_PX = 16;
/** Enough for the few marks that ever meet at one pixel. */
const MIX_STEPS = 16;

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function defaultColorFor(type: CheckBox['type']): string {
  return type === 'whiteout' ? '#ffffff' : '#000000';
}

type Rgb = [number, number, number];

/** A solid mark on the image: its colour, and how far a pixel is inside it (negative outside), in pixels; past `insetPx` inside, at least that far. */
interface Paint {
  rgb: Rgb;
  depthAt(x: number, y: number): number;
}

function rectOf(image: PageImage, box: CheckBox) {
  const x = (box.left / 100) * image.width;
  const y = (box.top / 100) * image.height;
  return { x, y, right: x + (box.width / 100) * image.width, bottom: y + (box.height / 100) * image.height };
}

function distanceToSegment(x: number, y: number, [ax, ay]: readonly [number, number], [bx, by]: readonly [number, number]): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** The solid paint a mark leaves; null for a blur, which never ends on top of a solid mark. */
function paintOf(image: PageImage, box: CheckBox, insetPx: number): Paint | null {
  const { x: left, y: top, right, bottom } = rectOf(image, box);
  const inRect = (x: number, y: number) => Math.min(x - left, right - x, y - top, bottom - y);
  if (box.type !== 'blur') return { rgb: hexToRgb(box.color || defaultColorFor(box.type)), depthAt: inRect };
  if (!box.stroke || box.stroke.points.length === 0) return null;
  const points = box.stroke.points.map(([px, py]) => [(px / 100) * image.width, (py / 100) * image.height] as const);
  const radius = (box.stroke.sizePt * image.scale) / 2;
  const depthOf = (index: number, x: number, y: number) => radius - distanceToSegment(x, y, points[Math.max(0, index - 1)]!, points[index]!);
  // The segments that can reach each tile of the page, found the first time a pixel in it is asked about, so a long
  // scribble costs a pixel the few segments near it and not all of them.
  const columns = Math.ceil(image.width / TILE_PX);
  const tiles: number[][] = [];
  const near = (x: number, y: number) => {
    const column = Math.floor(x / TILE_PX);
    const row = Math.floor(y / TILE_PX);
    return tiles[row * columns + column] ??= points.flatMap((_, index) =>
      (depthOf(index, (column + 0.5) * TILE_PX, (row + 0.5) * TILE_PX) >= -insetPx - TILE_PX ? [index] : []));
  };
  return {
    rgb: hexToRgb(box.stroke.color),
    // Round caps and joins at the brush's width, as the export strokes it.
    depthAt: (x, y) => {
      let depth = -Infinity;
      for (const index of near(x, y)) {
        depth = Math.max(depth, depthOf(index, x, y));
        if (depth > insetPx) break;
      }
      return depth;
    },
  };
}

/** The mix of `paints` nearest to `colour`: steps towards whichever paint brings it closer. Exact for two paints. */
function nearestMix(colour: Rgb, paints: readonly Rgb[]): Rgb {
  const dot = (a: Rgb, b: Rgb) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const minus = (a: Rgb, b: Rgb): Rgb => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  let mix = paints[0]!;
  for (let step = 0; step < MIX_STEPS; step += 1) {
    const missing = minus(colour, mix);
    const towards = paints.map((paint) => minus(paint, mix)).reduce((best, next) => (dot(next, missing) > dot(best, missing) ? next : best));
    const gain = dot(towards, missing);
    if (gain <= 0) break;
    const share = Math.min(1, gain / dot(towards, towards));
    mix = [mix[0] + share * towards[0], mix[1] + share * towards[1], mix[2] + share * towards[2]];
  }
  return mix;
}

/** Brightness, and the colour apart from it, as JPEG splits them. */
const brightness = ([r, g, b]: Rgb) => 0.299 * r + 0.587 * g + 0.114 * b;
const hueOf = (rgb: Rgb): Rgb => [0, 0.564 * (rgb[2] - brightness(rgb)), 0.713 * (rgb[0] - brightness(rgb))];

/**
 * Whether `colour` is a blend of `paints` as the saved page's JPEG keeps one. It stores colour more coarsely than
 * brightness, so along an edge the two blend by different amounts and each is judged by itself, the colour with twice
 * the room (between saturated paints, such as red and yellow, it strays up to about 35).
 */
function isBlend(colour: Rgb, paints: readonly Rgb[], tolerance: number): boolean {
  const levels = paints.map(brightness);
  const level = brightness(colour);
  if (level < Math.min(...levels) - tolerance || level > Math.max(...levels) + tolerance) return false;
  const hue = hueOf(colour);
  const mix = nearestMix(hue, paints.map(hueOf));
  return Math.abs(hue[1] - mix[1]) <= 2 * tolerance && Math.abs(hue[2] - mix[2]) <= 2 * tolerance;
}

/** Whether the pixel is the topmost mark's colour, or a mix of the marks that meet there. */
function isPainted(image: PageImage, x: number, y: number, own: Rgb, over: readonly Paint[], insetPx: number, tolerance: number): boolean {
  const offset = (y * image.width + x) * 4;
  const colour: Rgb = [image.data[offset]!, image.data[offset + 1]!, image.data[offset + 2]!];
  const isNear = (rgb: Rgb) => colour.every((value, channel) => Math.abs(value - rgb[channel]!) <= tolerance);
  // The marks whose edge runs through this pixel, down to the first one that covers it whole.
  const meeting: Rgb[] = [];
  let base = own;
  for (const { rgb, depthAt } of over) {
    // A pixel's centre, since the marks are measured from the pixel grid's corners.
    const depth = depthAt(x + 0.5, y + 0.5);
    if (depth > insetPx) { base = rgb; break; }
    if (depth >= -insetPx) meeting.push(rgb);
  }
  return isNear(base) || (meeting.length > 0 && isBlend(colour, [base, ...meeting], tolerance));
}

/** Checks one box's inset area against every pixel in `image`. `over` is the solid paint drawn after it, topmost first. */
function checkBox(image: PageImage, box: CheckBox, over: readonly Paint[], insetPx: number, tolerance: number): boolean {
  const own = hexToRgb(box.color || defaultColorFor(box.type));
  const { x, y, right, bottom } = rectOf(image, box);
  const x0 = Math.max(0, Math.round(x + insetPx));
  const y0 = Math.max(0, Math.round(y + insetPx));
  const x1 = Math.min(image.width, Math.round(right - insetPx));
  const y1 = Math.min(image.height, Math.round(bottom - insetPx));

  for (let py = y0; py < y1; py++) {
    for (let px = x0; px < x1; px++) {
      if (!isPainted(image, px, py, own, over, insetPx, tolerance)) return false;
    }
  }
  return true;
}

/** Checks every blackout/whiteout box in `boxes`, given in the order they were
 * drawn, against `image`. Blur boxes get no entry. `boxIndex` is the index into `boxes` as passed in. */
export function boxSolidity(image: PageImage, boxes: CheckBox[], options?: SolidityOptions): BoxSolidity[] {
  const insetPx = options?.insetPx ?? DEFAULT_INSET_PX;
  const tolerance = options?.tolerance ?? DEFAULT_TOLERANCE;

  const paints = boxes.map((box) => paintOf(image, box, insetPx));
  const results: BoxSolidity[] = [];
  boxes.forEach((box, boxIndex) => {
    if (box.type === 'blur') return;
    const over = paints.slice(boxIndex + 1).filter((paint) => paint !== null).reverse();
    results.push({ boxIndex, solid: checkBox(image, box, over, insetPx, tolerance) });
  });
  return results;
}
