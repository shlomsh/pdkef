// Hand-written, dependency-free service worker. CACHE_VERSION is content-hashed
// per build by scripts/generate-precache-manifest.mjs, so every deploy gets its
// own cache and no two builds ever share one.
//
// Strategy:
//   - MEM-35: install precaches the tools a person uses, not the whole app:
//     `/` (the offline fallback) plus the closure (the build manifest's
//     pages[path]: that page's HTML and every script, style, worker and wasm
//     file it reaches) of each page open in a tab and each page the previous
//     build's cache held (installPaths). A tool opened later has the rest of
//     its closure cached when it is first loaded from the network. Best-effort
//     per URL except the root fallback (see precacheUrls). A new build copies
//     its unchanged files from the previous build's cache and fetches only the
//     rest, so a redeploy costs the diff, not the site.
//   - HTML navigations are cache-first and refresh in the background, so a
//     returning visitor can reopen the app when the server is unavailable. A
//     refreshed page is stored only when it belongs to this build: its hash
//     must match the page's entry in this build's manifest (MEM-22). A page
//     counts as cached only with its whole closure (MEM-28, servableFromCache);
//     a page not cached that way is answered by the network, or, offline, by `/`.
//   - Other same-origin assets are cache-first after precache or first use,
//     except a non-hashed file asked for by a page that came from another
//     build on the network: that page gets the network's file (MEM-28).
//   - Cross-origin requests are never intercepted — this app makes none
//     in normal operation; not touching them is a deliberate safeguard.
//   - An update never takes over a page from the previous build on its own:
//     install never calls skipWaiting() unconditionally. It runs on
//     SKIP_WAITING_MESSAGE, which the active worker sends on a navigation, and
//     only once every open tab has answered that it holds no work a reload
//     would lose (an export in flight, a file open in a tool without drafts);
//     every tab running this code reloads itself on controllerchange. Deleting
//     a build's cache under a live page breaks its lazy imports, which is why
//     those conditions exist. See handleSkipWaiting and trySilentTakeover.
//     The one other caller is tryForcedTakeover, and only for a build that
//     bumped CRITICAL_VERSION (a fix for a major bug): it tells every tab,
//     waits for each to flush and finish its export (capped), then skips
//     waiting, still only when this build is readyToTakeOver().
//   - One narrow exception to "GET only": a POST to SHARE_TARGET_PATH, which
//     is how Android's share sheet hands PDkef a file from another app (see
//     manifest.webmanifest's share_target). There is no server to answer that
//     POST - this worker is the only thing that ever sees it, so it lifts the
//     file out of the multipart body and parks it in IndexedDB rather than
//     touching the network with it. See handleShareTarget below. PDK-152: an
//     installed app also runs a second worker scoped to that path, built from
//     the same block (scripts/shareWorker.mjs), so the file stays on the device
//     when this worker is missing.
const CACHE_PREFIX = 'pdkef-';
// MEM-13: bumped by hand, by one, only for a build that fixes a major bug (data
// loss, a broken export) and so must reach every open tab now rather than on
// the next quiet navigation. It rides in the cache name so a waiting build can
// read, from the cache keys alone, whether it is critical over the build the
// tabs run. Keys from before this (`pdkef-<hash>`) read as 0.
const CRITICAL_VERSION = 21;
// MEM-22: the build id the generator stamps in, which the manifest carries too.
const BUILD_ID = '__BUILD_ID__';
const CACHE_VERSION = `${CACHE_PREFIX}c${CRITICAL_VERSION}-__BUILD_ID__`;

const PRECACHE_MANIFEST_URL = '/precache-manifest.json';

// The offline fallback that every uncached navigation lands on, and so the one
// precache entry with no second chance at runtime.
const REQUIRED_URL = '/';

// A precache can still be a few hundred requests (a tool and its closure, or a
// returning visitor's whole previous cache). Firing them all at once is what makes a phone on a weak connection drop some of
// them, so they go through a small pool instead.
const PRECACHE_CONCURRENCY = 6;

// MEM-23: a request with no limit can stall forever and hold one of the lanes
// above; enough of them and the install never finishes. A request that receives
// nothing for this long is aborted and its URL counts as missed like any other
// failure. A slow download that keeps arriving is never cut off.
const PRECACHE_STALL_MS = 30000;

// SIGN-23: non-default faces are opt-in family packs, provisioned separately and
// not part of the app install. A successful provision stores this synthetic marker
// beside every face in the current build cache. The marker is the explicit
// contract that distinguishes "a face happened to be fetched once" from
// "every advertised style in this family is ready for a disconnected edit
// and export session".
const FONT_PACK_MARKER_PATH = '/__pdkef/offline-font-pack/';
const SKIP_WAITING_MESSAGE = 'pdkef:skip-waiting';
const UPDATE_STATUS_MESSAGE = 'pdkef:update-status';
// Asked of every open tab (src/site-lib/appUpdate.ts answers it).
const BUSY_QUERY_MESSAGE = 'pdkef:busy-query';
// MEM-40: sent by the installed app (src/lib/appUpdate/engagement.ts): the app starts at `/`,
// so it asks the active worker to cache the home page's closure.
const CACHE_HOME_MESSAGE = 'pdkef:cache-home';
// PDK-58: from a page beside an active worker that does not control it, with the time its navigation
// started. A new name whenever the answer changes: an older worker must not answer it its own way.
const CLAIM_MESSAGE = 'pdkef:claim-late';
// From a page about to send a person to another tool: is that page saved here, and with `save`, save it first.
const KEEP_PAGE_MESSAGE = 'pdkef:keep-page';
// PDK-287: a page held a hand-off back (src/lib/handoff/handoffRoute.ts).
const NOTE_HELD_MESSAGE = 'pdkef:note-held';
const TAKE_DOWNLOADS_MESSAGE = 'pdkef:take-downloads';
const DOWNLOADS_RECORDED_MESSAGE = 'pdkef:downloads-recorded';
const BUSY_TIMEOUT_MS = 750;
// MEM-13: a critical build tells every tab (CRITICAL_UPDATE_MESSAGE) and waits
// for each to reply { ready: true } before it skips waiting. The page holds its
// reply for an export in flight, at most 60s (CRITICAL_PAGE_CAP_MS in
// appUpdate), so this cap sits above it: a tab that never answers cannot
// keep a fix from reaching everyone. The page sends CRITICAL_CHECK_MESSAGE to
// the waiting worker after it looked for an update, so a tab nobody navigates
// in still gets the fix.
const CRITICAL_UPDATE_MESSAGE = 'pdkef:critical-update';
const CRITICAL_CHECK_MESSAGE = 'pdkef:critical-check';
// The page's own cap is 60s plus up to 3s of draft flush, so 75s leaves a 12s margin.
const CRITICAL_TAKEOVER_CAP_MS = 75_000;

// Written into this build's cache once install precached every URL of its install
// set (MEM-35, installPaths) with none missed. A waiting build may take over only when it is present: activation
// deletes the old cache, so taking over with a gap would lose offline coverage
// the old build had. See readyToTakeOver.
const PRECACHE_COMPLETE_PATH = '/__pdkef/precache-complete/';
// This build's own manifest, kept so a refreshed page can be checked against it.
const MANIFEST_PATH = '/__pdkef/manifest/';
// MEM-40: the pages this build's install passes set out to cache, read by a completion pass. The
// cache itself cannot say: every install stores the `/` document for the build check, so a bare
// `/` in it does not mean the home page was asked for.
const PLANNED_PAGES_PATH = '/__pdkef/planned-pages/';
// MEM-28: the clients whose page came from another build on the network (see
// rememberNetworkClient), kept in this build's cache so a restarted worker still
// knows them; activation deletes the list with the cache. The newest few only.
const NETWORK_CLIENTS_PATH = '/__pdkef/network-clients/';
const NETWORK_CLIENTS_KEPT = 50;
// How long the silent takeover waits for the waiting worker's answer.
const TAKEOVER_TIMEOUT_MS = 3000;
// PDK-311: how long a page waits to hear whether the network has a newer build of it.
const MOVED_ON_TIMEOUT_MS = 1500;
// After one granted takeover, navigations are served normally for this long.
// Activation waits for the old worker to go idle; were every navigation in
// that window answered with another takeover page, it would never go idle.
const TAKEOVER_COOLDOWN_MS = 10_000;
// MEM-41: when the last takeover page was handed out, kept in this build's cache so the cooldown
// survives the browser stopping and restarting this worker between the page's reloads. Without it
// a restarted worker hands out the takeover page again on every reload, and the tab never settles.
const LAST_TAKEOVER_PATH = '/__pdkef/last-takeover/';
// When this build's activation began (see claimLatePage).
const ACTIVATED_AT_PATH = '/__pdkef/activated-at/';
// After a refusal because a tab did not answer (frozen, or on a build from
// before MEM-10), navigations skip the question for this long rather than
// each waiting out BUSY_TIMEOUT_MS again.
const UNANSWERED_COOLDOWN_MS = 30_000;
const FONT_PACK_MESSAGE = {
  status: 'pdkef:font-pack-status',
  provision: 'pdkef:font-pack-provision',
};

// Raised when this origin serves no build manifest at all — a 404, not a
// network blip. The worker is then running somewhere it was never built for
// (a dev server on a port that once ran `npm run preview`, or a deploy that
// lost its manifest) and cannot verify anything it would serve from cache.
class OrphanedWorkerError extends Error {}

// MEM-24: an install that fails for any other reason carries one reason code, so
// the record below never depends on matching message text. The codes are the
// closed list the page reports: other_build, manifest_unreadable, storage,
// root_unreachable, root_mismatch (files_missed comes from the retry, not here).
class InstallFailure extends Error {
  constructor(message, reason) {
    super(message);
    this.reason = reason;
  }
}

// Re-tag whatever a step threw, keeping its message.
function tagFailure(error, reason) {
  return error instanceof InstallFailure ? error : new InstallFailure(error?.message, reason);
}

// A cache write that throws is a storage problem (quota, evicted origin).
async function asStorage(work) {
  try {
    return await work();
  } catch (error) {
    throw tagFailure(error, 'storage');
  }
}

