import { documentFailed } from '../telemetry/failed.ts';
import { markReported, reportError } from '../telemetry/errorReport.ts';
import { DocumentError } from '../telemetry/diagnosedError.ts';
import { watchStep } from '../telemetry/watchdog.ts';
import { reportSourceFileGone } from './sourceFileGone.ts';

const SLOW_READ_MS = 30_000;

/** A read of a picked file has not answered: a cloud folder still fetching it, or a disk that went away. */
class SourceFileReadStalled extends DocumentError {
  constructor(tool: string, bytes: number) {
    super(`${tool}FileReadStalled`, 'reading the picked file is taking longer than expected', { bytes, pages: 'unknown' }, { limitMs: SLOW_READ_MS });
  }
  declare readonly limitMs: number;
}

/**
 * The bytes of a file the person picked, the one way to read it. A browser holds only a reference to a picked file, and
 * the file can move, change or vanish before it is read. When it cannot be read this says exactly why
 * (`SignSourceFileGone`, `SignFileReadOutOfMemory`...), reports it, and rejects with that error, already marked as
 * reported, so a caller only has to tell the person. A read still waiting after 30 s is reported and goes on.
 * `tool` starts the error's name; `others` are the files that came in with it.
 */
export async function readPickedFile(file: File, tool: string, others: File[] = [file]): Promise<ArrayBuffer> {
  const watch = watchStep('pdf_tool_run', 'stall_read_file', new SourceFileReadStalled(tool, file.size));
  try {
    return await file.arrayBuffer();
  } catch (error) {
    const gone = reportSourceFileGone(error, file, others, tool, 'source_file_gone');
    if (gone) throw gone;
    const named = documentFailed(`${tool}FileRead`, error, { bytes: file.size, pages: 'unknown' });
    reportError('pdf_tool_run', named, 'read_picked_file');
    markReported(named);
    throw named;
  } finally {
    watch.done();
  }
}
