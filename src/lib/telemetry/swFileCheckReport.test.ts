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
    delete: async (req: { url: string }) => store.delete(req.url),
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
  it('reports each valid hit as a chunk_load error and deletes the record', async () => {
    const store = stubCaches({ b1: { v: 1, build: 'b1', hits: ['pdfjs_worker:serve:shorter', 'css:copy:same'] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(2);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect(area).toBe('chunk_load');
    expect((error as Error).name).toBe('SavedFileMismatch');
    expect((error as Error).message).toBe('saved code file differs from the build');
    expect(step).toBe('sw_pdfjs_worker_serve_shorter');
    expect(vi.mocked(reportError).mock.calls[1]![2]).toBe('sw_css_copy_same');
    expect([...store.keys()].some((k) => k.startsWith(PREFIX))).toBe(false);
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
});