// MEM-24: the worker only records why it failed; the page reads this cache and
// reports. The name sits outside the app's cache prefix on purpose, so
// isOwnCache and every cleanup (activate, removeSelf) ignore it.
const MAINT_CACHE = 'maint-sw-v1';
const MAINT_RECORD_BOUND_MS = 2000;

function missedBucket(count) {
  if (count <= 0) return '0';
  if (count === 1) return '1';
  if (count <= 5) return '2-5';
  if (count <= 20) return '6-20';
  return '21+';
}

// Never throws and sends nothing.
async function recordInstallFailure(reason, bucket) {
  try {
    const cache = await caches.open(MAINT_CACHE);
    await cache.put(
      resolve(`/__maint/sw-install/${BUILD_ID}`),
      new Response(JSON.stringify({ v: 1, build: BUILD_ID, reason, missed: bucket })),
    );
  } catch {
    // Reporting is best effort; it must not change how the install ends.
  }
}

// PDK-146 (report only): a saved /_astro/ code file whose bytes do not match the manifest's `codeChecks` entry
// ("<hash16>:<bytes>") is noted in the maint cache with what tells the cause: the file, what the saved copy holds and
// what this build expects (hash and bytes), and which build it came from (the cache's build id and the commit its `/`
// was served with). Noted only when a person may run it: served from the cache (`served`), or kept because the fresh
// download failed (`kept`). A copy that was simply downloaded again is not noted: nothing ran it. Writes are queued
// one at a time because each is a read-modify-write of one record.
const FILE_CHECK_MAX_HITS = 8;
const checkedOnServe = new Set();
let fileCheckQueue = Promise.resolve();

function codeFileKind(pathname) {
  if (pathname.includes('pdfjsWorker')) return 'pdfjs_worker';
  if (pathname.endsWith('.wasm')) return 'wasm';
  if (pathname.endsWith('.css')) return 'css';
  if (pathname.includes('pdf') && /\.m?js$/.test(pathname)) return 'pdfjs';
  return 'other';
}

const isHit = (entry) => entry !== null && typeof entry === 'object' && typeof entry.file === 'string' && typeof entry.outcome === 'string';

function recordFileCheck(hit) {
  fileCheckQueue = fileCheckQueue.then(async () => {
    try {
      const cache = await caches.open(MAINT_CACHE);
      const key = resolve(`/__maint/sw-file-check/${BUILD_ID}`);
      const found = await cache.match(key);
      let hits = [];
      let sent = [];
      try {
        const record = found ? await found.json() : null;
        if (Array.isArray(record?.hits)) hits = record.hits.filter(isHit);
        if (Array.isArray(record?.sent)) sent = record.sent.filter((entry) => typeof entry === 'string');
      } catch {
        // An unreadable record starts over.
      }
      if (hits.some((entry) => entry.file === hit.file && entry.outcome === hit.outcome) || hits.length >= FILE_CHECK_MAX_HITS) return;
      hits.push(hit);
      await cache.put(key, new Response(JSON.stringify({ v: 2, build: BUILD_ID, hits, sent })));
      // Bound growth: records of other builds are no longer needed once this build has one.
      for (const request of await cache.keys()) {
        if (request.url !== key && new URL(request.url).pathname.startsWith('/__maint/sw-file-check/')) await cache.delete(request);
      }
    } catch {
      // Reporting is best effort; it must not change what is stored or served.
    }
  });
  return fileCheckQueue;
}

// The commit a cache's `/` was served with (middleware's `Server-Timing: build;desc="<sha7>"`), or undefined.
async function commitOf(cache) {
  try {
    const timing = (await cache.match(resolve('/')))?.headers.get('server-timing') ?? '';
    return /(?:^|,)\s*build;desc="?([0-9a-f]{7,40})"?/.exec(timing)?.[1];
  } catch {
    return undefined;
  }
}

// Never throws. What a saved copy holds against what this build expects, or null when it matches or there is nothing
// to check it against (PDK-147: a copy that differs is downloaded fresh instead of carried forward).
async function codeFileDifference(pathname, bytes, expected) {
  try {
    const parsed = typeof expected === 'string' ? /^([0-9a-f]{16}):(\d+)$/.exec(expected) : null;
    if (!parsed) return null;
    const hash = await hashBytes(bytes);
    if (hash === parsed[1]) return null;
    return { file: pathname.split('/').pop(), kind: codeFileKind(pathname), have: `${hash.slice(0, 16)}:${bytes.byteLength}`, want: expected };
  } catch {
    // On any doubt the copy is kept, as before.
    return null;
  }
}

// The note for a difference a person may run: `outcome` is served or kept; `from` is the cache it came from.
async function recordDifference(difference, outcome, fromCache, fromName) {
  const commit = fromCache ? await commitOf(fromCache) : undefined;
  return recordFileCheck({
    ...difference,
    outcome,
    from: typeof fromName === 'string' ? fromName.replace(CACHE_PREFIX, '') : undefined,
    ...(commit ? { from_commit: commit } : {}),
    to: BUILD_ID,
  });
}

// A cache hit's check runs behind the response, on a fresh read of the stored copy, once per URL
// per worker start.
async function checkServedCodeFile(cache, pathname) {
  try {
    if (!isHashedUrl(pathname) || checkedOnServe.has(pathname)) return;
    const expected = (await manifestOfThisBuild(cache))?.codeChecks?.[pathname];
    if (typeof expected !== 'string' || checkedOnServe.has(pathname)) return;
    checkedOnServe.add(pathname);
    const stored = await cache.match(resolve(pathname));
    const difference = stored ? await codeFileDifference(pathname, await stored.arrayBuffer(), expected) : null;
    if (!difference) return;
    await recordDifference(difference, 'served', cache, CACHE_VERSION);
    await replaceCodeFile(cache, pathname, expected);
  } catch {
    // Best effort: the copy stays as it is.
  }
}

// PDK-144: a copy that differs is downloaded past the HTTP cache and replaced, so the next page load runs the right
// file instead of waiting for an update (a damaged PDF reader can hang every open). Only this build's bytes replace
// it: offline, on an error or on other bytes the old copy stays. Other bytes are remembered for this build, so a
// manifest that names the wrong hash costs each device one download, not one on every worker start.
async function replaceCodeFile(cache, pathname, expected) {
  const unmatched = resolve(`/__pdkef/unmatched${pathname}/`);
  if (await cache.match(unmatched)) return;
  addReason(resolve(pathname), 'refresh');
  await withPrecacheTimeout(async (signal, touch) => {
    const response = await fetch(new Request(resolve(pathname), { cache: 'reload', signal }));
    if (!response.ok) return;
    const bytes = await trackProgress(response, touch).arrayBuffer();
    if (await codeFileDifference(pathname, bytes, expected)) {
      await cache.put(unmatched, new Response('1'));
      return;
    }
    await cache.put(resolve(pathname), new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers }));
  });
}

// PDK-287: a page asked for offline that this device does not hold. The worker only notes it, and the next
// online page reports it (src/site-lib/offlineMissReport.ts). The path keeps no query. Never awaited by the
// answer, and never throws.
const OFFLINE_MISS_PREFIX = '/__maint/offline-miss/';
const OFFLINE_MISS_MAX = 10;

async function recordOfflineMiss(cache, page, answer) {
  try {
    const at = Date.now();
    const build = (await commitOf(cache))?.slice(0, 7) ?? '';
    const maint = await caches.open(MAINT_CACHE);
    await maint.put(
      resolve(`${OFFLINE_MISS_PREFIX}${at}-${Math.random().toString(36).slice(2, 8)}`),
      new Response(JSON.stringify({ v: 1, page, at, answer, build })),
    );
    // Keys come back oldest first.
    const held = (await maint.keys()).filter((request) => request.url.startsWith(resolve(OFFLINE_MISS_PREFIX)));
    for (const request of held.slice(0, -OFFLINE_MISS_MAX)) await maint.delete(request);
  } catch {
    // Reporting is best effort; the answer is already decided.
  }
}

// The install awaits the record, but never for long.
async function recordBounded(reason, bucket) {
  let timer;
  const bound = new Promise((resolveBound) => { timer = setTimeout(resolveBound, MAINT_RECORD_BOUND_MS); });
  await Promise.race([recordInstallFailure(reason, bucket), bound]);
  clearTimeout(timer);
}

// MEM-45: requests that reached the server, counted per reason from the worker's own
// resource timeline (a transferSize above 0 is one request the server received).
// `reasons` maps an absolute URL to the reasons the worker registered right before
// each fetch of it, oldest first; any other entry is `forwarded`. `tally` holds the counts not yet
// written; `unmeasured` stays set once a count could not be read. Records are one
// key per flush under DOWNLOADS_PREFIX; one chain serialises flushes and takes.
const DOWNLOADS_PREFIX = '/__maint/downloads/';
const DOWNLOAD_RECORDS_MAX = 50;
const DOWNLOAD_FLUSH_MS = 2000;
const DOWNLOAD_REASONS = ['install', 'update', 'addtool', 'refresh', 'forwarded'];
const reasons = new Map();
let tally = {};
let unmeasured = false;
let downloadObserver = null;
let downloadTimer = 0;
let downloadChain = Promise.resolve();

function addReason(url, reason) {
  const queue = reasons.get(url);
  if (queue) queue.push(reason);
  else reasons.set(url, [reason]);
}

function countDownloads(entries) {
  let changed = false;
  for (const entry of entries) {
    const queue = reasons.get(entry.name);
    const reason = queue?.shift() ?? 'forwarded';
    if (queue && !queue.length) reasons.delete(entry.name);
    if (typeof entry.transferSize !== 'number') {
      unmeasured = true;
      changed = true;
    } else if (entry.transferSize > 0) {
      tally[reason] = (tally[reason] ?? 0) + 1;
      changed = true;
    }
  }
  if (changed && !downloadTimer) downloadTimer = setTimeout(flushDownloads, DOWNLOAD_FLUSH_MS);
}

try {
  if (typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('resource')) {
    downloadObserver = new PerformanceObserver((list) => countDownloads(list.getEntries()));
    downloadObserver.observe({ type: 'resource', buffered: true });
  } else {
    unmeasured = true;
  }
} catch {
  unmeasured = true;
}

function inDownloadChain(task) {
  const run = downloadChain.then(task);
  downloadChain = run.catch(() => {});
  return run;
}

