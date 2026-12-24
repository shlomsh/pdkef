/**
 * MEM-10: the update coordinator in every page. A new build reaches open tabs
 * silently: on any navigation the service worker asks every open tab whether
 * it holds work a reload would lose (`src/lib/appUpdate/updateHolds.ts`), and
 * when none does, the new build takes over and every tab reloads itself on
 * `controllerchange`. This module is the tab's side of that:
 *
 * - it answers the worker's busy query (idle while this tab is navigating
 *   away, since the reload is the person's own);
 * - it reloads on `controllerchange`, after its holds release and its draft
 *   saves flush;
 * - it shows the quiet line only when an update is waiting, ready, and held
 *   up by another tab: 'waiting' when that tab is working, 'blocked' when it
 *   does not answer. A single tab, or several idle ones, never see it.
 *
 * MEM-13 adds two things on top, neither changing the above for an ordinary
 * build. A forced update (`pdkef:critical-update`, sent by the worker for a
 * build that fixes a major bug) shows the line in its force variant, flushes
 * draft saves, waits for an export in flight (never longer than
 * `CRITICAL_PAGE_CAP_MS`) and answers ready; a file merely open in a tool
 * without drafts does not hold it. And discovery: the tab asks for a new
 * build when it becomes visible, comes online and once an hour, then tells a
 * waiting worker to look at it (`pdkef:critical-check`), so a tab nobody
 * navigates in still learns. Offline all of it is silent.
 *
 * Decisions are small pure functions; `startAppUpdates` is thin wiring over
 * injected dependencies so it runs against fakes in tests. No string lives
 * here: the line's copy is static markup (`AppUpdateLine.astro`).
 */
import {
  flushBeforeUpdateReload,
  isExportInFlight,
  isUpdateHeld,
  onExportInFlightChange,
  onUpdateHoldChange,
} from '#lib/appUpdate/updateHolds.ts';
import { beaconMaintenanceTransport, reportMaintenanceEvent } from '#lib/telemetry/maintenanceTelemetry.ts';

const CHANNEL_NAME = 'pdkef:app-update';
/** @testSeam */
export const BUSY_QUERY = 'pdkef:busy-query';
const CHECK_AFTER_MS = 30 * 60 * 1000;
/** @testSeam */
export const CHECK_EVERY_MS = 60 * 60 * 1000;
/** @testSeam */
export const STATUS_TIMEOUT_MS = 2000;
/** @testSeam */
export const TAB_CLOSED_RECHECK_MS = 1000;
/** @testSeam */
export const LEAVING_RESET_MS = 1000;
/** @testSeam */
export const RECHECK_SHOWN_MS = 5000;
const REFRESH_EVERY_MS = 60 * 1000;
/**
 * MEM-13: the most a forced update waits in this tab for an export to finish.
 * @testSeam
 */
export const CRITICAL_PAGE_CAP_MS = 60_000;
/**
 * MEM-13: a force that no controllerchange followed is dropped after this.
 * @testSeam
 */
export const CRITICAL_ABANDON_MS = 90_000;
/**
 * MEM-13: a tab coming back to the foreground asks for a new build at most this often.
 * @testSeam
 */
export const VISIBLE_CHECK_MIN_MS = 60 * 1000;
/** @testSeam */
export const CRITICAL_UPDATE = 'pdkef:critical-update';
/** @testSeam */
export const CRITICAL_CHECK = 'pdkef:critical-check';
const CLAIM = 'pdkef:claim';

/** 'waiting': another tab is working. 'blocked': another tab does not answer. */
type LineState = 'waiting' | 'blocked';

type UpdateMessage = { type: 'busy-changed' } | { type: 'tab-closed' };

/** The waiting worker's answer to `pdkef:update-status`, about the other tabs. */
interface StatusReply { ready?: boolean; windows?: number; busy?: number; silent?: number }

/**
 * The line only for a ready build that another tab holds up. Nothing when the
 * build is not ready (it would cost offline coverage) or nothing holds it: the
 * next navigation in any tab updates every tab silently.
 * @testSeam
 */
export function lineStateFor(reply: StatusReply | null): LineState | null {
  if (!reply?.ready) return null;
  if ((reply.busy ?? 0) > 0) return 'waiting';
  if ((reply.silent ?? 0) > 0) return 'blocked';
  return null;
}

/** @testSeam */
export function shouldCheckForUpdate(lastCheck: number, now: number, afterMs = CHECK_AFTER_MS): boolean {
  return now - lastCheck >= afterMs;
}

