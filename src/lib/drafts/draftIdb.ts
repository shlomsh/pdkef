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

// Run a single transaction against the workspace store and resolve with `resultFn`'s
// value once the transaction commits. Closes the connection afterwards.
export async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => T | Promise<T>): Promise<T> {
  const db = await openDb();
  // A save can be slow on a phone and still commit, so a slow transaction is reported, never failed.
  const stall = watchStep('drafts', 'stall_idb_tx', new DraftStoreTransactionStalled({ limitMs: IDB_DEADLINE_MS, store: STORE_NAME, mode }));
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, mode);
      const store = tx.objectStore(STORE_NAME);
      let result: T;
      Promise.resolve(work(store))
        .then((value) => {
          result = value;
        })
        // expected: forwards the error to the transaction promise rejection
        .catch(reject);
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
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
