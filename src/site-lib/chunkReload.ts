/**
 * MEM-38: a failed chunk import reloads the page once.
 *
 * After a deploy, a tab the service worker does not control asks the network
 * for chunks its build named, and the new build no longer serves them: the lazy
 * import fails and the feature just stops. One reload picks up the current
 * build. It waits for the same draft flush an update reload uses, never
 * happens while an update hold says a reload would lose work, and happens at
 * most once per window so a chunk that is really missing cannot loop. The record
 * lives in session storage, or in the tab's window.name when storage is unusable and the name is empty
 * or already ours. With no way to record the reload there is no window, so it does not reload at all;
 * offline is not a deploy, so it does not reload either. A page reports one
 * non-reload outcome and then stays quiet.
 *
 * MEM-51: a lazy chunk from a newer build can also bind to the shared chunks an
 * older build already evaluated, because chunk names are stable and only the
 * export letters differ. scripts/chunkInterfaceGuard.mjs makes the lazy chunk
 * throw while it evaluates (or fail to link, when the old shared chunk predates
 * the guard), and that failure is treated like a missing chunk: one reload onto
 * one build.
 *
 * Decisions are small pure functions; `installChunkReload` is thin wiring over
 * injected dependencies so it runs against fakes. The reporter loads on demand
 * (appUpdate.ts does the same): every page carries this file, few ever need it.
 */
import { CHUNK_FAILURE_EVENT, type ChunkFailureDetail } from '#lib/app/chunkFailureHandoff.ts';
import { isChunkLoadFailure, markChunkLoadFailure } from '#lib/app/chunkLoadFailure.ts';
import { flushBeforeUpdateReload, isExportInFlight, isUpdateHeld, setReloadPending } from '#lib/appUpdate/updateHolds.ts';

/** @testSeam */
export const CHUNK_RELOAD_WINDOW_MS = 60_000;
const STORAGE_KEY = 'pdkef:chunk-reload-at';
// Where the record goes when session storage is unusable (a restored page on Android): the tab's window.name survives a reload.
const NAME_PREFIX = `${STORAGE_KEY}=`;
// Long enough for a navigation that cancelled module loads to unload this page first.
const SETTLE_MS = 1500;
// A recorded time this far ahead of the clock is ignored.
const MAX_SKEW_MS = 60_000;

type ChunkReloadDecision = 'reload' | 'report-held' | 'report-repeat' | 'report-unrecorded' | 'report-offline';

const REPORT_STEP: Record<Exclude<ChunkReloadDecision, 'reload'>, string> = {
  'report-held': 'chunk_failure_held',
  'report-repeat': 'chunk_failure_repeat',
  'report-unrecorded': 'chunk_failure_unrecorded',
  'report-offline': 'chunk_failure_offline',
};

/** @testSeam */
export function decideChunkReload(input: {
  held: boolean;
  online: boolean;
  /** Whether this tab can keep the reload record that bounds the window. */
  canRecord: boolean;
  lastReloadAt: number | null;
  now: number;
}): ChunkReloadDecision {
  if (input.held) return 'report-held';
  if (!input.online) return 'report-offline';
  if (!input.canRecord) return 'report-unrecorded';
  if (input.lastReloadAt !== null && input.now - input.lastReloadAt < CHUNK_RELOAD_WINDOW_MS) return 'report-repeat';
  return 'reload';
}

type Report = (area: 'chunk_load', error: unknown, step: string) => unknown;

interface ChunkReloadDeps {
  win?: Pick<Window, 'addEventListener' | 'name'> & { location: Pick<Location, 'reload'> };
  /** The tab's session storage, or null when the browser refuses it. */
  storage?: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  now?: () => number;
  report?: Report;
  flush?: () => Promise<void>;
  isHeld?: () => boolean;
  /** Whether an export is in flight: the one hold a failure with nothing else open still waits for (PDK-134). */
  isExportHeld?: () => boolean;
  isOnline?: () => boolean;
  /** Resolves once a failure has had time to show it was a navigation away (SETTLE_MS by default). */
  settle?: () => Promise<void>;
  /** PDK-158: told when a reload is decided and when it is called off, so a carried file waits for the flush. */
  setReloadPending?: (pending: boolean) => void;
}

function safeSessionStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return window.sessionStorage;
  } catch {
    // expected: storage is blocked in some private modes
    return null;
  }
}

// Kept once loaded: a report sent as the page goes must not wait for an import.
let reporter: typeof import('#lib/telemetry/errorReport.ts') | undefined;
const loadReporter = () => import('#lib/telemetry/errorReport.ts').then((m) => (reporter = m));