interface CriticalResponseDeps {
  /** Resolves once pending draft saves are written (never rejects past its own timeout). */
  flushDrafts: () => Promise<void>;
  exportInFlight: () => boolean;
  /** Subscribes to export-in-flight changes; returns the unsubscribe. */
  onExportChange: (listener: (inFlight: boolean) => void) => () => void;
  capMs: number;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

/**
 * The tab's answer to a forced update: flush draft saves, then wait while an
 * export is in flight, at most `capMs`, then say ready. Only an export holds:
 * a file open in a tool without drafts is overridden by design.
 * @testSeam
 */
export async function respondToCriticalUpdate(deps: CriticalResponseDeps): Promise<{ ready: true }> {
  await deps.flushDrafts();
  if (deps.exportInFlight()) {
    await new Promise<void>((resolve) => {
      const done = () => {
        off();
        deps.clearTimeout(timer);
        resolve();
      };
      const timer = deps.setTimeout(done, deps.capMs);
      const off = deps.onExportChange((inFlight) => { if (!inFlight) done(); });
    });
  }
  return { ready: true };
}

interface WorkerLike {
  state?: string;
  postMessage(message: unknown, transfer?: unknown[]): void;
  addEventListener?(type: string, listener: () => void): void;
}
interface RegistrationLike {
  active?: WorkerLike | null;
  waiting: WorkerLike | null;
  installing: WorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: string, listener: () => void): void;
}
interface PortLike {
  onmessage?: ((event: { data: StatusReply }) => void) | null;
  postMessage?(message: unknown): void;
}
interface WorkerMessageEvent { data?: { type?: string }; ports?: readonly PortLike[] }
interface ContainerLike {
  controller: unknown;
  register(url: string): Promise<RegistrationLike>;
  getRegistration?(): Promise<RegistrationLike | undefined>;
  addEventListener(type: 'controllerchange', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: WorkerMessageEvent) => void): void;
  startMessages?(): void;
}
interface ChannelLike {
  postMessage(message: unknown): void;
  addEventListener(type: 'message', listener: (event: { data: UpdateMessage }) => void): void;
}
interface MessageChannelLike { port1: PortLike; port2: unknown }

interface AppUpdateDeps {
  serviceWorker: ContainerLike;
  line: HTMLElement | null;
  createChannel: (name: string) => ChannelLike | null;
  reload: () => void;
  document: Pick<Document, 'visibilityState' | 'addEventListener'>;
  window: {
    addEventListener(type: string, listener: () => void): void;
    removeEventListener(type: string, listener: () => void): void;
  };
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  setInterval: (fn: () => void, ms: number) => unknown;
  now: () => number;
  /**
   * Resolves once the page is quiet (loaded, islands hydrated, idle; see
   * registrationReady.ts); registration waits for it. Default: now.
   */
  ready?: Promise<void>;
  createMessageChannel?: () => MessageChannelLike;
  /** How this page was navigated to; default: its own navigation entry. */
  navigationType?: string;
  /** Cache Storage for MEM-24's install report; default: the page's own, absent on insecure origins. */
  caches?: { has(name: string): Promise<boolean>; open(name: string): Promise<any> };
}

function waitForRelease(): Promise<void> {
  if (!isUpdateHeld()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = onUpdateHoldChange((held) => {
      if (held) return;
      stop();
      resolve();
    });
  });
}

/**
 * PDK-58: the activation claim passes over a page whose navigation was still
 * waiting for its response, so an uncontrolled page asks. Not after a reload: a
 * hard reload leaves the page uncontrolled on purpose.
 */
