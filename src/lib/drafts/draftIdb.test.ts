import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../telemetry/errorReport.ts', { spy: true });

import { reportError } from '../telemetry/errorReport.ts';
import { DraftStoreOpenTimedOut, hasIndexedDB, reportStoreError, storedSize, withStore } from './draftIdb.ts';

describe('draftIdb', () => {
  afterEach(() => { vi.mocked(reportError).mockClear(); });

  it('does not report the two environment errors', () => {
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'InvalidStateError' }), 'open', 'DraftSave', { op: 'write', bytes: 1 });
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'UnknownError' }), 'open', 'DraftSave', { op: 'write', bytes: 1 });
    // a DraftStoreOpenTimedOut was already reported by withDeadline under its own step (PDK-147)
    reportStoreError('drafts', new DraftStoreOpenTimedOut({ limitMs: 10_000, dbVersion: 1 }), 'save', 'DraftSave', { op: 'write', bytes: 1 });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports any other error', () => {
    const error = new Error('boom');
    reportStoreError('drafts', error, 'step', 'DraftSave', { op: 'write', bytes: 1 });
    expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DraftSaveFailed', cause: error }), 'step');
  });

  describe('deadlines (PDK-147)', () => {
    afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

    const never = () => ({ result: undefined } as Record<string, unknown>);

    it('rejects a never-settling open after 10 s and tries again on the next call', async () => {
      vi.useFakeTimers();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB hangs on demand, and a never-settling open is the case under test.
      const open = vi.fn(never);
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the same never-settling open, installed as the page's IndexedDB.
      vi.stubGlobal('indexedDB', { open });
      const first = withStore('readonly', () => 1);
      const caught = first.catch((e: Error) => e);
      await vi.advanceTimersByTimeAsync(9_999);
      expect(open).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(await caught).toMatchObject({ name: 'DraftStoreOpenTimedOut', pillar: 'work' });
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DraftStoreOpenTimedOut' }), 'deadline_idb_open');
      const second = withStore('readonly', () => 1).catch(() => undefined);
      expect(open).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(10_000);
      await second;
    });

    it('reports a blocked open once and keeps waiting for it', async () => {
      vi.useFakeTimers();
      const request = never();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB stays blocked on demand, and a blocked open is the case under test.
      vi.stubGlobal('indexedDB', { open: () => request });
      const pending = withStore('readonly', () => 1).catch((e: Error) => e);
      (request.onblocked as () => void)();
      expect(reportError).toHaveBeenCalledTimes(1);
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DraftStoreOpenBlocked' }), 'idb_open_blocked');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toMatchObject({ name: 'DraftStoreOpenTimedOut' });
    });

    it('reports a slow transaction after 10 s but lets it finish, then closes the connection', async () => {
      vi.useFakeTimers();
      const close = vi.fn();
      const tx: Record<string, unknown> = { objectStore: () => ({}) };
      const db = { transaction: () => tx, close };
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB transaction is slow on demand, and a slow commit is the case under test.
      vi.stubGlobal('indexedDB', { open: () => { const r: Record<string, unknown> = {}; queueMicrotask(() => { r.result = db; (r.onsuccess as () => void)(); }); return r; } });
      const saving = withStore('readwrite', () => 'saved');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DraftStoreTransactionStalled' }), 'stall_idb_tx');
      (tx.oncomplete as () => void)(); // the slow save commits after all
      await expect(saving).resolves.toBe('saved');
      expect(close).toHaveBeenCalled();
    });

    it('says in the stall report how much the work wrote and that the work itself had finished', async () => {
      vi.useFakeTimers();
      const puts: unknown[] = [];
      const tx: Record<string, unknown> = { objectStore: () => ({ put: (v: unknown) => { puts.push(v); } }) };
      const db = { transaction: () => tx, close: () => {} };
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB transaction is slow on demand, and a slow commit is the case under test.
      vi.stubGlobal('indexedDB', { open: () => { const r: Record<string, unknown> = {}; queueMicrotask(() => { r.result = db; (r.onsuccess as () => void)(); }); return r; } });
      const saving = withStore('readwrite', (store) => { store.put({ tool: 'redact', bytes: new Uint8Array(2 * 1024 * 1024) }); });
      await vi.advanceTimersByTimeAsync(12_000); // 10 s plus 1 s per MiB put
      expect(puts).toHaveLength(1);
      const stalled = vi.mocked(reportError).mock.calls.find(([, , step]) => step === 'stall_idb_tx')?.[1] as { facts: Record<string, unknown> };
      expect(stalled.facts).toMatchObject({ writes: 1, deletes: 0, put_bytes: 'under_10mb', work_done: true });
      (tx.oncomplete as () => void)();
      await saving;
    });

    it('says in the stall report how many transactions on this page were already open', async () => {
      vi.useFakeTimers();
      const txs: Record<string, unknown>[] = [];
      const db = { transaction: () => { const tx = { objectStore: () => ({}) } as Record<string, unknown>; txs.push(tx); return tx; }, close: () => {} };
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB transaction is slow on demand, and a slow commit is the case under test.
      vi.stubGlobal('indexedDB', { open: () => { const r: Record<string, unknown> = {}; queueMicrotask(() => { r.result = db; (r.onsuccess as () => void)(); }); return r; } });
      const said = () => vi.mocked(reportError).mock.calls
        .filter(([, , step]) => step === 'stall_idb_tx')
        .map(([, error]) => (error as unknown as { facts: Record<string, unknown> }).facts.busy);
      const first = withStore('readwrite', () => 'first');
      await vi.advanceTimersByTimeAsync(1);
      const second = withStore('readonly', () => 'second');
      await vi.advanceTimersByTimeAsync(10_001);
      expect(said()).toEqual([0, 1]);
      const end = () => { for (const tx of txs) (tx.oncomplete as () => void)(); };
      end();
      await Promise.all([first, second]);
      // Once both have ended, a later one is behind nothing.
      vi.mocked(reportError).mockClear();
      const third = withStore('readonly', () => 'third');
      await vi.advanceTimersByTimeAsync(10_001);
      expect(said()).toEqual([0]);
      end();
      await third;
    });

    describe('the allowance grows with what a save puts', () => {
      const MiB = 1024 * 1024;
      const slowCommit = () => {
        const tx: Record<string, unknown> = { objectStore: () => ({ put: () => {} }) };
        const db = { transaction: () => tx, close: () => {} };
        // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB transaction is slow on demand, and a slow commit is the case under test.
        vi.stubGlobal('indexedDB', { open: () => { const r: Record<string, unknown> = {}; queueMicrotask(() => { r.result = db; (r.onsuccess as () => void)(); }); return r; } });
        return tx;
      };
      const stalls = () => vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'stall_idb_tx');
      const put = (mib: number) => (store: IDBObjectStore) => { store.put({ bytes: new Uint8Array(mib * MiB) }); };

      it('reports nothing for a 30 MiB put whose commit takes 15 s', async () => {
        vi.useFakeTimers();
        const tx = slowCommit();
        const saving = withStore('readwrite', put(30));
        await vi.advanceTimersByTimeAsync(15_000);
        expect(stalls()).toHaveLength(0);
        (tx.oncomplete as () => void)();
        await saving;
        await vi.advanceTimersByTimeAsync(60_000);
        expect(stalls()).toHaveLength(0);
      });

      it('reports nothing for a 30 MiB put made in a request callback, after the work returned, the way recents saves a file', async () => {
        vi.useFakeTimers();
        const tx = slowCommit();
        const saving = withStore('readwrite', (store) => { setTimeout(() => put(30)(store), 5); });
        await vi.advanceTimersByTimeAsync(15_000);
        expect(stalls()).toHaveLength(0);
        (tx.oncomplete as () => void)();
        await saving;
        await vi.advanceTimersByTimeAsync(60_000);
        expect(stalls()).toHaveLength(0);
      });

      it('reports once at 40 s, with the whole allowance as its limit, for a 30 MiB put whose commit never finishes', async () => {
        vi.useFakeTimers();
        slowCommit();
        void withStore('readwrite', put(30));
        await vi.advanceTimersByTimeAsync(39_999);
        expect(stalls()).toHaveLength(0);
        await vi.advanceTimersByTimeAsync(1);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(stalls()).toHaveLength(1);
        const stalled = stalls()[0][1] as { limitMs: number; facts: Record<string, unknown> };
        expect(stalled.limitMs).toBe(40_000);
        expect(stalled.facts).toMatchObject({ put_bytes: 'under_50mb', work_done: true, elapsed_ms: 40_000 });
      });

      it('still reports a work that never settles at 10 s with a 10 s limit', async () => {
        vi.useFakeTimers();
        slowCommit();
        void withStore('readwrite', () => new Promise<void>(() => {}));
        await vi.advanceTimersByTimeAsync(10_000);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(stalls()).toHaveLength(1);
        const stalled = stalls()[0][1] as { limitMs: number; facts: Record<string, unknown> };
        expect(stalled.limitMs).toBe(10_000);
        expect(stalled.facts).toMatchObject({ work_done: false });
      });

      describe('a transaction that has already ended arms no new watch', () => {
        const listeners = new Set<unknown>();
        const stubDocument = () => {
          listeners.clear();
          // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node has no document, and counting the visibility listeners left behind is the case under test.
          vi.stubGlobal('document', {
            visibilityState: 'visible',
            addEventListener: (_type: string, fn: unknown) => { listeners.add(fn); },
            removeEventListener: (_type: string, fn: unknown) => { listeners.delete(fn); },
          });
        };

        it('when the work rejects after putting 5 MiB', async () => {
          vi.useFakeTimers();
          stubDocument();
          slowCommit();
          const failed = withStore('readwrite', async (store) => { put(5)(store); throw new Error('work failed'); }).catch((e: Error) => e);
          expect(await failed).toMatchObject({ cause: { message: 'work failed' } });
          await vi.advanceTimersByTimeAsync(60_000);
          expect(stalls()).toHaveLength(0);
          expect(listeners.size).toBe(0);
        });

        it('when the transaction completes before the work settles, the work having put 5 MiB', async () => {
          vi.useFakeTimers();
          stubDocument();
          const tx = slowCommit();
          let release!: () => void;
          const saving = withStore('readwrite', async (store) => {
            put(5)(store);
            await new Promise<void>((resolve) => { release = resolve; });
          });
          await vi.advanceTimersByTimeAsync(0);
          (tx.oncomplete as () => void)();
          await saving;
          release();
          await vi.advanceTimersByTimeAsync(60_000);
          expect(stalls()).toHaveLength(0);
          expect(listeners.size).toBe(0);
        });
      });

      it('keeps the 10 s limit for a put under 1 MiB', async () => {
        vi.useFakeTimers();
        slowCommit();
        void withStore('readwrite', (store) => { store.put({ bytes: new Uint8Array(MiB - 100) }); });
        await vi.advanceTimersByTimeAsync(10_000);
        expect(stalls()).toHaveLength(1);
        expect((stalls()[0][1] as { limitMs: number }).limitMs).toBe(10_000);
      });
    });

    it('sizes what is stored without reading it', () => {
      const record = { tool: 'abc', source: new Uint8Array(10), work: { a: new Blob(['12345']), deep: [new ArrayBuffer(7)] } };
      expect(storedSize(record)).toBe(3 + 10 + 5 + 7);
      expect(storedSize(42)).toBe(0);
    });

    it('closes a connection whose open succeeds only after the time limit', async () => {
      vi.useFakeTimers();
      const close = vi.fn();
      const request = never();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB opens late on demand, and a late open is the case under test.
      vi.stubGlobal('indexedDB', { open: () => request });
      const caught = withStore('readonly', () => 1).catch((e: Error) => e);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await caught).toMatchObject({ name: 'DraftStoreOpenTimedOut' });
      request.result = { close };
      (request.onsuccess as () => void)();
      await vi.advanceTimersByTimeAsync(0);
      expect(close).toHaveBeenCalledTimes(1);
    });
  });

  // Last in the file: it leaves an IndexedDB behind.
  it('detects whether IndexedDB exists', () => {
    // Live control: Node really has no IndexedDB until the real implementation is loaded.
    expect(typeof indexedDB).toBe('undefined');
    expect(hasIndexedDB()).toBe(false);
    globalThis.indexedDB = new IDBFactory();
    expect(typeof indexedDB).toBe('object');
    expect(hasIndexedDB()).toBe(true);
  });
});

