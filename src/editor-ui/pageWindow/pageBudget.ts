import { pageRenderScale, bucketWidth } from '#editor/adapters/pdf/pageRenderScale.js';

/**
 * PDK-165: which pages a tool keeps drawn. A file whose pages all fit the budget keeps every page drawn. A longer one draws
 * the pages in view and their neighbours, keeps those already drawn while they fit, and lets go of the farthest first. A page let
 * go leaves a small soft copy, shown until it is drawn again (PagePaper.tsx), and the copies count against the limit too.
 */

/** The most memory drawn pages may take, set by Shlomi on 2026-12-20. The one number to tune. @testSeam */
export const MAX_DRAWN_PAGES_BYTES = 1024 ** 3;

/** Drawn pages may take this part of the device's memory, up to the limit above. */
const DEVICE_SHARE = 1 / 8;

/** Pages drawn before and after the ones on screen, so a scroll finds them ready. */
const NEIGHBOURS = 2;

/** Four bytes a pixel for the page itself, and about three for the decoded pictures pdf.js keeps with it (measured on a page that is one picture). */
const BYTES_PER_PIXEL = 7;

const GB = 1024 ** 3;

/** Where the browser does not say how much memory there is, a phone or tablet starts at most here. */
const HANDHELD_UNKNOWN_BYTES = MAX_DRAWN_PAGES_BYTES / 2;

/**
 * The limit a device starts with (pageLimit.ts lowers it where that proves too much). `memoryGb` is what the browser says,
 * rounded; Safari and Firefox say nothing, and then a computer starts at the full limit (Shlomi, 2026-12-20) and a phone
 * or tablet at half.
 */
export function drawnPagesBudget(memoryGb: number | undefined, handheld: boolean): number {
  if (!memoryGb || !(memoryGb > 0)) return handheld ? HANDHELD_UNKNOWN_BYTES : MAX_DRAWN_PAGES_BYTES;
  return Math.min(MAX_DRAWN_PAGES_BYTES, memoryGb * GB * DEVICE_SHARE);
}

interface PageSizePt { width: number; height: number }

/** One entry a page, undefined for a page whose size could not be read; empty until every page has been asked. */
export type PageSizesPt = readonly (PageSizePt | undefined)[];

type PageAt = { unitWidth: number; unitHeight: number; cssWidth: number; dpr: number };

/** The size in pixels of a page's drawing, as PdfPageCanvas makes it (a canvas keeps the whole part of a size). Sizes are the page's at scale 1. */
export function drawnPagePixels({ unitWidth, unitHeight, cssWidth, dpr }: PageAt): { width: number; height: number } {
  const scale = pageRenderScale({ unitWidth, unitHeight, cssWidth: bucketWidth(cssWidth), dpr });
  return { width: Math.trunc(unitWidth * scale), height: Math.trunc(unitHeight * scale) };
}

/** What one page costs while drawn at this width. */
export function drawnPageBytes(page: PageAt): number {
  const { width, height } = drawnPagePixels(page);
  return width * height * BYTES_PER_PIXEL;
}

/** Soft copies of the pages let go may take this part of the limit, all of them together. */
const COPIES_SHARE = 1 / 8;

/** The most pixels one soft copy has: an A4 page about 320 wide. */
const MAX_COPY_PIXELS = 320 * 453;

/** How many pixels a soft copy of a page gets, so that one of every page stays within their share. */
export function pageCopyPixels(count: number, limit: number): number {
  return Math.min(MAX_COPY_PIXELS, Math.floor((limit * COPIES_SHARE) / Math.max(1, count) / 4));
}

/** The pages on screen, first and last, from 0. */
export interface ShownPages { first: number; last: number }

export function pagesToDraw({ costs, count = costs?.length ?? 0, shown, drawn, limit }: {
  /** Each page's cost; null until the page sizes are known. */
  costs: readonly number[] | null;
  count?: number;
  shown: ShownPages;
  /** The pages already drawn, finished ones only: one still on its way gives way to the pages in view. */
  drawn: ReadonlySet<number>;
  limit: number;
}): ReadonlySet<number> {
  const keep = new Set<number>();
  const last = Math.min(count - 1, shown.last + NEIGHBOURS);
  for (let page = Math.max(0, shown.first - NEIGHBOURS); page <= last; page += 1) keep.add(page);
  if (!costs) return keep;
  if (costs.reduce((sum, cost) => sum + cost, 0) <= limit) return new Set(costs.keys());

  let spent = count * pageCopyPixels(count, limit) * 4;
  for (const page of keep) spent += costs[page];
  const distance = (page: number) => (page < shown.first ? shown.first - page : page - shown.last);
  const others = [...drawn].filter((page) => page < count && !keep.has(page)).sort((a, b) => distance(a) - distance(b));
  for (const page of others) {
    spent += costs[page];
    if (spent > limit) break;
    keep.add(page);
  }
  return keep;
}
