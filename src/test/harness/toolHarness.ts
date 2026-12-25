/**
 * One harness for island tests (ARCH-78): fake only the EDGE, run everything inside it for real.
 *
 * Edges, which this harness fakes: IndexedDB (fake-indexeddb), localStorage/sessionStorage (cleared),
 * the network transport (`navigator.sendBeacon`, recorded instead of sent) and `URL.createObjectURL`
 * (recorded). Browser APIs jsdom lacks (`mockFileShare.js`) stay with the test file.
 *
 * Internal modules are NOT mocked: `draftStore`, `productAnalytics`, `errorReport`, `actionTrail`, a
 * tool's own lib modules and the hand-off/session hooks run for real. A test asserts on what they
 * leave behind, read back through this harness, instead of on a spy of one of them.
 *
 * Usage:
 *   let harness: ToolHarness;
 *   beforeEach(() => { harness = installToolHarness(); });
 *   afterEach(() => { harness.restore(); });
 *   ...
 *   await act(...);
 *   await harness.flush();                          // beacons are read asynchronously
 *   expect(harness.usageEvents('tool_operation_failed')).toHaveLength(1);
 *   expect((await harness.takeHandoff('compress'))?.fileName).toBe('extracted_a.pdf');
 */
// Installs the global IndexedDB classes (IDBKeyRange, ...); the factory itself is replaced per test.
import { vi } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { resetErrorReportingForTests, setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { resetUsageEventsForTests } from '#lib/telemetry/productAnalytics.ts';
import { resetActionTrailForTests } from '#lib/telemetry/actionTrail.ts';
import { loadDraft, readRecentFiles, takeHandoff } from '#lib/drafts/draftStore.ts';
import { forgetTabEntry } from '#lib/drafts/draftRemovalWatch.ts';
import { installBeaconRecorder, type RecordedBeacon } from '../support/beaconRecorder.ts';
import { eventsFrom, reportsFrom, SINK_HOST } from '../support/sinkEvents.ts';
import type { UsageEvent } from '#lib/telemetry/usageEventSchema.ts';
import type { DropRecord, ErrorReport } from '#lib/telemetry/errorReportSchema.ts';

/** One `navigator.sendBeacon` call: where it was aimed and the JSON it carried. */
export interface BeaconRecord {
  url: string;
  payload: unknown;
}

export interface ToolHarness {
  /** Every beacon sent so far, in order and as sent (completed reads only, see `flush`); `usageEvents()` and `reports()` read the analytics sink's. */
  beacons(): BeaconRecord[];
  /**
   * The error reports (`reportError`) the analytics sink received, as its `$exception` events carry them. A test run
   * has no app stack frames, so a thrown Error arrives as a `kind: 'dropped'` record that still carries `area` and `step`.
   */
  reports(): (ErrorReport | DropRecord)[];
  /** The usage and maintenance events (`tool_operation_failed`, `sign_export`, ...) the analytics sink received, optionally only one `name`. */
  usageEvents(name?: string): UsageEvent[];
  /** Forget the beacons so far (usage state such as "first edit sent" is not reset, see `resetUsage`). */
  clearBeacons(): void;
  /** Reset the once-per-page counters of analytics and error reporting, as a fresh page load would. */
  resetUsage(): void;
  /** Resolves once every beacon sent so far has been read; `await` it before asserting on beacons. */
  flush(): Promise<void>;
  /** Resolves with the first beacon that carries the event `name`, as each beacon is sent; rejects, naming it, if none comes in `within` ms. */
  beaconNamed(name: string, within?: number): Promise<BeaconRecord>;
  /** The blobs passed to `URL.createObjectURL` so far, in order: what a download or preview was built from. */
  createdBlobs(): Blob[];
  /** The blob behind a `blob:` URL that `URL.createObjectURL` handed out (for example a download link's `href`). */
  blobForUrl(url: string | null | undefined): Blob | undefined;
  /** The tool's current stored draft entry, read back through the real `loadDraft`. */
  storedDraft(tool: string): ReturnType<typeof loadDraft>;
  /** Collects and CONSUMES the hand-off parked for `tool` (the real `takeHandoff`), or null. */
  takeHandoff(tool: string): ReturnType<typeof takeHandoff>;
  /** The recents index, through the real `readRecentFiles`. */
  recents(): ReturnType<typeof readRecentFiles>;
  /**
   * Resolves once no IndexedDB connection is open: every read or write a mounted island started (a draft
   * restore, a hand-off take) has finished and its continuation has run. `await` it in `afterEach`, after
   * unmounting and before the file ends: work still in flight then lands after jsdom is torn down and
   * fails the shard with an unhandled `document is not defined`, which names a different test file. Landing in the
   * next test instead, it points that test's current draft at a file its fresh store never had, so `storedDraft` stays null (PDK-15).
   * Only exists on `installToolHarness({ trackIndexedDb: true })`; other suites keep a plain IndexedDB.
   */
  settle(): Promise<void>;
  /** Undo what `installToolHarness` replaced; call from `afterEach`. */
  restore(): void;
}

/**
 * A fresh IndexedDB that counts its open connections. `draftIdb` opens one per operation and closes it
 * in a `finally`, so zero open connections plus a yielded macrotask means every chained read has run out.
 */
class CountingIDBFactory extends IDBFactory {
  connections = 0;

  override open(...args: Parameters<IDBFactory['open']>): IDBOpenDBRequest {
    const request = super.open(...args);
    this.connections += 1;
    request.addEventListener('success', () => {
      const db = request.result;
      const close = db.close.bind(db);
      db.close = () => { close(); this.connections -= 1; };
    });
    request.addEventListener('error', () => { this.connections -= 1; });
    return request;
  }
}

/**
 * Call from `beforeEach`. Gives the test a fresh IndexedDB, empty web storage, a tab told of no removed entries, turns error/usage
 * reporting on and records its beacons instead of sending them, and records object URLs.
 */
export function installToolHarness({ trackIndexedDb = false }: { trackIndexedDb?: boolean } = {}): ToolHarness {
  // Only a suite that calls `settle()` pays for the counting; every other suite keeps a plain factory.
  const idb = trackIndexedDb ? new CountingIDBFactory() : null;
  globalThis.indexedDB = idb ?? new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  // The tab's memory of removed entries goes with the store: ids are content hashes, so an earlier test's
  // removal would refuse a later test's save of identical fixture bytes (CI, 2026-12-14 and 12-15).
  forgetTabEntry();

  // MEM-45: a page view waits for the window load event; a test's page has already loaded.
  Object.defineProperty(document, 'readyState', { configurable: true, value: 'complete' });

  const blobs: Blob[] = [];
  const blobsByUrl = new Map<string, Blob>();

  // A real sendBeacon recorder (jsdom has none); each body is read on `flush`.
  const recorder = installBeaconRecorder();
  const read = new Map<RecordedBeacon, BeaconRecord>();
  const reading = new Map<RecordedBeacon, Promise<void>>();
  // A beacon's body is read the first time anyone looks at it; `flush` waits for those reads.
  const records = () => recorder.calls.map((call) => {
    if (!reading.has(call)) {
      reading.set(call, call.blob.text().then((text) => { read.set(call, { url: call.url, payload: JSON.parse(text) }); }));
    }
    return read.get(call) ?? { url: call.url, payload: undefined };
  });
  // Spy-through: Node's real object URLs, with the blob each one was made from kept for the test to read.
  const created = vi.spyOn(URL, 'createObjectURL');
  const revoked = vi.spyOn(URL, 'revokeObjectURL');
  const remember = () => {
    created.mock.calls.forEach(([blob], i) => {
      const url = created.mock.results[i].value as string;
      if (!blobsByUrl.has(url)) { blobsByUrl.set(url, blob as Blob); blobs.push(blob as Blob); }
    });
  };

  const resetUsage = () => {
    resetErrorReportingForTests();
    resetUsageEventsForTests();
    resetActionTrailForTests();
  };
  resetUsage();
  setReportingEnabledForTests(true);
  // Events, error reports and drops go to the analytics sink only (PDK-147, PDK-150): configure one, so its beacons are recorded.
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'test');

  const payloads = () => records().map((r) => r.payload);

  return {
    beacons: () => records(),
    reports: () => reportsFrom(payloads()) as unknown as (ErrorReport | DropRecord)[],
    usageEvents: (name) => (eventsFrom(payloads()) as unknown as UsageEvent[])
      .filter((e) => name === undefined || e.name === name),
    clearBeacons: () => { recorder.calls.length = 0; },
    resetUsage,
    flush: async () => { records(); await Promise.all(reading.values()); },
    beaconNamed: async (name, within = 5000) => {
      const named = () => records().find((r) => (r.payload as { event?: unknown } | undefined)?.event === name);
      let late: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<never>((_, fail) => { late = setTimeout(() => fail(new Error(`no "${name}" beacon was sent within ${within} ms`)), within); });
      try {
        for (;;) {
          const seen = recorder.calls.length;
          records();
          await Promise.all(reading.values());
          const hit = named();
          if (hit) return hit;
          // Wait for the next beacon only if none came while these were read.
          if (recorder.calls.length === seen) await Promise.race([recorder.next(), deadline]);
        }
      } finally {
        clearTimeout(late);
      }
    },
    createdBlobs: () => { remember(); return [...blobs]; },
    blobForUrl: (url) => { remember(); return url ? blobsByUrl.get(url) : undefined; },
    storedDraft: (tool) => loadDraft(tool),
    takeHandoff: (tool) => takeHandoff(tool),
    recents: () => readRecentFiles(),
    settle: async () => {
      if (!idb) throw new Error('settle() needs installToolHarness({ trackIndexedDb: true })');
      // Two idle looks a macrotask apart: the first catches a connection that closed with its
      // continuation (the next transaction's open) still queued behind it.
      for (let idle = 0; idle < 2;) {
        await new Promise((resolve) => { setTimeout(resolve, 0); });
        idle = idb.connections === 0 ? idle + 1 : 0;
      }
    },
    restore: () => {
      setReportingEnabledForTests(false);
      vi.unstubAllEnvs();
      delete (document as { readyState?: unknown }).readyState;
      recorder.restore();
      created.mockRestore();
      revoked.mockRestore();
    },
  };
}