// PDK-162: the original error becomes the `cause` of one that says what was being stored.
describe('a request the store refuses', () => {
  const fail = (name: string) => () => { throw Object.assign(new Error('said no'), { name }); };
  const withPut = (name: string) => (store: IDBObjectStore) => {
    store.put({ tool: 'x', fileBytes: new Uint8Array(3 * 1024 * 1024) });
    return fail(name)();
  };

  it('is wrapped with how much was being written, in bands', async () => {
    await expect(withStore('readwrite', withPut('DataCloneError'))).rejects.toMatchObject({
      name: 'DraftStoreWriteNotCloneable',
      cause: { name: 'DataCloneError' },
      facts: { failed_with: 'DataCloneError', mode: 'readwrite', writes: 1, deletes: 0, put_bytes: 'under_10mb' },
    });
  });

  it('is wrapped when the disk is full, a limit the person has to hear about', async () => {
    await expect(withStore('readwrite', withPut('QuotaExceededError'))).rejects.toMatchObject({ name: 'DraftStoreWriteStorageFull' });
  });

  it('keeps its own name when it is the environment: a closing page, a closed, blocked or lost store', async () => {
    for (const name of ['AbortError', 'InvalidStateError', 'NotAllowedError', 'SecurityError', 'UnknownError']) {
      await expect(withStore('readwrite', withPut(name))).rejects.toMatchObject({ name });
    }
  });

  it('keeps the error of a write that is refused after it was queued, as a full disk is', async () => {
    const twice = (store: IDBObjectStore) => { store.add({ tool: 'same' }); store.add({ tool: 'same' }); };
    await expect(withStore('readwrite', twice)).rejects.toMatchObject({ name: 'DraftStoreWriteFailed', cause: { name: 'ConstraintError' } });
  });
});

// PDK-243: after the store has opened once, a lost store is not "blocked storage", so it is named.
describe('a store that stops working after it opened', () => {
  afterEach(() => { vi.mocked(reportError).mockClear(); });

  it('is reported once per job, and stays quiet while the page closes', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: node has no window, an EventTarget carries the pagehide this is about
    vi.stubGlobal('window', new EventTarget());
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a fresh store per test, node has none of its own
    vi.stubGlobal('indexedDB', new IDBFactory());
    vi.resetModules();
    const store = await import('./draftIdb.ts');
    const reports = vi.mocked((await import('../telemetry/errorReport.ts')).reportError);
    reports.mockClear();
    const lost = Object.assign(new Error('x'), { name: 'UnknownError' });
    const report = () => store.reportStoreError('drafts', lost, 'save_draft', 'DraftSave', { op: 'write', bytes: 1 });
    await store.withStore('readonly', () => 1);

    window.dispatchEvent(new Event('pagehide'));
    report();
    expect(reports).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('pageshow'));
    report();
    report();
    expect(reports.mock.calls).toEqual([['drafts', expect.objectContaining({ name: 'DraftSaveFailed' }), 'save_draft']]);
    vi.unstubAllGlobals();
  });
});
