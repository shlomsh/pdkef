import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';

type Entry = { file: { size: number }; pageCount: number | null };

const factsOf = (entry: Entry, pageIndex: number) => ({ bytes: entry.file.size, pages: known(entry.pageCount), page: pageIndex + 1 });

/** The error to report for a page that would not draw: the job, the cause, and which page of how big a file (PDK-168). */
export const thumbnailFailure = (job: string, err: unknown, entry: Entry, pageIndex: number) =>
  documentFailed(job, err, factsOf(entry, pageIndex));

/** A thumbnail that has not drawn after half a minute: the pages queued behind it wait for it. */
export class ThumbnailDrawStalled extends DocumentError {
  declare readonly limitMs: number;

  constructor(tool: string, entry: Entry, pageIndex: number) {
    super(`${tool}DrawThumbnailStalled`, 'drawing a page thumbnail is taking longer than expected', factsOf(entry, pageIndex), { limitMs: 30_000 });
  }
}
