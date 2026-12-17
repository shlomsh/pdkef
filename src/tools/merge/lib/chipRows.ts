/**
 * How wide a phone's two rows of file chips are (Shlomi, 2026-12-17): the
 * chips, then the items after them (Add), packed into lines the way a
 * wrapping flex row packs them, take `rows` lines, never more. When they fit
 * the card the rows are the card's width; past that they are just wide
 * enough for `rows` lines, and the rows slide sideways. Pure, so the layout
 * code only measures and this decides.
 */
interface ChipRowsInput {
  /** Each chip's width, in order. */
  chips: number[];
  /** The widths of the items after the chips, in order. */
  after: number[];
  /** The card's content width; 0 before layout. */
  width: number;
  /** The gap between items on a line. */
  gap: number;
  rows: number;
}

/** The number of lines a wrapping row needs for these widths. */
function linesFor(widths: number[], width: number, gap: number): number {
  let lines = 0;
  let used = 0;
  for (const w of widths) {
    if (lines === 0 || used + gap + w > width) {
      lines += 1;
      used = w;
    } else {
      used += gap + w;
    }
  }
  return lines;
}

export function twoRowWidth({ chips, after, width, gap, rows }: ChipRowsInput): number {
  const widths = [...chips, ...after];
  if (chips.length === 0 || width <= 0 || linesFor(widths, width, gap) <= rows) return width;
  // The line count only falls as the width grows, so the narrowest width
  // that packs into `rows` lines is a binary search away.
  let low = width;
  let high = widths.reduce((sum, w) => sum + w + gap, 0);
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2);
    if (linesFor(widths, mid, gap) <= rows) high = mid;
    else low = mid;
  }
  return high;
}
