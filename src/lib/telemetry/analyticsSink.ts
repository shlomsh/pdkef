/**
 * MEM-45: an optional second destination for usage and maintenance events, an analytics host named
 * by build-time variables. With either unset nothing is sent. Since PDK-149 it is the only place error
 * reports go: each as a count (area, step, type name, build) and as its exception event (frames in our own built
 * files, the scrubbed message, the error's pillar and facts); a dropped report as a count only. Ratings never do. The capture carries the event, a random id made for this page
 * load, the page's origin and path (on a Google Translate copy also the two-letter language asked for), and four coarse buckets (device class, browser family,
 * operating system, kind of referrer): no query, fragment, referrer address or user agent string.
 * The visitor events of every tool and Redact's document events go under a one-way hash instead, with the device class and operating system alone (browserTrail.ts, documentTrail.ts).
 * An event made offline waits on the device for up to a week (`unsentEvents.ts`) and goes out when the page is
 * back online, or after the first event of a later visit. Our own test traffic sends no event and keeps none.
 */

import { type ClientBuckets, clientBuckets } from './clientBuckets.ts';
import { reportingOn } from './errorReport.ts';
import { isTestTraffic } from './testTraffic.ts';
import { isSendable, keepUnsent, takeUnsent } from './unsentEvents.ts';

interface SinkEvent {
  name: string;
  properties: Record<string, unknown>;
}

interface SinkContext {
  key: string;
  id: string;
  now: Date;
  origin: string;
  pathname: string;
  client: Partial<ClientBuckets>;
}

/**
 * The host (an https origin) and key from the build-time variables, or null when either is missing. Pure.
 * @testSeam
 */
export function readSinkConfig(
  host: unknown = import.meta.env?.PUBLIC_ANALYTICS_HOST,
  key: unknown = import.meta.env?.PUBLIC_ANALYTICS_KEY,
): { host: string; key: string } | null {
  if (typeof host !== 'string' || typeof key !== 'string' || !host || !key) return null;
  try {
    const url = new URL(host);
    return url.protocol === 'https:' ? { host: url.origin, key } : null;
  } catch {
    // expected: a malformed host means no sink
    return null;
  }
}

/**
 * The capture body for one event. Pure.
 * @testSeam
 */
export function toCapture(event: SinkEvent, ctx: SinkContext) {
  return {
    api_key: ctx.key,
    event: event.name,
    distinct_id: ctx.id,
    timestamp: ctx.now.toISOString(),
    properties: {
      ...event.properties,
      ...ctx.client,
      $process_person_profile: false,
      $current_url: ctx.origin + ctx.pathname,
      $pathname: ctx.pathname,
      // Only with "goog" before it (the translated copy's origin) and only letters: no other query text travels.
      tl: /goog.*_tr_tl=([a-z]+)/.exec(ctx.origin + globalThis.location?.search)?.[1],
    },
  };
}

// One id per page load. It reaches storage only inside an event kept while offline, and no later page load reads it as its own.
let pageLoadId: string | null | undefined;
let buckets: ClientBuckets | undefined;
/** What waits for the end of `sendTogether`; null outside it. */
let together: object[] | null = null;

function makeId(): string | null {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  if (typeof crypto?.getRandomValues === 'function') {
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return null;
}

/** @testSeam */
export function resetSinkForTests(): void {
  pageLoadId = undefined;
  buckets = undefined;
}

function beacon(host: string, capture: object): boolean {
  // `_` is when it goes, in milliseconds: the host reads that only from the address, and uses it to correct a wrong clock.
  return navigator.sendBeacon(`${host}/i/v0/e/?_=${Date.now()}`, new Blob([JSON.stringify(capture)], { type: 'text/plain' }));
}

/** Sends what was kept while offline. What the browser refuses goes back, for the next try. */
function sendKept(): void {
  try {
    const config = readSinkConfig();
    if (!config || !reportingOn() || navigator.onLine === false) return;
    for (const kept of takeUnsent()) if (!beacon(config.host, kept)) keepUnsent(kept);
  } catch {
    // expected: telemetry never throws and never blocks a tool
  }
}

/**
 * Hands one event to the analytics host by beacon, stamped `at` when given, else now; offline it is kept
 * for later instead. `as`: an id to send it under in place of the page load's, and then of the four buckets only
 * the device class and operating system go along (browserTrail.ts). False when unconfigured, `at` is not sendable, or neither sent nor kept;
 * true inside `sendTogether` once it is waiting there. Never throws.
 */
export function sendToSink(event: SinkEvent, at?: Date, as?: string): boolean {
  try {
    const config = readSinkConfig();
    if (!config || !reportingOn() || (at && !isSendable(at.getTime()))) return false;
    if (import.meta.env?.PROD && isTestTraffic()) return false;
    pageLoadId ??= makeId();
    if (!pageLoadId) return false;
    buckets ??= clientBuckets({
      ua: navigator.userAgent ?? '',
      width: typeof screen === 'object' ? Math.min(screen.width, screen.height) : 0,
      coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
      referrer: typeof document === 'object' ? document.referrer : '',
      host: location.hostname,
    });
    const capture = toCapture(event, {
      key: config.key,
      id: as ?? pageLoadId,
      now: at ?? new Date(),
      origin: location.origin,
      pathname: location.pathname,
      client: as ? { device: buckets.device, os: buckets.os } : buckets,
    });
    if (navigator.onLine === false) {
      window.addEventListener('online', sendKept); // the same function, so however often it is added it runs once
      // Its own id lets the host count it once if two tabs send the list at the same moment.
      return keepUnsent({ ...capture, uuid: makeId() });
    }
    if (together) return !!together.push(capture);
    const taken = beacon(config.host, capture);
    sendKept(); // after it, so a long list never crowds out the event of now
    return taken;
  } catch {
    // expected: telemetry never throws and never blocks a tool
    return false;
  }
}

/**
 * Sends the events that `report` hands over in one request, as a list, so a page being left loses none of them: of two beacons
 * sent at that moment, Chrome on Android often delivers only the first (PDK-280). Never throws.
 */
export function sendTogether(report: () => void): void {
  try {
    together = [];
    report();
    if (together[0]) beacon(readSinkConfig()!.host, together);
    sendKept();
  } catch {
    // expected: telemetry never throws and never blocks a tool
  } finally {
    together = null;
  }
}