// Never throws. Writes the tally as a new record unless 50 are already held, then hints the windows.
async function writeDownloads() {
  try {
    clearTimeout(downloadTimer);
    downloadTimer = 0;
    countDownloads(downloadObserver?.takeRecords?.() ?? []);
    clearTimeout(downloadTimer);
    downloadTimer = 0;
    const counts = tally;
    tally = {};
    if (!unmeasured && !DOWNLOAD_REASONS.some((reason) => counts[reason] > 0)) return;
    const maint = await caches.open(MAINT_CACHE);
    const held = (await maint.keys()).filter((request) => request.url.startsWith(resolve(DOWNLOADS_PREFIX)));
    if (held.length >= DOWNLOAD_RECORDS_MAX) return;
    const record = { v: 1 };
    for (const reason of DOWNLOAD_REASONS) if (counts[reason] > 0) record[reason] = counts[reason];
    if (unmeasured) record.unmeasured = true;
    await maint.put(
      resolve(`${DOWNLOADS_PREFIX}${BUILD_ID}-${Date.now()}-${Math.random().toString(36).slice(2)}`),
      new Response(JSON.stringify(record)),
    );
    for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      client.postMessage({ type: DOWNLOADS_RECORDED_MESSAGE });
    }
  } catch {
    // Counting is best effort; it must not change how anything else ends.
  }
}

function flushDownloads() {
  return inDownloadChain(writeDownloads);
}

// Flushes, then reads, deletes and sums every record. Resolves to the summed counts.
function takeDownloads() {
  return inDownloadChain(async () => {
    const sum = {};
    await writeDownloads();
    try {
      const maint = await caches.open(MAINT_CACHE);
      for (const request of await maint.keys()) {
        if (!request.url.startsWith(resolve(DOWNLOADS_PREFIX))) continue;
        try {
          const record = await (await maint.match(request)).json();
          for (const reason of DOWNLOAD_REASONS) if (record[reason] > 0) sum[reason] = (sum[reason] ?? 0) + record[reason];
          if (record.unmeasured) sum.unmeasured = true;
        } catch {
          // An unreadable record is dropped with the rest.
        }
        await maint.delete(request);
      }
    } catch {
      // Whatever was read is still reported.
    }
    return sum;
  });
}

// A real ServiceWorkerGlobalScope resolves a bare '/path' Request against the
// worker's own script URL implicitly, same as any Window/Worker context - but
// nothing here should depend on an ambient base that only exists in a browser.
// self.location is already load-bearing elsewhere in this file (the fetch
// handler's origin check below), so resolving explicitly against it costs
// nothing and makes every fetch in this file behave identically under a real
// browser and under a Node-based test harness with no implicit base URL.
function resolve(path) {
  return new URL(path, self.location.origin).href;
}

// Only ever delete caches this app created. On localhost an origin is just a
// port, so a dev server can share one with anything else that has run there.
function isOwnCache(key) {
  return key.startsWith(CACHE_PREFIX);
}

// The critical version a cache key carries (`pdkef-c<N>-<build>`). Any other
// key, including every `pdkef-<hash>` from before CRITICAL_VERSION existed, is 0.
function criticalVersionOf(cacheKey) {
  if (!isOwnCache(cacheKey)) return 0;
  const match = /^c(\d+)-/.exec(cacheKey.slice(CACHE_PREFIX.length));
  return match ? Number(match[1]) : 0;
}

// Whether a build at ownVersion is critical over the builds already cached
// here. The comparison is against the lowest of them, because that is the
// build the open tabs run: a waiting build that was never taken over leaves its
// own (newer) cache behind until the next activation, and comparing against it
// would stop a later build of the same critical version from forcing. With no
// other build there is nothing to force over (a first install).
function isCriticalOver(ownVersion, otherKeys) {
  return otherKeys.length > 0 && ownVersion > Math.min(...otherKeys.map(criticalVersionOf));
}

// Whether this build is critical over the one the device runs. The only place
// CRITICAL_VERSION meets the cache keys, so the minified worker keeps a single
// `isCriticalOver(<N>,` for e2e/offline/twoBuildServer.js to raise (MEM-29).
async function criticalOverDevice() {
  return isCriticalOver(CRITICAL_VERSION, await otherBuildKeys());
}

// 'no-cache', not 'reload': still validated with the server on every call, so
// a deploy is never served stale, but an unchanged file comes back as a 304
// instead of being downloaded again (reload sends no conditional request).
function fetchFresh(url, signal) {
  return fetch(new Request(resolve(url), { cache: 'no-cache', signal }));
}

// MEM-23: runs `start(signal, touch)` and gives up after PRECACHE_STALL_MS
// without a `touch()`, aborting the request and rejecting even if `start` never
// settles (a body that stalls inside cache.put). The timer is cleared as soon
// as it settles.
async function withPrecacheTimeout(start) {
  const controller = new AbortController();
  let timer;
  let fail;
  const expired = new Promise((_resolve, reject) => {
    fail = reject;
  });
  const touch = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      controller.abort();
      fail(new Error(`Precache request stalled for ${PRECACHE_STALL_MS} ms`));
    }, PRECACHE_STALL_MS);
  };
  touch();
  try {
    return await Promise.race([start(controller.signal, touch), expired]);
  } finally {
    clearTimeout(timer);
  }
}

// MEM-23: the same response, with every arriving chunk restarting the stall
// timer. Headers are kept (the page reads Server-Timing from cached pages).
function trackProgress(response, touch) {
  if (!response.body) return response;
  const body = response.body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      touch();
      controller.enqueue(chunk);
    },
  }));
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

// MEM-16: only /_astro/ files are content-hashed, so their bytes never change
// under the same URL. Everything else (pages, fonts, wasm, icons) can.
function isHashedUrl(url) {
  return url.startsWith('/_astro/');
}

// An empty body is a valid ES module, so a zero-byte 200 for a hashed script,
// once cached, would make `import()` of it resolve with no exports for good.
// Judged on the body (a clone, taken before the first await), since a compressed
// or chunked reply has no length.
async function isEmptyScript(pathname, response) {
  if (!isHashedUrl(pathname) || !/\.m?js$/.test(pathname)) return false;
  try {
    return (await response.clone().blob()).size === 0;
  } catch {
    return false;
  }
}

// Which manifest URLs install copies out of a previous build's cache and which
// it fetches. Pure: previouslyCached is the set of pathnames those caches hold.
// A hashed URL already held there is copied. An unhashed one held there with a
// manifest hash is verified (MEM-32): reused only if the old bytes still hash to
// this build's value, because the same URL may now name different bytes.
// Everything else is fetched.
function planPrecache(urls, previouslyCached, hashes = {}) {
  const copy = [];
  const verify = [];
  const toFetch = [];
  for (const url of urls) {
    if (!previouslyCached.has(url)) toFetch.push(url);
    else if (isHashedUrl(url)) copy.push(url);
    else if (hashes[url]) verify.push(url);
    else toFetch.push(url);
  }
  return { copy, verify, fetch: toFetch };
}

// Each previous cache handle's name, so a file-check note can say which build a copy came from.
const cacheNames = new WeakMap();

async function previousCacheHandles() {
  const keys = await caches.keys();
  return Promise.all(keys.filter((key) => isOwnCache(key) && key !== CACHE_VERSION).map(async (key) => {
    const handle = await caches.open(key);
    cacheNames.set(handle, key);
    return handle;
  }));
}

async function pathnamesIn(previousCaches) {
  const held = new Set();
  for (const oldCache of previousCaches) {
    for (const request of await oldCache.keys()) held.add(new URL(request.url).pathname);
  }
  return held;
}

// MEM-40: every install stores the `/` document for the build check, so a cache always lists `/`
// without a person ever having opened the home page. `/` therefore counts as held only when its
// whole closure (from the manifest that cache stored) is there; any other page, which is stored
// only when opened, counts by its document. Pure: `paths` is a set of pathnames.
function closureHeld(manifest, page, paths) {
  const closure = manifest?.pages?.[page];
  return Array.isArray(closure) && closure.every((url) => paths.has(url));
}

function heldPagePaths(paths, rootWhole) {
  const held = new Set(paths);
  if (!rootWhole) held.delete(REQUIRED_URL);
  return held;
}

// The pathnames the previous caches hold, with `/` counted only when one of them holds it whole.
async function heldPathnames(caches) {
  const paths = new Set();
  let rootWhole = false;
  for (const cache of caches) {
    const own = await pathnamesIn([cache]);
    for (const path of own) paths.add(path);
    if (rootWhole || !own.has(REQUIRED_URL)) continue;
    try {
      const stored = await cache.match(resolve(MANIFEST_PATH));
      rootWhole = closureHeld(stored ? await stored.json() : null, REQUIRED_URL, own);
    } catch {
      // An unreadable stored manifest cannot vouch for `/`.
    }
  }
  return heldPagePaths(paths, rootWhole);
}

// The hashed file from the first previous cache that holds it, with that cache, or null.
async function findInPrevious(previousCaches, url) {
  for (const oldCache of previousCaches) {
    const response = await oldCache.match(resolve(url));
    if (response) return { response, from: oldCache };
  }
  return null;
}

// MEM-32: the previous caches whose build was served with the same vercel.json
// response headers as this one (the manifest's `headers` fingerprint). Only these
// may lend an unhashed file, since a copy keeps the headers it was stored with.
async function sameHeaderCaches(previousCaches, headers) {
  if (typeof headers !== 'string') return [];
  const same = [];
  for (const oldCache of previousCaches) {
    try {
      const stored = await oldCache.match(resolve(MANIFEST_PATH));
      if (stored && (await stored.json())?.headers === headers) same.push(oldCache);
    } catch {
      // An unreadable stored manifest lends nothing.
    }
  }
  return same;
}

// MEM-32: an unhashed file from a previous cache whose bytes hash to `expected`,
// rebuilt as a fresh Response, or null. Caches are tried in order, so an older
// build's copy still counts when a newer one changed the file and changed it back.
async function findUnchangedInPrevious(previousCaches, url, expected) {
  for (const oldCache of previousCaches) {
    const response = await oldCache.match(resolve(url));
    if (!response) continue;
    const bytes = await response.arrayBuffer();
    if (await hashBytes(bytes) === expected) {
      return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
    }
  }
  return null;
}

