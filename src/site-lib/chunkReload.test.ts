import { describe, expect, it, vi } from 'vitest';
import { hasChunkLoadFailure } from '#lib/app/chunkLoadFailure.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

import { reportCodeNotLoaded } from '#lib/telemetry/errorReport.ts';
import { drainPromises } from '../test/support/drainPromises.ts';
import {
  CHUNK_RELOAD_WINDOW_MS,
  decideChunkReload,
  installChunkReload,
} from './chunkReload.ts';

describe('decideChunkReload', () => {
  const now = 1_000_000;
  const base = { canRecord: true, online: true };
  it('reports a held tab, whatever else is true', () => {
    expect(decideChunkReload({ ...base, held: true, lastReloadAt: null, now })).toBe('report-held');
    expect(decideChunkReload({ ...base, held: true, lastReloadAt: now - 1, now })).toBe('report-held');
  });
  it('reloads with no earlier reload', () => {
    expect(decideChunkReload({ ...base, held: false, lastReloadAt: null, now })).toBe('reload');
  });
  it('reports a repeat inside the window and reloads at its edge', () => {
    expect(decideChunkReload({ ...base, held: false, lastReloadAt: now - (CHUNK_RELOAD_WINDOW_MS - 1), now })).toBe('report-repeat');
    expect(decideChunkReload({ ...base, held: false, lastReloadAt: now - CHUNK_RELOAD_WINDOW_MS, now })).toBe('reload');
  });
  it('reports instead of reloading when the record cannot be kept', () => {
    expect(decideChunkReload({ ...base, canRecord: false, held: false, lastReloadAt: null, now })).toBe('report-unrecorded');
  });
  it('reports offline instead of reloading', () => {
    expect(decideChunkReload({ ...base, online: false, held: false, lastReloadAt: null, now })).toBe('report-offline');
  });
});

function setup(opts: { exportHeld?: boolean; held?: boolean; online?: boolean; heldAfterFlush?: boolean; storage?: Storage | null; flush?: () => Promise<void>; store?: Map<string, string>; settle?: () => Promise<void>; name?: string; ignoreNameWrites?: boolean } = {}) {
  const pending: boolean[] = [];
  const listeners = new Map<string, (event: any) => void>();
  const calls: string[] = [];
  const store = opts.store ?? new Map<string, string>();
  const storage = opts.storage === undefined
    ? ({
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      } as unknown as Storage)
    : opts.storage;
  let nameValue = opts.name ?? '';
  const win = {
    // A browser that ignores window.name writes keeps the first value forever.
    get name() { return nameValue; },
    set name(v: string) { if (!opts.ignoreNameWrites) nameValue = v; },
    addEventListener: (type: string, fn: (event: any) => void) => { listeners.set(type, fn); },
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: location.reload cannot run in a test, the mock records the order
    location: { reload: vi.fn(() => { calls.push('reload'); }) },
  };
  // The real reportCodeNotLoaded, reached through the default lazy import; its calls are what the tests read.
  const report = vi.mocked(reportCodeNotLoaded);
  report.mockClear();
  let held = !!opts.held;
  const flush = opts.flush ?? (async () => { calls.push('flush'); if (opts.heldAfterFlush) held = true; });
  let t = 5_000_000;
  installChunkReload({
    win: win as any,
    storage: () => storage,
    now: () => t,
    flush,
    isHeld: () => held,
    isExportHeld: () => !!opts.exportHeld,
    isOnline: () => opts.online !== false,
    settle: opts.settle ?? (async () => {}),
    // Like the real one, only a change counts.
    setReloadPending: (value: boolean) => { if ((pending.at(-1) ?? false) !== value) pending.push(value); },
  });
  return { listeners, calls, store, win, report, pending, advance: (ms: number) => { t += ms; } };
}

const preloadEvent = () => ({ payload: new TypeError('Failed to fetch dynamically imported module'), preventDefault: vi.fn() });
// The product imports the reporter on demand; awaiting the same import settles after its own. Twice, for a report that follows a report.
const flushMicrotasks = async () => {
  for (let i = 0; i < 2; i += 1) {
    await drainPromises();
    await import('#lib/telemetry/errorReport.ts');
  }
  await drainPromises();
};

