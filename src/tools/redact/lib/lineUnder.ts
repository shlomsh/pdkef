import { boxPixelRect, type PercentBox } from '#editor-ui/whiteout/pageColor.ts';

/**
 * How tall one line is of what a box covers, so a new blur can start from the size of the words and not of the box. It
 * looks at the drawn page alone, so a scan is measured the same way as typed text. No words are read.
 */
interface Pixels { width: number; height: number; data: ArrayLike<number> }

/** Words' ink times this is about the box a person draws around one line of them, which is what a strength is tuned on. */
const LINE_PER_INK = 1.9;
/** Letters leave paper between them. A band with more ink than this is a picture, and has no line to measure. */
const PICTURE_SHARE = 0.7;
/** How far from the paper a pixel must be to count as ink, and the share of a strip's busiest row a row of words has. */
const [INK, ROW_SHARE] = [24, 0.15];
/** Lines at least as tall as the answer hold this share of the ink: a stray rule holds less, a heading or a photo more. */
const TALL_SHARE = 0.2;

interface Band { top: number; bottom: number; ink: number; filled: number }

/** The runs of rows with ink in one strip. A slightly tilted scan keeps its lines apart in a strip, not across a page. */
function bandsIn({ data, width }: Pixels, from: number, to: number, height: number, paper: number): Band[] {
  const rows = new Float64Array(height);
  const filled = new Uint32Array(height);
  let busiest = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = from; x < to; x += 1) {
      const at = (y * width + x) * 4;
      const off = Math.abs(luma(data, at) - paper);
      if (off <= INK) continue;
      rows[y] += off;
      filled[y] += 1;
    }
    busiest = Math.max(busiest, rows[y]);
  }
  const bands: Band[] = [];
  let open: Band | null = null;
  for (let y = 0; y < height; y += 1) {
    if (rows[y] > busiest * ROW_SHARE) {
      if (!open) { open = { top: y, bottom: y, ink: 0, filled: 0 }; bands.push(open); }
      open.bottom = y + 1;
      open.ink += rows[y];
      open.filled += filled[y] / (to - from);
    } else open = null;
  }
  return bands;
}

const luma = (data: ArrayLike<number>, at: number) => 0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2];

function paperOf({ data }: Pixels): number {
  const counts = new Uint32Array(256);
  for (let at = 0; at < data.length; at += 4) counts[Math.round(luma(data, at))] += 1;
  return counts.indexOf(Math.max(...counts));
}

/** One line's height in pixels, or null where there is no ink. The box is the rows from `top` to `bottom`; past them is only looked at to see how tall a cut line really is. */
export function lineHeightIn(pixels: Pixels, top: number, bottom: number, strips: number): number | null {
  const { width, height } = pixels;
  const paper = paperOf(pixels);
  const lines: { height: number; ink: number }[] = [];
  for (let i = 0; i < strips; i += 1) {
    const strip = bandsIn(pixels, Math.round((i * width) / strips), Math.round(((i + 1) * width) / strips), height, paper);
    // A line the box only grazes is not what it hides.
    for (const band of strip) {
      const tall = band.bottom - band.top;
      const inside = Math.min(band.bottom, bottom) - Math.max(band.top, top);
      if (inside <= 0 || (inside * 2 < tall && inside * 2 < bottom - top)) continue;
      lines.push({ height: band.filled / tall > PICTURE_SHARE ? inside : tall * LINE_PER_INK, ink: band.ink });
    }
  }
  lines.sort((a, b) => b.height - a.height);
  const all = lines.reduce((sum, { ink }) => sum + ink, 0);
  let seen = 0;
  for (const line of lines) {
    seen += line.ink;
    if (seen >= all * TALL_SHARE) return line.height;
  }
  return null;
}

/** The widest picture worth reading, and a strip's width as a share of the page. */
const [READ_PX, STRIP_SHARE] = [600, 0.12];

/** One line's height under `box` as a percent of the page's height, or null where the page shows nothing to measure. */
export function lineHeightUnder(canvas: HTMLCanvasElement | null | undefined, box: PercentBox): number | null {
  if (!canvas?.width || !canvas.height) return null;
  const rect = boxPixelRect(box, canvas.width, canvas.height);
  if (!rect.width || !rect.height) return null;
  const from = Math.max(0, rect.y - rect.height);
  const to = Math.min(canvas.height, rect.y + 2 * rect.height);
  const small = document.createElement('canvas');
  small.width = Math.min(READ_PX, rect.width);
  small.height = to - from;
  const ctx = small.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, small.width, small.height);
  ctx.drawImage(canvas, rect.x, from, rect.width, to - from, 0, 0, small.width, small.height);
  const strips = Math.max(1, Math.round(rect.width / (STRIP_SHARE * canvas.width)));
  const line = lineHeightIn(ctx.getImageData(0, 0, small.width, small.height), rect.y - from, rect.y - from + rect.height, strips);
  small.width = 0;
  return line === null ? null : (line / canvas.height) * 100;
}