async function loadManifest() {
  let response;
  try {
    response = await fetchFresh(PRECACHE_MANIFEST_URL);
  } catch (error) {
    throw tagFailure(error, 'manifest_unreadable');
  }
  if (response.status === 404) {
    throw new OrphanedWorkerError('This origin serves no precache manifest.');
  }
  if (!response.ok) {
    throw new InstallFailure(`Failed to load precache manifest: ${response.status}`, 'manifest_unreadable');
  }
  let manifest;
  try {
    manifest = validManifest(await response.json());
  } catch (error) {
    throw tagFailure(error, 'manifest_unreadable');
  }
  // MEM-22: a manifest served by another build would fill this build's cache
  // with that build's files.
  if (manifest.build !== BUILD_ID) throw new InstallFailure('Precache manifest belongs to another build.', 'other_build');
  return manifest;
}

// MEM-35, MEM-40: what a build installs. The closure of every page that is open in a tab
// or that the previous build's cache held, each URL once, plus the one `/` document,
// kept for the build check (precacheUrls: root_unreachable, root_mismatch), not as an
// offline fallback. The rest of the home page's files come only when `/` is itself open
// or held (it is a key of `pages`, so the filter already includes it).
// A path that is no page of this build (a sitemap, a removed route) adds nothing.
// Pure: openPaths and heldPaths are pathnames (any iterable), not URLs with queries.
function installPaths({ pages }, openPaths, heldPaths) {
  const closures = plannedPages({ pages }, openPaths, heldPaths).map((page) => pages[page]);
  return [...new Set([REQUIRED_URL, ...closures.flat()])];
}

// The pages of this build whose closures installPaths takes. Pure, as installPaths.
function plannedPages({ pages }, openPaths, heldPaths) {
  const wanted = new Set([...openPaths, ...heldPaths]);
  return Object.keys(pages).filter((page) => wanted.has(page));
}

// MEM-35: the pages of this build that a previous cache holds and the current one
// does not. A page opened on the old build after this one installed lives only there,
// and activation deletes it. Pure: both sets are pathnames.
function missingHeldPages(manifestPages, previousPaths, currentPaths) {
  return Object.keys(manifestPages).filter((page) => previousPaths.has(page) && !currentPaths.has(page));
}

// The manifest's `shell` list is build-time data for the budget guard only; the
// worker no longer installs it (MEM-35), so it is neither required nor kept.
function validManifest(manifest) {
  const { version, build, pages, hashes, headers, codeChecks } = manifest ?? {};
  if (version !== 2 || !pages || typeof pages !== 'object') {
    throw new Error('Precache manifest has no URLs.');
  }
  if (!hashes || typeof hashes !== 'object') throw new Error('Precache manifest has no hashes.');
  return { version, build, pages, hashes, headers: typeof headers === 'string' ? headers : undefined, codeChecks: codeChecks && typeof codeChecks === 'object' ? codeChecks : undefined };
}

// Run task over items with at most `limit` in flight. A rejection propagates and
// abandons the remaining work, same as Promise.all.
async function forEachLimited(items, limit, task) {
  let cursor = 0;
  const lanes = Array.from({ length: items.length < limit ? items.length : limit }, async () => {
    while (cursor < items.length) {
      await task(items[cursor++]);
    }
  });
  await Promise.all(lanes);
}

// Per-URL tolerance is deliberate. A weak connection will eventually fail
// something, and an earlier version failed the whole install on the first bad
// response - the visitor then got no offline shell at all and re-downloaded
// the site on their next visit, silently, forever. Anything missed here still
// resolves over the network on demand and is cached on first use by the fetch
// handler below, so a miss costs nothing but the offline guarantee for that one
// asset. Only REQUIRED_URL ('/') is load-bearing enough to fail the install
// over. Resolves to the URLs it did not cache.
async function precacheUrls(cache, urls, previousCaches, { skipCached = false, hashes = {}, sameHeaders = [], reason = 'update', codeChecks = {} } = {}) {
  const missed = [];
  // MEM-16, MEM-32: carry unchanged files over from the previous build's cache
  // instead of downloading them again. Activate deletes those caches only
  // after this install, so they are still here to read.
  let plan = { copy: [], verify: [], fetch: urls };
  try {
    plan = planPrecache(urls, await pathnamesIn(previousCaches), hashes);
  } catch {
    // No readable previous cache: fetch everything, as a first install does.
  }
  const toCopy = new Set(plan.copy);
  const toVerify = new Set(plan.verify);
  // Copies that failed their check, by URL: downloaded past the HTTP cache, which may hold the same bytes, and kept
  // if that download fails, so the file still works offline (PDK-147).
  const stale = new Map();
  try {
  await forEachLimited(urls, PRECACHE_CONCURRENCY, async (url) => {
    if (skipCached && await cache.match(url)) return;
    try {
      if (toCopy.has(url)) {
        const found = await findInPrevious(previousCaches, url).catch(() => null);
        const kept = found?.response;
        // PDK-147: a copy that differs from this build is not carried forward (it would be carried again on every
        // update); it falls through to a fresh download below, so a stale or damaged copy heals.
        const difference = kept && typeof codeChecks[url] === 'string'
          ? await codeFileDifference(url, await kept.clone().arrayBuffer().catch(() => null), codeChecks[url])
          : null;
        if (kept && !difference) {
          await asStorage(() => cache.put(url, kept));
          return;
        }
        if (kept) stale.set(url, { kept, difference, from: found.from });
      }
      if (toVerify.has(url)) {
        const unchanged = await findUnchangedInPrevious(sameHeaders, url, hashes[url]).catch(() => null);
        if (unchanged) {
          await asStorage(() => cache.put(url, unchanged));
          return;
        }
      }
      await withPrecacheTimeout(async (signal, touch) => {
        // MEM-34: the page usually loaded this file seconds ago, so 'force-cache'
        // answers from the HTTP cache with no CDN request, and the manifest hash
        // makes a stale entry safe: anything that does not match falls through
        // to the validated fetch below, silently.
        // Not for a document (MEM-34, review: a page's headers carry the CSP, and the
        // HTTP cache may hold an older one): a page goes straight to the validated fetch.
        if (hashes[url] && !isHashedUrl(url) && !url.endsWith('/') && !url.endsWith('.html')) {
          let held = null;
          try {
            addReason(resolve(url), reason);
            const cached = await fetch(new Request(resolve(url), { cache: 'force-cache', signal }));
            if (cached.ok) {
              const kept = await trackProgress(cached, touch).arrayBuffer();
              if (await hashBytes(kept) === hashes[url]) held = new Response(kept, { status: cached.status, statusText: cached.statusText, headers: cached.headers });
            }
          } catch {
            // Not in the HTTP cache, or unreadable: the validated fetch below.
          }
          if (held) {
            await asStorage(() => cache.put(url, held));
            return;
          }
        }
        addReason(resolve(url), reason);
        let response = isHashedUrl(url) && !stale.has(url) ? await fetch(new Request(resolve(url), { signal })) : await fetchFresh(url, signal);
        if (!response.ok) throw new Error(`Failed to precache ${url}: ${response.status}`);
        const expected = hashes[url];
        if (!expected) {
          if (isHashedUrl(url) && /\.m?js$/.test(url)) {
            const bytes = await trackProgress(response, touch).arrayBuffer();
            if (bytes.byteLength === 0) throw new Error(`Failed to precache ${url}: empty script`);
            await asStorage(() => cache.put(url, new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers })));
            return;
          }
          await asStorage(() => cache.put(url, trackProgress(response, touch)));
          return;
        }
        // MEM-22: an unhashed file is stored only with the bytes this build's
        // manifest names, so a deploy landing mid-install cannot mix builds.
        // Reading the body counts as progress for the stall timer.
        let bytes = await trackProgress(response, touch).arrayBuffer();
        if (await hashBytes(bytes) !== expected) {
          // MEM-29: ask once more, past the HTTP cache, before calling the file
          // another build's: a phone failed every install of a fix on `/` alone.
          addReason(resolve(url), reason);
          response = await fetch(new Request(resolve(url), { cache: 'reload', signal }));
          if (!response.ok) throw new Error(`Failed to precache ${url}: ${response.status}`);
          bytes = await trackProgress(response, touch).arrayBuffer();
        }
        if (await hashBytes(bytes) !== expected) throw new InstallFailure(`Precache ${url} is not this build's file.`, 'root_mismatch');
        await asStorage(() => cache.put(url, new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers })));
      });
    } catch (error) {
      if (url === REQUIRED_URL) throw tagFailure(error, 'root_unreachable');
      // A stale copy whose fresh download failed is kept: it runs, and the next update checks it again.
      const fallback = stale.get(url);
      if (fallback && await asStorage(() => cache.put(url, fallback.kept)).then(() => true, () => false)) {
        await recordDifference(fallback.difference, 'kept', fallback.from, cacheNames.get(fallback.from));
        return;
      }
      missed.push(url);
    }
  });
  } finally {
    await flushDownloads();
  }
  return missed;
}

// MEM-35: the pathnames of the pages open in a tab now.
async function openPagePaths() {
  try {
    return (await httpWindows()).map((client) => new URL(client.url).pathname);
  } catch {
    return [];
  }
}

// MEM-40: the pages a completion pass finishes in this build's own cache: those an earlier pass
// planned, and any other page document stored here. `/` counts only when planned, since every
// install stores its document for the build check. With no readable record, `/` does not count.
async function ownPlannedPages(cache) {
  const paths = await pathnamesIn([cache]);
  paths.delete(REQUIRED_URL);
  try {
    const record = await cache.match(resolve(PLANNED_PAGES_PATH));
    const planned = record ? await record.json() : [];
    if (Array.isArray(planned)) for (const page of planned) paths.add(page);
  } catch {
    // An unreadable record vouches for nothing.
  }
  return paths;
}

