import { boxPixelRect, type PercentBox } from '#editor-ui/whiteout/pageColor.ts';

/**
 * The height a blur's strength is a share of, from the size of the words a box covers and not of the box. It
 * looks at the drawn page alone, so a scan is measured the same way as typed text. No words are read.
 */
interface Pixels { width: number; height: number; data: ArrayLike<number> }

/**
 * The words' ink times this is what their blur's strength is a share of. A suggested start, not an answer: the slider is
 * there to change it. Set by test readers (2026-12-29) on 46 kinds of text, 7pt to 64pt: at 3.2 a vision model still read
 * four of them, at 3.7 one sentence in three rounds, and more turns large words into a flat wash.
 */
const BASIS_PER_INK = 3.7;
/** Letters leave paper between them. A band with more ink than this is a picture, and has no line to measure. */
const PICTURE_SHARE = 0.7;
/** Taller than this share of the page, 63pt on Letter, is a picture too and not a line of words. */
const TALLEST_SHARE = 0.08;
/** Words stand on paper: less of one even colour than this is a picture. */
const PAPER_SHARE = 0.6;
/** How far from the paper a pixel must be to count as ink, and the share of a strip's busiest row a row of words has. */
const [INK, ROW_SHARE] = [24, 0.15];
/** Lines at least as tall as the answer hold this share of the ink: a stray rule holds less, a heading or a photo more. */
const TALL_SHARE = 0.2;
const [RULE_SHARE, RULE_ROW_SHARE] = [0.75, 0.9];
const STEM_SHARE = 0.03;

interface Band { top: number; bottom: number; ink: number; filled: number }

/** The runs of rows with ink in one strip. A slightly tilted scan keeps its lines apart in a strip, not across a page. */
function bandsIn(pixels: Pixels, from: number, to: number, paper: number): Band[] {
  const { data, width, height } = pixels;
  const rows = new Float64Array(height);
  const filled = new Uint32Array(height);
  let busiest = 0;
  const columns = [];
  for (let x = from; x < to; x += 1) if (!isRule(pixels, x, paper)) columns.push(x);
  for (let y = 0; y < height; y += 1) {
    for (const x of columns) {
      const at = (y * width + x) * 4;
      const off = Math.abs(luma(data, at) - paper);
      if (off <= INK) continue;
      rows[y] += off;
      filled[y] += 1;
    }
    // A line ruled across is no row of words, and would make the words look faint beside it.
    if (filled[y] > columns.length * RULE_ROW_SHARE) rows[y] = filled[y] = 0;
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
  // Capitals and stems hold little ink: a line reaches up as far as they do, and stops at the line above. Tails below it are
  // left out, so a name with a "y" is no larger than a number of the same type size.
  const faint = busiest * STEM_SHARE;
  bands.forEach((band, i) => {
    const above = bands[i - 1]?.bottom ?? 0;
    while (band.top > above && rows[band.top - 1] > faint) band.top -= 1;
  });
  return bands;
}

/** Whether a column is the upright line of a table or a form: ink nearly from top to bottom, taller than any letter gets here. */
function isRule({ data, width, height }: Pixels, x: number, paper: number): boolean {
  let ink = 0;
  for (let y = 0; y < height; y += 1) if (Math.abs(luma(data, (y * width + x) * 4) - paper) > INK) ink += 1;
  return ink > height * RULE_SHARE;
}

const luma = (data: ArrayLike<number>, at: number) => 0.3 * data[at] + 0.59 * data[at + 1] + 0.11 * data[at + 2];

/** The brightness of the paper, or null where no colour is common enough to be one. */
function paperOf({ data }: Pixels): number | null {
  const counts = new Uint32Array(256);
  for (let at = 0; at < data.length; at += 4) counts[Math.round(luma(data, at))] += 1;
  const paper = counts.indexOf(Math.max(...counts));
  const alike = counts.slice(Math.max(0, paper - INK), paper + INK + 1).reduce((sum, n) => sum + n, 0);
  return alike * 4 >= data.length * PAPER_SHARE ? paper : null;
}

/** The basis in pixels, or null where there are no words to measure. The box is the rows from `top` to `bottom`; past them is only looked at to see how tall a cut line really is. */
function basisIn(pixels: Pixels, top: number, bottom: number, strips: number, tallest: number): number | null {
  const { width } = pixels;
  const paper = paperOf(pixels);
  if (paper === null) return null;
  const lines: { height: number; ink: number }[] = [];
  for (let i = 0; i < strips; i += 1) {
    const strip = bandsIn(pixels, Math.round((i * width) / strips), Math.round(((i + 1) * width) / strips), paper);
    // A line the box only grazes is not what it hides.
    for (const band of strip) {
      const tall = band.bottom - band.top;
      const inside = Math.min(band.bottom, bottom) - Math.max(band.top, top);
      if (inside <= 0 || (inside * 2 < tall && inside * 2 < bottom - top)) continue;
      lines.push({ height: tall > tallest || band.filled / tall > PICTURE_SHARE ? inside : tall * BASIS_PER_INK, ink: band.ink });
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

/** A basis is at most twice the box, so a face mistaken for a letter is no fog; a box smaller than the letters may reach this percent of the page, 60pt on Letter. */
const SMALL_BOX_CAP = 12;
/** The widest picture worth reading, and a strip's width as a share of the page. */
const [READ_PX, STRIP_SHARE] = [600, 0.12];

/** The basis for a blur over `box` as a percent of the page's height, or null where the page shows nothing to measure. */
export function blurBasisUnder(canvas: HTMLCanvasElement | null | undefined, box: PercentBox): number | null {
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
  const line = basisIn(ctx.getImageData(0, 0, small.width, small.height), rect.y - from, rect.y - from + rect.height, strips, canvas.height * TALLEST_SHARE);
  small.width = 0;
  return line === null ? null : Math.min((line / canvas.height) * 100, Math.max(3 * box.height, SMALL_BOX_CAP));
}
