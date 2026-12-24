import { fileArrivalOf } from '../handoff/fileArrival.ts';
import { deriveFileKind } from '../handoff/fileKind.js';
import { DocumentError, type DocumentFacts, type Facts } from '../telemetry/diagnosedError.ts';
import { markReported, reportError, unmarkReported } from '../telemetry/errorReport.ts';

/** Why the browser could no longer read a File the person added: it moved or was deleted, or it changed on disk. */
type GoneCause = 'not_found' | 'not_readable';

/** Which of the two a read failure is, or null when it is anything else. Pure. */
export function goneCauseOf(error: unknown): GoneCause | null {
  const name = (error as { name?: unknown } | null | undefined)?.name;
  return name === 'NotFoundError' ? 'not_found' : name === 'NotReadableError' ? 'not_readable' : null;
}

const LATER_MS = 1000;
const NO_ANSWER_MS = 2000;
const DAY_MS = 86_400_000;
/** Up to this size a file is read whole a second time; a starting number, not measured. */
const REREAD_MAX_BYTES = 50 * 1024 * 1024;

/** A file the person picked is no longer there to read: `MergeSourceFileGone`, `SignSourceFileGone`... */
class SourceFileGone extends DocumentError {
  constructor(tool: string, facts: DocumentFacts) {
    super(`${tool}SourceFileGone`, 'A picked file could not be read again', facts);
  }
}

/** Resolves to `value` after `ms`, with a way to call it off. */
function after<T>(ms: number, value: T) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return { done: new Promise<T>((resolve) => { timer = setTimeout(resolve, ms, value); }), stop: () => clearTimeout(timer) };
}

/**
 * Whether a file can still be read: `ok`, why not, `changed` when its length is not what it was, or that it never
 * answered. Read whole, because only a whole read tells: in Chromium and WebKit a piece of a deleted file can come back
 * fine or empty, depending on what was read before it went (checked 2026-12-20). A file over `REREAD_MAX_BYTES` is not
 * read again (`too_big`), so a device short of memory is never asked for it twice. Never rejects.
 */
async function readAgain(file: File): Promise<string> {
  if (file.size > REREAD_MAX_BYTES) return 'too_big';
  const limit = after(NO_ANSWER_MS, 'no_answer');
  try {
    return await Promise.race([file.arrayBuffer().then((bytes) => (bytes.byteLength === file.size ? 'ok' : 'changed')), limit.done]);
  } catch (err) {
    // expected: the failure is the answer, and it goes out with the report
    return goneCauseOf(err) ?? 'failed';
  } finally {
    limit.stop();
  }
}

/** Looks at the file again now and, if it is still gone, once more later; every answer goes to `learn` as it arrives. */
async function lookAgain(file: File, others: File[], learn: (facts: Facts) => void, left: AbortSignal): Promise<void> {
  const [again] = await Promise.all([
    readAgain(file).then((answer) => { learn({ again: answer }); return answer; }),
    othersAre(others).then((answer) => learn({ others: answer })),
  ]);
  if (again === 'ok' || again === 'too_big' || left.aborted) return;
  const later = after(LATER_MS, undefined);
  left.addEventListener('abort', later.stop, { once: true });
  await later.done;
  learn({ again_later: await readAgain(file) });
}

/** Resolves when the person closes the page or switches away, a phone's last chance to send anything. */
const leaving = (signal: AbortSignal) => new Promise<void>((resolve) => {
  globalThis.addEventListener?.('pagehide', () => resolve(), { signal });
  globalThis.document?.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') resolve(); }, { signal });
});

/** Whether the rest of the list can be read, one file at a time and none too big: all of it gone points at the browser's own copies. */
async function othersAre(others: File[]): Promise<string> {
  const reads: string[] = [];
  for (const file of others) reads.push(await readAgain(file));
  const looked = reads.filter((read) => read !== 'too_big');
  if (others.length === 0) return 'none';
  if (looked.length === 0) return 'too_big';
  const fine = looked.filter((read) => read === 'ok').length;
  return fine === looked.length ? 'all_ok' : fine === 0 ? 'all_gone' : 'some_gone';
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
 * without waiting for it: the error comes back at once, already marked as reported, for the caller to throw or show.
 * Leaving the page sends what is known so far. Null when the read failed for any other reason.
 */
export function reportSourceFileGone(read: unknown, file: File, files: File[], tool = 'Merge', step = 'merge_source_gone'): DocumentError | null {
  const cause = goneCauseOf(read);
  if (!cause) return null;
  const arrival = fileArrivalOf(file);
  // Made before any wait, so its stack still names the path that found the file gone.
  const error = new SourceFileGone(tool, {
    cause,
    bytes: file.size,
    pages: 'unknown',
    arrived_by: arrival?.by ?? 'unknown',
    ...(arrival ? { since_added_ms: Math.round(performance.now() - arrival.at) } : {}),
    modified: changedWhen(Date.now() - file.lastModified),
    kind: deriveFileKind(file) ?? 'other',
    file_index: files.indexOf(file),
    files: files.length,
  });
  markReported(error);
  const done = new AbortController();
  const others = files.filter((other) => other !== file);
  // oxlint-disable-next-line landmines/no-silent-catch -- neither side of the race rejects: a failed look at the file is one of its answers
  Promise.race([lookAgain(file, others, (facts) => error.add(facts), done.signal), leaving(done.signal)]).then(() => {
    done.abort();
    unmarkReported(error);
    reportError('pdf_tool_run', error, step);
    markReported(error);
  }, () => {
    // expected: neither side of the race rejects; a failed look at the file is one of its answers
  });
  return error;
}
