import { DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';

/** Why the browser could no longer read a File the person added: it moved or was deleted, or it changed on disk. */
export type GoneCause = 'not_found' | 'not_readable';

/** Which of the two a read failure is, or null when it is anything else. Pure. */
export function goneCauseOf(error: unknown): GoneCause | null {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  return name === 'NotFoundError' ? 'not_found' : name === 'NotReadableError' ? 'not_readable' : null;
}

/** A file Merge added could not be read again when it was needed. */
class MergeSourceFileGone extends DocumentError {
  constructor({ cause, fileIndex, files, bytes }: { cause: GoneCause; fileIndex: number; files: number; bytes: number }) {
    super('MergeSourceFileGone', 'A file added to Merge could not be read again', { cause, file_index: fileIndex, files, bytes });
  }
}

/** The one report for a moved file: facts only, never its name. */
export function reportSourceFileGone(read: unknown, file: File, fileIndex: number, files: number): void {
  const cause = goneCauseOf(read);
  if (cause) reportError('pdf_tool_run', new MergeSourceFileGone({ cause, fileIndex, files, bytes: file.size }), 'merge_source_gone');
}
