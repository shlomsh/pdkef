import { describe, expect, it } from 'vitest';
import { CodeError, DocumentError, WorkError, diagnosisOf, type CodeFacts, type Facts } from './diagnosedError.ts';

class Sample extends CodeError {
  constructor(name: string, what: string, facts: Facts = {}, options?: ErrorOptions) {
    // The base is tested with facts of any shape, the pillar's required ones left out included.
    super(name, what, facts as CodeFacts, options);
  }
}
class SampleOpenTimedOut extends DocumentError {
  constructor({ limitMs, bytes }: { limitMs: number; bytes: number }) {
    super('SampleOpenTimedOut', 'sample open hit its time limit', { bytes, pages: 'unknown' }, { limitMs });
  }
}
class SampleStoreStalled extends WorkError {
  constructor() {
    super('SampleStoreStalled', 'sample store did not finish', { op: 'write', bytes: 'unknown' });
  }
}
const cleanFacts = (facts: unknown) => new Sample('X', 'x', facts as never).facts;

describe('DiagnosedError', () => {
  it('names the error and puts the facts in its message, in the order given', () => {
    const error = new Sample('StepStalled', 'stall_run did not finish', { limit_ms: 60000, elapsed_ms: 63210, pages: 12 });
    expect(error.name).toBe('StepStalled');
    expect(error.message).toBe('stall_run did not finish: limit_ms=60000 elapsed_ms=63210 pages=11_50');
    expect(error).toBeInstanceOf(Error);
  });

  it('is just the sentence when there are no facts', () => {
    expect(new Sample('WorkerRetired', 'worker retired').message).toBe('worker retired');
  });

  it('keeps a cause', () => {
    const cause = new Error('inner');
    expect(new Sample('X', 'outer', {}, { cause }).cause).toBe(cause);
  });

  it('adds facts learnt later and rewrites the message', () => {
    const error = new Sample('DeadlineExceeded', 'deadline_compress_open hit its limit', { limit_ms: 60000 });
    error.add({ elapsed_ms: 60012, restarts: 3 });
    expect(error.facts).toEqual({ limit_ms: 60000, elapsed_ms: 60012, restarts: 3 });
    expect(error.message).toBe('deadline_compress_open hit its limit: limit_ms=60000 elapsed_ms=60012 restarts=3');
  });
});

describe('the pillar bases', () => {
  it('give each case its pillar, and a time limit its limit as a field and the first fact', () => {
    const timedOut = new SampleOpenTimedOut({ limitMs: 60000, bytes: 512 });
    expect(timedOut).toBeInstanceOf(DocumentError);
    expect(timedOut).toBeInstanceOf(Error);
    expect(timedOut.pillar).toBe('document');
    expect(timedOut.name).toBe('SampleOpenTimedOut');
    expect(timedOut.limitMs).toBe(60000);
    expect(timedOut.message).toBe('sample open hit its time limit: limit_ms=60000 bytes=under_1mb pages=unknown');
    const stalled = new SampleStoreStalled();
    expect(stalled.pillar).toBe('work');
    expect(stalled.limitMs).toBeUndefined();
    expect(new Sample('X', 'x').pillar).toBe('code');
  });
});

describe('cleanFacts', () => {
  it('keeps finite numbers, booleans and code-shaped strings', () => {
    expect(cleanFacts({ a: 1.5, b: true, file: 'pdf.worker.min.B1x9.mjs', hash: '0f3a9c1e22b4d5e6', build: 'c16-2fbc50a0ed20' }))
      .toEqual({ a: 1.5, b: true, file: 'pdf.worker.min.B1x9.mjs', hash: '0f3a9c1e22b4d5e6', build: 'c16-2fbc50a0ed20' });
  });

  it('drops anything that could be content: spaces, slashes, long text, non-finite numbers, objects', () => {
    expect(cleanFacts({
      label: 'Patient name',
      path: '/home/me/tax.pdf',
      long: 'x'.repeat(65),
      nan: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      obj: { a: 1 },
      empty: '',
    })).toEqual({});
  });

  // PDK-170: was 12, which Merge's report and the editor's slow open already reached.
  it('drops keys that are not short snake_case and keeps at most 24 facts', () => {
    expect(cleanFacts({ 'Bad Key': 1, ok_key: 2 })).toEqual({ ok_key: 2 });
    const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(cleanFacts(many))).toHaveLength(24);
  });

  it('is empty for a non-object', () => {
    expect(cleanFacts(null)).toEqual({});
    expect(cleanFacts('x')).toEqual({});
  });
});

describe('diagnosisOf', () => {
  it('reads the sentence and facts of a DiagnosedError', () => {
    expect(diagnosisOf(new Sample('X', 'what happened', { n: 1 }))).toEqual({ pillar: 'code', what: 'what happened', facts: { n: 1 } });
  });

  it('is undefined for any other error or value', () => {
    expect(diagnosisOf(new TypeError('x'))).toBeUndefined();
    expect(diagnosisOf('x')).toBeUndefined();
    expect(diagnosisOf(undefined)).toBeUndefined();
  });

  it('bands sizes and page counts, never exact ones', () => {
    const error = new Sample('X', 'x', { bytes: 5_000_000, sheet_bytes: 10, pages: 3, picture_pages: 300, elements: 4 });
    const banded = { bytes: 'under_10mb', sheet_bytes: 'under_1mb', pages: '2_10', picture_pages: 'over_200', elements: 4 };
    expect(diagnosisOf(error)?.facts).toEqual(banded);
    expect(error.message).toBe('x: bytes=under_10mb sheet_bytes=under_1mb pages=2_10 picture_pages=over_200 elements=4');
  });
});
