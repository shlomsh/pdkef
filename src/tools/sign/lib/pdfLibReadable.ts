/**
 * Whether pdf-lib cannot parse a file that pdf.js may still open. True only when `openPdfDoc`
 * rejects with `PdfParseFailed`; any other error is the caller's to handle, so it is rethrown.
 * A probe that does not answer in time counts as readable (as before this check existed) and is reported.
 * An unreadable file is reported once, with its shape, since the picture fallback hides it from the person.
 */
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';

const PROBE_LIMIT_MS = 20_000;

/** The pdf-lib readability probe hit its time limit. */
export class PdfLibProbeTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, bytes }: { limitMs: number; bytes: number }) {
    super('PdfLibProbeTimedOut', 'pdf-lib readability probe hit its time limit', { bytes, pages: 'unknown' }, { limitMs });
  }
}

/** The answer for one probe in flight: `work` is the open, `limitMs` how long it may take. */
export async function unreadableWithin(work: Promise<unknown>, limitMs: number, bytes: number): Promise<boolean> {
  try {
    await withDeadline(work, new PdfLibProbeTimedOut({ limitMs, bytes }), 'pdf_tool_run', 'deadline_pdf_lib_probe');
    return false;
  } catch (error) {
    if (error instanceof PdfParseFailed) {
      // The fallback (pictures) hides the failure from the person, so it is reported here, once, with the file's
      // shape: what fails is what the next repair is built from.
      reportError('pdf_tool_run', documentFailed('SignCheckReadable', error, { bytes, pages: 'unknown' }), 'pdf_lib_unreadable');
      return true;
    }
    if (error instanceof PdfLibProbeTimedOut) return false;
    throw error;
  }
}

export function isPdfLibUnreadable(bytes: Uint8Array, limitMs = PROBE_LIMIT_MS): Promise<boolean> {
  // 'ignore': the probe asks only "can pdf-lib parse it"; a protected file is the unlock gate's to handle (sign.js opens with the default 'throw').
  return unreadableWithin(openPdfDoc(bytes, { updateMetadata: false, fast: true, encryption: 'ignore' }), limitMs, bytes.byteLength);
}
