/**
 * PDK-287: reports the pages this device was asked for offline and did not hold. The worker only writes a
 * record to Cache Storage; this page reads it, sends one `offline_dead_end` dated when it happened and
 * deletes it. The path stays on the device: only its place on a closed list is sent.
 */
import { deadEndPage } from '#lib/app/toolPath.ts';
import type { MaintenanceEvent } from '#lib/telemetry/maintenanceEventSchema.ts';
import { isSendable } from '#lib/telemetry/unsentEvents.ts';

const CACHE = 'maint-sw-v1';
const RECORD = '/__maint/offline-miss/';

interface CacheLike {
  keys(): Promise<ReadonlyArray<{ url: string }>>;
  match(key: string): Promise<{ json(): Promise<unknown> } | undefined>;
  delete(key: string): Promise<boolean>;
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
    for (const path of (await cache.keys()).map((k) => new URL(k.url).pathname).filter((p) => p.startsWith(RECORD))) {
      let body: any = null;
      try {
        body = await (await cache.match(path))?.json();
      } catch {
        // expected: an unreadable record is dropped below
      }
      const { v, page, at, answer, build } = body ?? {};
      if (v !== 1 || typeof page !== 'string' || (answer !== 'home' && answer !== 'error') || typeof at !== 'number' || !isSendable(at)) {
        await cache.delete(path);
        continue;
      }
      let went = false;
      try {
        const known = typeof build === 'string' && /^[0-9a-f]{7}$/.test(build);
        went = send({ name: 'offline_dead_end', properties: { page: deadEndPage(page), answer, ...(known ? { build } : {}) } }, new Date(at));
      } catch {
        // expected: a failed send must not stop the pass, and the record stays
      }
      if (went) await cache.delete(path);
    }
  } catch {
    // expected: maintenance only, never reaches the page
  }
}
