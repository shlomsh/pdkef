import { reportError } from '../telemetry/errorReport.ts';
import { WorkError } from '../telemetry/diagnosedError.ts';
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
function countingStore(store: IDBObjectStore) {
  const seen = { writes: 0, deletes: 0, putBytes: 0 };
  const proxy = new Proxy(store, {
    get(target, prop) {
      const member = Reflect.get(target, prop, target);
      if (typeof member !== 'function') return member;
      return (...args: unknown[]) => {
        if (prop === 'put' || prop === 'add') {
          seen.writes += 1;
          seen.putBytes += storedSize(args[0]);
        } else if (prop === 'delete' || prop === 'clear') {
          seen.deletes += 1;
        }
        return member.apply(target, args);
      };
    },
  });
  return { proxy, seen };
}

// Run a single transaction against the workspace store and resolve with `resultFn`'s
// value once the transaction commits. Closes the connection afterwards.
export async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => T | Promise<T>): Promise<T> {
  const db = await openDb();
  // A save can be slow on a phone and still commit, so a slow transaction is reported, never failed.
  // At the deadline the report also says how much was written and whether our work had finished (so the commit is slow).
  let workDone = false;
  let seen = { writes: 0, deletes: 0, putBytes: 0 };
  const t0 = performance.now();
  let fired = false;
  // One watch per allowance. A later one counts from `t0` (its clock's first read), so elapsed and away stay true.
  const watch = (limitMs: number, now?: () => number) => watchStep(
    'drafts',
    'stall_idb_tx',
    new DraftStoreTransactionStalled({ limitMs, store: STORE_NAME, mode }),
    now,
    () => { fired = true; return { writes: seen.writes, deletes: seen.deletes, put_bytes: seen.putBytes, work_done: workDone }; },
  );
  let stall = watch(IDB_DEADLINE_MS);
  // Set once the transaction is over: a work settling after that must not arm a watch nobody would stop.
  let closed = false;
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      let result: T;
      const counting = countingStore(store);
      seen = counting.seen;
      Promise.resolve(work(counting.proxy))
        .then((value) => {
          result = value;
        })
        // expected: forwards the error to the transaction promise rejection
        .catch(reject)
        .finally(() => {
          workDone = true;
          // A big file takes the browser longer to commit: 1 s more per MiB put, counted from the start. Never after a report.
          const mib = Math.floor(seen.putBytes / MiB);
          if (mib < 1 || fired || closed) return;
          stall.done();
          let first = true;
          stall = watch(IDB_DEADLINE_MS + 1000 * mib, () => (first ? ((first = false), t0) : performance.now()));
        });
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    closed = true;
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
