// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { addressOf } from '../../test/support/sinkEvents.ts';
import {
  MAX_DROPS_PER_PAGE,
  MAX_REPORTS_PER_PAGE,
  reportError,
  reportUncaught,
  resetErrorReportingForTests,
  sendBeacon,
  setReportingEnabledForTests,
} from './errorReport.ts';
import { recordAction, resetActionTrailForTests } from './actionTrail.ts';
import { resetSinkForTests } from './analyticsSink.ts';
import { codeFailed } from './failed.ts';
import { errorOfOurs, TestBroke } from './namedError.test-helper.ts';

type Body = Record<string, unknown>;

const errorAt = errorOfOurs;
/** No frame anywhere, its own or the caller's (a test file is not our built output): counted as a drop. */
const frameless = () => new TestBroke('TestBroke', 'boom', '');

const REPORT = '/api/report';
const SINK_HOST = 'https://e.example.test';
const SINK = `${SINK_HOST}/i/v0/e/`;
const CONTROL = 'control_step';

const reportControl = () => reportError('drafts', errorAt('Control.js:1:1'), CONTROL);

let beacons: BeaconRecorder;
const everything = async () => (await beacons.bodies()) as Body[];
const sinkBodies = async () => (await everything()).filter((_, i) => addressOf(beacons.calls[i]!.url) === SINK);
const props = (body: Body) => body.properties as Body;
/** The $exception events, one per distinct report: they carry the step, actions and open facts. */
const exceptions = async () => (await sinkBodies()).filter((body) => body.event === '$exception');
const counts = async (event: string) => (await sinkBodies()).filter((body) => body.event === event);
const reportRequests = () => beacons.urls().filter((url) => url === REPORT);

beforeEach(() => {
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', SINK_HOST);
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  beacons = installBeaconRecorder();
  setReportingEnabledForTests(true);
  resetErrorReportingForTests();
  resetSinkForTests();
  resetActionTrailForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  resetActionTrailForTests();
  beacons.restore();
});

