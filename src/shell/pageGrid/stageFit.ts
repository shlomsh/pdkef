/* MERGE-24: on desktop the page cells grow to fill the stage instead of a
   fixed 104px. Pure arithmetic only; useStageFit.ts does the DOM measuring. */

/* One grid item the pages occupy: 1 column per portrait page, 2 per landscape
   or rotated page; `breakBefore` for a page that starts a fresh row (the first
   page of a run under a full-width caption). */
export interface FitItem {
  span: 1 | 2;
  breakBefore: boolean;
}

export interface StageFitInput {
  items: FitItem[];
  /** The grid's content width, px. */
  width: number;
  /** Px from the grid's content top to the card's first-screen floor. */
  height: number;
  gap: number;
  /** Px under each thumbnail: the cell's flex gap plus the page number line. */
  labelHeight: number;
  /** Thumbnail width / height. */
  ratio: number;
  min: number;
  max: number;
}

/* The columns `repeat(auto-fill, <cell>px)` makes in this width. Infinity
   before the grid has a width, so every page keeps its own span. */
export function columnsFor(width: number, cell: number, gap: number): number {
  return width > 0 ? Math.max(1, Math.floor((width + gap) / (cell + gap))) : Infinity;
}

/* The items placed as the grid auto-places them: in order, `breakBefore` on a
   fresh row. A landscape page with one column left in a row that also holds a
   portrait takes that column (drawn smaller, still whole) rather than leave it
   empty. A row of only landscape pages wraps instead, so a deck of slides stays
   one size with the same margin on every row. */
function pack(items: FitItem[], columns: number): { spans: (1 | 2)[]; rows: number } {
  let rows = 0;
  let used = columns;
  let hasPortrait = false;
  const spans = items.map(({ span, breakBefore }) => {
    let width = Math.min(span, columns) as 1 | 2;
    if (!breakBefore && hasPortrait && width === 2 && columns - used === 1) width = 1;
    if (breakBefore || rows === 0 || used + width > columns) {
      rows += 1;
      used = 0;
      hasPortrait = false;
    }
    used += width;
    hasPortrait ||= span === 1;
    return width;
  });
  return { spans, rows };
}

/* The columns each item is rendered across: what the grid is given and what
   the fit counts, so the two cannot disagree. */
export const spansFor = (items: FitItem[], columns: number): (1 | 2)[] => pack(items, columns).spans;

export const rowsFor = (items: FitItem[], columns: number): number => pack(items, columns).rows;

/* The widest cell (capped at `max`) whose rows all fit above the floor. Tries
   one column count at a time, fewest columns first, so the first fit is the
   biggest; a set too big for even `min` keeps `min` and scrolls. */
export function fitCellWidth({ items, width, height, gap, labelHeight, ratio, min, max }: StageFitInput): number {
  if (width <= 0 || height <= 0) return min;
  const units = items.reduce((sum, item) => sum + item.span, 0);
  for (let columns = 1; columns <= units; columns += 1) {
    const cell = Math.min(max, (width - (columns - 1) * gap) / columns);
    if (cell < min) break;
    // A capped or floored cell can leave room for more columns than asked for.
    const rows = rowsFor(items, columnsFor(width, Math.floor(cell), gap));
    if (rows * (cell / ratio + labelHeight) + (rows - 1) * gap <= height) return Math.floor(cell);
  }
  return min;
}

const RASTER_STEPS = [150, 240, 320, 400, 480];

/* The smallest raster step that stays sharp at this cell width and screen
   density (density capped at 2). Steps, not exact widths, so a cell growing a
   few pixels never re-renders a page. At the floor cell the raster stays at the
   first step whatever the density, as before the fit; larger steps only apply
   once the cell is bigger, which only happens with few pages. */
export function rasterWidthFor(cellWidth: number, devicePixelRatio: number, floorCell = 104): number {
  if (cellWidth <= floorCell) return RASTER_STEPS[0];
  const target = cellWidth * Math.min(devicePixelRatio, 2);
  return RASTER_STEPS.find((step) => step >= target) ?? RASTER_STEPS[RASTER_STEPS.length - 1];
}

/* The raster width for one page: a span-2 page is a box of two cells and the
   gap between them, so it needs the step for that width. At the floor cell a
   portrait page stays at the first step, as rasterWidthFor says. */
export function rasterWidthForItem(cell: number, span: 1 | 2, gap: number, devicePixelRatio: number): number {
  return rasterWidthFor(span === 2 ? 2 * cell + gap : cell, devicePixelRatio);
}

/* A safety cap, not the usual way out: page sizes are read for every page, so the fit settles
   when that read ends. It was 400ms while aspects only came from thumbnails near the viewport;
   a slow device took longer than that to boot pdf.js, and the refit that followed shifted the
   grid (DEBT-65, 0.05). */
export const FIT_PATIENCE_MS = 3000;

/* MERGE-24 (2026-10-23, every width 2026-10-24): whether the page grid may show. Page aspects
   arrive after the PDFs are inspected, and each one can change a span and so the
   fitted cell, so a grid shown earlier shifts twice. It shows once every page's
   aspect is known and the cell is measured for them, or once the page-size read
   has ended (`probing` false: an unreadable file never reports sizes) or after
   the patience runs out. */
export function fitSettled(input: { known: number; total: number; elapsed: number; measured: boolean; probing?: boolean }): boolean {
  if (input.total <= 0) return false;
  if (input.elapsed >= FIT_PATIENCE_MS) return true;
  return input.measured && (input.known >= input.total || input.probing === false);
}

interface CellBoxInput {
  /** The un-rotated page's width over height, once its thumbnail has rendered. */
  aspect: number | null | undefined;
  rotated90: boolean;
  landscape: boolean;
  span: 1 | 2;
  base: { w: number; h: number };
}

/* The box a page is drawn in, as the cell's CSS variables. Review P1/D2: every
   cell keeps the same height so rows stay level, and a landscape page takes a
   landscape width for that height, across two columns. Before a thumbnail has
   rendered it falls back to the portrait box's own ratio. Squeezed into one
   column (`spansFor`, where two would leave a hole), the box takes the page's
   own shape at the column's width and stands on the row's baseline. */
export function cellBox({ aspect, rotated90, landscape, span, base }: CellBoxInput): Record<string, string | undefined> {
  const upright = aspect ?? null;
  const displayed = upright === null ? base.h / base.w : rotated90 ? 1 / upright : upright;
  const squeezed = landscape && span === 1;
  const height = squeezed ? Math.round(base.w / displayed) : base.h;
  return {
    '--cell-w': `${landscape && !squeezed ? Math.round(base.h * displayed) : base.w}px`,
    '--cell-h': `${height}px`,
    '--cell-lift': squeezed ? `${base.h - height}px` : undefined,
    gridColumn: span === 2 ? 'span 2' : undefined,
  };
}
