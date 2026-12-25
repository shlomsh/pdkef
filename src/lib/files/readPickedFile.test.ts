// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onReportedError, reportError } from '../telemetry/errorReport.ts';
import type { Reportable } from '../telemetry/diagnosedError.ts';
import { HeldFile } from '../../test/support/heldFile.ts';
import { readPickedFile } from './readPickedFile.ts';

class BrokenFile extends File {
  constructor(private error: Error) { super(['%PDF-'], 'secret-name.pdf', { type: 'application/pdf' }); }
  override arrayBuffer(): Promise<ArrayBuffer> { return Promise.reject(this.error); }
}

let seen: Reportable[] = [];
let stop: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  seen = [];
  // Told of every failure that reaches the reporter and is not already marked as reported.
  stop = onReportedError((error) => seen.push(error as Reportable));
});
afterEach(() => {
  stop();
  vi.useRealTimers();
});

const failure = (file: File) => readPickedFile(file, 'Sign').then(() => undefined, (error: Reportable) => error);

describe('readPickedFile', () => {
  it('a file that is gone rejects as SignSourceFileGone, reported once even when the caller reports it again', async () => {
    const error = (await failure(new BrokenFile(new DOMException('x', 'NotFoundError'))))!;
    expect(error.name).toBe('SignSourceFileGone');
    reportError('pdf_tool_run', error, 'open_file');
    await vi.advanceTimersByTimeAsync(5000);
    reportError('pdf_tool_run', error, 'open_file');
    expect(seen).toEqual([error]);
    expect(error.message).not.toContain('secret-name');
  });

  it('a device out of memory is named so, with the size, and reported once', async () => {
    const error = (await failure(new BrokenFile(new RangeError('Array buffer allocation failed'))))!;
    expect(error.name).toBe('SignFileReadOutOfMemory');
    expect(error.facts).toMatchObject({ bytes: 'under_1mb', failed_with: 'RangeError' });
    reportError('pdf_tool_run', error, 'open_file');
    expect(seen).toEqual([error]);
  });

  it('a read still waiting after 30 s is reported, and still completes', async () => {
    const file = new HeldFile(new TextEncoder().encode('%PDF-'), 'a.pdf');
    const read = readPickedFile(file, 'Sign');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(seen).toEqual([]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(seen.map((error) => error.name)).toEqual(['SignFileReadStalled']);
    file.release();
    await expect(read).resolves.toHaveProperty('byteLength', 5);
  });
});
