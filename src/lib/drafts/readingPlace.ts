/**
 * PDK-308: where the reader is in a document: a page (from 0) and how far down it, in page heights. Outside 0 to 1 it is
 * above or below the page. One is kept in the tab, for the document last read, so it outlives a reload and a tab the phone
 * closed, and goes with the tab. It never says which file it is for, only its size. It goes when a file is removed: at once on
 * the home page (useHomeRecents.ts), and in a tool as it opens with nothing saved, which is how Clear leaves it. Not in
 * draftRemoval.ts, which rides in the script every page loads.
 */
export interface ReadingPlace { page: number; at: number }

const KEY = 'pdkef:place';

export function writePlace(tool: string, size: number, place: ReadingPlace): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ tool, size, ...place }));
  } catch {
    // expected: blocked or full storage, so a reload opens the document at its first page
  }
}

export function readPlace(tool: string, size: number): ReadingPlace | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEY) ?? 'null');
    if (kept?.tool !== tool || kept.size !== size || !Number.isInteger(kept.page) || kept.page < 0 || !Number.isFinite(kept.at)) return null;
    return { page: kept.page, at: kept.at };
  } catch {
    // expected: blocked storage or a value that will not parse
    return null;
  }
}

/** Forgets the tool's place, for a tool that opens with nothing saved. */
export function forgetPlace(tool: string): void {
  try {
    if (JSON.parse(sessionStorage.getItem(KEY) ?? 'null')?.tool === tool) sessionStorage.removeItem(KEY);
  } catch {
    // expected: blocked storage holds no place, and one that will not parse is never used
  }
}
