// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { answerNetwork, server } from '../test/support/network.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../test/support/beaconRecorder.ts';
import { eventsFrom, SINK_HOST } from '../test/support/sinkEvents.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { beaconMaintenanceTransport, reportMaintenanceEvent, resetMaintenanceEventsForTests } from '#lib/telemetry/maintenanceTelemetry.ts';
import type { MaintenanceEvent } from '#lib/telemetry/maintenanceEventSchema.ts';
import { reportOfflineMisses } from './offlineMissReport.ts';

const BASE = 'https://pdkef.test';
const REC = '/__maint/offline-miss/';
const HOUR = 60 * 60 * 1000;

// In-memory CacheStorage: one cache, insertion-ordered like the real one.
function fakeCaches(initial: Record<string, string> = {}, exists = true) {
  const store = new Map<string, string>(Object.entries(initial));
  const abs = (k: unknown) => new URL(typeof k === 'string' ? k : (k as Request).url, BASE).pathname;
  const cache = {
    keys: async () => [...store.keys()].map((p) => new Request(BASE + p)),
    match: async (k: unknown) => (store.has(abs(k)) ? new Response(store.get(abs(k))) : undefined),
    put: async (k: unknown, res: Response) => { store.set(abs(k), await res.text()); },
    delete: async (k: unknown) => store.delete(abs(k)),
  };
  let opened = 0;
  const caches = { has: async () => exists, open: async () => { opened++; return cache; } };
  return { caches, store, opened: () => opened };
}

const send = (event: MaintenanceEvent, at: Date) => reportMaintenanceEvent(event, beaconMaintenanceTransport, at);
const rec = (over: Record<string, unknown> = {}) => JSON.stringify({ v: 1, page: '/sign/', at: Date.now() - HOUR, answer: 'home', build: 'abc1234', ...over });

answerNetwork();
// Our own server, asked before anything is sent; `asked` holds the methods it saw.
let asked: string[];
const ourServer = (answer: () => Response) =>
  server.use(http.all(new URL('/', location.href).href, ({ request }) => { asked.push(request.method); return answer(); }));

let beacons: BeaconRecorder;
beforeEach(() => {
  asked = [];
  ourServer(() => new HttpResponse(null, { status: 200 }));
  beacons = installBeaconRecorder();
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  setReportingEnabledForTests(true);
  resetMaintenanceEventsForTests();
});
afterEach(() => {
  beacons.restore();
  vi.unstubAllEnvs();
  setReportingEnabledForTests(false);
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: undoes the offline override below.
  Reflect.deleteProperty(navigator, 'onLine');
});

