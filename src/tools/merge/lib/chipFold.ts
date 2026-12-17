/**
 * How many file chips a phone shows before "+N more" (Shlomi, 2026-12-17):
 * the chips, then "+N more" when some are folded, then the items that follow
 * them (Add files, Download), packed into lines the way a wrapping flex row
 * packs them, may take `rows` lines at most. Pure, so the layout code only
 * measures and this decides.
 */
interface ChipFoldInput {
  /** Each chip's width, in order. */
  chips: number[];
  /** The "+N more" chip's width. */
  more: number;
  /** The widths of the items after the chips, in order. */
  after: number[];
  /** The row's content width; 0 before layout. */
  width: number;
  /** The gap between items, on a line and between lines alike. */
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

export function visibleChipCount({ chips, more, after, width, gap, rows }: ChipFoldInput): number {
  if (chips.length === 0 || width <= 0) return chips.length;
  if (linesFor([...chips, ...after], width, gap) <= rows) return chips.length;
  for (let shown = chips.length - 1; shown > 1; shown -= 1) {
    if (linesFor([...chips.slice(0, shown), more, ...after], width, gap) <= rows) return shown;
  }
  return 1;
}