describe('installChunkReload while the page is leaving', () => {
  // WebKit rejects module loads a navigation cancels with "Importing a module script failed.":
  // reloading then would take the person back to the page they were leaving.
  const gated = () => {
    let release!: () => void;
    const settle = () => new Promise<void>((r) => { release = r; });
    return { settle, release: () => release() };
  };

  const failed = () => ({ reason: new TypeError('Importing a module script failed.') });
  const steps = (s: ReturnType<typeof setup>) => s.report.mock.calls.map((c) => c[1]);

  it.each(['pagehide', 'beforeunload'])('a failure followed by %s does not reload', async (leaving) => {
    const gate = gated();
    const s = setup({ settle: gate.settle });
    s.listeners.get('unhandledrejection')!(failed());
    s.listeners.get(leaving)!({ persisted: false });
    gate.release();
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.store.size).toBe(0);
  });

  it('a page gone for good before the decision reports once that it left', async () => {
    const gate = gated();
    const s = setup({ settle: gate.settle });
    s.listeners.get('unhandledrejection')!(failed());
    s.listeners.get('beforeunload')!({}); // can be cancelled, so says nothing yet
    await flushMicrotasks();
    expect(steps(s)).toEqual([]);
    s.listeners.get('pagehide')!({ persisted: false });
    gate.release();
    await flushMicrotasks();
    expect(steps(s)).toEqual(['chunk_failure_left']);
  });

  it('a page kept for back-forward reports only what it decides on return', async () => {
    const gate = gated();
    const s = setup({ settle: gate.settle });
    s.listeners.get('unhandledrejection')!(failed());
    s.listeners.get('pagehide')!({ persisted: true });
    s.listeners.get('pageshow')!({ persisted: true });
    gate.release();
    await flushMicrotasks();
    expect(steps(s)).toEqual(['chunk_failure_reload']);
  });

  it('leaving after the decision adds no report', async () => {
    const s = setup();
    s.listeners.get('unhandledrejection')!(failed());
    await flushMicrotasks();
    s.listeners.get('pagehide')!({ persisted: false });
    await flushMicrotasks();
    expect(steps(s)).toEqual(['chunk_failure_reload']);
  });

  it('a page back from the back-forward cache reloads on a later failure', async () => {
    const first = gated();
    let settle = first.settle;
    const s = setup({ settle: () => settle() });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    s.listeners.get('pagehide')!({ persisted: true });
    first.release();
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    s.listeners.get('pageshow')!({ persisted: true });
    settle = async () => {};
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });
});

