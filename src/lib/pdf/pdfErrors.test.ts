import { describe, expect, it } from 'vitest';
import { PdfOpenTimedOut } from './pdfErrors.ts';

describe('PdfOpenTimedOut', () => {
  it('is a document error that names itself, its limit and its purpose', () => {
    const error = new PdfOpenTimedOut({ purpose: 'compress', limitMs: 60_000, bytes: 1234 });
    expect(error.name).toBe('PdfOpenTimedOut');
    expect(error.pillar).toBe('document');
    expect(error.limitMs).toBe(60_000);
    expect(error.what).toBe('PDF open for compress hit its time limit');
    expect(error.message).toBe('PDF open for compress hit its time limit: limit_ms=60000 purpose=compress bytes=1234');
  });

  it('carries the editor stage facts when given', () => {
    const error = new PdfOpenTimedOut({ purpose: 'editor', limitMs: 20_000, bytes: 9, stage: 'parse', restored: false, taskStarted: true });
    expect(error.facts).toMatchObject({ stage: 'parse', restored: false, task_started: true });
  });
});
