// The main thread's side of the page worker (SCAN-21): started on the first page, kept for the rest of
// the visit, and given up on, for good, where it cannot do the work as the main thread would. A job the
// worker cannot take comes back as NO_WORKER, and the caller runs it on the main thread instead.
import type { PageHeartbeat, PageJob, PageJobResult, PageReply, WorkerFailure } from './protocol.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { withDeadline } from '#lib/telemetry/watchdog.ts';
import { ScanPageJobTimedOut, ScanPageWorkerRetired } from './pageWorkErrors.ts';
import { PROBE_MS, canStartWorker, supervise, type Phase, type Signal } from './workerSupervisor.ts';

export const NO_WORKER = Symbol('NO_WORKER');

interface Waiting { resolve(value: unknown): void; reject(error: unknown): void }

let ready: Promise<Worker | null> | null = null;
let nextId = 0;
const waiting = new Map<number, Waiting>();

const JOB_DEADLINE_MS = 60_000;
const JOB_CEILING_MS = 300_000;
/** Each in-flight job's way to restart its silence limit: a heartbeat from the worker calls them all. */
const restarts = new Map<number, () => void>();
const retired = new WeakSet<Worker>();

/** A job whose worker is silent for 60 s (a busy one speaks every 5 s between steps; one long synchronous step can be silent for a while) retires the worker, so this and every later job run on the main thread. */
function send(worker: Worker, job: PageJob): Promise<unknown> {
  const jobKind = job.kind;
  const id = (nextId += 1);
  const reply = new Promise<unknown>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, job });
  });
  const guarded = withDeadline(reply, new ScanPageJobTimedOut({ limitMs: JOB_DEADLINE_MS, ceilingMs: JOB_CEILING_MS, jobKind, bytes: 'photo' in job ? job.photo.size : 'image' in job ? job.image.size : 'unknown' }), 'pdf_tool_run', 'deadline_scan_page_job', {
    progress: (restart) => { restarts.set(id, restart); },
    // A heartbeat proves the worker is alive, not that this job moves: five minutes is the most any page takes.
    max: JOB_CEILING_MS,
    facts: () => ({ job_kind: jobKind, jobs_waiting: waiting.size }),
  }).finally(() => restarts.delete(id));
  return guarded.catch((error: unknown) => {
    if (error instanceof ScanPageJobTimedOut) retire(worker, 'deadline', 'working', jobKind);
    throw error;
  });
}

const causeOf = (signal: Signal): string => (
  signal.kind === 'probe-answered' ? 'probe_false' : signal.kind === 'probe-timeout' ? 'probe_timeout' : signal.kind === 'probe-failed' ? 'probe_failed' : 'crashed'
);

/** No more worker: every job still waiting on it is handed back, to run on the main thread. */
function retire(worker: Worker, cause: string, phase: Phase | 'working', jobKind = 'none', died?: Error): null {
  if (!retired.has(worker)) {
    retired.add(worker);
    const stopped = new ScanPageWorkerRetired({ cause, phase, jobsDropped: waiting.size, jobKind, died });
    reportError('pdf_tool_run', stopped, 'scan_worker_retired');
  }
  worker.terminate();
  ready = Promise.resolve(null);
  const gone = died ?? new Error('The page worker stopped');
  for (const job of waiting.values()) job.reject(gone);
  waiting.clear();
  return null;
}

/** What a worker's `error` event says, as an Error with the worker's name, message and place. */
function crashOf(event: ErrorEvent): Error {
  const thrown = event.error as Partial<Error> | null | undefined;
  const message = thrown?.message ?? event.message ?? '';
  const named = /^(?:Uncaught )?([A-Za-z]*(?:Error|Exception))\b/.exec(message ?? '')?.[1];
  const died = new Error(message || 'the worker script did not run');
  died.name = thrown?.name ?? named ?? 'Error';
  died.stack = thrown?.stack ?? (event.filename ? `${died.name}\n    at ${event.filename}:${event.lineno}:${event.colno}` : '');
  return died;
}

/** The worker's own error again: a clone would lose a name of ours, so it travelled in pieces. */
const revive = ({ name, message, stack }: WorkerFailure): Error => Object.assign(new Error(message), { name, stack });

/** A processed page's bend error crossed in pieces too. */
function withRevivedMeasure(value: unknown): unknown {
  const failure = (value as { measureError?: WorkerFailure | null } | null)?.measureError;
  return failure ? { ...(value as object), measureError: revive(failure) } : value;
}

function start(): Promise<Worker | null> {
  if (!canStartWorker({ worker: typeof Worker === 'function', offscreenCanvas: typeof OffscreenCanvas === 'function' })) return Promise.resolve(null);
  let worker: Worker;
  try {
    worker = new Worker(new URL('./page.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    // expected: a browser that cannot start a module worker processes pages on the main thread
    return Promise.resolve(null);
  }
  let phase: Phase = 'probing';
  /** What a signal means for the worker (workerSupervisor.ts), acted on: the worker, while it stands. */
  const settle = (signal: Signal, died?: Error): Worker | null => {
    const before = phase;
    const next = supervise(phase, signal);
    phase = next.phase;
    if (next.retire) retire(worker, causeOf(signal), phase === 'retired' ? before : phase, 'none', died);
    return phase === 'ready' ? worker : null;
  };
  worker.onmessage = (e: MessageEvent<PageReply | PageHeartbeat>) => {
    if ('alive' in e.data) {
      for (const restart of restarts.values()) restart();
      return;
    }
    const reply = e.data;
    const job = waiting.get(reply.id);
    if (!job) return;
    waiting.delete(reply.id);
    if (reply.ok) job.resolve(withRevivedMeasure(reply.value));
    else job.reject(revive(reply.error));
  };
  // A worker that never loaded (an old browser, a chunk lost offline) or that died: its jobs, and every
  // later one, run on the main thread. The jobs' callers report an error the main thread does not share.
  worker.onerror = (event) => {
    event.preventDefault();
    settle({ kind: 'crashed' }, crashOf(event));
  };
  return new Promise<Worker | null>((resolve) => {
    const timer = setTimeout(() => resolve(settle({ kind: 'probe-timeout' })), PROBE_MS);
    send(worker, { kind: 'probe' }).then((ok) => resolve(settle({ kind: 'probe-answered', ok: Boolean(ok) })), () => {
      // expected: a probe that cannot even answer means no worker, the same as one that answers no
      resolve(settle({ kind: 'probe-failed' }));
    }).finally(() => clearTimeout(timer));
  });
}

/** The job's result from the page worker; NO_WORKER where there is none. Rejects with the worker's error
 * when the job failed there: the caller then runs it on the main thread. */
export async function offThread<J extends PageJob>(job: J): Promise<PageJobResult<J> | typeof NO_WORKER> {
  const worker = await (ready ??= start());
  if (!worker) return NO_WORKER;
  return (await send(worker, job)) as PageJobResult<J>;
}

/** @testSeam Forget the worker, so a test starts the next one afresh. */
export function resetPageWorker() {
  ready = null;
  waiting.clear();
  restarts.clear();
}