describe('reportError', () => {
  it('carries exactly the recorded actions, oldest first', async () => {
    recordAction('add_files');
    recordAction('clear_all');
    reportError('drafts', errorAt('Act.js:1:2'), 'save_draft');
    expect(props((await exceptions())[0]!).actions).toEqual(['add_files', 'clear_all']);
  });
  it('sends the open facts when the call site passes them, and none otherwise (PDK-144)', async () => {
    const open = { size: 'under_10mb', bytes: 'received', hidden: 'no', online: 'yes' } as const;
    reportError('pdf_tool_run', errorAt('O.js:1:2'), 'open_file', { open });
    reportError('pdf_tool_run', errorAt('P.js:1:2'), 'open_file');
    const sent = await exceptions();
    expect(props(sent[0]!).open).toEqual(open);
    expect('open' in props(sent[1]!)).toBe(false);
  });
  it('keeps two call sites over one throw site apart', async () => {
    const e = errorAt('S.js:1:2');
    reportError('drafts', e, 'save_draft');
    reportError('drafts', e, 'load_draft');
    expect((await exceptions()).map((body) => props(body).step)).toEqual(['save_draft', 'load_draft']);
  });
  it('sends one defect once, even when it also escapes as uncaught', async () => {
    const e = errorAt('B.js:1:2');
    reportError('drafts', e, 'save_draft');
    reportUncaught(e, 'save_draft');
    reportUncaught(e, 'unhandled_rejection');
    expect(await counts('error_reported')).toHaveLength(1);
    expect(await exceptions()).toHaveLength(1);
  });
  it('drops pdf.js cancellation as a report, leaving only a drop count', async () => {
    reportError('pdf_render', codeFailed('SignDrawPage', errorAt('C.js:1:2', 'x', 'RenderingCancelledException'), { asset: 'pdfjs' }), 'save_draft');
    expect(beacons.calls).toHaveLength(1);
    expect((await sinkBodies())[0]).toMatchObject({ event: 'error_dropped', properties: { reason: 'ignored' } });
  });
  it('past the cap only the count goes, so it is still known which error it was', async () => {
    for (let i = 0; i < MAX_REPORTS_PER_PAGE + 5; i++) reportError('drafts', errorAt(`A.js:${i + 1}:1`), 'save_draft');
    expect(await counts('error_reported')).toHaveLength(MAX_REPORTS_PER_PAGE + 5);
    expect(await exceptions()).toHaveLength(MAX_REPORTS_PER_PAGE);
  });
  it('tells a repeat at 2, 5, 15 and 50, with how many times', async () => {
    const e = errorAt('R.js:1:2');
    for (let i = 0; i < 60; i++) reportError('drafts', e, 'save_draft');
    expect((await counts('error_repeated')).map((body) => props(body).times)).toEqual([2, 5, 15, 50]);
    expect(await exceptions()).toHaveLength(1);
  });
  it('sends a second slow save in full too, so its times are not lost, and no third (PDK-249)', async () => {
    const e = errorAt('Slow.js:1:2');
    for (let i = 0; i < 3; i++) reportError('redact', e, 'slow_save');
    expect(await exceptions()).toHaveLength(2);
    expect((await counts('error_repeated')).map((body) => props(body).times)).toEqual([2]);
  });
  it('keeps an error met offline and sends it, with the time it happened, once back online', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-02T03:04:05Z'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    reportError('drafts', errorAt('A.js:1:1'), 'save_draft');
    expect(beacons.calls).toHaveLength(0);
    vi.setSystemTime(new Date('2026-01-02T03:14:05Z'));
    online.mockRestore();
    window.dispatchEvent(new Event('online'));
    expect((await sinkBodies()).map((body) => [body.event, body.timestamp])).toEqual([
      ['error_reported', '2026-01-02T03:04:05.000Z'],
      ['$exception', '2026-01-02T03:04:05.000Z'],
    ]);
    window.dispatchEvent(new Event('online'));
    expect(beacons.calls).toHaveLength(2);
    vi.useRealTimers();
  });
  it('says nothing of a request that failed because the device is offline, and still reports one that failed online', async () => {
    const lost = () => codeFailed('HomeLoadSample', new TypeError('Failed to fetch'), { asset: 'sample' });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    reportError('handoff', lost(), 'load_sample');
    online.mockRestore();
    window.dispatchEvent(new Event('online'));
    expect(beacons.calls).toHaveLength(0);
    reportError('handoff', lost(), 'load_sample');
    expect(beacons.calls.length).toBeGreaterThan(0);
  });
  it('a frameless error of ours is sent with the frames of the code that reported it, and says so', async () => {
    const stub = (target: object) => { (target as Error).stack = 'Error\n    at save (https://pdkef.com/_astro/Caller.js:7:8)'; };
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a test file's own frames are not in our built output
    vi.spyOn(Error as unknown as { captureStackTrace(target: object): void }, 'captureStackTrace').mockImplementation(stub);
    reportError('drafts', new TestBroke('SignReadStoreUnreadable', 'x', ''), 'load_draft');
    const [event] = await exceptions();
    expect(props(event!).stack_from).toBe('reporter');
    expect(JSON.stringify(props(event!).$exception_list)).toContain('Caller.js');
  });
  it("never sends an uncaught error whose stack is an extension's", async () => {
    reportUncaught(Object.assign(new Error('ext'), { stack: 'Error\n    at f (chrome-extension://abc/x.js:1:1)' }), 'window_error');
    for (const stack of ['', 'Error: ext', 'Error: ext\n    at <anonymous>:1:23', '@user-script:3:10']) reportUncaught(Object.assign(new Error('ext'), { stack }), 'unhandled_rejection');
    expect(beacons.calls).toHaveLength(0);
  });
  it('does nothing outside production', async () => {
    setReportingEnabledForTests(false);
    reportError('drafts', errorAt('A.js:1:1'), 'save_draft');
    setReportingEnabledForTests(true);
    reportControl();
    expect((await exceptions()).map((body) => props(body).step)).toEqual([CONTROL]);
  });
  it('sendBeacon returns false and posts nothing when offline', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(sendBeacon({ a: 1 })).toBe(false);
    online.mockRestore();
    expect(sendBeacon({ control: CONTROL })).toBe(true);
    expect(await everything()).toEqual([{ control: CONTROL }]);
  });
  it('never throws', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a sendBeacon that throws cannot be produced on cue
    vi.spyOn(navigator, 'sendBeacon').mockImplementation(() => {
      throw new Error('nope');
    });
    expect(() => reportError('drafts', errorAt('A.js:1:1'), 'save_draft')).not.toThrow();
    expect(() => reportUncaught('boom', 'window_error')).not.toThrow();
  });
  it('sends no new report for a deduplicated one', () => {
    const e = errorAt('D.js:1:2');
    for (let i = 0; i < 3; i++) reportError('drafts', e, 'save_draft');
    // one count, one $exception and the one repeat
    expect(beacons.calls).toHaveLength(3);
  });
});

