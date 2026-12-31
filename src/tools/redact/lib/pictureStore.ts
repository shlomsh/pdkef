/** A covered page as the save writes it: its marks are already in the pixels. */
export interface PagePicture { jpeg: Uint8Array; width: number; height: number }

/**
 * Everything about a page's marks that could change its picture, as one text to compare whole (PDK-301). Only what ties
 * a mark to others is left out, by name, so a property added later counts until somebody decides it does not. The order
 * counts, since later marks lie on earlier ones. `colours`: what the save read for whiteouts that had none (unreadColour.ts).
 */
export function marksKey<T extends { id: string }>(marks: readonly T[], colours?: ReadonlyMap<string, string>): string {
  return JSON.stringify(marks.map((mark) => {
    const { id, repeatGroupId: _group, findSetId: _set, ...look } = mark as T & Record<string, unknown>;
    const color = colours?.get(id) ?? look.color;
    return Object.entries({ ...look, color }).sort(([a], [b]) => (a < b ? -1 : 1));
  }));
}

/** What ties a mark to others, and draws nothing. */
const LINKS: ReadonlySet<string> = new Set(['id', 'repeatGroupId', 'findSetId']);

/** Whether two values hold the same all the way down. A property that is there and undefined is one that is not there. */
function same(a: unknown, b: unknown, skip?: ReadonlySet<string>): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [left, right] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((key) => skip?.has(key) || same(left[key], right[key]));
}

/**
 * Whether a picture drawn from the first marks shows the second. Asked just before a kept picture goes into a file, of the marks
 * themselves and never of their `marksKey`, so a mistake in the key is caught: nothing else would notice a Blur that is missing.
 */
export const sameMarks = (drawnFrom: readonly object[], now: readonly object[]): boolean =>
  drawnFrom.length === now.length && drawnFrom.every((mark, i) => same(mark, now[i], LINKS));

/** A picture as it is kept: with a copy of the marks it was drawn from, and whether it was drawn ahead of any save. */
interface KeptPicture { picture: PagePicture; drawnFrom: readonly object[]; ahead: boolean }

/**
 * The pictures of covered pages, kept from one save to the next while the file is open. A page is given back only for the
 * very same bytes (the same object, never merely equal) and the very same marks; anything else is drawn again. A wrong
 * answer here would save a page without its latest mark, so when in doubt it has nothing. The check of the saved copy
 * runs on every save all the same, and a copy it doubts empties the store (useRedactExport.ts). A save with deletions
 * reuses nothing: the file it draws from is new each time (applyPageEdits.js).
 */
export interface PictureStore {
  /** A save of `source` begins, with marks on `pages`. Pictures of other bytes, and of pages with no marks now, go. */
  open(source: object, pages: Iterable<number>): void;
  take(page: number, marks: string): KeptPicture | undefined;
  /** The marks on pages that would have to be drawn if `source` were saved now. */
  missing<T extends { id: string; pageIndex: number }>(source: object, marks: readonly T[]): T[];
  /** Ignored for any source but the one last opened. `colours`: as for `marksKey`. */
  keep<T extends { id: string }>(source: object, page: number, marks: readonly T[], picture: PagePicture, how?: { colours?: ReadonlyMap<string, string>; ahead?: boolean }): void;
  /** Lets go of one page's picture, or of every one drawn ahead. */
  drop(which: number | 'ahead'): void;
  clear(): void;
  /** For good: its file is gone, and a save of it still on its way leaves nothing behind. */
  close(): void;
}

/** `limit`: the most bytes the pictures may take. What does not fit is not kept. `onKept` is told how many they take now. */
export function createPictureStore(limit: number, onKept?: (bytes: number) => void): PictureStore {
  let from: object | null = null;
  let closed = false;
  let kept = new Map<number, KeptPicture & { marks: string }>();
  const clear = () => { from = null; kept = new Map(); };
  const take = (page: number, marks: string) => {
    const entry = kept.get(page);
    return entry?.marks === marks ? entry : undefined;
  };
  return {
    open(source, pages) {
      if (closed) return;
      if (source !== from) clear();
      from = source;
      const marked = new Set(pages);
      for (const page of kept.keys()) if (!marked.has(page)) kept.delete(page);
    },
    take,
    missing(source, marks) {
      if (source !== from) return [...marks];
      const pages = new Set(marks.map(({ pageIndex }) => pageIndex));
      for (const page of pages) if (take(page, marksKey(marks.filter((mark) => mark.pageIndex === page)))) pages.delete(page);
      return marks.filter(({ pageIndex }) => pages.has(pageIndex));
    },
    keep(source, page, marks, picture, { colours, ahead = false } = {}) {
      if (source !== from) return;
      kept.delete(page);
      let bytes = picture.jpeg.byteLength;
      for (const other of kept.values()) bytes += other.picture.jpeg.byteLength;
      if (bytes > limit) return;
      // A copy, so that nothing done to the marks later can reach it.
      const drawnFrom = structuredClone(marks.map((mark) => (colours?.has(mark.id) ? { ...mark, color: colours.get(mark.id) } : mark)));
      kept.set(page, { marks: marksKey(marks, colours), picture, drawnFrom, ahead });
      onKept?.(bytes);
    },
    drop(which) {
      for (const [page, { ahead }] of kept) if (which === 'ahead' ? ahead : page === which) kept.delete(page);
    },
    clear,
    close() { closed = true; clear(); },
  };
}