// MEM-35: this build's install set (see installPaths). The pages the previous
// builds' caches held carry over; a completion pass (skipCached) also counts the
// pages this build's earlier passes planned (ownPlannedPages), so a waiting build
// finishes exactly what it started. Resolves to the number of URLs missed.
async function precacheAppShell({ skipCached = false } = {}) {
  const manifest = await loadManifest();
  const cache = await asStorage(() => caches.open(CACHE_VERSION));
  await asStorage(() => cache.put(resolve(MANIFEST_PATH), new Response(JSON.stringify(manifest))));
  let previousCaches = [];
  try {
    previousCaches = await previousCacheHandles();
  } catch {
    // No readable previous cache.
  }
  const sameHeaders = await sameHeaderCaches(previousCaches, manifest.headers);
  let held = new Set();
  try {
    held = await heldPathnames(previousCaches);
  } catch {
    // No readable previous cache: only the open pages and `/`.
  }
  // A completion pass also finishes what this build's own passes started (MEM-40). One that cannot
  // read its own cache throws here, to be retried: going on would mark the build complete and
  // overwrite its plan with a smaller one.
  if (skipCached) for (const path of await ownPlannedPages(cache)) held.add(path);
  const openPaths = await openPagePaths();
  try {
    await cache.put(resolve(PLANNED_PAGES_PATH), new Response(JSON.stringify(plannedPages(manifest, openPaths, held))));
  } catch {
    // Best effort: without the record a completion pass leaves out only a `/` no tab still shows.
  }
  const urls = installPaths(manifest, openPaths, held);
  const missed = await precacheUrls(cache, urls, previousCaches, { skipCached, hashes: manifest.hashes, codeChecks: manifest.codeChecks, sameHeaders, reason: skipCached || previousCaches.length > 0 ? 'update' : 'install' });
  if (missed.length > 0) {
    console.warn(`[pdkef] ${missed.length}/${urls.length} assets are not cached for offline use; they will load from the network.`);
  }
  return missed.length;
}

// MEM-35: whether a page of this build that an older cache holds is missing from this
// one (a tool opened after install). Unreadable caches or manifest report none, as
// before, so a build is never stuck on a cache it cannot read.
async function holdsMissingPages(cache) {
  try {
    const manifest = await manifestOfThisBuild(cache);
    if (!manifest?.pages) return false;
    const previous = await heldPathnames(await previousCacheHandles());
    return missingHeldPages(manifest.pages, previous, await pathnamesIn([cache])).length > 0;
  } catch {
    return false;
  }
}

// A build is ready to take over from the previous one only when it is fully
// precached (and holds every page the previous caches hold, MEM-35) and the
// device is online. Offline, a build that is not fully cached would replace one
// that is, and the offline coverage would be lost for good.
async function readyToTakeOver() {
  const cache = await caches.open(CACHE_VERSION);
  const complete = !!await cache.match(resolve(PRECACHE_COMPLETE_PATH));
  return complete && self.navigator?.onLine !== false && !await holdsMissingPages(cache);
}

async function markPrecacheComplete() {
  const cache = await asStorage(() => caches.open(CACHE_VERSION));
  await asStorage(() => cache.put(resolve(PRECACHE_COMPLETE_PATH), new Response('ok')));
  // MEM-24: a files_missed record from an earlier pass is stale once this build is complete.
  try {
    if (!(await caches.keys()).includes(MAINT_CACHE)) return;
    const maint = await caches.open(MAINT_CACHE);
    await maint.delete(resolve(`/__maint/sw-install/${BUILD_ID}`));
  } catch {
    // best effort
  }
}

// Install misses a URL now and then on a weak connection, and then this build
// would never be ready: the same sw.js bytes never install again, so the
// update would wait for every tab to close. Asked about readiness while
// online, a waiting build fetches only what is still missing, one pass at a
// time, and marks itself complete once nothing is.
let completingPrecache = null;
function completePrecache() {
  if (!completingPrecache) {
    completingPrecache = precacheAppShell({ skipCached: true })
      .then((missed) => {
        if (missed === 0) return markPrecacheComplete();
        // MEM-24: awaited (bounded) so a stopping worker keeps it; off the install path.
        return recordBounded('files_missed', missedBucket(missed));
      })
      .catch(() => {})
      .finally(() => { completingPrecache = null; });
  }
  return completingPrecache;
}

// readyToTakeOver(), starting completePrecache() in the background when only
// the precache stands in the way.
async function readyOrCompleting(event) {
  const ready = await readyToTakeOver();
  if (!ready && self.navigator?.onLine !== false) event.waitUntil(completePrecache());
  return ready;
}

// MEM-29: a failed install leaves the active worker in charge, and a build that
// bumped CRITICAL_VERSION exists to replace that worker. So when one cannot
// install over an older critical version because `/` is not its file, even past
// the HTTP cache, it unregisters the registration: open pages keep their worker
// and its cache until they close, and the next load comes from the network and
// installs afresh. Only for root_mismatch, the failure a phone repeated for a day:
// offline (root_unreachable, manifest_unreadable) the older build is what opens
// the app, another deploy (other_build) brings its own worker, and a full disk
// (storage) frees nothing. The unregister is never awaited: its job queues behind
// this install's, so waiting on it from inside install held the install open for
// good (WebKit, 2026-10-29).
async function releaseOlderBuild(reason) {
  if (reason !== 'root_mismatch') return;
  try {
    if (await criticalOverDevice()) self.registration?.unregister().catch(() => {});
  } catch {
    // expected: no readable cache keys means nothing to release.
  }
}

async function removeSelf() {
  const keys = await caches.keys();
  await Promise.all(keys.filter(isOwnCache).map((key) => caches.delete(key)));
  if (self.registration) await self.registration.unregister();
}

function validFontPack(pack) {
  return !!pack
    && typeof pack.family === 'string'
    && pack.family.length > 0
    && pack.family.length <= 100
    && Array.isArray(pack.urls)
    && pack.urls.length > 0
    && pack.urls.length <= 4
    && pack.urls.every((url) => typeof url === 'string' && /^\/fonts\/[A-Za-z0-9-]+\.ttf$/.test(url));
}

function fontPackMarker(family) {
  return `${FONT_PACK_MARKER_PATH}${encodeURIComponent(family)}`;
}

async function fontPackReady(cache, pack) {
  if (!await cache.match(resolve(fontPackMarker(pack.family)))) return false;
  const faces = await Promise.all(pack.urls.map((url) => cache.match(resolve(url))));
  return faces.every(Boolean);
}

async function writeFontPackMarker(cache, pack) {
  await cache.put(resolve(fontPackMarker(pack.family)), new Response(JSON.stringify(pack), {
    headers: { 'Content-Type': 'application/json' },
  }));
}

async function provisionFontPack(cache, pack) {
  await forEachLimited(pack.urls, 2, async (url) => {
    if (await cache.match(resolve(url))) return;
    const response = await fetchFresh(url);
    if (!response.ok) throw new Error(`Failed to provision ${pack.family}: ${response.status}`);
    if (!await mayStore(cache, url, response)) throw new Error(`Failed to provision ${pack.family}: ${url} is not this build's file.`);
    await cache.put(resolve(url), response);
  });
  await writeFontPackMarker(cache, pack);
}

async function readProvisionedPacks(cache) {
  const requests = await cache.keys();
  const markers = requests.filter((request) => new URL(request.url).pathname.startsWith(FONT_PACK_MARKER_PATH));
  const packs = [];
  for (const marker of markers) {
    try {
      const response = await cache.match(marker);
      const pack = await response.json();
      if (validFontPack(pack)) packs.push(pack);
    } catch {
      // A corrupt marker is not a provisioned pack and is safe to ignore.
    }
  }
  return packs;
}

// Revalidate installed packs into the new build cache before old app caches
// are deleted. If activation happens without a network, retain the old bytes;
// the next build can still render/export rather than silently losing a pack.
async function migrateFontPacks(previousCaches, currentCache) {
  const installed = new Map();
  for (const cache of previousCaches) {
    for (const pack of await readProvisionedPacks(cache)) installed.set(pack.family, pack);
  }
  await forEachLimited([...installed.values()], 2, async (pack) => {
    let complete = true;
    for (const url of pack.urls) {
      let response = null;
      try {
        const fresh = await fetchFresh(url);
        if (fresh.ok && await mayStore(currentCache, url, fresh)) response = fresh;
      } catch {
        // Fall through to the retained face below.
      }
      if (!response) {
        for (const oldCache of previousCaches) {
          const kept = await oldCache.match(resolve(url));
          // A face kept from another build keeps its URL, not its bytes.
          if (kept && await mayStore(currentCache, url, kept)) {
            response = kept;
            break;
          }
        }
      }
      if (!response) {
        complete = false;
        break;
      }
      await currentCache.put(resolve(url), response.clone());
    }
    if (complete) await writeFontPackMarker(currentCache, pack);
  });
}

async function handleFontPackMessage(data) {
  const packs = Array.isArray(data?.packs) ? data.packs : [];
  if (packs.length === 0 || !packs.every(validFontPack)) throw new Error('Invalid offline font pack.');
  const cache = await caches.open(CACHE_VERSION);
  if (data.type === FONT_PACK_MESSAGE.provision) {
    await forEachLimited(packs, 2, (pack) => provisionFontPack(cache, pack));
  }
  return Object.fromEntries(await Promise.all(
    packs.map(async (pack) => [pack.family, await fontPackReady(cache, pack)]),
  ));
}

function navigationCacheKey(request) {
  return new URL(request.url).pathname;
}

