import { reportError } from '../telemetry/errorReport.ts';
import { WorkError, type Facts } from '../telemetry/diagnosedError.ts';
import { watchStep, withDeadline } from '../telemetry/watchdog.ts';

/** Opening the on-device store ran out of time. @testSeam exported so a test can stand in for a hung open. */
export class DraftStoreOpenTimedOut extends WorkError {
  declare readonly limitMs: number;

  constructor({ limitMs, dbVersion }: { limitMs: number; dbVersion: number }) {
    super('DraftStoreOpenTimedOut', 'opening the on-device store timed out', { db_version: dbVersion }, { limitMs });
  }
}

/** Another connection holds the on-device store, so its open is waiting (reported once, the open may still succeed). */
class DraftStoreOpenBlocked extends WorkError {
  constructor({ dbVersion, waitedMs, limitMs }: { dbVersion: number; waitedMs: number; limitMs: number }) {
    super('DraftStoreOpenBlocked', 'indexedDB open is blocked by another connection', { db_version: dbVersion, waited_ms: waitedMs, limit_ms: limitMs });
  }
}

/** A transaction on the on-device store took longer than expected (reported, never failed). */
class DraftStoreTransactionStalled extends WorkError {
  declare readonly limitMs: number;

  constructor({ limitMs, store, mode }: { limitMs: number; store: string; mode: string }) {
    super('DraftStoreTransactionStalled', 'a transaction on the on-device store is slow', { store, mode }, { limitMs });
  }
}

/** A transaction on the on-device store failed: the original is its `cause`, the facts say what was being stored (PDK-162). */
class DraftStoreFailed extends WorkError {
  constructor(cause: Error, facts: Facts) {
    super('DraftStoreFailed', 'a transaction on the on-device store failed', { failed_with: cause.name, ...facts }, { cause });
  }
}

const ENVIRONMENT = new Set(['AbortError', 'InvalidStateError', 'NotAllowedError', 'SecurityError', 'UnknownError']);

/** The error a failed transaction rejects with. A closing page or a closed, blocked or lost store stays quiet under its own name; a limit (memory, disk) never does. */
function failure(error: unknown, facts: Facts): unknown {
  return error instanceof Error && !ENVIRONMENT.has(error.name) ? new DraftStoreFailed(error, facts) : error;
}

// The catches below also cover opening the database, which fails in private or
// locked-down windows (InvalidStateError, UnknownError). That is the
// environment, not a defect, so those two names are not reported. A DraftStoreOpenTimedOut was already reported by
// withDeadline under its own step (PDK-147), so it is not reported twice.
export function reportStoreError(area: Parameters<typeof reportError>[0], error: unknown, step: string) {
  const name = (error as { name?: string } | null)?.name;
  if (name === 'InvalidStateError' || name === 'UnknownError' || error instanceof DraftStoreOpenTimedOut) return;
  reportError(area, error, step);
}

// This is intentionally a fixed schema with no upgrade path. Safari can leave
// an installed app's previous page attached to an old database version, which
// turns an ordinary schema upgrade into an indefinitely blocked `open()`
// request. Fields may be added to a record without changing an IndexedDB
// object store, so this database never needs one; MEM-01's entry model is
// itself such a change (same DB, same store, same keyPath, just richer
// records under the keys already in use) and the legacy per-tool records
// are folded into it by `migrateLegacyDraft` below, not by a version bump.
const DB_NAME = 'pdf-toolkit-workspace';
const STORE_NAME = 'workspace';
const DB_VERSION = 1;

export function hasIndexedDB() {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null;
  } catch {
    // expected: Accessing indexedDB can throw in some locked-down/Safari-private contexts.
    return false;
  }
}

// A hung open or transaction would leave the tool waiting forever (PDK-147); after this long the call
// rejects like any other storage failure, which every caller already handles.
const IDB_DEADLINE_MS = 10_000;
const MiB = 1024 * 1024;

function openDb(): Promise<IDBDatabase> {
  const began = performance.now();
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'tool' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    // Another tab holds the database: report once and keep waiting, the open can still succeed.
    request.onblocked = () => {
      try {
        const blocked = new DraftStoreOpenBlocked({
          dbVersion: DB_VERSION,
          waitedMs: Math.round(performance.now() - began),
          limitMs: IDB_DEADLINE_MS,
        });
        reportError('drafts', blocked, 'idb_open_blocked');
      } catch {
        // expected: reporting is evidence only
      }
    };
  });
  return withDeadline(opening, new DraftStoreOpenTimedOut({ limitMs: IDB_DEADLINE_MS, dbVersion: DB_VERSION }), 'drafts', 'deadline_idb_open', {
    facts: () => ({ db_version: DB_VERSION }),
  }).catch((error: unknown) => {
    // A connection that opens after the caller gave up would stay open and block other tabs: close it.
    if (error instanceof DraftStoreOpenTimedOut) {
      opening.then(
        (db) => db.close(),
        (late: unknown) => reportStoreError('drafts', late, 'idb_open_late'),
      );
    }
    throw error;
  });
}

