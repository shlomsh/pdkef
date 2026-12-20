import { pageRenderScale, bucketWidth } from '#editor/adapters/pdf/pageRenderScale.js';

/**
 * PDK-165: which pages Redact keeps drawn. A file whose pages all fit the budget keeps every page drawn. A longer one draws
 * the pages in view and their neighbours, keeps those already drawn while they fit, and lets go of the farthest first.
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

/** The budget for a device. `memoryGb` is what the browser says, rounded; Safari and Firefox say nothing. */
export function drawnPagesBudget(memoryGb: number | undefined): number {
  if (!memoryGb || !(memoryGb > 0)) return MAX_DRAWN_PAGES_BYTES / 2;
  return Math.min(MAX_DRAWN_PAGES_BYTES, memoryGb * GB * DEVICE_SHARE);
}

/** What one page costs while drawn at this width. Sizes are the page's at scale 1. */
export function drawnPageBytes({ unitWidth, unitHeight, cssWidth, dpr }: { unitWidth: number; unitHeight: number; cssWidth: number; dpr: number }): number {
  const scale = pageRenderScale({ unitWidth, unitHeight, cssWidth: bucketWidth(cssWidth), dpr });
  return unitWidth * scale * unitHeight * scale * BYTES_PER_PIXEL;
}

/** The pages on screen, first and last, from 0. */
export interface ShownPages { first: number; last: number }

export function pagesToDraw({ costs, count = costs?.length ?? 0, shown, drawn, budget }: {
  /** Each page's cost; null until the page sizes are known. */
  costs: readonly number[] | null;
  count?: number;
  shown: ShownPages;
  drawn: ReadonlySet<number>;
  budget: number;
}): ReadonlySet<number> {
  const keep = new Set<number>();
  const last = Math.min(count - 1, shown.last + NEIGHBOURS);
  for (let page = Math.max(0, shown.first - NEIGHBOURS); page <= last; page += 1) keep.add(page);
  if (!costs) return keep;
  if (costs.reduce((sum, cost) => sum + cost, 0) <= budget) return new Set(costs.keys());

  let spent = 0;
  for (const page of keep) spent += costs[page];
  const distance = (page: number) => (page < shown.first ? shown.first - page : page - shown.last);
  const others = [...drawn].filter((page) => page < count && !keep.has(page)).sort((a, b) => distance(a) - distance(b));
  for (const page of others) {
    spent += costs[page];
    if (spent > budget) break;
    keep.add(page);
  }
  return keep;
}
