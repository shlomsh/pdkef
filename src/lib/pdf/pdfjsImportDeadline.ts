/**
 * A time limit on pdf.js's own code arriving, for the tools that open a file with pdf.js under `withDeadline`
 * (PDK-170 follow-up). Their limit covered only the parse, so a stuck download of pdf.js hung with nothing on screen
 * and nothing reported. This one fails the same way their parse does, as `PdfOpenTimedOut`, at `stage=pdfjs_import`,
 * with what the network was doing. A limit of its own, not one around import and parse: the parse's limit is on
 * silence, restarted by pdf.js's loading progress, which only exists once the import has arrived. The editors run
 * their own limit over both (`src/editor/workspace/loadPdf.ts`).
 */
import { PdfOpenTimedOut } from './pdfErrors.ts';
import { withDeadline } from '../telemetry/watchdog.ts';
import { codeLoadFacts } from '../telemetry/codeLoadFacts.ts';

/** @testSeam The tools' parse limit, so a slow but live download is never failed sooner than a slow parse. Visible time only. */
export const PDFJS_IMPORT_LIMIT_MS = 60_000;

/**
 * `importing` (the caller's `getPdfjs()`) when it arrives in time; otherwise a reported `PdfOpenTimedOut`. A failed
 * import passes through unchanged. The import itself goes on, and `getPdfjs()` hands the same one to a retry.
 * `purpose` is the caller's own, the one its parse limit names.
 */
export function pdfjsWithinLimit<T>(importing: T | Promise<T>, { purpose, bytes }: { purpose: string; bytes: number }): Promise<T> {
  // A loader a test injects may hand the module back as it is, as `await` allowed before.
  return withDeadline(Promise.resolve(importing), new PdfOpenTimedOut({ purpose, limitMs: PDFJS_IMPORT_LIMIT_MS, bytes, stage: 'pdfjs_import' }), 'pdf_render', 'deadline_pdfjs_import', {
    facts: () => codeLoadFacts('pdfjs'),
  });
}
