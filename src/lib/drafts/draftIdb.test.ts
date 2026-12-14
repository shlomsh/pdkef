import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../telemetry/errorReport.ts', { spy: true });

import { reportError } from '../telemetry/errorReport.ts';
import { hasIndexedDB, reportStoreError, withStore } from './draftIdb.ts';

describe('draftIdb', () => {
  afterEach(() => { vi.mocked(reportError).mockClear(); });

  it('does not report the two environment errors', () => {
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'InvalidStateError' }), 'open');
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'UnknownError' }), 'open');
    // a DeadlineExceeded was already reported by withDeadline under its own step (PDK-147)
    reportStoreError('drafts', Object.assign(new Error('x'), { name: 'DeadlineExceeded' }), 'save');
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
      expect(await caught).toMatchObject({ name: 'DeadlineExceeded' });
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DeadlineExceeded' }), 'deadline_idb_open');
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
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'IdbOpenBlocked' }), 'idb_open_blocked');
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await pending).toMatchObject({ name: 'DeadlineExceeded' });
    });

    it('rejects a transaction that never completes after 10 s and closes the connection', async () => {
      vi.useFakeTimers();
      const close = vi.fn();
      const db = { transaction: () => ({ objectStore: () => ({}) }), close };
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: no real IndexedDB transaction hangs on demand, and a never-completing transaction is the case under test.
      vi.stubGlobal('indexedDB', { open: () => { const r: Record<string, unknown> = {}; queueMicrotask(() => { r.result = db; (r.onsuccess as () => void)(); }); return r; } });
      const caught = withStore('readonly', () => 1).catch((e: Error) => e);
      await vi.advanceTimersByTimeAsync(10_000);
      expect(await caught).toMatchObject({ name: 'DeadlineExceeded' });
      expect(reportError).toHaveBeenCalledWith('drafts', expect.objectContaining({ name: 'DeadlineExceeded' }), 'deadline_idb_tx');
      expect(close).toHaveBeenCalled();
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