function askForLateClaim(active: WorkerLike | null, deps: AppUpdateDeps): void {
  const type = deps.navigationType
    ?? (globalThis.performance?.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
  if (type !== 'reload') active?.postMessage({ type: CLAIM });
}

/**
 * MEM-24: report a worker install failure it recorded. Loaded on demand so
 * every page does not carry the reporter; nothing waits for it. Without Cache
 * Storage (an insecure origin) there is nothing to read.
 */
function reportRecordedWorkerFailure(injected: AppUpdateDeps['caches']): void {
  const cacheStorage = injected ?? globalThis.caches;
  if (!cacheStorage) return;
  // oxlint-disable-next-line landmines/no-silent-catch -- best-effort install report, never reaches the page
  void import('./swInstallReport.ts')
    .then((r) => r.reportSwInstallFailures({ caches: cacheStorage, send: (e) => reportMaintenanceEvent(e, beaconMaintenanceTransport) }))
    .catch(() => {
      // expected: best effort, never reaches the page
    });
}

export async function startAppUpdates(deps: AppUpdateDeps): Promise<void> {
  const { serviceWorker, line, document: doc } = deps;
  // Whether this tab was already controlled before the next controllerchange.
  // Not a snapshot at load: a first visit is uncontrolled until the worker
  // claims it, and that tab must still reload on the update after that.
  let controlled = !!serviceWorker.controller;
  // The worker already active beside this page when it was uncontrolled. Its claim, asked for here or by
  // another tab, is this page's first control (PDK-58), not an update.
  let activeBesidePage: WorkerLike | null = null;
  const channel = deps.createChannel(CHANNEL_NAME);

  let state: LineState | 'hidden' = 'hidden';
  // Dismissed lines stay hidden until this page's next load. The tab still
  // answers busy queries and still reloads with the others on an update.
  let dismissed = false;
  let reloading = false;
  // A forced update (MEM-13) is under way: the line stays in its force
  // variant, and the reload no longer waits for a file merely open here.
  let forced = false;
  let forcing: Promise<{ ready: true }> | null = null;
  let abandonTimer: unknown = null;
  let lastCheck = deps.now();

  const post = (message: UpdateMessage) => channel?.postMessage(message);

  function hideLine() {
    state = 'hidden';
    if (line) line.hidden = true;
  }

  // Set from beforeunload, while this tab holds: a navigation away is the
  // person's own choice, so it must not hold the update back on its way out.
  // Reset after a moment in case the navigation was cancelled.
  let leaving = false;
  const onBeforeUnload = () => {
    leaving = true;
    deps.setTimeout(() => { leaving = false; }, LEAVING_RESET_MS);
  };
  if (isUpdateHeld()) deps.window.addEventListener('beforeunload', onBeforeUnload);

  // Answered before the page finishes loading: the worker asks every tab on
  // every navigation, and a tab that does not answer counts as holding.
  serviceWorker.addEventListener('message', (event) => {
    const type = event.data?.type;
    if (type === CRITICAL_UPDATE) {
      forceUpdate(event.ports?.[0]);
      return;
    }
    if (type !== BUSY_QUERY) return;
    event.ports?.[0]?.postMessage?.({ busy: isUpdateHeld() && !leaving });
  });
  serviceWorker.startMessages?.();

  onUpdateHoldChange((held) => {
    // Only a holding tab listens for beforeunload; the listener keeps a page
    // out of the back/forward cache in some engines.
    if (held) deps.window.addEventListener('beforeunload', onBeforeUnload);
    else deps.window.removeEventListener('beforeunload', onBeforeUnload);
    post({ type: 'busy-changed' });
  });

  // Single-flight: the worker may ask more than once; every ask gets its reply.
  function forceUpdate(port: PortLike | undefined) {
    forced = true;
    if (line) {
      line.dataset.appUpdateState = 'critical';
      // Shown even after a dismissal: the reload is on its way.
      line.hidden = false;
    }
    if (!forcing) {
      // The worker may give up (its own cap) and never claim; the force must
      // not stay sticky, or a later ask would be answered with no new wait.
      abandonTimer = deps.setTimeout(() => {
        abandonTimer = null;
        if (reloading) return;
        forced = false;
        forcing = null;
        recheck();
      }, CRITICAL_ABANDON_MS);
    }
    forcing ??= respondToCriticalUpdate({
      flushDrafts: () => flushBeforeUpdateReload(),
      exportInFlight: isExportInFlight,
      onExportChange: onExportInFlightChange,
      capMs: CRITICAL_PAGE_CAP_MS,
      setTimeout: deps.setTimeout,
      clearTimeout: deps.clearTimeout,
    });
    void forcing.then((reply) => port?.postMessage?.(reply)); // reason: runs on every page, so it must not pull in the reporter; a rejection reaches the uncaught handler where a page installs one
  }

  serviceWorker.addEventListener('controllerchange', async () => {
    // The first claim (no controller -> controller) is a first install, not
    // an update: nothing in this tab is running against a deleted cache.
    if (!controlled || (activeBesidePage && serviceWorker.controller === activeBesidePage)) {
      controlled = !!serviceWorker.controller;
      return;
    }
    if (reloading) return;
    reloading = true;
    if (abandonTimer !== null) deps.clearTimeout(abandonTimer);
    abandonTimer = null;
    hideLine();
    // A force overrides a file merely open here; its export wait is over
    // (it answered ready, or the cap passed and the worker went ahead).
    if (!forced) await waitForRelease();
    await flushBeforeUpdateReload();
    deps.reload();
  });

  await deps.ready;
  reportRecordedWorkerFailure(deps.caches);
  // A browser that refuses or blocks workers (private modes, enterprise
  // policy, Playwright's serviceWorkers: 'block') gets no worker and no line.
  let registered: RegistrationLike | undefined;
  let activeBeforeRegister = false;
  try {
    // Asked before register(): once it resolves, an active worker may be the
    // one this very visit just installed (WebKit can resolve it that late).
    activeBeforeRegister = !!(await serviceWorker.getRegistration?.())?.active;
    registered = await serviceWorker.register('/sw.js');
  } catch {
    // expected: the browser refuses workers here; the site works without one
    return;
  }
  if (!registered) return;
  const reg = registered;
  // Uncontrolled beside a worker that predates this page (a hard reload): not
  // a first visit, so the next claim is an update this tab must reload for.
  // Not `reg.active` alone: a first visit's own worker can be active by now,
  // and its claim must not reload the page under the person's first click
  // (DEBT-45).
  if (activeBeforeRegister) controlled = true;
  if (!serviceWorker.controller) activeBesidePage = reg.active ?? null;
  // Not a first visit's own worker: its activation claims this page.
  if (activeBeforeRegister) askForLateClaim(activeBesidePage, deps);

  // One question to the waiting worker; null when it does not answer in time.
  function ask(worker: WorkerLike, message: unknown, timeoutMs: number): Promise<StatusReply | null> {
    const mc = deps.createMessageChannel ? deps.createMessageChannel() : (new MessageChannel() as unknown as MessageChannelLike);
    return new Promise<StatusReply | null>((resolve) => {
      const timer = deps.setTimeout(() => resolve(null), timeoutMs);
      mc.port1.onmessage = (event) => {
        deps.clearTimeout(timer);
        resolve(event.data ?? {});
      };
      worker.postMessage(message, [mc.port2]);
    });
  }

  let refreshSeq = 0;
  // refreshLine only awaits `ask`, which resolves null on a timeout instead of rejecting.
  function recheck(): void {
    // reason: refreshLine cannot reject, see above
    void refreshLine();
  }

  async function refreshLine(): Promise<void> {
    if (reloading || forced) return;
    const seq = ++refreshSeq;
    const worker = reg.waiting;
    if (!worker || !serviceWorker.controller) {
      hideLine();
      return;
    }
    const reply = await ask(worker, { type: 'pdkef:update-status' }, STATUS_TIMEOUT_MS);
    if (seq !== refreshSeq || reloading) return;
    const next = lineStateFor(reply);
    if (!next) {
      hideLine();
      return;
    }
    state = next;
    if (!line) return;
    line.dataset.appUpdateState = next;
    if (!dismissed) line.hidden = false;
  }

  channel?.addEventListener('message', (event) => {
    const type = event.data?.type;
    if (type === 'busy-changed') recheck();
    // The closing window is still a client while its pagehide runs.
    else if (type === 'tab-closed') deps.setTimeout(() => { recheck(); }, TAB_CLOSED_RECHECK_MS);
  });

  line?.querySelector('[data-app-update-dismiss]')?.addEventListener('click', () => {
    dismissed = true;
    line.hidden = true;
  });

  function watchInstalling(worker: WorkerLike | null) {
    worker?.addEventListener?.('statechange', () => {
      if (worker.state !== 'installed') return;
      recheck();
      // A force started at the end of install has no event keeping that worker
      // alive; this message restarts it under waitUntil.
      nudgeWaiting();
    });
  }
  reg.addEventListener('updatefound', () => watchInstalling(reg.installing));
  // A tab that loads mid-install missed that updatefound.
  watchInstalling(reg.installing);

  // MEM-13: a waiting worker decides for itself whether its build is critical
  // and ready; this only nudges it, so a tab nobody navigates in finds out.
  function nudgeWaiting() {
    try {
      reg.waiting?.postMessage({ type: CRITICAL_CHECK });
    } catch {
      // expected: the worker went away between the check and the message
    }
  }
  function checkForUpdate() {
    lastCheck = deps.now();
    reg.update().then(nudgeWaiting, () => {
      // expected: an update check fails offline; the next trigger retries
      nudgeWaiting();
    });
  }
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState !== 'visible') return;
    recheck();
    if (shouldCheckForUpdate(lastCheck, deps.now(), VISIBLE_CHECK_MIN_MS)) checkForUpdate();
  });
  deps.setInterval(() => {
    if (doc.visibilityState === 'visible') checkForUpdate();
  }, CHECK_EVERY_MS);

  deps.window.addEventListener('online', () => {
    recheck();
    checkForUpdate();
  });
  deps.window.addEventListener('offline', () => { recheck(); });
  deps.window.addEventListener('pagehide', () => post({ type: 'tab-closed' }));
  // A shown line follows the other tabs closely (a holder that crashed sends
  // nothing); a hidden one only needs the occasional look.
  deps.setInterval(() => { if (state !== 'hidden') recheck(); }, RECHECK_SHOWN_MS);
  deps.setInterval(() => { if (state === 'hidden' && reg.waiting) recheck(); }, REFRESH_EVERY_MS);

  // A build already waiting when this page loads (found while it was offline).
  nudgeWaiting();
  await refreshLine();
}
