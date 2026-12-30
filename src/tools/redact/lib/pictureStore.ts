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
  take(page: number, marks: string): PagePicture | undefined;
  /** The marks on pages that would have to be drawn if `source` were saved now. */
  missing<T extends { id: string; pageIndex: number }>(source: object, marks: readonly T[]): T[];
  /** Ignored for any source but the one last opened. */
  keep(source: object, page: number, marks: string, picture: PagePicture): void;
  clear(): void;
  /** For good: its file is gone, and a save of it still on its way leaves nothing behind. */
  close(): void;
}

/** `limit`: the most bytes the pictures may take. What does not fit is not kept. */
export function createPictureStore(limit: number): PictureStore {
  let from: object | null = null;
  let closed = false;
  let kept = new Map<number, { marks: string; picture: PagePicture }>();
  const clear = () => { from = null; kept = new Map(); };
  const take = (page: number, marks: string) => {
    const entry = kept.get(page);
    return entry?.marks === marks ? entry.picture : undefined;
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
    keep(source, page, marks, picture) {
      if (source !== from) return;
      kept.delete(page);
      let bytes = picture.jpeg.byteLength;
      for (const other of kept.values()) bytes += other.picture.jpeg.byteLength;
      if (bytes <= limit) kept.set(page, { marks, picture });
    },
    clear,
    close() { closed = true; clear(); },
  };
}