const SIZE_DEPTH = 4;

/**
 * How many bytes a value written to the store weighs, never its content: buffers and typed arrays by byteLength,
 * Blob and File by size, strings by length, objects and arrays by their own values to SIZE_DEPTH levels. Pure.
 * @testSeam exported so a test can check the sizing.
 */
export function storedSize(value: unknown, depth = 0): number {
  if (typeof value === 'string') return value.length;
  if (value === null || typeof value !== 'object') return 0;
  // Buffers, typed arrays and DataViews all carry byteLength (ARCH-39: no `instanceof` test on bytes).
  if (typeof (value as { byteLength?: unknown }).byteLength === 'number') return (value as { byteLength: number }).byteLength;
  if (typeof Blob !== 'undefined' && value instanceof Blob) return value.size;
  if (depth >= SIZE_DEPTH) return 0;
  let total = 0;
  for (const inner of Object.values(value)) total += storedSize(inner, depth + 1);
  return total;
}

/**
 * The store handed to `work`: counts and sizes put/add/delete/clear, forwards every call to the real store. Calls on
 * a cursor are not seen (pruneOrphans deletes through one), and `work_done` then means its callback returned.
 */
function countingStore(store: IDBObjectStore, seen: { writes: number; deletes: number; put_bytes: number }, onPut: () => void) {
  return new Proxy(store, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        if (prop === 'put' || prop === 'add') {
          seen.writes += 1;
          seen.put_bytes += storedSize(args[0]);
          onPut();
        } else if (prop === 'delete' || prop === 'clear') {
          seen.deletes += 1;
        }
        return member.apply(target, args);
      };
    },
  });
}

// Run a single transaction against the workspace store and resolve with `resultFn`'s
// value once the transaction commits. Closes the connection afterwards.
export async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => T | Promise<T>): Promise<T> {
  const db = await openDb();
  // A save can be slow on a phone and still commit, so a slow transaction is reported, never failed.
  // At the deadline the report also says how much was written and whether our work had finished (so the commit is slow).
  let workDone = false;
  const seen = { writes: 0, deletes: 0, put_bytes: 0 };
  const t0 = performance.now();
  let stall = { done() {} };
  // Whole MiB the current watch allows for; Infinity once it has reported or the transaction is over, so no later put arms another.
  let allowed = -1;
  // A big file takes the browser longer to commit: 1 s more per MiB put, and the limit runs from that put.
  // Run at each put, not when the work settles: recents puts its file in a request callback, after its work returned.
  const allow = () => {
    const mib = Math.floor(seen.put_bytes / MiB);
    if (mib <= allowed) return;
    allowed = mib;
    stall.done();
    // The watch's clock reads `t0` first, so its elapsed time counts from the start of the transaction.
    let first = true;
    stall = watchStep(
      'drafts',
      'stall_idb_tx',
      new DraftStoreTransactionStalled({ limitMs: IDB_DEADLINE_MS + 1000 * mib, store: STORE_NAME, mode }),
      () => (first ? ((first = false), t0) : performance.now()),
      () => {
        allowed = Infinity;
        return { ...seen, work_done: workDone };
      },
    );
  };
  allow();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      let result: T;
      // `work` runs inside the executor, so a throw before it returns a promise is rolled back below too.
      new Promise<T>((done) => done(work(countingStore(tx.objectStore(STORE_NAME), seen, allow))))
        .then((value) => {
          result = value;
        })
        // A write refused inside `work` (PDK-161) rejects with its own error, then takes back the whole transaction,
        // so a delete queued beside it never commits alone.
        // expected: forwards the error to the transaction promise rejection
        .catch((error: unknown) => {
          reject(error);
          // expected: a transaction that already ended has nothing left to take back
          try { tx.abort(); } catch {}
        })
        .finally(() => { workDone = true; });
      tx.oncomplete = () => resolve(result);
      // Not `onerror`: it runs before `tx.error` is set, so a write refused after it was queued rejected with null.
      tx.onabort = () => reject(tx.error);
    });
  } catch (error) {
    throw failure(error, { mode, ...seen });
  } finally {
    allowed = Infinity;
    stall.done();
    db.close();
  }
}

export function reqToPromise<T = unknown>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