describe('installChunkReload', () => {
  // PDK-134: an 'open' hold guards a file that only sits in memory; when the file that just failed is all that is open, nothing is lost.
  const handed = (onlyThisFileOpen: boolean) => ({ detail: { error: new TypeError('Failed to fetch dynamically imported module'), onlyThisFileOpen }, preventDefault: vi.fn() });
  it('a handed-over failure with only the failed file open reloads past an open hold', async () => {
    const s = setup({ held: true });
    const event = handed(true);
    s.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });
  it('the same failure seen first as a preload error, then handed over with only the file open, reloads past the open hold', async () => {
    const s = setup({ held: true });
    const preload = preloadEvent();
    s.listeners.get('vite:preloadError')!(preload);
    expect(preload.preventDefault).not.toHaveBeenCalled();
    const event = handed(true);
    s.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });
  it('an export in flight still holds it, even with only the failed file open', async () => {
    const s = setup({ held: true, exportHeld: true });
    const event = handed(true);
    s.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(s.win.location.reload).not.toHaveBeenCalled();
  });
  it('a handed-over failure with other work open respects the open hold', async () => {
    const s = setup({ held: true });
    const event = handed(false);
    s.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(s.win.location.reload).not.toHaveBeenCalled();
  });
  it('a failure a tool caught and handed over reloads like an escaped one and says so', async () => {
    const s = setup();
    const event = { detail: { error: new TypeError('Failed to fetch dynamically imported module'), onlyThisFileOpen: false }, preventDefault: vi.fn() };
    s.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
    expect(s.calls.indexOf('flush')).toBeLessThan(s.calls.indexOf('reload'));
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });
  it('a handed-over failure on the reloaded page, inside the window, does not reload and lets the tool show its error', async () => {
    const store = new Map<string, string>();
    const first = setup({ store });
    first.listeners.get('pdkef:chunk-failure')!({ detail: { error: new TypeError('Failed to fetch dynamically imported module'), onlyThisFileOpen: false }, preventDefault: vi.fn() });
    await flushMicrotasks();
    const second = setup({ store });
    const event = { detail: { error: new TypeError('Failed to fetch dynamically imported module'), onlyThisFileOpen: false }, preventDefault: vi.fn() };
    second.listeners.get('pdkef:chunk-failure')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(second.win.location.reload).not.toHaveBeenCalled();
  });
  it('reloads after the flush, records the time and reports once', async () => {
    const s = setup();
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.calls.indexOf('flush')).toBeGreaterThanOrEqual(0);
    expect(s.calls.indexOf('flush')).toBeLessThan(s.calls.indexOf('reload'));
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    expect(s.report).toHaveBeenCalledTimes(1);
    expect(s.report.mock.calls[0][1]).toMatch(/^chunk_failure/);
    expect(s.store.size).toBe(1);
  });

  it('waits for a slow flush before reloading', async () => {
    let release!: () => void;
    const s = setup({ flush: () => new Promise<void>((r) => { release = r; }) });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    release();
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('a held tab reports and neither reloads nor prevents default', async () => {
    const s = setup({ held: true });
    const event = preloadEvent();
    s.listeners.get('vite:preloadError')!(event);
    await flushMicrotasks();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report).toHaveBeenCalledTimes(1);
    expect(s.report.mock.calls[0][1]).toBe('chunk_failure_held');
  });

  it('a second failure inside the window, on the reloaded page, reports and does not reload', async () => {
    const first = setup();
    first.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(first.win.location.reload).toHaveBeenCalledTimes(1);
    // The reload gave a new page: fresh listeners, the same session storage.
    const second = setup({ store: first.store });
    const event = preloadEvent();
    second.listeners.get('vite:preloadError')!(event);
    await flushMicrotasks();
    expect(second.win.location.reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(second.report.mock.calls[0][1]).toBe('chunk_failure_repeat');
  });

  const throwingStorage = () => ({
    getItem: () => { throw new Error('denied'); },
    setItem: () => { throw new Error('denied'); },
    removeItem: () => { throw new Error('denied'); },
  } as unknown as Storage);

  it('storage that throws reports and does not reload or prevent default', async () => {
    const s = setup({ storage: throwingStorage(), name: 'other' });
    const event = preloadEvent();
    s.listeners.get('vite:preloadError')!(event);
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_unrecorded']);
  });

  it('no storage at all reports and does not reload', async () => {
    const s = setup({ storage: null, name: 'other' });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_unrecorded']);
  });

  it('a write that does not read back reports and does not reload', async () => {
    const storage = { getItem: () => null, setItem: () => {}, removeItem: () => {} } as unknown as Storage;
    const s = setup({ storage, name: 'other' });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report.mock.calls[0][1]).toBe('chunk_failure_unrecorded');
  });

  it('throwing storage and an empty window.name reloads once and records in window.name', async () => {
    const first = setup({ storage: throwingStorage() });
    first.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(first.win.location.reload).toHaveBeenCalledTimes(1);
    expect(first.win.name).toBe('pdkef:chunk-reload-at=5000000');
    // The reload gave a new page: the tab's name stays, storage is still unusable.
    const second = setup({ storage: throwingStorage(), name: first.win.name });
    second.advance(10_000);
    second.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(second.win.location.reload).not.toHaveBeenCalled();
    expect(second.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_repeat']);
  });

  it('a window.name that ignores writes, with unusable storage, reports unrecorded and does not reload', async () => {
    const s = setup({ storage: throwingStorage(), ignoreNameWrites: true });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_unrecorded']);
  });

  it('the name probe restores a previous record of ours exactly', async () => {
    const s = setup({ storage: throwingStorage(), name: 'pdkef:chunk-reload-at=4990000' });
    s.advance(100_000);
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    expect(s.win.name).toBe('pdkef:chunk-reload-at=5100000');
  });

  it('installing clears our own stale window.name record and never a foreign name', () => {
    const stale = setup({ name: 'pdkef:chunk-reload-at=4900000' });
    expect(stale.win.name).toBe('');
    const fresh = setup({ name: 'pdkef:chunk-reload-at=4990000' });
    expect(fresh.win.name).toBe('pdkef:chunk-reload-at=4990000');
    const foreign = setup({ name: 'someone-elses-window' });
    expect(foreign.win.name).toBe('someone-elses-window');
  });

  it('a window.name record far in the future is no record and does not suppress the reload', async () => {
    const s = setup({ storage: throwingStorage(), name: 'pdkef:chunk-reload-at=9000000' });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('a foreign window.name with unusable storage reports unrecorded and is left alone', async () => {
    const s = setup({ storage: throwingStorage(), name: 'someone-elses-window' });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.win.name).toBe('someone-elses-window');
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_unrecorded']);
  });

  it('a held tab reports once even when the failure arrives twice', async () => {
    const s = setup({ held: true });
    const error = new TypeError('Failed to fetch dynamically imported module');
    s.listeners.get('vite:preloadError')!({ payload: error, preventDefault: vi.fn() });
    s.listeners.get('unhandledrejection')!({ reason: error });
    await flushMicrotasks();
    s.listeners.get('unhandledrejection')!({ reason: error });
    await flushMicrotasks();
    expect(s.report).toHaveBeenCalledTimes(1);
    expect(s.win.location.reload).not.toHaveBeenCalled();
  });

  it('offline reports and does not reload', async () => {
    const s = setup({ online: false });
    const event = preloadEvent();
    s.listeners.get('vite:preloadError')!(event);
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(event.preventDefault).not.toHaveBeenCalled();
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_offline']);
  });

  it('a hold that starts during the flush stops the reload and reports held', async () => {
    const s = setup({ heldAfterFlush: true });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_reload', 'chunk_failure_held']);
  });

  it('two events in one tick reload once', async () => {
    const s = setup();
    s.listeners.get('vite:preloadError')!(preloadEvent());
    s.listeners.get('unhandledrejection')!({ reason: new TypeError('Importing a module script failed.') });
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    expect(s.report).toHaveBeenCalledTimes(1);
  });

  const twoInOneWindow = async (opts: { held?: boolean; online?: boolean }) => {
    let release!: () => void;
    const s = setup({ ...opts, settle: () => new Promise<void>((r) => { release = r; }) });
    const first = preloadEvent();
    const second = preloadEvent();
    s.listeners.get('vite:preloadError')!(first);
    s.listeners.get('vite:preloadError')!(second);
    release();
    await flushMicrotasks();
    return { s };
  };

  // Vite resolves a default-prevented import() to undefined, and the tool then calls the person's file damaged.
  it('a preload error that reloads is left to fail the import, so the tool can hand the failure over', async () => {
    const s = setup();
    const event = preloadEvent();
    s.listeners.get('vite:preloadError')!(event);
    expect(event.preventDefault).not.toHaveBeenCalled();
    const handedOver = { detail: { error: event.payload, onlyThisFileOpen: false }, preventDefault: vi.fn() };
    s.listeners.get('pdkef:chunk-failure')!(handedOver);
    await flushMicrotasks();
    expect(handedOver.preventDefault).toHaveBeenCalledTimes(1);
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    expect(s.report).toHaveBeenCalledTimes(1);
  });

  it('a cut-off code file, whose error names no import, is still handed over when the page reloads for it', () => {
    const s = setup();
    const payload = new SyntaxError('Unexpected end of input');
    s.listeners.get('vite:preloadError')!({ payload, preventDefault: vi.fn() });
    expect(hasChunkLoadFailure(new Error('open failed', { cause: payload }))).toBe(true);
  });

  it('the same error is left as it is on a tab that will not reload', () => {
    const s = setup({ held: true });
    const payload = new SyntaxError('Unexpected end of input');
    s.listeners.get('vite:preloadError')!({ payload, preventDefault: vi.fn() });
    expect(hasChunkLoadFailure(payload)).toBe(false);
  });

  it('a stylesheet that fails to preload is prevented, so its module still loads before the reload', () => {
    const s = setup();
    const event = { payload: new Error('Unable to preload CSS for /shared/x.css'), preventDefault: vi.fn() };
    s.listeners.get('vite:preloadError')!(event);
    expect(event.preventDefault).toHaveBeenCalledTimes(1);
  });

  it('two failures in one settle window, about to reload, reload once', async () => {
    const { s } = await twoInOneWindow({});
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });

  it.each([['held', { held: true }], ['offline', { online: false }]])('two failures in one settle window while %s report once and do not reload', async (_name, opts) => {
    const { s } = await twoInOneWindow(opts);
    expect(s.report).toHaveBeenCalledTimes(1);
    expect(s.win.location.reload).not.toHaveBeenCalled();
  });

  it('reloads on an unhandled rejection carrying an import failure', async () => {
    const s = setup();
    s.listeners.get('unhandledrejection')!({ reason: new TypeError('error loading dynamically imported module: x') });
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });

  // MEM-51: the same rules for the guard's failure, which also arrives as a preload error (a wrapped import) or a bare rejection.
  describe('an interface guard failure (MEM-51)', () => {
    const mismatch = () => new Error('pdkef:chunk-interface-mismatch scan-late');

    it('reloads once after the flush, from a preload error', async () => {
      const s = setup();
      const event = { payload: mismatch(), preventDefault: vi.fn() };
      s.listeners.get('vite:preloadError')!(event);
      await flushMicrotasks();
      expect(event.preventDefault).not.toHaveBeenCalled();
      expect(s.calls.indexOf('flush')).toBeLessThan(s.calls.indexOf('reload'));
      expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    });

    it('reloads once from an unhandled rejection, even when it arrives twice', async () => {
      const s = setup();
      s.listeners.get('unhandledrejection')!({ reason: mismatch() });
      s.listeners.get('unhandledrejection')!({ reason: new SyntaxError("The requested module './x.js' does not provide an export named 'pdkefIface'") });
      await flushMicrotasks();
      expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    });

    it('never reloads while an update hold is set', async () => {
      const s = setup({ held: true });
      s.listeners.get('unhandledrejection')!({ reason: mismatch() });
      await flushMicrotasks();
      expect(s.win.location.reload).not.toHaveBeenCalled();
      expect(s.report.mock.calls[0][1]).toBe('chunk_failure_held');
    });

    it('does not reload when a hold starts during the flush', async () => {
      const s = setup({ heldAfterFlush: true });
      s.listeners.get('unhandledrejection')!({ reason: mismatch() });
      await flushMicrotasks();
      expect(s.win.location.reload).not.toHaveBeenCalled();
    });

    it('reloads at most once per window: the reloaded page that fails again reports a repeat', async () => {
      const store = new Map<string, string>();
      const first = setup({ store });
      first.listeners.get('unhandledrejection')!({ reason: mismatch() });
      await flushMicrotasks();
      expect(first.win.location.reload).toHaveBeenCalledTimes(1);
      const reloaded = setup({ store });
      reloaded.listeners.get('unhandledrejection')!({ reason: mismatch() });
      await flushMicrotasks();
      expect(reloaded.win.location.reload).not.toHaveBeenCalled();
      expect(reloaded.report.mock.calls.map((c) => c[1])).toEqual(['chunk_failure_repeat']);
    });
  });

  it('ignores an unrelated unhandled rejection', async () => {
    const s = setup();
    s.listeners.get('unhandledrejection')!({ reason: new Error('boom') });
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.report).not.toHaveBeenCalled();
  });
});

// PDK-158: a file a tool carries (carryOnReload.ts) must still be carried when the flush runs, after the settle.
describe('installChunkReload marks a reload pending', () => {
  it('from the decision to reload until the page reloads', async () => {
    const s = setup();
    s.listeners.get('vite:preloadError')!(preloadEvent());
    expect(s.pending).toEqual([true]);
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
    expect(s.pending).toEqual([true]);
  });

  it('when a hand-off with only the file open turns a held preload error into a reload, before the settle', async () => {
    let release!: () => void;
    const s = setup({ held: true, settle: () => new Promise<void>((r) => { release = r; }) });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    expect(s.pending).toEqual([]);
    s.listeners.get('pdkef:chunk-failure')!({ detail: { error: new TypeError('Failed to fetch dynamically imported module'), onlyThisFileOpen: true }, preventDefault: vi.fn() });
    expect(s.pending).toEqual([true]);
    release();
    await flushMicrotasks();
    expect(s.win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('never, when the failure is declined at once', async () => {
    const s = setup({ online: false });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.pending).toEqual([]);
  });

  it('and calls it off when the reload does not happen after all', async () => {
    const s = setup({ heldAfterFlush: true });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    await flushMicrotasks();
    expect(s.win.location.reload).not.toHaveBeenCalled();
    expect(s.pending).toEqual([true, false]);
  });

  it('and calls it off when the page turns out to be leaving', async () => {
    let release!: () => void;
    const s = setup({ settle: () => new Promise<void>((r) => { release = r; }) });
    s.listeners.get('vite:preloadError')!(preloadEvent());
    s.listeners.get('pagehide')!({ persisted: true });
    release();
    await flushMicrotasks();
    expect(s.pending).toEqual([true, false]);
  });
});