// MEM-22: the first 16 hex characters of the body's SHA-256, as pageHash in
// scripts/pageHash.mjs computes them for the manifest's `hashes` map.
async function hashBytes(buffer) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest).subarray(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// This build's manifest, read from the copy stored at install and parsed once
// per worker lifetime. A missing or unreadable manifest is not remembered, so
// the next caller looks again (null for now).
let storedManifest = null;
async function manifestOfThisBuild(cache) {
  if (!storedManifest) {
    const reading = (async () => {
      const stored = await cache.match(resolve(MANIFEST_PATH));
      const manifest = stored ? await stored.json() : null;
      if (!manifest?.hashes || typeof manifest.hashes !== 'object') throw new Error('No stored manifest hashes.');
      return manifest;
    })();
    storedManifest = reading;
    reading.catch(() => { if (storedManifest === reading) storedManifest = null; });
  }
  try {
    return await storedManifest;
  } catch {
    return null;
  }
}

async function hashesOfThisBuild(cache) {
  return (await manifestOfThisBuild(cache))?.hashes ?? null;
}

// MEM-28: the cached page, but only when every file of its closure (the
// manifest's pages[key]) is cached too. Install tolerates misses, and the
// network may since have moved to a build without them, so a page missing one
// would load half. Such a page counts as uncached. MEM-35: always checked, never
// waved through by the precache-complete marker, which now says only that this
// build's own install set is complete, not that every page is. Without a
// readable manifest nothing can be checked, so nothing is served.
async function servableFromCache(cache, cacheKey) {
  const cached = await cache.match(cacheKey);
  if (!cached) return cached;
  const manifest = await manifestOfThisBuild(cache);
  if (!manifest) return undefined;
  const closure = manifest.pages?.[cacheKey] ?? [];
  if (!Array.isArray(closure)) return undefined;
  const held = await Promise.all(closure.map((url) => cache.match(resolve(url))));
  return held.every(Boolean) ? cached : undefined;
}

// MEM-28: /site/ and /shared/ names are stable across builds (MEM-25, MEM-26),
// so a page from another build would get this build's file for them from the
// cache. Its client is remembered here, and its non-hashed files bypass the
// cache (see the fetch handler). Resolves once the id is known in memory.
let networkClients = null;
function networkClientIds(cache) {
  if (!networkClients) {
    networkClients = cache.match(resolve(NETWORK_CLIENTS_PATH))
      .then((stored) => (stored ? stored.json() : []))
      .then((ids) => new Set(Array.isArray(ids) ? ids : []), () => new Set());
  }
  return networkClients;
}

async function rememberNetworkClient(cache, clientId) {
  if (!clientId) return;
  try {
    const ids = await networkClientIds(cache);
    ids.add(clientId);
    await cache.put(resolve(NETWORK_CLIENTS_PATH), new Response(JSON.stringify([...ids].slice(-NETWORK_CLIENTS_KEPT))));
  } catch {
    // A page the worker failed to remember gets this build's files, as before MEM-28.
  }
}

async function isNetworkClient(cache, clientId) {
  return !!clientId && (await networkClientIds(cache)).has(clientId);
}

// The one answer to "may this response be stored under this key in this
// build's cache": a key the manifest lists only with the bytes it names; any
// other key only when it is not a navigation (/_astro/ files are content-hashed
// and unlisted public files are not part of the precache set); with no readable
// manifest, the same.
async function mayStore(cache, key, response, { navigation = false } = {}) {
  const hashes = await hashesOfThisBuild(cache);
  const expected = hashes?.[key];
  if (!expected) return !navigation;
  try {
    return expected === await hashBytes(await response.clone().arrayBuffer());
  } catch {
    return false;
  }
}

// MEM-35: a page the network just answered with this build's copy gets the rest
// of its closure cached, so the tool a person opened works offline from then on.
// MEM-34's force-cache first means the files the page already loaded come from the
// HTTP cache. Failures are silent: a miss only leaves that page uncached.
async function cacheRestOfPage(cache, cacheKey, reason = 'addtool') {
  try {
    const manifest = await manifestOfThisBuild(cache);
    const closure = manifest?.pages?.[cacheKey];
    if (Array.isArray(closure)) await precacheUrls(cache, closure, [], { skipCached: true, hashes: manifest.hashes, codeChecks: manifest.codeChecks, reason });
  } catch {
    // Silent, as the install's own misses are.
  }
  await flushDownloads();
}

// MEM-40: the installed app starts at `/`, so it must open offline even for a person who only
// used a tool. The active worker caches the home page's closure into its own build's cache
// (what is already held is skipped); a waiting worker ignores the message, and a miss is
// silent, as cacheRestOfPage already is.
async function cacheHome() {
  if (isWaitingWorker()) return;
  try {
    await cacheRestOfPage(await caches.open(CACHE_VERSION), REQUIRED_URL);
  } catch {
    // Silent: the home page stays uncached until the next ask.
  }
  await flushDownloads();
}

// Answers whether this build's cache holds the whole page, the same test a navigation uses.
async function keepPage({ path, save }, reply) {
  let saved = false;
  try {
    const cache = await caches.open(CACHE_VERSION);
    if (save && !await servableFromCache(cache, path)) await cacheRestOfPage(cache, path);
    saved = !!await servableFromCache(cache, path);
  } catch {
    // Unreadable caches: the page asks the server instead.
  }
  reply.postMessage({ saved });
}

// MEM-35: on a first install, a tab opened while the build installed loaded from the
// network before any worker controlled it, so nothing cached its page, and the install
// had already listed the open pages. Right after taking control, in the background, the
// build caches the closure of every page open now.
// One pass at a time, so a late claim's pass finds what activation's stored instead of asking again.
let openPagesCached = Promise.resolve();
function cacheOpenPages(cache) {
  openPagesCached = openPagesCached.catch(() => {}).then(async () => {
    for (const path of new Set(await openPagePaths())) await cacheRestOfPage(cache, path, 'install');
    await flushDownloads();
  });
  return openPagesCached;
}

// Kept in the build's cache too, so a restarted worker still knows it.
let activatedAt = null;
async function rememberActivation(cache, at) {
  activatedAt = at;
  try {
    await cache.put(resolve(ACTIVATED_AT_PATH), new Response(String(at)));
  } catch {
    // Best effort: the in-memory time holds while this worker runs.
  }
}

// PDK-58: claim() at activation passes over a page whose navigation was still waiting for
// its response, and that page asks again. Such a page, a refreshed one included, started before
// the activation; one that started later went past this worker on purpose (a hard reload).
// Refused while a newer build is installing or waiting: the page may be that build's, and this
// cache is not.
async function claimLatePage(startedAt) {
  if (self.registration.installing || self.registration.waiting) return;
  const cache = await caches.open(CACHE_VERSION);
  const stored = activatedAt === null ? await cache.match(resolve(ACTIVATED_AT_PATH)) : null;
  const at = stored ? Number(await stored.text()) : activatedAt;
  if (at === null || typeof startedAt !== 'number' || !(startedAt < at)) return;
  await self.clients.claim();
  await cacheOpenPages(cache);
}

// PDK-311: whether a newer build on the network changed any file of this page. Most releases leave a page's HTML as it
// was, so the HTML cannot tell, and many leave the page's other files too, so the build id says too much. On any doubt
// (offline, an error, a slow answer) it did not, and the page is served as this build's.
async function pageMovedOn(cache, cacheKey) {
  const filesOf = ({ pages, hashes }) => JSON.stringify(pages[cacheKey].map((url) => `${url} ${hashes[url]}`).sort());
  let timer;
  const slow = new Promise((resolvePromise) => { timer = setTimeout(() => resolvePromise(false), MOVED_ON_TIMEOUT_MS); });
  const asked = (async () => {
    try {
      addReason(resolve(PRECACHE_MANIFEST_URL), 'addtool');
      const theirs = validManifest(await (await fetchFresh(PRECACHE_MANIFEST_URL)).json());
      return theirs.build !== BUILD_ID && filesOf(theirs) !== filesOf(await manifestOfThisBuild(cache));
    } catch {
      return false;
    }
  })();
  const movedOn = await Promise.race([asked, slow]);
  clearTimeout(timer);
  return movedOn;
}

// Resolves to the network's page and whether it is this build's (and so
// stored), or null without a network.
async function refreshNavigation(request, cache, cacheKey, reason = 'forwarded') {
  try {
    addReason(request.url, reason);
    const response = await fetch(request);
    const ours = response.ok && await mayStore(cache, cacheKey, response, { navigation: true });
    if (ours) await cache.put(cacheKey, response.clone());
    return { response, ours };
  } catch {
    return null;
  }
}

// --- Web Share Target (DEMO-03) -------------------------------------------
//
// The manifest's share_target.action - there is no real page or server behind
// it; the sole purpose of this path is to be POSTed to and intercepted here.
const SHARE_TARGET_PATH = '/share-target/';
// Which tool the shared file opens in, and the multipart field name the
// browser fills from manifest.webmanifest's share_target.params.files[0].name.
// Keep both in sync with the manifest if either ever changes.
const SHARE_TARGET_TOOL = 'sign';
const SHARE_TARGET_FIELD = 'pdf';

// PDK-152: this block, down to its end line, is also the whole share-only
// worker (scripts/shareWorker.mjs), so it uses nothing declared outside it.
// An installed app runs the previous version of this block for one share after
// a change, so a change must work against what the app now stores.
function isSharePost(request) {
  return request.method === 'POST' && new URL(request.url).pathname === SHARE_TARGET_PATH;
}

// Mirrors the drafts handoff schema exactly (the DB name, store name and
// version in src/lib/drafts/draftIdb.ts, and the `handoff:<tool>` key prefix
// in src/lib/drafts/draftStore.ts) so the Sign tool's existing
// takeHandoff('sign') restore path - the same one FileDropzone's home-page
// drop already feeds - picks this up with no changes on that side. Duplicated
// rather than imported: this file is registered as a classic script (see
// BaseLayout.astro's `navigator.serviceWorker.register` call, no
// `{ type: 'module' }`), so it cannot `import` them. If that schema ever
// changes, this must change with it; draftStoreServiceWorkerSync.test.js
// fails until it does.
const DRAFTS_DB_NAME = 'pdf-toolkit-workspace';
const DRAFTS_STORE_NAME = 'workspace';
const DRAFTS_DB_VERSION = 1;
const handoffKey = (tool) => `handoff:${tool}`;

function openDraftsDb() {
  return new Promise((resolvePromise, reject) => {
    const request = indexedDB.open(DRAFTS_DB_NAME, DRAFTS_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAFTS_STORE_NAME)) {
        db.createObjectStore(DRAFTS_STORE_NAME, { keyPath: 'tool' });
      }
    };
    request.onsuccess = () => resolvePromise(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Stores the shared file's bytes under the same handoff key FileDropzone's
// saveHandoff() writes, so the Sign tool's mount-time takeHandoff('sign')
// finds it unmodified. Nothing here ever calls fetch() with the file - the
// bytes only ever move from the POST body into IndexedDB, never back onto
// the network, so the "no file bytes leave the device" invariant holds.
async function saveShareHandoff(file) {
  const fileBytes = await file.arrayBuffer();
  const db = await openDraftsDb();
  try {
    await new Promise((resolvePromise, reject) => {
      const tx = db.transaction(DRAFTS_STORE_NAME, 'readwrite');
      tx.objectStore(DRAFTS_STORE_NAME).put({
        tool: handoffKey(SHARE_TARGET_TOOL),
        fileName: file.name || 'shared.pdf',
        fileType: file.type || 'application/pdf',
        fileBytes,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolvePromise();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// Handles the share-sheet POST. Always redirects to the destination tool
// (even when nothing usable came through) since that is where a person
// expects to land after picking PDkef from the share sheet, and a 303 turns
// this into a normal GET navigation that the fetch handler's own
// navigation-caching branch below then serves exactly as any other visit.
async function handleShareTarget(request) {
  try {
    const formData = await request.formData();
    const file = formData.get(SHARE_TARGET_FIELD);
    if (file && typeof file === 'object' && typeof file.arrayBuffer === 'function' && file.size > 0) {
      await saveShareHandoff(file);
    } else {
      console.warn('[pdkef] Share target POST carried no usable file.');
    }
  } catch (error) {
    console.error('[pdkef] Failed to read a shared PDF:', error);
  }
  return Response.redirect(new URL(`/${SHARE_TARGET_TOOL}/`, self.location.origin).href, 303);
}
// --- End of Web Share Target -------------------------------------------

self.addEventListener('install', (event) => {
  // Deliberately no skipWaiting() here: a new build must not take control of a
  // page that is still running the previous one just because it installed.
  // Activation is requested later by SKIP_WAITING_MESSAGE (see handleSkipWaiting),
  // or by tryForcedTakeover for a build that bumped CRITICAL_VERSION.
  const installed = precacheAppShell().then((missed) => (missed === 0 ? markPrecacheComplete() : undefined)).catch(async (error) => {
    if (error instanceof OrphanedWorkerError) {
      // Uninstall rather than stay resident. A worker left over from a
      // `npm run preview` kept serving that build's assets cache-first to the
      // dev server on the same port, so the page received modules from two
      // different Vite optimize passes and hydration died on an undefined
      // internal — with nothing in the console naming the cache as the cause.
      console.warn('[pdkef] No build on this origin; uninstalling the service worker.');
      await removeSelf();
      return;
    }
    // MEM-24: leave a reason for the page to report, then fail exactly as before. An error
    // with no reason is left unrecorded rather than reported under a wrong one.
    if (error instanceof InstallFailure) {
      await recordBounded(error.reason, '0');
      await releaseOlderBuild(error.reason);
    }
    throw error;
  });
  event.waitUntil(installed);
  // MEM-13: after install, not part of it, so a critical build's wait for the
  // tabs never holds the install open. A failed install forces nothing.
  installed.then(afterInstallSettles).then(tryForcedTakeover, () => {
    // expected: a failed install is already reported by install itself; nothing to force.
  });
});

self.addEventListener('activate', (event) => {
  const startedAt = Date.now();
  // Because install does not call skipWaiting(), this runs either once every
  // page from the previous build has closed, or after a SKIP_WAITING_MESSAGE
  // that handleSkipWaiting accepted (every open tab answered it is idle and
  // reloads on controllerchange). That ordering is load-bearing: those
  // pages lazy-import content-hashed chunks long after first paint (pdfjs, its
  // worker, the font files), and an earlier version of this file activated
  // immediately and deleted the very cache they were still resolving against.
  // The visible result was a page that looked fine while the PDF silently never
  // rendered. Waiting costs one visit of staleness and removes that failure.
  event.waitUntil((async () => {
    const keys = await caches.keys();
    const previousKeys = keys.filter((key) => isOwnCache(key) && key !== CACHE_VERSION);
    const previousCaches = await Promise.all(previousKeys.map((key) => caches.open(key)));
    const currentCache = await caches.open(CACHE_VERSION);
    await migrateFontPacks(previousCaches, currentCache);
    await Promise.all([rememberActivation(currentCache, startedAt), ...previousKeys.map((key) => caches.delete(key))]);
    await self.clients.claim();
    // MEM-35, first install only: a tab that opened while this build installed loaded before any
    // worker controlled it, so nothing cached its tool. Started after the claim and not awaited:
    // before the claim it widened the moment in which a page sees an active worker that does not
    // control it yet, and awaited it would hold activation,
    // and the claimed pages' requests, behind a tool's download. Best effort: a worker stopped
    // early leaves the tool to its next visit.
    if (previousKeys.length === 0) cacheOpenPages(currentCache).catch(() => {});
  })());
});

async function httpWindows() {
  return (await self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
    .filter((client) => /^https?:$/.test(new URL(client.url).protocol));
}

// Whether one open tab holds work a reload would lose: true, false, or null
// when it does not answer in time (a frozen tab, or a page from a build before
// MEM-10, which has no answer and no controllerchange reload either).
function askBusy(client) {
  return new Promise((resolvePromise) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolvePromise(null), BUSY_TIMEOUT_MS);
    channel.port1.onmessage = (message) => {
      clearTimeout(timer);
      channel.port1.close();
      resolvePromise(message.data?.busy === true);
    };
    client.postMessage({ type: BUSY_QUERY_MESSAGE }, [channel.port2]);
  });
}

// Every open page but `excludeId`. Only page URLs count: every canonical page
// URL ends in a slash, and other same-origin documents (a sitemap, robots.txt,
// a blob: download) run no app code, so they can neither answer nor lose
// anything to a reload. surveyWindows asks them all at once.
async function pageWindows(excludeId) {
  return (await httpWindows())
    .filter((client) => client.id !== excludeId && new URL(client.url).pathname.endsWith('/'));
}

async function surveyWindows(excludeId) {
  const windows = await pageWindows(excludeId);
  const answers = await Promise.all(windows.map(askBusy));
  return {
    windows: windows.length,
    busy: answers.filter((answer) => answer === true).length,
    silent: answers.filter((answer) => answer === null).length,
  };
}

// One of two skipWaiting() calls in this file (the other is tryForcedTakeover's),
// and neither runs unconditionally on install. The
// active worker sends this on a navigation (trySilentTakeover). It is granted
// only when this build is readyToTakeOver() (fully precached and online, so
// activation never costs the device offline coverage) and every open tab
// answered that it is idle. The navigating tab answers idle: it is leaving its
// page. Every tab running this code reloads itself on controllerchange, so no
// page keeps running an old build against a deleted cache, which is the reason
// skipWaiting used to be banned.
async function handleSkipWaiting(event) {
  const reply = event.ports?.[0];
  const ready = await readyOrCompleting(event);
  const survey = ready ? await surveyWindows() : { windows: 0, busy: 0, silent: 0 };
  const ok = ready && survey.busy === 0 && survey.silent === 0;
  // Reply first: the silent takeover's active worker is holding a navigation
  // open on this answer, and activation waits for that navigation to finish.
  reply?.postMessage({ ok, ready, ...survey });
  if (ok) await self.skipWaiting();
}

// For the update line in one tab: is this build ready, and what do the other
// tabs say? A tab shows the line only when another one holds the update.
async function handleUpdateStatus(event) {
  const ready = await readyOrCompleting(event);
  const survey = ready ? await surveyWindows(event.source?.id) : { windows: 0, busy: 0, silent: 0 };
  event.ports?.[0]?.postMessage({ ready, ...survey });
}

// Active worker, on a navigation: if a build is waiting, ask it to take over
// (handleSkipWaiting decides) and answer with a takeover page so the browser
// asks the new worker for the page once it is active. The tab is leaving its
// page anyway, and every other tab answered idle and reloads itself, so no
// live page runs against the cache activation deletes. This is how an update
// reaches anyone without a line or a click. Returns a Response, or null to
// fall through to the normal navigation handling.
let lastTakeoverAt = -Infinity;
let lastUnansweredAt = -Infinity;

// The later of the in-memory and the remembered takeover time. A remembered time in the future
// (the clock was set back) is ignored, so it can never hold an update back for good.
async function lastTakeover(now) {
  try {
    const cache = await caches.open(CACHE_VERSION);
    const stored = await cache.match(resolve(LAST_TAKEOVER_PATH));
    const at = stored ? Number(await stored.text()) : NaN;
    return Number.isFinite(at) && at <= now ? Math.max(at, lastTakeoverAt) : lastTakeoverAt;
  } catch {
    return lastTakeoverAt;
  }
}

async function rememberTakeover(at) {
  lastTakeoverAt = at;
  try {
    const cache = await caches.open(CACHE_VERSION);
    await cache.put(resolve(LAST_TAKEOVER_PATH), new Response(String(at)));
  } catch {
    // Best effort: the in-memory cooldown still holds while this worker runs.
  }
}

async function trySilentTakeover() {
  try {
    const waiting = self.registration?.waiting;
    if (!waiting) return null;
    // Offline the answer is no, so the waiting worker is not even woken.
    if (self.navigator?.onLine === false) return null;
    const now = Date.now();
    if (now - lastUnansweredAt < UNANSWERED_COOLDOWN_MS) return null;
    if (now - await lastTakeover(now) < TAKEOVER_COOLDOWN_MS) return null;
    const channel = new MessageChannel();
    const reply = new Promise((resolvePromise) => {
      channel.port1.onmessage = (message) => resolvePromise(message.data);
      setTimeout(() => resolvePromise(null), TAKEOVER_TIMEOUT_MS);
    });
    waiting.postMessage({ type: SKIP_WAITING_MESSAGE }, [channel.port2]);
    const answer = await reply;
    channel.port1.close();
    if (answer?.silent > 0) lastUnansweredAt = Date.now();
    if (!answer?.ok) return null;
    await rememberTakeover(Date.now());
    return takeoverResponse();
  } catch {
    return null;
  }
}

// A blank page that loads the page again after a second. It asks nothing of
// this worker, so the old worker goes idle and the new one can activate
// (Chromium activates after about a second, measured in the MEM-10 e2e); the
// refresh then reaches the new build. Answering with an instant refresh kept
// the old worker busy with navigation after navigation, and activation waited
// behind them. A refresh that still beats activation gets the old page (the
// cooldown), and that page reloads itself on controllerchange.
//
// The refresh can also be lost: a late request from the page being replaced
// restarts the old worker, which is then stopped for activation while it holds
// the refresh navigation, and nothing answers it. So the page carries a script
// that reloads it every 2 s, until a reload is answered. This is a response the
// worker builds, not a site page: it is not covered by the site's CSP checks
// (no script on the site is inline), and its own header allows exactly this
// script by hash. A unit test recomputes the hash from the script text.
const TAKEOVER_RETRY_SCRIPT = 'setTimeout(function(){location.reload()},2000)';
const TAKEOVER_RETRY_SCRIPT_HASH = 'sha256-HEiQ7Na11ph1dWubWn9KnXlYGXaDJAz+k9YEWY05EYY=';
function takeoverResponse() {
  return new Response(
    `<!doctype html><meta name="color-scheme" content="light dark"><meta http-equiv="refresh" content="1"><script>${TAKEOVER_RETRY_SCRIPT}</script>`,
    {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': `default-src 'none'; script-src '${TAKEOVER_RETRY_SCRIPT_HASH}'`,
      },
    },
  );
}

// MEM-13. Whether this worker is the registration's waiting one: the installing
// worker is not yet, a replaced one never is again. Where the worker cannot name
// itself (self.serviceWorker is missing), a waiting worker is taken to be this.
function isWaitingWorker() {
  const waiting = self.registration?.waiting;
  return !!waiting && (!self.serviceWorker || waiting === self.serviceWorker);
}

// Other builds' caches. No filter by activity is possible from here, so the
// caller leaves it to isCriticalOver.
async function otherBuildKeys() {
  return (await caches.keys()).filter((key) => isOwnCache(key) && key !== CACHE_VERSION);
}

// Ready to take over, finishing a missing precache first when only that stands
// in the way (online), exactly as a navigation's question would.
async function readyForForce() {
  if (await readyToTakeOver()) return true;
  if (self.navigator?.onLine === false) return false;
  await completePrecache();
  return readyToTakeOver();
}

// One tab's answer to CRITICAL_UPDATE_MESSAGE: resolves once it replies
// { ready: true }, which the page sends after flushing its draft saves and
// waiting out an export. A tab that cannot be messaged has nothing to wait for.
function askCriticalReady(client) {
  return new Promise((resolvePromise) => {
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = (message) => {
        if (message.data?.ready !== true) return;
        channel.port1.close();
        resolvePromise();
      };
      client.postMessage({ type: CRITICAL_UPDATE_MESSAGE }, [channel.port2]);
    } catch {
      resolvePromise();
    }
  });
}

async function waitForCriticalReady(windows) {
  let timer;
  const cap = new Promise((resolvePromise) => { timer = setTimeout(resolvePromise, CRITICAL_TAKEOVER_CAP_MS); });
  await Promise.race([Promise.all(windows.map(askCriticalReady)), cap]);
  clearTimeout(timer);
}

async function forceTakeover() {
  if (!isWaitingWorker()) return;
  if (!await criticalOverDevice()) return;
  if (!await readyForForce()) return;
  await waitForCriticalReady(await pageWindows());
  // Re-checked after the wait, which can be a minute: the device may have gone
  // offline or a newer build replaced this one, and neither may be taken over.
  if (isWaitingWorker() && await readyToTakeOver()) await self.skipWaiting();
}

// Waiting worker, for a build that bumped CRITICAL_VERSION: take over without
// a navigation, after every tab said it is ready. It does nothing for any other
// build, so MEM-10's behaviour is untouched. Single-flight: the install-time
// call and a pdkef:critical-check share one run.
let forcing = null;
function tryForcedTakeover() {
  if (!forcing) {
    forcing = forceTakeover()
      .catch(() => {
        // expected: a failed force is retried by the next pdkef:critical-check.
      })
      .finally(() => { forcing = null; });
  }
  return forcing;
}

// Install's promise settles while this worker is still `installing`, and only a
// waiting worker may force; resolves once it is no longer installing.
function afterInstallSettles() {
  const worker = self.serviceWorker;
  if (!worker || worker.state !== 'installing') return Promise.resolve();
  return new Promise((resolvePromise) => worker.addEventListener('statechange', resolvePromise, { once: true }));
}

self.addEventListener('message', (event) => {
  const type = event.data?.type;
  if (type === CRITICAL_CHECK_MESSAGE) {
    event.waitUntil(tryForcedTakeover());
    return;
  }
  if (type === SKIP_WAITING_MESSAGE) {
    event.waitUntil(handleSkipWaiting(event));
    return;
  }
  if (type === UPDATE_STATUS_MESSAGE) {
    event.waitUntil(handleUpdateStatus(event));
    return;
  }
  if (type === CACHE_HOME_MESSAGE) {
    event.waitUntil(cacheHome());
    return;
  }
  if (type === NOTE_HELD_MESSAGE) {
    event.waitUntil(caches.open(CACHE_VERSION).then((cache) => recordOfflineMiss(cache, String(event.data.path), 'held_back')));
    return;
  }
  if (type === KEEP_PAGE_MESSAGE) {
    const reply = event.ports?.[0];
    if (reply) event.waitUntil(keepPage(event.data, reply));
    return;
  }
  if (type === CLAIM_MESSAGE) {
    event.waitUntil(claimLatePage(event.data.startedAt));
    return;
  }
  if (type === TAKE_DOWNLOADS_MESSAGE) {
    const reply = event.ports?.[0];
    if (reply) event.waitUntil(takeDownloads().then((sum) => reply.postMessage(sum)).catch(() => {}));
    return;
  }
  if (![FONT_PACK_MESSAGE.status, FONT_PACK_MESSAGE.provision].includes(type)) return;
  const reply = event.ports?.[0];
  if (!reply) return;
  event.waitUntil(
    handleFontPackMessage(event.data)
      .then((ready) => reply.postMessage({ ok: true, ready }))
      .catch((error) => reply.postMessage({ ok: false, error: error.message })),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 0. Web Share Target: see the SHARE_TARGET_PATH block above. Scoped to
  // this exact path so it can never shadow a real POST this app might add
  // later, and checked before the GET-only bail below since this is a POST.
  if (isSharePost(request)) {
    event.respondWith(handleShareTarget(request));
    return;
  }

  if (request.method !== 'GET') return;
  // Functions are never cached here: without this the cache-first branch would keep the first answer for good.
  if (url.pathname.startsWith('/api/')) return;

  // 1. Navigation requests: use the cached route immediately and refresh it
  // in the background. Query strings intentionally share their page shell -
  // /sign/?action=open receives cached /sign/ while location.search remains
  // available to the hydrated client code.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const takeover = await trySilentTakeover();
      if (takeover) return takeover;
      return caches.open(CACHE_VERSION).then(async (cache) => {
        const cacheKey = navigationCacheKey(request);
        const cached = await servableFromCache(cache, cacheKey);
        if (cached) {
          // MEM-34: the refresh could only ever store the same bytes again (mayStore
          // admits only this build's bytes), so it cost one CDN request per
          // navigation for nothing. Without a readable hash it refreshes as before.
          const expected = (await hashesOfThisBuild(cache))?.[cacheKey];
          const sameBuild = expected && await hashBytes(await cached.clone().arrayBuffer()) === expected;
          if (!sameBuild) event.waitUntil(refreshNavigation(request, cache, cacheKey, 'refresh'));
          return cached;
        }
        const fresh = await refreshNavigation(request, cache, cacheKey);
        // MEM-40: offline and uncached. The home page answers only when it is itself servable
        // (opened, whole closure cached); otherwise the browser shows its own offline page.
        if (!fresh) {
          const home = await servableFromCache(cache, '/');
          event.waitUntil(recordOfflineMiss(cache, url.pathname, home ? 'home' : 'error'));
          return home ?? Response.error();
        }
        const ours = fresh.ours && !await pageMovedOn(cache, cacheKey);
        if (ours) event.waitUntil(cacheRestOfPage(cache, cacheKey));
        // Remembered before the page is answered, so its first file request
        // finds it. A redirect is not a page: the browser asks again for its target.
        if (!ours && fresh.response.type !== 'opaqueredirect') await rememberNetworkClient(cache, event.resultingClientId);
        return fresh.response;
      });
    })());
    return;
  }

  // 2. Every other same-origin asset is cache-first. The build manifest has
  // already populated the essential app shell; this caches any later asset on
  // first use without making it a condition of a navigation response.
  //
  // Matched and stored by the URL string, not the live `request` object -
  // load-bearing, not a style choice. Chromium fails to match a cached entry
  // against `event.request` itself when `request.destination === 'script'`
  // (a `<script type=module>` or, critically, a dynamic `import()` - exactly
  // how every `client:load` island loads its own hydration bundle), even
  // though the identical URL matches fine as a plain string against the same
  // cache. Found precaching this app's own islands: every tool's script chunk
  // was verifiably precached (confirmed present via `cache.keys()`), yet
  // `cache.match(request)` still reported a miss for it alone - `image`- and
  // other-destination requests on the same page matched normally throughout.
  // The effect: every tool would 404 its own hydration bundle offline
  // (`[astro-island] Error hydrating ... Failed to fetch dynamically imported
  // module`) even with a complete, verified cache. Passing `request.url`
  // sidesteps whatever internal state Chromium attaches to the module-loader's
  // Request object.
  //
  // MEM-28: a non-hashed file for a page from another build comes from the
  // network and is not stored; a content-hashed one is the same file in any build.
  // A worker that page starts is from that build too, and its requests carry
  // the worker's own client id.
  event.respondWith(caches.open(CACHE_VERSION).then(async (cache) => {
    if (await isNetworkClient(cache, event.clientId)) {
      await rememberNetworkClient(cache, event.resultingClientId);
      if (!isHashedUrl(url.pathname)) return fetch(request);
    }
    const cached = await cache.match(request.url);
    if (cached) {
      // Checked behind the response, so a warm load never waits on a full read. An empty copy is
      // served this once (the page's loader reloads on a module without exports) and dropped.
      event.waitUntil(isEmptyScript(url.pathname, cached)
        .then((empty) => (empty ? cache.delete(request.url) : undefined))
        .catch(() => {}));
      event.waitUntil(checkServedCodeFile(cache, url.pathname));
      return cached;
    }
    const response = await fetch(request);
    if (response.ok) {
      // The page gets the network response now; whether this build's cache
      // may keep it is decided on the clone, in the background.
      const copy = response.clone();
      event.waitUntil(mayStore(cache, url.pathname, copy)
        .then(async (ok) => (ok && !await isEmptyScript(url.pathname, copy) ? cache.put(request.url, copy) : undefined))
        .catch(() => {}));
    }
    return response;
  }));
});
