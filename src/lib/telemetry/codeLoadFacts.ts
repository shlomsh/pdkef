/**
 * Where the time went when a wait on one of our code files runs out (PDK-170): a Redact open waited 20 s on pdf.js
 * and the report could not tell a slow connection from the offline copy's first download competing for it. Read at
 * the limit, as bands off the closed lists below: never a URL, a name or an exact number.
 * Tool code only, so the pages that carry the error reporter (`/open/`) do not carry this.
 */
import type { Facts } from './diagnosedError.ts';

/**
 * The facts, closed on purpose. They ride in a diagnosed error's facts, not in a field of their own (the report
 * schema, `errorReportSchema.ts`, points here), so these lists are their allowlist:
 * - `code_wait`: how the file waited on arrived, or `pending` while it had not (Resource Timing has no entry until
 *   the last byte); `code_from`: the same for the page's other code files, `mixed` or `none` besides;
 * - `code_ttfb`, `code_ms`: that file's response start and duration; `net_rtt`: the browser's round-trip estimate;
 * - `code_kb`: bytes that came over the wire for it, `none` from a cache;
 * - `net_type`, `net_down`: the browser's connection type and bandwidth estimate, where it has one;
 * - `sw_copy`: the offline copy, `installing` while its first download runs. Never a URL, a name or an exact number.
 */
const CODE_SOURCES = ['pending', 'network', 'http_cache', 'sw', 'mixed', 'none'] as const;
const TIME_BANDS = ['under_100ms', 'under_500ms', 'under_2s', 'under_10s', 'over_10s'] as const;
const WIRE_BANDS = ['none', 'under_100kb', 'under_1mb', 'over_1mb'] as const;
const NET_TYPES = ['slow-2g', '2g', '3g', '4g'] as const;
const DOWN_BANDS = ['under_1mbps', 'under_5mbps', 'under_20mbps', 'over_20mbps'] as const;
const SW_COPIES = ['installing', 'waiting', 'ready', 'none', 'unknown'] as const;
type CodeSource = (typeof CODE_SOURCES)[number];
type SwCopy = (typeof SW_COPIES)[number];

/** @testSeam The part of a `PerformanceResourceTiming` read here. */
export type ResourceLike = Pick<PerformanceResourceTiming, 'name' | 'startTime' | 'responseStart' | 'duration' | 'transferSize' | 'decodedBodySize' | 'workerStart'>;
type Connection = { effectiveType?: string; rtt?: number; downlink?: number };

/** The file a wait is on: pdf.js itself (a stable name), or its worker (a hashed chunk). */
type Waited = 'pdfjs' | 'pdfjs_worker';
const WAITED: Record<Waited, RegExp> = { pdfjs: /^\/shared\/pdf\.js$/, pdfjs_worker: /^\/_astro\/pdfjsWorker-[\w-]+\.js$/ };
/** Our code: scripts we build and pdf.js's wasm. */
const OUR_CODE = /^\/(?:(?:_astro|site|shared)\/[\w.-]+\.m?js|pdfjs-dist-wasm\/[\w.-]+\.wasm)$/;

const band = <T>(value: number, edges: number[], bands: readonly T[]): T => bands[edges.filter((edge) => value >= edge).length]!;
const timeBand = (ms: number) => band(ms, [100, 500, 2000, 10_000], TIME_BANDS);

/** Through the service worker, from the HTTP cache (nothing over the wire), or over the network. */
function sourceOf(entry: ResourceLike): CodeSource {
  if (entry.workerStart > 0) return 'sw';
  return entry.transferSize === 0 && entry.decodedBodySize > 0 ? 'http_cache' : 'network';
}

function pathOf(entry: ResourceLike, origin: string): string | undefined {
  try {
    const url = new URL(entry.name);
    return url.origin === origin ? url.pathname : undefined;
  } catch {
    // expected: an entry that is not a URL is not one of our files
    return undefined;
  }
}

/** @testSeam The facts, from what the browser says now. Pure. */
export function toCodeLoadFacts(waited: Waited, entries: readonly ResourceLike[], connection: Connection | undefined, swCopy: SwCopy, origin = 'https://pdkef.com'): Facts {
  const ours = entries.filter((entry) => OUR_CODE.test(pathOf(entry, origin) ?? ''));
  const file = ours.filter((entry) => WAITED[waited].test(pathOf(entry, origin)!)).pop();
  const others = new Set(ours.filter((entry) => !WAITED[waited].test(pathOf(entry, origin)!)).map(sourceOf));
  const facts: Facts = { code_wait: file ? sourceOf(file) : 'pending' };
  if (file) {
    if (file.responseStart > 0) facts.code_ttfb = timeBand(file.responseStart - file.startTime);
    facts.code_ms = timeBand(file.duration);
    facts.code_kb = file.transferSize > 0 ? band(file.transferSize, [0, 100_000, 1_000_000], WIRE_BANDS) : 'none';
  }
  facts.code_from = others.size === 0 ? 'none' : others.size > 1 ? 'mixed' : [...others][0]!;
  const type = connection?.effectiveType;
  if (type && (NET_TYPES as readonly string[]).includes(type)) facts.net_type = type;
  if (typeof connection?.rtt === 'number') facts.net_rtt = timeBand(connection.rtt);
  if (typeof connection?.downlink === 'number') facts.net_down = band(connection.downlink, [1, 5, 20], DOWN_BANDS);
  facts.sw_copy = swCopy;
  return facts;
}

type Registration = Pick<ServiceWorkerRegistration, 'installing' | 'waiting' | 'active'>;
type Registrations = { getRegistration(): Promise<Registration | undefined> };
const ASK_EVERY_MS = 5000;
const ASK_TIMES = 24;

/**
 * @testSeam The offline copy's state, read at once whenever asked: `installing` while its first download (or an
 * update's) runs. On a first visit the page registers the copy after a tool's code has loaded, so until a registration
 * turns up it asks again every 5 s for two minutes. The registration it finds is live. Downloads the running worker
 * makes for a tool added later do not show here.
 */
export function offlineCopy(sw: Registrations | undefined): () => SwCopy {
  let found: Registration | null | undefined;
  const ask = async (left: number): Promise<void> => {
    try {
      found = (await sw!.getRegistration()) ?? null;
      if (!found && left > 0) setTimeout(() => void ask(left - 1), ASK_EVERY_MS); // reason: ask catches everything itself
    } catch {
      // expected: a browser that will not say leaves the copy `unknown`
    }
  };
  if (sw) void ask(ASK_TIMES); // reason: ask catches everything itself
  return () => {
    if (found === undefined) return 'unknown';
    if (!found) return 'none';
    return found.installing ? 'installing' : found.waiting ? 'waiting' : found.active ? 'ready' : 'none';
  };
}

let swCopyNow: () => SwCopy = () => 'unknown';
try {
  swCopyNow = offlineCopy(navigator.serviceWorker);
} catch {
  // expected: a browser without service workers leaves the copy `unknown`
}

/** The facts for a wait on `waited` that ran out, read now. Never throws: what it cannot read it leaves out. */
export function codeLoadFacts(waited: Waited): Facts {
  try {
    const entries = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return toCodeLoadFacts(waited, entries, (navigator as { connection?: Connection }).connection, swCopyNow(), location.origin);
  } catch {
    // expected: these facts are evidence only and must never stop a report
    return {};
  }
}
