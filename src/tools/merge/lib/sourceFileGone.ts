import { fileArrivalOf } from '#lib/handoff/fileArrival.ts';
import { deriveFileKind } from '#lib/handoff/fileKind.js';
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';

/** Why the browser could no longer read a File the person added: it moved or was deleted, or it changed on disk. */
type GoneCause = 'not_found' | 'not_readable';

/** Which of the two a read failure is, or null when it is anything else. Pure. */
export function goneCauseOf(error: unknown): GoneCause | null {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  return name === 'NotFoundError' ? 'not_found' : name === 'NotReadableError' ? 'not_readable' : null;
}

/** What Merge was reading the file for. */
export type Doing = 'inspect' | 'build' | 'autosave';

const LATER_MS = 1000;
const NO_ANSWER_MS = 2000;
const DAY_MS = 86_400_000;

/** A file Merge added could not be read again when it was needed. */
class MergeSourceFileGone extends DocumentError {
  constructor(facts: Facts) {
    super('MergeSourceFileGone', 'A file added to Merge could not be read again', facts);
  }
}

const pause = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** One more read of a file or a piece of one: `ok`, why it failed, or that it never answered. Never rejects. */
async function readAgain(source: Blob): Promise<string> {
  try {
    return await Promise.race([source.arrayBuffer().then(() => 'ok'), pause(NO_ANSWER_MS).then(() => 'no_answer')]);
  } catch (err) {
    // expected: the failure is the answer, and it goes out with the report
    return goneCauseOf(err) ?? 'failed';
  }
}

/** Whether the rest of the list can be read, one byte of each: all of it gone points at the browser's own copies. */
async function othersAre(others: File[]): Promise<string> {
  if (others.length === 0) return 'none';
  const reads = await Promise.all(others.map((file) => readAgain(file.slice(0, 1))));
  const fine = reads.filter((read) => read === 'ok').length;
  return fine === others.length ? 'all_ok' : fine === 0 ? 'all_gone' : 'some_gone';
}

/** Roughly when the file was last changed, never the time itself. A copy made just now can mean it came from a cloud folder. Pure. */
function changedWhen(ago: number): string {
  if (ago < 60_000) return 'just_now';
  if (ago < DAY_MS) return 'today';
  return ago < 30 * DAY_MS ? 'this_month' : 'older';
}

/**
 * The one report for a moved file: facts only, never its name (PDK-169). It looks at the file again, at once and a
 * second later, so a report tells a file that is really gone from a read that only failed once; the person is told
 * without waiting for it. Leaving the page sends what is known so far. Never rejects.
 */
export async function reportSourceFileGone(read: unknown, file: File, files: File[], doing: Doing): Promise<void> {
  const cause = goneCauseOf(read);
  if (!cause) return;
  const arrival = fileArrivalOf(file);
  const facts: Facts = {
    cause,
    doing,
    arrived_by: arrival?.by ?? 'unknown',
    ...(arrival ? { since_added_ms: Math.round(performance.now() - arrival.at) } : {}),
    modified: changedWhen(Date.now() - file.lastModified),
    kind: deriveFileKind(file) ?? 'other',
    file_index: files.indexOf(file),
    files: files.length,
    bytes: file.size,
  };
  const look = async () => {
    const [again, others] = await Promise.all([readAgain(file), othersAre(files.filter((other) => other !== file))]);
    Object.assign(facts, { again, others });
    if (again === 'ok') return;
    await pause(LATER_MS);
    facts.again_later = await readAgain(file);
  };
  await Promise.race([look(), new Promise((resolve) => { globalThis.addEventListener?.('pagehide', resolve, { once: true }); })]);
  reportError('pdf_tool_run', new MergeSourceFileGone(facts), 'merge_source_gone');
}
