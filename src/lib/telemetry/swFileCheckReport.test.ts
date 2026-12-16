// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './errorReport.ts';
import { reportSavedFileChecks, resetSavedFileChecksForTest } from './swFileCheckReport.ts';
import { CodeError } from './diagnosedError.ts';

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

const hit = (file: string, outcome = 'served', extra: Record<string, unknown> = {}) => ({
  file, kind: 'pdfjs_worker', have: '0f3a9c1e22b4d5e6:1000', want: '9e8d7c6b5a493827:1200', outcome, from: 'c16-oldbuild', to: 'c16-newbuild', ...extra,
});
const keyOf = (h: { file: string; outcome: string }) => `${h.file}|${h.outcome}`;

describe('reportSavedFileChecks', () => {
  it('reports a served stale file by name, with what it holds, what the build expects and both builds', async () => {
    const h = hit('pdfjsWorker.A1.js', 'served', { from_commit: 'abc1234' });
    const store = stubCaches({ b1: { v: 2, build: 'b1', hits: [h], sent: [] } });
    await reportSavedFileChecks();
    const [area, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect(area).toBe('chunk_load');
    expect(step).toBe('sw_pdfjs_worker_served');
    expect(error).toBeInstanceOf(CodeError);
    expect((error as CodeError).name).toBe('StaleCodeFileServed');
    expect((error as CodeError).facts).toEqual({
      file: 'pdfjsWorker.A1.js', have_hash: '0f3a9c1e22b4d5e6', have_bytes: 'under_1mb', want_hash: '9e8d7c6b5a493827', want_bytes: 'under_1mb',
      from_build: 'c16-oldbuild', from_commit: 'abc1234', to_build: 'c16-newbuild',
    });
    expect((error as Error).message).toMatch(/^pdfjsWorker\.A1\.js ran from a saved copy that differs from this build: from_commit=abc1234 /);
    expect(store.get(`${PREFIX}b1`)).toMatchObject({ sent: [keyOf(h)] });
  });
  it('keeps the builds, the commit and both sizes inside the 200-character message cap', async () => {
    stubCaches({ b1: { v: 2, hits: [hit('pdfjsWorker.Bx7Qa1Zk.mjs', 'kept', { from: 'c16-2fbc50a0ed20', to: 'c16-9a8b7c6d5e4f', from_commit: 'abc1234' })] } });
    await reportSavedFileChecks();
    const message = (vi.mocked(reportError).mock.calls[0]![1] as Error).message.slice(0, 200);
    for (const part of ['from_commit=abc1234', 'from_build=c16-2fbc50a0ed20', 'to_build=c16-9a8b7c6d5e4f', 'have_bytes=under_1mb', 'want_bytes=under_1mb']) expect(message).toContain(part);
  });
  it('names a copy kept after a failed download StaleCodeFileKept', async () => {
    stubCaches({ b1: { v: 2, hits: [hit('app.A1.css', 'kept', { kind: 'css' })] } });
    await reportSavedFileChecks();
    const [, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect((error as Error).name).toBe('StaleCodeFileKept');
    expect(step).toBe('sw_css_kept');
  });
  it('skips invalid and old-format hits silently', async () => {
    stubCaches({ b1: { v: 1, hits: ['pdfjs_worker:serve:shorter', 42, { file: 'x.js' }, hit('ok.A1.js', 'healed'), hit('ok.A1.js')] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![2]).toBe('sw_pdfjs_worker_served');
  });
  it('does nothing on a second call', async () => {
    stubCaches({ b1: { hits: [hit('a.js')] } });
    await reportSavedFileChecks();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
  });
  it('does nothing without Cache Storage', async () => {
    await expect(reportSavedFileChecks()).resolves.toBeUndefined();
    expect(reportError).not.toHaveBeenCalled();
  });
  it('does nothing offline and leaves the record untouched', async () => {
    const record = { v: 2, build: 'b1', hits: [hit('a.js')], sent: [] };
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
    const hits = ['a.js', 'b.js', 'c.js', 'd.js', 'e.js'].map((file) => hit(file));
    const store = stubCaches({ b1: { v: 2, build: 'b1', hits, sent: [] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(3);
    resetSavedFileChecksForTest();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(5);
    resetSavedFileChecksForTest();
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(5);
    expect((store.get(`${PREFIX}b1`) as { sent: string[] }).sent).toEqual(hits.map(keyOf));
  });
  it('never resends a hit already in sent', async () => {
    stubCaches({ b1: { v: 2, build: 'b1', hits: [hit('a.js'), hit('b.js', 'kept')], sent: ['a.js|served'] } });
    await reportSavedFileChecks();
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]![2]).toBe('sw_pdfjs_worker_kept');
  });
});
