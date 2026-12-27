// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { eventsFrom, SINK_HOST, SINK_URL, addressOf } from '../../test/support/sinkEvents.ts';
import { setReportingEnabledForTests } from './errorReport.ts';
import {
  beaconMaintenanceTransport,
  MAX_EVENTS_PER_PAGE,
  resetMaintenanceEventsForTests,
  signFormDetectionNotStarted,
} from './maintenanceTelemetry.ts';

const NOT_STARTED = { name: 'sign_form_detection', properties: { outcome: 'failure', error_code: 'not_started' } };

let beacons: BeaconRecorder;

beforeEach(() => {
  beacons = installBeaconRecorder();
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  setReportingEnabledForTests(true);
  resetMaintenanceEventsForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  beacons.restore();
});

const sent = async () => eventsFrom(await beacons.bodies());

describe('beaconMaintenanceTransport', () => {
  it('sends to the analytics address only, never to /api/report (PDK-150)', async () => {
    beaconMaintenanceTransport(signFormDetectionNotStarted());
    expect(beacons.urls().map(addressOf)).toEqual([SINK_URL]);
    expect(await sent()).toEqual([NOT_STARTED]);
  });
  it('sends nothing with no analytics address', () => {
    vi.unstubAllEnvs();
    beaconMaintenanceTransport(signFormDetectionNotStarted());
    expect(beacons.calls).toHaveLength(0);
  });
  it('sends nothing for a forged extra property', async () => {
    const forged = {
      name: 'sign_form_detection',
      properties: { outcome: 'failure', error_code: 'not_started', filename: 'a.pdf' },
    } as unknown as ReturnType<typeof signFormDetectionNotStarted>;
    beaconMaintenanceTransport(forged);
    beaconMaintenanceTransport(signFormDetectionNotStarted());
    expect(beacons.calls).toHaveLength(1);
    expect(await sent()).toEqual([NOT_STARTED]);
  });
  it('sends nothing past the per-page cap', () => {
    for (let i = 0; i < MAX_EVENTS_PER_PAGE + 1; i++) beaconMaintenanceTransport(signFormDetectionNotStarted());
    expect(beacons.calls).toHaveLength(MAX_EVENTS_PER_PAGE);
  });
  it('sends nothing when reporting is disabled', () => {
    setReportingEnabledForTests(false);
    beaconMaintenanceTransport(signFormDetectionNotStarted());
    expect(beacons.calls).toHaveLength(0);
  });
  it('does not throw when sendBeacon throws', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a sendBeacon that throws cannot be produced on cue
    vi.spyOn(navigator, 'sendBeacon').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(() => beaconMaintenanceTransport(signFormDetectionNotStarted())).not.toThrow();
  });
});
