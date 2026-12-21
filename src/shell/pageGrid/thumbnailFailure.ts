import { readFailed } from '#lib/pdf/fileFailed.ts';

/** The error to report for a thumbnail that would not draw: the cause, with how big the file was (PDK-168). */
export const thumbnailFailure = (err: unknown, entry: { file: { size: number }; pageCount: number | null }) =>
  readFailed(err, { bytes: entry.file.size, pages: entry.pageCount ?? 0 });
