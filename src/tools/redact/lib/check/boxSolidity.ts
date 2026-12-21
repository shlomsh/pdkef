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
 * Along a later mark's edge the two paints blend, so there a pixel may show as
 * much of each as its distance from the edge allows. A later blur excuses nothing: the export paints every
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
  /** The rows it can reach. */
  top: number;
  bottom: number;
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
  if (box.type !== 'blur') return { rgb: hexToRgb(box.color || defaultColorFor(box.type)), top, bottom, depthAt: inRect };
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
  const heights = points.map(([, py]) => py);
  return {
    rgb: hexToRgb(box.stroke.color),
    top: heights.reduce((a, b) => Math.min(a, b)) - radius,
    bottom: heights.reduce((a, b) => Math.max(a, b)) + radius,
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

/** Brightness, and the two measures of colour apart from it, as JPEG splits them. */
function toJpeg([r, g, b]: Rgb): Rgb {
  const level = 0.299 * r + 0.587 * g + 0.114 * b;
  return [level, 0.564 * (b - level), 0.713 * (r - level)];
}

/** Whether the pixel is what the marks over it leave there, `over` topmost first. */
function isPainted(image: PageImage, x: number, y: number, own: Rgb, over: readonly Paint[], insetPx: number, tolerance: number): boolean {
  const offset = (y * image.width + x) * 4;
  const colour: Rgb = [image.data[offset]!, image.data[offset + 1]!, image.data[offset + 2]!];
  // The marks whose edge runs through this pixel, down to the first one that covers it whole; bottom one first.
  const edges: { paint: Rgb; depth: number }[] = [];
  let base = own;
  for (const { rgb, depthAt } of over) {
    // A pixel's centre, since the marks are measured from the pixel grid's corners.
    const depth = depthAt(x + 0.5, y + 0.5);
    if (depth >= insetPx) { base = rgb; break; }
    if (depth > -insetPx) edges.unshift({ paint: toJpeg(rgb), depth });
  }
  if (edges.length === 0) return colour.every((value, channel) => Math.abs(value - base[channel]!) <= tolerance);

  const paints = [toJpeg(base), ...edges.map((edge) => edge.paint)];
  return toJpeg(colour).every((value, part) => {
    let low = paints[0]![part]!;
    let high = low;
    // Bottom up, each mark hides some of what is under it: none of it 2 px outside its edge, all of it 2 px inside, and
    // at the edge itself anything between.
    for (const { paint, depth } of edges) {
      const least = Math.max(0, depth / insetPx);
      const most = Math.min(1, 1 + depth / insetPx);
      const mix = (under: number, share: number) => under + (paint[part]! - under) * share;
      [low, high] = [Math.min(mix(low, least), mix(low, most)), Math.max(mix(high, least), mix(high, most))];
    }
    // JPEG keeps colour more coarsely than brightness, so it strays by a share of how far apart the paints' colours are.
    const parts = paints.map((paint) => paint[part]!);
    const room = part === 0 ? tolerance : tolerance / 2 + (Math.max(...parts) - Math.min(...parts)) / 4;
    return value >= low - room && value <= high + room;
  });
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
    const reaching = over.filter((paint) => py + 1 > paint.top - insetPx && py < paint.bottom + insetPx);
    for (let px = x0; px < x1; px++) {
      if (!isPainted(image, px, py, own, reaching, insetPx, tolerance)) return false;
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
