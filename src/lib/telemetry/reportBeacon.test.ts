// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { setReportingEnabledForTests } from './errorReport.ts';
import { sendBeacon } from './reportBeacon.ts';

let beacons: BeaconRecorder;
beforeEach(() => {
  beacons = installBeaconRecorder();
  setReportingEnabledForTests(true);
});
afterEach(() => {
  setReportingEnabledForTests(false);
  beacons.restore();
});

it('returns false and posts nothing when offline', async () => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  expect(sendBeacon({ a: 1 })).toBe(false);
  online.mockRestore();
  expect(sendBeacon({ control: 1 })).toBe(true);
  expect(beacons.calls.map(({ url }) => url)).toEqual(['/api/report']);
  expect(await beacons.bodies()).toEqual([{ control: 1 }]);
});
