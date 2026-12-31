export type HeavyVerdict = 'compress' | 'split';

// Starting values, to tune on a real phone.
/** Saving holds about five copies: the file, the worker's, pdf-lib's document, the output, its Blob. */
const FILE_COPIES = 5;
/** After the browser killed the tab with a file open, a file this big or this long counts as heavy. */
const KILLED_BYTES = 10 * 1024 * 1024;
const KILLED_PAGES = 50;
/** From this many bytes a page on, the pages are pictures, which Compress can make lighter. */
const PICTURE_BYTES_PER_PAGE = 100 * 1024;

interface HeavyInput {
  bytes: number;
  pages: number;
  /** The most memory drawn pages may take on this device. */
  limitBytes: number;
  /** The browser killed the tab with a file open last time. */
  killed: boolean;
}

/** What would make a file that is heavy for this device lighter to read, or null when it is not heavy. */
export function heavyFile({ bytes, pages, limitBytes, killed }: HeavyInput): HeavyVerdict | null {
  if (pages < 1) return null;
  const heavy = bytes * FILE_COPIES > limitBytes || (killed && (bytes >= KILLED_BYTES || pages >= KILLED_PAGES));
  if (!heavy) return null;
  return pages === 1 || bytes / pages >= PICTURE_BYTES_PER_PAGE ? 'compress' : 'split';
}
