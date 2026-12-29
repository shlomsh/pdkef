import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import * as errorReport from '#lib/telemetry/errorReport.ts';
import { backgroundJpegs, type BackgroundJpegs } from './backgroundJpegs.ts';
import type { JpegReply, JpegRequest } from './jpeg.worker.ts';

// When a page is handed over and what a failing worker means. The real worker makes real JPEGs in paintBoxes.browser.test.ts.
class FakeWorker {
  static latest: FakeWorker;
  onmessage: ((e: { data: JpegReply }) => void) | null = null;
  onerror: ((e: { preventDefault(): void; message?: string }) => void) | null = null;
  asked: JpegRequest[] = [];
  terminated = false;
  constructor() { FakeWorker.latest = this; }
  postMessage(request: JpegRequest) { this.asked.push(request); }
  terminate() { this.terminated = true; }
  ready() { this.onmessage?.({ data: { ready: true } }); }
  reply(index: number, jpeg: number[] | null) {
    const { id } = this.asked[index];
    this.onmessage?.({ data: jpeg ? { id, jpeg: new Uint8Array(jpeg).buffer } : { id, jpeg: null, error: 'RangeError' } });
  }
}

const JPEG = [0xff, 0xd8, 1];
const page = () => ({ data: new Uint8ClampedArray(4 * 6), width: 2, height: 3 }) as ImageData;

describe('backgroundJpegs', () => {
  let jpegs: BackgroundJpegs;
  let worker: FakeWorker;
  beforeEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node has no module Worker, and a real one cannot be made to hang or answer out of turn
    vi.stubGlobal('Worker', FakeWorker);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node lacks OffscreenCanvas, and the tests need a browser that has it
    vi.stubGlobal('OffscreenCanvas', class {});
    jpegs = backgroundJpegs()!;
    worker = FakeWorker.latest;
  });
  afterEach(() => {
    jpegs.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is not there in a browser without off-screen canvases', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the browser this is about has none
    vi.stubGlobal('OffscreenCanvas', undefined);
    expect(backgroundJpegs()).toBeNull();
  });

  it('takes no page until the worker is ready, and never one past Legal size', async () => {
    expect(await jpegs.takes(1488, 2105)).toBe(false);
    worker.ready();
    expect(await jpegs.takes(1488, 2105)).toBe(true);
    expect(await jpegs.takes(2105, 2976)).toBe(false);
  });

  it('holds two pages at once, and gives each its own JPEG', async () => {
    worker.ready();
    const [first, second] = [jpegs.encode(page(), 0.95), jpegs.encode(page(), 0.95)];
    let third: boolean | undefined;
    const asked = jpegs.takes(2, 3).then((room) => { third = room; });
    await drainPromises();
    expect(third).toBeUndefined();
    worker.reply(1, [...JPEG, 2]);
    await asked;
    expect(third).toBe(true);
    worker.reply(0, [...JPEG, 1]);
    expect([...(await first)!, ...(await second)!]).toEqual([...JPEG, 1, ...JPEG, 2]);
    expect(worker.asked[0]).toMatchObject({ width: 2, height: 3, quality: 0.95 });
  });

  it.each([
    ['cannot encode a page', () => worker.reply(0, null), { cause: 'encode', answer: 'RangeError' }],
    ['answers with something that is no JPEG', () => worker.reply(0, [1, 2, 3]), { cause: 'encode', answer: 'not_a_jpeg' }],
    ['dies', () => worker.onerror?.({ preventDefault() {}, message: 'boom' }), { cause: 'crashed', answer: 'none' }],
  ])('gives every page back once the worker %s, says so once, and takes no more', async (_, happens, facts) => {
    const report = vi.spyOn(errorReport, 'reportError');
    worker.ready();
    const pages = [jpegs.encode(page(), 0.95), jpegs.encode(page(), 0.95)];
    const waits = jpegs.takes(2, 3);
    happens();
    expect(await Promise.all(pages)).toEqual([null, null]);
    expect(await waits).toBe(false);
    expect(worker.terminated).toBe(true);
    expect(await jpegs.encode(page(), 0.95)).toBeNull();
    expect(report.mock.calls.map(([, error]) => (error as { facts?: object }).facts)).toEqual([expect.objectContaining({ asset: 'worker', ...facts })]);
  });

  it('gives every page back when the worker is silent for 15 seconds', async () => {
    jpegs.close();
    vi.useFakeTimers();
    const report = vi.spyOn(errorReport, 'reportError');
    jpegs = backgroundJpegs()!;
    worker = FakeWorker.latest;
    worker.ready();
    const pages = Promise.all([jpegs.encode(page(), 0.95), jpegs.encode(page(), 0.95)]);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await pages).toEqual([null, null]);
    expect(worker.terminated).toBe(true);
    expect(report.mock.calls[0][2]).toBe('deadline_redact_jpeg');
  });
});
