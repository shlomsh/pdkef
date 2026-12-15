import { describe, expect, it } from 'vitest';
import { DiagnosedError, diagnosisOf } from './diagnosedError.ts';

const cleanFacts = (facts: unknown) => new DiagnosedError('X', 'x', facts as never).facts;

describe('DiagnosedError', () => {
  it('names the error and puts the facts in its message, in the order given', () => {
    const error = new DiagnosedError('StepStalled', 'stall_run did not finish', { limit_ms: 60000, elapsed_ms: 63210, pages: 12 });
    expect(error.name).toBe('StepStalled');
    expect(error.message).toBe('stall_run did not finish: limit_ms=60000 elapsed_ms=63210 pages=12');
    expect(error).toBeInstanceOf(Error);
  });

  it('is just the sentence when there are no facts', () => {
    expect(new DiagnosedError('WorkerRetired', 'worker retired').message).toBe('worker retired');
  });

  it('keeps a cause', () => {
    const cause = new Error('inner');
    expect(new DiagnosedError('X', 'outer', {}, { cause }).cause).toBe(cause);
  });

  it('adds facts learnt later and rewrites the message', () => {
    const error = new DiagnosedError('DeadlineExceeded', 'deadline_compress_open hit its limit', { limit_ms: 60000 });
    error.add({ elapsed_ms: 60012, restarts: 3 });
    expect(error.facts).toEqual({ limit_ms: 60000, elapsed_ms: 60012, restarts: 3 });
    expect(error.message).toBe('deadline_compress_open hit its limit: limit_ms=60000 elapsed_ms=60012 restarts=3');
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

  it('drops keys that are not short snake_case and keeps at most 12 facts', () => {
    expect(cleanFacts({ 'Bad Key': 1, ok_key: 2 })).toEqual({ ok_key: 2 });
    const many = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, i]));
    expect(Object.keys(cleanFacts(many))).toHaveLength(12);
  });

  it('is empty for a non-object', () => {
    expect(cleanFacts(null)).toEqual({});
    expect(cleanFacts('x')).toEqual({});
  });
});

describe('diagnosisOf', () => {
  it('reads the sentence and facts of a DiagnosedError', () => {
    expect(diagnosisOf(new DiagnosedError('X', 'what happened', { n: 1 }))).toEqual({ what: 'what happened', facts: { n: 1 } });
  });

  it('is undefined for any other error or value', () => {
    expect(diagnosisOf(new TypeError('x'))).toBeUndefined();
    expect(diagnosisOf('x')).toBeUndefined();
    expect(diagnosisOf(undefined)).toBeUndefined();
  });
});
