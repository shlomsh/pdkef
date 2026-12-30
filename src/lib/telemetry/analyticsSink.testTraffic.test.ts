// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://pdkef-abc123.vercel.app/merge/" }
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { SINK_HOST } from '../../test/support/sinkEvents.ts';
import { resetSinkForTests, sendToSink } from './analyticsSink.ts';
import { setReportingEnabledForTests } from './errorReport.ts';
import { sendBeacon } from './reportBeacon.ts';

let recorder: BeaconRecorder;
beforeEach(() => {
  recorder = installBeaconRecorder();
  vi.stubEnv('PROD', true);
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  setReportingEnabledForTests(true);
  resetSinkForTests();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  setReportingEnabledForTests(false);
  recorder.restore();
});

const send = () => sendToSink({ name: 'page_viewed', properties: {} });

it('a production build opened at its own vercel.app address sends no event', () => {
  expect(send()).toBe(false);
  expect(recorder.calls).toHaveLength(0);
});

it('the same build on the live site does', () => {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot change the page's host
  vi.stubGlobal('location', { hostname: 'pdkef.com', origin: 'https://pdkef.com', pathname: '/merge/' });
  expect(send()).toBe(true);
  expect(recorder.calls).toHaveLength(1);
});

it('a star rating still goes from there', () => {
  expect(sendBeacon({ stars: 5 })).toBe(true);
});