describe('reportOfflineMisses (PDK-287)', () => {
  it('sends a record dated when it happened, with a listed page, then deletes it', async () => {
    const at = Date.now() - 3 * HOUR;
    const { caches, store } = fakeCaches({ [REC + 'a']: rec({ at }) });
    await reportOfflineMisses({ caches, send });
    const bodies = await beacons.bodies();
    expect(eventsFrom(bodies)).toEqual([{ name: 'offline_dead_end', properties: { page: 'sign', answer: 'home', build: 'abc1234' } }]);
    expect((bodies[0] as { timestamp: string }).timestamp).toBe(new Date(at).toISOString());
    expect(store.size).toBe(0);
  });

  it('leaves the build out when the worker had none, and never sends the raw path', async () => {
    const { caches } = fakeCaches({ [REC + 'a']: rec({ page: '/Jane-Doe.pdf', answer: 'error', build: '' }) });
    await reportOfflineMisses({ caches, send });
    expect(eventsFrom(await beacons.bodies())).toEqual([{ name: 'offline_dead_end', properties: { page: 'other', answer: 'error' } }]);
    expect(JSON.stringify(await beacons.bodies())).not.toContain('Jane');
  });

  it.each([
    ['older than a week', rec({ at: Date.now() - 8 * 24 * HOUR })],
    ['from the future', rec({ at: Date.now() + HOUR })],
    ['of another version', rec({ v: 2 })],
    ['with an unknown answer', rec({ answer: 'blank' })],
    ['with no time', rec({ at: 'yesterday' })],
    ['with no page', rec({ page: 3 })],
    ['unreadable', '{'],
  ])('drops a record %s without sending it', async (_what, body) => {
    const { caches, store } = fakeCaches({ [REC + 'a']: body });
    await reportOfflineMisses({ caches, send });
    expect(beacons.calls).toEqual([]);
    expect(store.size).toBe(0);
    expect(asked).toEqual([]);
  });

  it('sends a held hand-off', async () => {
    const { caches } = fakeCaches({ [REC + 'a']: rec({ page: '/compress-image/', answer: 'held_back' }) });
    await reportOfflineMisses({ caches, send });
    expect(eventsFrom(await beacons.bodies()).map((e) => e.properties)).toEqual([{ page: 'compress-image', answer: 'held_back', build: 'abc1234' }]);
  });

  it('asks our own server with a HEAD before sending, once however many records wait', async () => {
    const { caches } = fakeCaches({ [REC + 'a']: rec(), [REC + 'b']: rec() });
    await reportOfflineMisses({ caches, send });
    expect(asked).toEqual(['HEAD']);
    expect(beacons.calls).toHaveLength(2);
  });

  it('keeps every record when the browser says online but nothing answers', async () => {
    ourServer(() => HttpResponse.error());
    const { caches, store } = fakeCaches({ [REC + 'a']: rec() });
    await reportOfflineMisses({ caches, send });
    expect(beacons.calls).toEqual([]);
    expect(store.size).toBe(1);
  });

  it('takes any answer as reachable', async () => {
    ourServer(() => new HttpResponse(null, { status: 500 }));
    const { caches, store } = fakeCaches({ [REC + 'a']: rec() });
    await reportOfflineMisses({ caches, send });
    expect(store.size).toBe(0);
  });

  it('asks nothing when no record waits', async () => {
    const { caches } = fakeCaches({ '/__maint/sw-install/b1': '{}' });
    await reportOfflineMisses({ caches, send });
    expect(asked).toEqual([]);
  });

  it('sends each record once when two tabs read them together', async () => {
    const { caches, store } = fakeCaches({ [REC + 'a']: rec(), [REC + 'b']: rec() });
    await Promise.all([reportOfflineMisses({ caches, send }), reportOfflineMisses({ caches, send })]);
    expect(beacons.calls).toHaveLength(2);
    expect(store.size).toBe(0);
  });

  it('keeps a record it could not send, and goes on to the next', async () => {
    const { caches, store } = fakeCaches({ [REC + 'a']: rec(), [REC + 'b']: rec() });
    let asked = 0;
    await reportOfflineMisses({ caches, send: () => { if (asked++ === 0) throw new Error('x'); return true; } });
    expect([...store.keys()]).toEqual([REC + 'a']);
  });

  it('keeps a record the browser would not take', async () => {
    beacons.restore();
    beacons = installBeaconRecorder({ returns: false });
    const { caches, store } = fakeCaches({ [REC + 'a']: rec() });
    await reportOfflineMisses({ caches, send });
    expect(beacons.calls).toHaveLength(1);
    expect(store.size).toBe(1);
  });

  it('leaves other records alone', async () => {
    const { caches, store } = fakeCaches({ '/__maint/sw-install/b1': '{}' });
    await reportOfflineMisses({ caches, send });
    expect(store.size).toBe(1);
  });

  it('does nothing offline, or when there is no record cache', async () => {
    const none = fakeCaches({}, false);
    await reportOfflineMisses({ caches: none.caches, send });
    expect(none.opened()).toBe(0);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no way to take the browser offline.
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
    const { caches, store } = fakeCaches({ [REC + 'a']: rec() });
    await reportOfflineMisses({ caches, send });
    expect(store.size).toBe(1);
  });

  it('never throws when storage does', async () => {
    const caches = { has: async () => true, open: async () => { throw new Error('blocked'); } };
    await expect(reportOfflineMisses({ caches, send })).resolves.toBeUndefined();
  });
});
