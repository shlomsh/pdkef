import type { ReadingPlace } from '#lib/drafts/readingPlace.ts';

type PageBox = { top: number; height: number };

/** The place at `line`, a height on screen; null with no page. */
export function placeAt(pages: readonly PageBox[], line: number): ReadingPlace | null {
  if (pages.length === 0) return null;
  const below = pages.findIndex(({ top, height }) => top + height > line);
  const page = below === -1 ? pages.length - 1 : below;
  const { top, height } = pages[page];
  return height > 0 ? { page, at: (line - top) / height } : null;
}

/** How far to scroll to bring a place back to `line`; null while its page is not there. */
export function offsetOf(pages: readonly PageBox[], { page, at }: ReadingPlace, line: number): number | null {
  const box = pages[page];
  return box && box.height > 0 ? box.top + at * box.height - line : null;
}
