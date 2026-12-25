import { afterEach, describe, expect, it, vi } from 'vitest';
import { leaning, gray } from '#lib/pageEnhance/leaning.test-helper.ts';
import * as errorReport from '#lib/telemetry/errorReport.ts';
import { openAssessor, WorkerLostError } from './assessor.ts';

const SHEET = gray(leaning(200, 120, 0));

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault(): void }) => void) | null = null;
  terminate() {}
  sent: Array<{ id: number }> = [];
  constructor() { FakeWorker.last = this; }
  postMessage(message: { id: number }) { this.sent.push(message); }
}

afterEach(() => vi.unstubAllGlobals());

describe('openAssessor', () => {
  it('reads on the main thread where there is no worker', async () => {
    const a = await openAssessor().assess(SHEET);
    expect(a.crooked).toBe(false);
  });

  it('says the worker was lost when it dies holding a sheet, and reads on the main thread after', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a worker that dies holding a sheet
    vi.stubGlobal('Worker', FakeWorker);
    const assessor = openAssessor();
    const asked = assessor.assess({ ...SHEET, data: new Uint8ClampedArray(SHEET.data) });
    FakeWorker.last.onerror?.({ preventDefault() {} });
    await expect(asked).rejects.toBeInstanceOf(WorkerLostError);
    expect((await assessor.assess(SHEET)).crooked).toBe(false);
  });

  it('passes on a failure the worker reports', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a worker that reports a failure
    vi.stubGlobal('Worker', FakeWorker);
    const asked = openAssessor().assess({ ...SHEET, data: new Uint8ClampedArray(SHEET.data) });
    const worker = FakeWorker.last;
    worker.onmessage?.({ data: { id: worker.sent[0].id, ok: false, error: { name: 'RangeError', message: 'boom', stack: 'RangeError: boom\n    at https://app.invalid/_astro/enhance.js:1:2' } } });
    await expect(asked).rejects.toMatchObject({ name: 'RangeError', message: 'boom', stack: expect.stringContaining('enhance.js:1:2') });
  });

  it('retires a worker that never answers after a minute, reports it once, and reads on the main thread', async () => {
    vi.useFakeTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a worker that never answers
    vi.stubGlobal('Worker', FakeWorker);
    const report = vi.spyOn(errorReport, 'reportError');
    const assessor = openAssessor();
    const asked = assessor.assess({ ...SHEET, data: new Uint8ClampedArray(SHEET.data) });
    const settled = expect(asked).rejects.toBeInstanceOf(WorkerLostError);
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    const steps = report.mock.calls.map((c) => c[2]);
    expect(steps.filter((s) => s === 'assessor_worker_retired')).toHaveLength(1);
    expect(steps).toContain('deadline_assessor_job');
    const retiredReport = report.mock.calls.find((c) => c[2] === 'assessor_worker_retired')?.[1] as { facts?: Record<string, unknown> };
    expect(retiredReport.facts).toMatchObject({ cause: 'deadline', width: SHEET.width, height: SHEET.height });
    const read = assessor.assess(SHEET);
    await vi.advanceTimersByTimeAsync(10);
    expect((await read).crooked).toBe(false);
    vi.useRealTimers();
    report.mockRestore();
  });
});
