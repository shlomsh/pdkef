import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpResponse } from 'msw';
import { answerInTurn, answerNetwork, sentHeaders, worker } from '../../test/support/network.browser.ts';
import { reportError, resetErrorReportingForTests, setReportingEnabledForTests } from './errorReport.ts';
import { resetActionTrailForTests } from './actionTrail.ts';
import { resetSinkForTests } from './analyticsSink.ts';
import { errorOfOurs, TestBroke } from './namedError.test-helper.ts';
import { beaconMaintenanceTransport, resetMaintenanceEventsForTests, signFormDetectionNotStarted } from './maintenanceTelemetry.ts';

answerNetwork();

const errorAt = errorOfOurs;
/** No frame anywhere, its own or the caller's (a test file is not our built output): counted as a drop. */
const frameless = () => new TestBroke('TestBroke', 'boom', '');

const REPORT = '/api/report';
const SINK_HOST = 'https://e.example.test';
const SINK = `${SINK_HOST}/i/v0/e/`;
const CONTROL = 'control_step';
const answered = () => new HttpResponse(null, { status: 204 });
const ANSWERS = Array.from({ length: 30 }, () => answered);

const reportControl = () => reportError('drafts', errorAt('Control.js:1:1'), CONTROL);

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetActionTrailForTests();
});

describe('maintenance events', () => {
  beforeEach(() => {
    setReportingEnabledForTests(true);
    resetErrorReportingForTests();
  });

  it('posts exactly the maintenance event to /api/report', async () => {
    resetMaintenanceEventsForTests();
    const seen = answerInTurn('post', REPORT, ...ANSWERS);
    beaconMaintenanceTransport(signFormDetectionNotStarted());
    await seen.arrived(1);
    expect(seen).toHaveLength(1);
    expect(new URL(seen[0]!.url).pathname).toBe(REPORT);
    expect(sentHeaders(seen[0]!)).toEqual({ 'content-type': 'application/json' });
    expect(await seen[0]!.json()).toEqual({
      name: 'sign_form_detection',
      properties: { outcome: 'failure', error_code: 'not_started' },
    });
  });
});

describe('error reports and drops go to the analytics sink only, never to /api/report (PDK-147)', () => {
  const order: string[] = [];
  const noteOrder = ({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    if (path === REPORT || path === '/i/v0/e/') order.push(path);
  };
  beforeEach(() => {
    order.length = 0;
    worker.events.on('request:start', noteOrder);
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
    setReportingEnabledForTests(true);
    resetErrorReportingForTests();
    resetSinkForTests();
  });
  afterEach(() => {
    worker.events.removeListener('request:start', noteOrder);
  });

  it('an error report is one count with no stack and one $exception, once per distinct report (a repeat is counted), and no /api/report request', async () => {
    const sink = answerInTurn('post', SINK, ...ANSWERS);
    reportError('drafts', errorAt('SecretFrame.Zz9.js:1:2'), 'save_draft');
    reportError('drafts', errorAt('SecretFrame.Zz9.js:1:2'), 'save_draft');
    reportError('redact', frameless(), 'export');
    reportControl();
    await sink.arrived(6);
    expect(order).toEqual(Array(6).fill('/i/v0/e/'));
    expect(sentHeaders(sink[0]!)).toEqual({ 'content-type': 'text/plain' });
    const text = await sink[0]!.text();
    expect(JSON.parse(text)).toMatchObject({ event: 'error_reported', properties: { area: 'drafts', step: 'save_draft', error: 'TypeError' } });
    expect(text).not.toContain('SecretFrame');
    // the second event is the $exception: frames to source, with the scrubbed message as its value (PDK-147)
    const exception = JSON.parse(await sink[1]!.text());
    expect(exception).toMatchObject({ event: '$exception', properties: { area: 'drafts', step: 'save_draft', $exception_level: 'error' } });
    expect(exception.properties.$exception_list[0].value).toBe('boom: asset=test');
    expect(JSON.parse(await sink[2]!.text())).toMatchObject({ event: 'error_repeated', properties: { times: 2 } });
    expect(JSON.parse(await sink[3]!.text())).toMatchObject({ event: 'error_dropped', properties: { area: 'redact', step: 'export' } });
  });
});
