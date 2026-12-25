import { CodeError, DocumentError } from '#lib/telemetry/diagnosedError.ts';

/** A page job's worker went silent past its limit, or ran past its ceiling. */
export class ScanPageJobTimedOut extends DocumentError {
  declare readonly limitMs: number;

  constructor({ limitMs, ceilingMs, jobKind, bytes }: { limitMs: number; ceilingMs: number; jobKind: string; bytes: number | 'unknown' }) {
    super('ScanPageJobTimedOut', 'a page job timed out', { bytes, pages: 'unknown', ceiling_ms: ceilingMs, job_kind: jobKind }, { limitMs });
  }
}

/** The page worker was given up on, and its jobs go to the main thread. */
export class ScanPageWorkerRetired extends CodeError {
  constructor({ cause, phase, jobsDropped, jobKind, died }: { cause: string; phase: string; jobsDropped: number; jobKind: string; died?: Error }) {
    super('ScanPageWorkerRetired', 'the page worker was retired', { asset: 'worker', cause, phase, jobs_dropped: jobsDropped, job_kind: jobKind }, died ? { cause: died } : {});
  }
}