function lazyReport(_area: 'chunk_load', error: unknown, step: string): void | Promise<void> {
  if (reporter) return void reporter.reportCodeNotLoaded(error, step);
  return loadReporter().then((m) => m.reportCodeNotLoaded(error, step));
}

/** The reload record: session storage first, the tab's window.name when storage cannot keep it. */
function reloadRecord(win: Pick<Window, 'name'>, storage: () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null, now: () => number) {
  /** The name is free for our record: empty, or already holding one of ours. Never a foreign name. */
  const nameFree = () => win.name === '' || win.name.startsWith(NAME_PREFIX);

  function readLastReload(): number | null {
    let raw: string | null | undefined;
    try {
      raw = storage()?.getItem(STORAGE_KEY);
    } catch {
      // expected: no readable record in storage, the name may hold it
    }
    const fromName = win.name.startsWith(NAME_PREFIX) ? win.name.slice(NAME_PREFIX.length) : null;
    // A time far ahead of the clock is no record: a planted value must not suppress reloads for good.
    const times = [raw, fromName].filter(Boolean).map(Number).filter((t) => Number.isFinite(t) && t <= now() + MAX_SKEW_MS);
    return times.length ? Math.max(...times) : null;
  }

  /** Writes the record and reads it back; true only when it was kept. */
  function recordReload(at: number): boolean {
    try {
      const s = storage();
      if (s) {
        s.setItem(STORAGE_KEY, String(at));
        if (s.getItem(STORAGE_KEY) === String(at)) return true;
      }
    } catch {
      // expected: storage refused the write, the name is next
    }
    if (!nameFree()) return false;
    win.name = NAME_PREFIX + at;
    return win.name === NAME_PREFIX + at;
  }

  /** Drops our own name record once it is older than the window; a foreign name is never touched. */
  function clearStaleName(at: number): void {
    if (!win.name.startsWith(NAME_PREFIX)) return;
    const t = Number(win.name.slice(NAME_PREFIX.length));
    if (!Number.isFinite(t) || at - t >= CHUNK_RELOAD_WINDOW_MS) win.name = '';
  }

  /** Whether a record could be kept right now: a probe on a key that never holds a window, else a free name. */
  function canRecord(at: number): boolean {
    const probe = `${STORAGE_KEY}:probe`;
    try {
      const s = storage();
      if (s) {
        s.setItem(probe, String(at));
        const ok = s.getItem(probe) === String(at);
        s.removeItem(probe);
        if (ok) return true;
      }
    } catch {
      // expected: storage refused the probe, the name is next
    }
    if (!nameFree()) return false;
    // The name must keep what is written to it: probe, read back, restore exactly.
    const previous = win.name;
    win.name = NAME_PREFIX + at;
    const kept = win.name === NAME_PREFIX + at;
    win.name = previous;
    return kept;
  }
  return { readLastReload, recordReload, canRecord, clearStaleName };
}

