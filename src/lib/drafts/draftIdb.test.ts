import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../telemetry/errorReport.ts', { spy: true });

import { reportError } from '../telemetry/errorReport.ts';
import { DraftStoreOpenTimedOut, hasIndexedDB, reportStoreError, storedSize, withStore } from './draftIdb.ts';

describe('draftIdb', () => {
  afterEach(() => { vi.mocked(reportError).mockClear(); });

  it('does not report the two environment errors', () => {
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'InvalidStateError' }), 'open');
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'UnknownError' }), 'open');
    // a DraftStoreOpenTimedOut was already reported by withDeadline under its own step (PDK-147)
    reportStoreError('drafts', new DraftStoreOpenTimedOut({ limitMs: 10_000, dbVersion: 1 }), 'save');
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports any other error', () => {
    const error = new Error('boom');
    reportStoreError('drafts', error, 'step');
    expect(reportError).toHaveBeenCalledWith('drafts', error, 'step');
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
      await vi.advanceTimersByTimeAsync(10_000);
      expect(puts).toHaveLength(1);
      const stalled = vi.mocked(reportError).mock.calls.find(([, , step]) => step === 'stall_idb_tx')?.[1] as { facts: Record<string, unknown> };
      expect(stalled.facts).toMatchObject({ writes: 1, deletes: 0, put_bytes: 'under_10mb', work_done: true });
      (tx.oncomplete as () => void)();
      await saving;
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