describe('reportError drop records (DEBT-44)', () => {
  it('sends one error_dropped count for an error with no frame at all', async () => {
    reportError('redact', frameless(), 'export');
    expect(await sinkBodies()).toMatchObject([{ event: 'error_dropped', properties: { area: 'redact', step: 'export', reason: 'no_frame' } }]);
  });
  it('sends each distinct drop once per page', () => {
    reportError('redact', frameless(), 'export');
    reportError('redact', frameless(), 'export');
    reportError('redact', frameless(), 'other_step');
    expect(beacons.calls).toHaveLength(2);
  });
  it('caps drops per page', () => {
    for (let i = 0; i < MAX_DROPS_PER_PAGE + 5; i++) reportError('redact', frameless(), `step_${String.fromCharCode(97 + i)}`);
    expect(beacons.calls).toHaveLength(MAX_DROPS_PER_PAGE);
  });
  it('still sends a drop count once the page has used its report cap', async () => {
    for (let i = 0; i < MAX_REPORTS_PER_PAGE; i++) reportError('drafts', errorAt(`A.js:${i + 1}:1`), 'save_draft');
    reportError('redact', frameless(), 'export');
    expect(await counts('error_reported')).toHaveLength(MAX_REPORTS_PER_PAGE);
    expect(await counts('error_dropped')).toMatchObject([{ properties: { area: 'redact', reason: 'no_frame' } }]);
  });
  it('sends no drop count for an uncaught error outside our code (extension noise has no failure to explain)', async () => {
    reportUncaught('boom', 'unhandled_rejection');
    reportControl();
    expect(await counts('error_dropped')).toHaveLength(0);
    expect((await exceptions()).map((body) => props(body).step)).toEqual([CONTROL]);
  });
});

describe('error reports and drops go to the analytics sink only, never to /api/report (PDK-147)', () => {
  it('an error report is a count then an $exception, and no /api/report request', () => {
    reportError('drafts', errorAt('A.js:1:2'), 'save_draft');
    expect(beacons.urls().map(addressOf)).toEqual([SINK, SINK]);
  });
  it('a drop is one error_dropped, and no /api/report request', async () => {
    reportError('redact', frameless(), 'export');
    reportControl();
    expect(reportRequests()).toEqual([]);
    expect(beacons.urls().map(addressOf)).toEqual([SINK, SINK, SINK]);
    expect((await sinkBodies())[0]).toMatchObject({ event: 'error_dropped', properties: { area: 'redact', step: 'export', reason: 'no_frame' } });
  });
  it('a repeated error sends no second count: the page\'s de-duplication bounds the sink too', async () => {
    const error = errorAt('A.js:1:2');
    reportError('drafts', error, 'save_draft');
    reportError('drafts', error, 'save_draft');
    reportControl();
    expect((await counts('error_reported')).map((count) => props(count).step)).toEqual(['save_draft', CONTROL]);
    expect((await exceptions()).map((event) => props(event).step)).toEqual(['save_draft', CONTROL]);
  });
  it('with the build variables unset nothing is sent anywhere', () => {
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', '');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', '');
    reportError('drafts', errorAt('A.js:1:2'), 'save_draft');
    reportError('redact', frameless(), 'export');
    reportControl();
    expect(beacons.urls()).toEqual([]);
  });
});
