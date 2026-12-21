/**
 * Where the time went when a wait on one of our code files runs out (PDK-170): a Redact open waited 20 s on pdf.js
 * and the report could not tell a slow connection from the offline copy's first download competing for it. Read at
 * the limit, as bands off the closed lists in `errorReportSchema.ts`: never a URL, a name or an exact number.
 * Tool code only, so the pages that carry the error reporter (`/open/`) do not carry this.
 */
import type { Facts } from './diagnosedError.ts';
import { DOWN_BANDS, NET_TYPES, TIME_BANDS, WIRE_BANDS, type CodeSource, type SwCopy } from './errorReportSchema.ts';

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

// The offline copy's registration, fetched once when this module loads so the facts can be read at the limit
// without waiting. The object is live: `installing` is current whenever it is read.
let registration: ServiceWorkerRegistration | null | undefined;
async function readRegistration(): Promise<void> {
  try {
    const sw = navigator.serviceWorker;
    if (sw) registration = (await sw.getRegistration()) ?? null;
  } catch {
    // expected: a browser that will not say leaves the copy `unknown`
  }
}
void readRegistration(); // reason: it catches everything itself

/**
 * Its state: `installing` while the first download (or an update's) runs. Downloads the running worker makes for a
 * tool added later do not show here.
 */
function swCopyNow(): SwCopy {
  if (registration === undefined) return 'unknown';
  if (!registration) return 'none';
  return registration.installing ? 'installing' : registration.waiting ? 'waiting' : registration.active ? 'ready' : 'none';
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
