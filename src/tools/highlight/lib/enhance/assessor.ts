// The main thread's side of enhance.worker.ts: one worker for one read, or `assess` itself between pages
// where a module worker cannot start (the same fallback as Scan's page worker, SCAN-21).
import { assess, type Assessment } from '#lib/pageEnhance/plan.ts';
import { CodeError, DocumentError } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import type { GrayImage } from '#lib/pageEnhance/quad.ts';

export interface AssessRequest { id: number; gray: GrayImage }
/** An error as it crosses back from the worker: a clone would lose a name of ours, so it travels in pieces. */
interface WorkerFailure { name: string; message: string; stack?: string }
export type AssessReply = { id: number; ok: true; value: Assessment } | { id: number; ok: false; error: WorkerFailure };

/** What is known of the file the sheets come from, for a report. */
export interface AssessedFile { bytes: number | 'unknown'; pages: number | 'unknown' }

export interface Assessor {
  assess(gray: GrayImage): Promise<Assessment>;
  /** Ends the worker, if there is one. */
  close(): void;
}

/** The worker stopped with a sheet's pixels in it: those pixels went with it, so the caller reads that page again. */
export class WorkerLostError extends Error {}

const JOB_DEADLINE_MS = 60_000;

/** The scan check worker gave no answer for a sheet within its limit. */
class HighlightPageCheckTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, width, height, bytes, pages }: { limitMs: number; width: number; height: number } & AssessedFile) {
    super('HighlightPageCheckTimedOut', 'the scan check timed out', { bytes, pages, width, height }, { limitMs });
  }
}

/** The scan check worker was given up on, and its sheets are read on the main thread. */
class HighlightPageCheckWorkerRetired extends CodeError {
  constructor({ cause, waiting, width, height }: { cause: string; waiting: number; width?: number; height?: number }) {
    super('HighlightPageCheckWorkerRetired', 'the scan check worker was retired', {
      asset: 'worker',
      cause,
      waiting,
      ...(width !== undefined ? { width } : {}),
      ...(height !== undefined ? { height } : {}),
    });
  }
}

function startWorker(): Worker | null {
  if (typeof Worker !== 'function') return null;
  try {
    return new Worker(new URL('./enhance.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    // expected: a browser that cannot start a module worker reads the sheets on the main thread
    return null;
  }
}

/** Lets the page paint between two sheets read on the main thread. */
const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function openAssessor(file: AssessedFile = { bytes: 'unknown', pages: 'unknown' }): Assessor {
  let worker = startWorker();
  let waiting: { id: number; resolve(a: Assessment): void; reject(e: unknown): void } | null = null;
  let nextId = 0;

  const retire = (cause: string, size?: { width: number; height: number }) => {
    if (worker) {
      const stopped = new HighlightPageCheckWorkerRetired({ cause, waiting: waiting ? 1 : 0, ...(size ?? {}) });
      reportError('pdf_tool_run', stopped, 'assessor_worker_retired');
    }
    worker?.terminate();
    worker = null;
    waiting?.reject(new WorkerLostError('The scan check worker stopped'));
    waiting = null;
  };
  if (worker) {
    worker.onmessage = (e: MessageEvent<AssessReply>) => {
      const reply = e.data;
      if (!waiting || waiting.id !== reply.id) return;
      const job = waiting;
      waiting = null;
      if (reply.ok) job.resolve(reply.value);
      else job.reject(Object.assign(new Error(reply.error.message), { name: reply.error.name, stack: reply.error.stack }));
    };
    worker.onerror = (event) => {
      event.preventDefault?.();
      retire('crashed');
    };
  }

  return {
    async assess(gray) {
      if (!worker) {
        await nextTask();
        return assess(gray);
      }
      const id = (nextId += 1);
      const answer = new Promise<Assessment>((resolve, reject) => { waiting = { id, resolve, reject }; });
      worker.postMessage({ id, gray } satisfies AssessRequest, [gray.data.buffer]);
      // A minute with no reply retires the worker; the page is then read again, on the main thread (WorkerLostError).
      return withDeadline(answer, new HighlightPageCheckTimedOut({ limitMs: JOB_DEADLINE_MS, width: gray.width, height: gray.height, ...file }), 'pdf_tool_run', 'deadline_assessor_job', {
        facts: () => ({ waiting: waiting ? 1 : 0, width: gray.width, height: gray.height }),
      }).catch((error: unknown) => {
        if (error instanceof HighlightPageCheckTimedOut) {
          retire('deadline', { width: gray.width, height: gray.height });
          throw new WorkerLostError('The scan check worker stopped answering');
        }
        throw error;
      });
    },
    close() {
      worker?.terminate();
      worker = null;
    },
  };
}
