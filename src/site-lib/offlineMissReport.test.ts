// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

let beacons: BeaconRecorder;
beforeEach(() => {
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
    ['with an unknown answer', rec({ answer: 'held_back' })],
    ['with no time', rec({ at: 'yesterday' })],
    ['with no page', rec({ page: 3 })],
    ['unreadable', '{'],
  ])('drops a record %s without sending it', async (_what, body) => {
    const { caches, store } = fakeCaches({ [REC + 'a']: body });
    await reportOfflineMisses({ caches, send });
    expect(beacons.calls).toEqual([]);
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
