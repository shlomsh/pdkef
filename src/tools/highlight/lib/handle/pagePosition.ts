/**
 * Where the page handle stands (PageHandle.tsx). Positions are pages, not pixels: 2.5 is half way from the top of page 3 to
 * the top of page 4 (from 0), so every page gets the same stretch of the track however tall it is.
 */
export interface Book {
  count: number;
  /** The scroll that puts a page's top at the top of the reading area. Read as needed: it measures the page. */
  topOf: (page: number) => number;
  /** The furthest the document scrolls for its pages. The last pages may not reach the top by then. */
  end: number;
}

/** The page position a scroll shows. */
export function positionAt(scroll: number, { count, topOf, end }: Book): number {
  if (count < 2) return 0;
  if (scroll >= end) return count - 1;
  // The last page whose top the scroll has reached.
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (topOf(middle) <= scroll) low = middle;
    else high = middle - 1;
  }
  if (low === count - 1) return low;
  const top = topOf(low);
  const next = Math.min(topOf(low + 1), end);
  return next > top ? low + Math.min(1, Math.max(0, (scroll - top) / (next - top))) : low;
}

/** The scroll that shows a page position. */
export function scrollFor(position: number, { count, topOf, end }: Book): number {
  const at = Math.min(count - 1, Math.max(0, position));
  const page = Math.floor(at);
  if (page === count - 1) return Math.min(topOf(page), end);
  const top = Math.min(topOf(page), end);
  return top + (Math.min(topOf(page + 1), end) - top) * (at - page);
}

/** Ticks closer than this part of the track cannot be told apart. */
const TICK_STEP = 0.01;

/** Where along the track (0 to 1) the marked pages stand. */
export function tickPlaces(pages: Iterable<number>, count: number): number[] {
  const places: number[] = [];
  for (const page of [...new Set(pages)].sort((a, b) => a - b)) {
    if (page < 0 || page >= count || count < 2) continue;
    const place = page / (count - 1);
    if (!places.length || place - places[places.length - 1] >= TICK_STEP) places.push(place);
  }
  return places;
}