export function installChunkReload(deps: ChunkReloadDeps = {}): void {
  const win = deps.win ?? window;
  const storage = deps.storage ?? safeSessionStorage;
  const now = deps.now ?? Date.now;
  const report = deps.report ?? lazyReport;
  const flush = deps.flush ?? flushBeforeUpdateReload;
  const isHeld = deps.isHeld ?? isUpdateHeld;
  const isExportHeld = deps.isExportHeld ?? isExportInFlight;
  const isOnline = deps.isOnline ?? (() => navigator.onLine !== false);
  const settle = deps.settle ?? (() => new Promise<void>((resolve) => { setTimeout(resolve, SETTLE_MS); }));
  const setPending = deps.setReloadPending ?? setReloadPending;
  const { readLastReload, recordReload, canRecord, clearStaleName } = reloadRecord(win, storage, now);
  clearStaleName(now());
  // Set once a reload is under way; the page is going away.
  let reloading = false;
  // Set on the first non-reload outcome: later events on this page do nothing.
  let reported = false;
  // A failure is waiting for settle(); holds what its decision said, so a second failure gets the same answer.
  let pendingWillReload: boolean | null = null;
  let pendingOnlyThisFile = false; // the waiting failure was handed over with only the failed file open
  let leaving = false;
  // The waiting failure, until it is decided or reported as left behind.
  let undecided: { error: unknown } | null = null;

  function send(error: unknown, step: string): Promise<void> {
    return Promise.resolve(report('chunk_load', error, step)).then(() => undefined).catch(() => {
      // expected: reporting never changes what the page does
    });
  }

  /** With only the failed file open, an 'open' hold guards nothing: only an export in flight holds. */
  const heldFor = (onlyThisFileOpen: boolean) => (onlyThisFileOpen ? isExportHeld() : isHeld());

  function decideNow(onlyThisFileOpen: boolean): { decision: ChunkReloadDecision; at: number } {
    const at = now();
    const decision = decideChunkReload({
      held: heldFor(onlyThisFileOpen),
      online: isOnline(),
      canRecord: canRecord(at),
      lastReloadAt: readLastReload(),
      now: at,
    });
    return { decision, at };
  }

  /** Runs once the failure has settled and the page is staying. */
  function act(error: unknown, onlyThisFileOpen: boolean): void {
    const { decision, at } = decideNow(onlyThisFileOpen);
    if (decision !== 'reload') {
      setPending(false);
      reported = true;
      void send(error, REPORT_STEP[decision]); // reason: send() catches its own rejection; the page carries on
      return;
    }
    if (!recordReload(at)) {
      setPending(false);
      reported = true;
      void send(error, REPORT_STEP['report-unrecorded']); // reason: send() catches its own rejection
      return;
    }
    reloading = true;
    setPending(true);
    const sent = send(error, 'chunk_failure_reload');
    void Promise.allSettled([sent, flush()]).then(() => { // reason: allSettled never rejects; the page reloads or stays
      // A hold can start while the flush runs (an export began): leave the page be.
      // A second report is sent here, it says why this reload did not happen.
      if (heldFor(onlyThisFileOpen)) {
        setPending(false);
        void send(error, REPORT_STEP['report-held']); // reason: send() catches its own rejection
        return;
      }
      win.location.reload();
    });
  }

  /**
   * Whether the page will reload, so a tool that handed the failure over shows nothing. The decision waits for `settle()`: WebKit rejects the module loads a navigation cancels with the
   * same message as a missing chunk, and reloading then would take the person back to the page they
   * were leaving. Once the page is gone the timer never fires; if it is still leaving, nothing happens.
   */
  function handle(error: unknown, onlyThisFileOpen = false): boolean {
    if (reloading) return true;
    if (pendingWillReload !== null) {
      // PDK-134: Vite's preloadError comes first; a hand-off with only the failed file open decides again.
      if (onlyThisFileOpen && !pendingOnlyThisFile) {
        pendingOnlyThisFile = true;
        pendingWillReload = decideNow(true).decision === 'reload';
        if (pendingWillReload) setPending(true);
      }
      return pendingWillReload;
    }
    if (reported) return false;
    leaving = false;
    undecided = { error };
    // reason: a reporter that does not load now is asked for again by send(), which catches its own failure
    if (!deps.report) void Promise.allSettled([loadReporter()]);
    pendingOnlyThisFile = onlyThisFileOpen;
    const willReload = decideNow(onlyThisFileOpen).decision === 'reload';
    pendingWillReload = willReload;
    if (willReload) setPending(true);
    void settle().then(() => { // reason: settle() only waits; act() catches its own failures
      pendingWillReload = null;
      undecided = null;
      if (!leaving) act(error, pendingOnlyThisFile);
      else setPending(false);
    });
    return willReload;
  }

  // A navigation away marks the page as leaving; a return from the back-forward cache clears it.
  win.addEventListener('beforeunload', () => { leaving = true; });
  win.addEventListener('pagehide', (event: PageTransitionEvent) => {
    leaving = true;
    // A page gone for good never reaches its decision, so it says that now. A tool may already have reported its
    // own failure, and this tells a page that left from one that stayed. Not on `beforeunload`, which can be
    // cancelled, nor for a page kept for back-forward, which still decides when it returns.
    if (!undecided || event.persisted) return;
    void send(undecided.error, 'chunk_failure_left'); // reason: send() catches its own rejection
    undecided = null;
  });
  win.addEventListener('pageshow', (event: PageTransitionEvent) => {
    clearStaleName(now());
    if (event.persisted) leaving = false;
  });
  // Never preventDefault a failed import(): Vite then resolves it to undefined, the tool reads a module out of nothing
  // and tells the person their file is damaged. It is left to throw, marked so a tool's catch hands it over (PDK-134).
  // A stylesheet is the exception: prevented, Vite goes on to import the module, unstyled until the reload.
  win.addEventListener('vite:preloadError', (event: Event) => {
    const error = (event as Event & { payload?: unknown }).payload;
    if (!handle(error)) return;
    if (error instanceof Error && error.message.startsWith('Unable to preload CSS')) event.preventDefault();
    else markChunkLoadFailure(error);
  });
  // PDK-134: a failure a tool caught at a file open; preventDefault tells it the page will reload.
  win.addEventListener(CHUNK_FAILURE_EVENT, (event: Event) => {
    const { error, onlyThisFileOpen } = (event as CustomEvent<ChunkFailureDetail>).detail;
    if (handle(error, onlyThisFileOpen)) event.preventDefault();
  });
  win.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    if (isChunkLoadFailure(event.reason)) handle(event.reason);
  });
}
