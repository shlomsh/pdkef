import { DocumentError, diagnosisOf } from '../telemetry/diagnosedError.ts';
import type { Facts } from '../telemetry/diagnosedError.ts';
import { errorName } from '../telemetry/errorIdentity.ts';
import { IGNORED_ERROR_NAMES, dropCause } from '../telemetry/errorReport.ts';
import { isEncryptedPdfError } from './encryptedPdfError.ts';

/** PDK-162: what a report says about the file a step failed on. Sizes and page counts are sent as bands; a page render may know no size (PDK-168). */
type FileFacts = { bytes?: number; pages?: number; [fact: string]: Facts[string] | undefined };

/** Making the finished file failed. */
class PdfExportFailed extends DocumentError {
  constructor(cause: Error, facts: Facts) {
    super('PdfExportFailed', 'making the finished file failed', facts, { cause });
  }
}

/** Opening a file failed (a hang is PdfOpenTimedOut). */
class PdfOpenFailed extends DocumentError {
  constructor(cause: Error, facts: Facts) {
    super('PdfOpenFailed', 'opening the file failed', facts, { cause });
  }
}

/** Drawing or reading a page of a file that opened failed: a page render, a thumbnail, a text read (PDK-168). */
class PdfReadFailed extends DocumentError {
  constructor(cause: Error, facts: Facts) {
    super('PdfReadFailed', 'reading or drawing a page of the open file failed', facts, { cause });
  }
}

/**
 * The error to report: wrapped with what is known about the file. One of ours keeps its name and gains the facts.
 * Left alone: what reporting leaves out by name (a wrapper would start sending it), and a code file that did not
 * load, whose count names the file.
 */
function about(Failed: new (cause: Error, facts: Facts) => DocumentError, error: unknown, known: FileFacts): unknown {
  if (!(error instanceof Error)) return error;
  // A page count of 0 means the file was not read that far.
  const facts = Object.fromEntries(Object.entries(known).filter(([key, value]) => value !== undefined && !(key === 'pages' && value === 0))) as Facts;
  const own = diagnosisOf(error);
  if (own) return (error as DocumentError).add(Object.fromEntries(Object.entries(facts).filter(([key]) => !(key in own.facts))));
  if (IGNORED_ERROR_NAMES.has(errorName(error)) || isEncryptedPdfError(error) || dropCause(error) === 'module_load') return error;
  return new Failed(error, { failed_with: errorName(error), ...facts });
}

export const exportFailed = (error: unknown, facts: FileFacts) => about(PdfExportFailed, error, facts);
export const openFailed = (error: unknown, facts: FileFacts) => about(PdfOpenFailed, error, facts);
export const readFailed = (error: unknown, facts: FileFacts) => about(PdfReadFailed, error, facts);
