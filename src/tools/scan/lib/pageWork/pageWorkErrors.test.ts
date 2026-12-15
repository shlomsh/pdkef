import { describe, expect, it } from 'vitest';
import { ScanPageJobTimedOut, ScanPageWorkerRetired } from './pageWorkErrors.ts';
import { CodeError, DocumentError } from '#lib/telemetry/diagnosedError.ts';

describe('page work errors', () => {
  it('a job timeout is a document error carrying its limit, ceiling and job kind', () => {
    const error = new ScanPageJobTimedOut({ limitMs: 60000, ceilingMs: 300000, jobKind: 'inspect' });
    expect(error).toBeInstanceOf(DocumentError);
    expect(error.name).toBe('ScanPageJobTimedOut');
    expect(error.limitMs).toBe(60000);
    expect(error.facts).toEqual({ limit_ms: 60000, ceiling_ms: 300000, job_kind: 'inspect' });
  });
  it('a retired worker is a code error saying why and what it dropped', () => {
    const error = new ScanPageWorkerRetired({ cause: 'crashed', phase: 'working', jobsDropped: 2, jobKind: 'trace' });
    expect(error).toBeInstanceOf(CodeError);
    expect(error.name).toBe('ScanPageWorkerRetired');
    expect(error.facts).toEqual({ cause: 'crashed', phase: 'working', jobs_dropped: 2, job_kind: 'trace' });
  });
});
