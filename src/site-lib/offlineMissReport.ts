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
      // Only its age is judged here; what may be sent is the schema's to say (maintenanceEventSchema.ts).
      if (typeof body?.at !== 'number' || !isSendable(body.at)) await cache.delete(path);
      else waiting.push({ path, body });
    }
    if (!waiting.length) return;
    // `onLine` is true on a dead network too, and a beacon reports success there. Any answer from our own server
    // counts; a network failure throws, and every record stays.
    await fetch(new URL('/', location.href), { method: 'HEAD', cache: 'no-store' });
    for (const { path, body } of waiting) {
      if (!(await cache.delete(path))) continue; // claimed first: another tab has this one
      const { page, at, answer, build } = body;
      // `send` never throws (reportMaintenanceEvent).
      const went = send({ name: 'offline_dead_end', properties: { page: deadEndPage(page), answer, ...(build ? { build } : {}) } }, new Date(at));
      if (!went) await cache.put(path, new Response(JSON.stringify(body)));
    }
  } catch {
    // expected: maintenance only, never reaches the page
  }
}
