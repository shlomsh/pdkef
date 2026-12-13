// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './errorReport.ts';
import { reportSavedFileChecks, resetSavedFileChecksForTest } from './swFileCheckReport.ts';

vi.mock('./errorReport.ts', { spy: true });

const PREFIX = 'https://pdkef.test/__maint/sw-file-check/';

/** A minimal in-memory Cache Storage holding one maint cache. */
function stubCaches(records: Record<string, unknown>) {
  const store = new Map(Object.entries(records).map(([build, value]) => [`${PREFIX}${build}`, value]));
  store.set('https://pdkef.test/__maint/other/x', { v: 1 });
  const cache = {
    keys: async () => [...store.keys()].map((url) => ({ url })),
    match: async (req: { url: string }) => (store.has(req.url) ? { json: async () => store.get(req.url) } : undefined),
    put: async (req: { url: string }, res: Response) => {
      store.set(req.url, JSON.parse(await res.text()));
    },
  };
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no Cache Storage
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { open: async () => cache } });
  return store;
}

beforeEach(() => {
  resetSavedFileChecksForTest();
  vi.mocked(reportError).mockClear();
});
afterEach(() => {
  Reflect.deleteProperty(globalThis, 'caches');
});

describe('reportSavedFileChecks', () => {
  it('reports each valid hit as a chunk_load error and keeps the record, marking them sent', async () => {
    const store = stubCaches({ b1: { v: 1, build: 'b1', hits: ['pdfjs_worker:serve:shorter', 'css:copy:same'] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(2);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect(area).toBe('chunk_load');
    expect((error as Error).name).toBe('SavedFileMismatch');
    expect((error as Error).message).toBe('saved code file differs from the build');
    expect(step).toBe('sw_pdfjs_worker_serve_shorter');
    expect(vi.mocked(reportError).mock.calls[1]![2]).toBe('sw_css_copy_same');
    expect(store.get(`${PREFIX}b1`)).toEqual({ v: 1, build: 'b1', hits: ['pdfjs_worker:serve:shorter', 'css:copy:same'], sent: ['pdfjs_worker:serve:shorter', 'css:copy:same'] });
    expect(store.has('https://pdkef.test/__maint/other/x')).toBe(true);
  });
  it('skips invalid hits silently', async () => {
    stubCaches({ b1: { v: 1, hits: ['nope', 42, 'css:copy:bigger', 'wasm:serve:longer'] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![2]).toBe('sw_wasm_serve_longer');
  });
  it('does nothing on a second call', async () => {
    stubCaches({ b1: { hits: ['css:copy:same'] } });
    await reportSavedFileChecks();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
  });
  it('does nothing without Cache Storage', async () => {
    await expect(reportSavedFileChecks()).resolves.toBeUndefined();
    expect(reportError).not.toHaveBeenCalled();
  });
  it('does nothing offline and leaves the record untouched', async () => {
    const record = { v: 1, build: 'b1', hits: ['css:copy:same'], sent: [] };
    const store = stubCaches({ b1: record });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot go offline
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    await reportSavedFileChecks();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: undoes the navigator.onLine override above
    Reflect.deleteProperty(navigator, 'onLine');
    expect(reportError).not.toHaveBeenCalled();
    expect(store.get(`${PREFIX}b1`)).toEqual(record);
  });
  it('sends at most 3 per page, then the rest on the next page, never resending', async () => {
    const hits = ['css:copy:same', 'css:copy:longer', 'css:copy:shorter', 'wasm:copy:same', 'wasm:copy:longer'];
    const store = stubCaches({ b1: { v: 1, build: 'b1', hits, sent: [] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(3);
    resetSavedFileChecksForTest();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(5);
    const steps = vi.mocked(reportError).mock.calls.map((call) => call[2]);
    expect(new Set(steps).size).toBe(5);
    resetSavedFileChecksForTest();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(5);
    expect((store.get(`${PREFIX}b1`) as { sent: string[] }).sent).toEqual(hits);
  });
  it('never resends a hit already in sent', async () => {
    stubCaches({ b1: { v: 1, build: 'b1', hits: ['css:copy:same', 'wasm:copy:same'], sent: ['css:copy:same'] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![2]).toBe('sw_wasm_copy_same');
  });
});
