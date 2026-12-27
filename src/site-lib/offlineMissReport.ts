/**
 * PDK-287: reports the pages this device was asked for offline and did not hold, and the hand-offs it held back.
 * The worker and `handoffRoute.ts` only write a record to Cache Storage; this page reads it and, once our own
 * server answers, sends one `offline_dead_end` dated when it happened and deletes it. The path stays on the device: only its place on a closed list is sent.
 */
import { deadEndPage } from '#lib/app/toolPath.ts';
import type { MaintenanceEvent } from '#lib/telemetry/maintenanceEventSchema.ts';
import { isSendable } from '#lib/telemetry/unsentEvents.ts';

const CACHE = 'maint-sw-v1';
const RECORD = '/__maint/offline-miss/';
const ANSWERS: readonly unknown[] = ['home', 'error', 'held_back'];

interface CacheLike {
  keys(): Promise<ReadonlyArray<{ url: string }>>;
  match(key: string): Promise<{ json(): Promise<unknown> } | undefined>;
  delete(key: string): Promise<boolean>;
  put(key: string, res: Response): Promise<void>;
}
interface Deps {
  caches: { has(name: string): Promise<boolean>; open(name: string): Promise<CacheLike> };
  send: (event: MaintenanceEvent, at: Date) => boolean;
}

export async function reportOfflineMisses({ caches, send }: Deps): Promise<void> {
  if (navigator.onLine === false) return; // the records wait on the device
  try {
    if (!(await caches.has(CACHE))) return; // never creates the cache on a healthy device
    const cache = await caches.open(CACHE);
    const waiting: { path: string; body: any }[] = [];
    for (const path of (await cache.keys()).map((k) => new URL(k.url).pathname).filter((p) => p.startsWith(RECORD))) {
      let body: any = null;
      try {
        body = await (await cache.match(path))?.json();
      } catch {
        // expected: an unreadable record is dropped below
      }
      const { v, page, at, answer } = body ?? {};
      if (v !== 1 || typeof page !== 'string' || !ANSWERS.includes(answer) || typeof at !== 'number' || !isSendable(at)) await cache.delete(path);
      else waiting.push({ path, body });
    }
    if (!waiting.length) return;
    // `onLine` is true on a dead network too, and a beacon reports success there. Any answer from our own server
    // counts; a network failure throws, and every record stays.
    await fetch(new URL('/', location.href), { method: 'HEAD', cache: 'no-store' });
    for (const { path, body } of waiting) {
      if (!(await cache.delete(path))) continue; // claimed first: another tab has this one
      const { page, at, answer, build } = body;
      let went = false;
      try {
        const known = typeof build === 'string' && /^[0-9a-f]{7}$/.test(build);
        went = send({ name: 'offline_dead_end', properties: { page: deadEndPage(page), answer, ...(known ? { build } : {}) } }, new Date(at));
      } catch {
        // expected: a failed send must not stop the pass, and the record goes back
      }
      if (!went) await cache.put(path, new Response(JSON.stringify(body)));
    }
  } catch {
    // expected: maintenance only, never reaches the page
  }
}
