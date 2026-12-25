import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as errorReport from '#lib/telemetry/errorReport.ts';
import { NO_WORKER, offThread, resetPageWorker } from './offThread.ts';
import { inspectPhoto } from '../scanPipeline.ts';
import type { PageRequest } from './protocol.ts';

// offThread.ts's own wiring of workerSupervisor (the probe's answer, the OffscreenCanvas check, the probe
// timer). What each event means for the worker is workerSupervisor.test.ts; the real worker and its crash
// path run in page.worker.browser.test.ts and scanPipeline.browser.test.ts.
// Forced: node has no module Worker and no OffscreenCanvas, and no real browser worker answers its probe no
// or never answers it. This fake answers each request with `answer`, async, as a worker would.
type Answer = (request: PageRequest) => { ok: true; value: unknown } | { ok: false; error: unknown } | null;
let answer: Answer;
let workers: FakeWorker[] = [];
let requests: PageRequest[] = [];

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { preventDefault(): void; error?: unknown; message?: string }) => void) | null = null;
  terminated = false;
  constructor(public url: URL, public options: WorkerOptions) { workers.push(this); }
  postMessage(request: PageRequest) {
    requests.push(request);
    setTimeout(() => {
      if (this.terminated) return;
      const reply = answer(request);
      if (reply) this.onmessage?.({ data: { id: request.id, ...reply } });
    });
  }
  terminate() { this.terminated = true; }
}

const photo = new Blob(['p'], { type: 'image/jpeg' });
const inspected = { quad: null, width: 4, height: 3, preview: photo };

beforeEach(() => {
  resetPageWorker();
  workers = [];
  requests = [];
  answer = (request) => ({ ok: true, value: request.job.kind === 'probe' ? true : inspected });
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node has no module Worker, and no real browser worker answers its probe no or never answers it
  vi.stubGlobal('Worker', FakeWorker);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node lacks OffscreenCanvas, and the tests need a browser that has it
  vi.stubGlobal('OffscreenCanvas', class {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('offThread', () => {
  it('retires a worker whose job never answers after 60 s of silence, reports it once, and hands the job back', async () => {
    vi.useFakeTimers();
    const report = vi.spyOn(errorReport, 'reportError');
    answer = (request) => (request.job.kind === 'probe' ? { ok: true, value: true } : null);
    const job = offThread({ kind: 'inspect', photo });
    const settled = expect(job).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(60_000);
    await settled;
    expect(workers[0].terminated).toBe(true);
    const steps = report.mock.calls.map((c) => c[2]);
    expect(steps.filter((s) => s === 'scan_worker_retired')).toHaveLength(1);
    expect(steps).toContain('deadline_scan_page_job');
    const retiredReport = report.mock.calls.find((c) => c[2] === 'scan_worker_retired')?.[1] as { facts?: Record<string, unknown> };
    expect(retiredReport.facts).toMatchObject({ cause: 'deadline', phase: 'working', job_kind: 'inspect' });
    expect(await offThread({ kind: 'inspect', photo })).toBe(NO_WORKER);
    report.mockRestore();
  });

  it('keeps a worker that heartbeats every 5 s for two minutes and then answers', async () => {
    vi.useFakeTimers();
    const report = vi.spyOn(errorReport, 'reportError');
    answer = (request) => (request.job.kind === 'probe' ? { ok: true, value: true } : null);
    const job = offThread({ kind: 'inspect', photo });
    await vi.advanceTimersByTimeAsync(0);
    const beat = setInterval(() => workers[0].onmessage?.({ data: { alive: true } }), 5_000);
    await vi.advanceTimersByTimeAsync(120_000);
    clearInterval(beat);
    workers[0].onmessage?.({ data: { id: requests[requests.length - 1].id, ok: true, value: inspected } });
    expect(await job).toBe(inspected);
    expect(workers[0].terminated).toBe(false);
    expect(report).not.toHaveBeenCalled();
    report.mockRestore();
  });

  it('retires a worker that keeps beating but never answers, at the 5-minute ceiling', async () => {
    vi.useFakeTimers();
    const report = vi.spyOn(errorReport, 'reportError');
    answer = (request) => (request.job.kind === 'probe' ? { ok: true, value: true } : null);
    const job = offThread({ kind: 'inspect', photo });
    const settled = expect(job).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(0);
    const beat = setInterval(() => workers[0].onmessage?.({ data: { alive: true } }), 5_000);
    await vi.advanceTimersByTimeAsync(299_000);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1_000);
    clearInterval(beat);
    await settled;
    expect(workers[0].terminated).toBe(true);
    expect(report.mock.calls.map((c) => c[2])).toContain('deadline_scan_page_job');
    report.mockRestore();
  });

  it('gives up on a worker whose probe says no, for good', async () => {
    answer = (request) => ({ ok: true, value: request.job.kind === 'probe' ? false : inspected });
    expect(await offThread({ kind: 'inspect', photo })).toBe(NO_WORKER);
    expect(await offThread({ kind: 'inspect', photo })).toBe(NO_WORKER);
    expect(workers).toHaveLength(1);
    expect(workers[0].terminated).toBe(true);
  });

  it('needs no worker where the browser has no OffscreenCanvas', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that has a Worker but lacks OffscreenCanvas
    vi.stubGlobal('OffscreenCanvas', undefined);
    expect(await offThread({ kind: 'inspect', photo })).toBe(NO_WORKER);
    expect(workers).toHaveLength(0);
  });

  it('stops waiting for a worker that never answers its probe', async () => {
    vi.useFakeTimers();
    answer = () => null;
    const job = offThread({ kind: 'inspect', photo });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await job).toBe(NO_WORKER);
    expect(workers[0].terminated).toBe(true);
  });
});

// PDK-243: the worker's own error was lost when the main thread's retry failed too, and when the worker died.
describe('the worker\'s own error', () => {
  const probeThen = (reply: ReturnType<Answer>) => {
    answer = (request) => (request.job.kind === 'probe' ? { ok: true, value: true } : reply);
  };

  it('rides under the main thread\'s error when both fail', async () => {
    probeThen({ ok: false, error: { name: 'RangeError', message: 'worker boom' } });
    // node has no <img>, so the retry here fails too
    await expect(inspectPhoto(photo)).rejects.toMatchObject({ cause: { name: 'RangeError', message: 'worker boom' } });
  });

  it('is what a crashed worker\'s waiting job is rejected with', async () => {
    probeThen(null);
    const job = offThread({ kind: 'inspect', photo });
    const settled = expect(job).rejects.toMatchObject({ name: 'TypeError', stack: expect.stringContaining('page.js:3:7') });
    await vi.waitFor(() => expect(requests.map((r) => r.job.kind)).toContain('inspect'));
    workers[0].onerror!({ preventDefault() {}, message: 'Uncaught TypeError: x is not a function', filename: 'https://app.invalid/_astro/page.js', lineno: 3, colno: 7 } as never);
    await settled;
  });
});
