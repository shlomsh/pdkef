// @vitest-environment jsdom
// PDK-281: the ids are one-way, belong to one browser and expire; what goes beside them is a closed list.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_TRAIL_EVENTS, reportTrail, resetTrailForTests, trailIds, type TrailStage } from './documentTrail.ts';
import { resetBrowserTrailForTests, TRAIL_DAYS } from '#lib/telemetry/browserTrail.ts';
import { resetSinkForTests } from '#lib/telemetry/analyticsSink.ts';
import { setReportingEnabledForTests } from '#lib/telemetry/errorReport.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../../test/support/beaconRecorder.ts';

const FILE = 'sha256:aaaa';
const NOW = Date.parse('2027-01-01T10:00:00Z');
const DAY = 864e5;
const ids = (fingerprint = FILE, now = NOW) => trailIds(fingerprint, now).then((made) => made!);

beforeEach(() => {
  localStorage.clear();
  resetTrailForTests();
  resetBrowserTrailForTests();
});

describe('the two ids', () => {
  it('are the same for the same file on a later visit, and tell two files apart in one browser', async () => {
    const first = await ids();
    expect(await ids(FILE, NOW + 7 * DAY)).toEqual(first);
    const other = await ids('sha256:bbbb');
    expect(other.browser).toBe(first.browser);
    expect(other.document).not.toBe(first.document);
  });

  it('differ in another browser for the same file', async () => {
    const mine = await ids();
    localStorage.clear();
    const theirs = await ids();
    expect(theirs.document).not.toBe(mine.document);
    expect(theirs.browser).not.toBe(mine.browser);
  });

  it('hold neither the fingerprint nor the secret', async () => {
    const made = JSON.stringify(await ids());
    const { secret } = JSON.parse(localStorage.getItem('pdkef:trail')!);
    expect(secret).toMatch(/^[0-9a-f]{32}$/);
    expect(made).not.toContain(secret);
    expect(made).not.toContain('aaaa');
  });

  it('are replaced after their days are up, however often they were used', async () => {
    const first = await ids();
    expect(await ids(FILE, NOW + (TRAIL_DAYS - 1) * DAY)).toEqual(first);
    const later = await ids(FILE, NOW + TRAIL_DAYS * DAY);
    expect(later.document).not.toBe(first.document);
    expect(later.browser).not.toBe(first.browser);
  });

  it.each([['damaged', '{'], ['of another shape', '{"secret":"x","made":1}'], ['from the future', JSON.stringify({ secret: 'a'.repeat(32), made: NOW + DAY })]])('start over from a stored value that is %s', async (_what, stored) => {
    localStorage.setItem('pdkef:trail', stored);
    const made = await ids();
    expect(await ids()).toEqual(made);
  });

  it('last for the page load without storage', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's storage cannot be blocked.
    const blocked = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    expect(await ids()).toEqual(await ids());
    blocked.mockRestore();
  });
});

describe('what is sent', () => {
  let recorder: BeaconRecorder;
  const sent = async () => (await recorder.bodies()) as { event: string; distinct_id: string; properties: Record<string, unknown> }[];
  const IDS = { document: 'd'.repeat(32), browser: 'b'.repeat(32) };
  beforeEach(() => {
    recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    resetSinkForTests();
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  });
  afterEach(() => {
    setReportingEnabledForTests(false);
    vi.unstubAllEnvs();
    recorder.restore();
  });

  it('an opening goes once as the document and once as the browser, with the device class and system but no browser name or place', async () => {
    expect(reportTrail(IDS, { stage: 'opened' }, { source: 'pick', since: 'first' })).toBe(true);
    const [doc, browser] = await sent();
    const properties = {
      tool: 'redact', stage: 'opened', source: 'pick', since: 'first', device: expect.any(String), os: expect.any(String), $geoip_disable: true,
      $process_person_profile: false, $current_url: expect.any(String), $pathname: expect.any(String),
    };
    expect(doc).toMatchObject({ event: 'tool_document', distinct_id: IDS.document });
    expect(doc.properties).toEqual(properties);
    expect(browser).toMatchObject({ event: 'tool_browser', distinct_id: IDS.browser });
    expect(browser.properties).toEqual({ ...properties, document: IDS.document });
  });

  it('the steps between go only as the document', async () => {
    reportTrail(IDS, { stage: 'used', kind: 'whiteout', way: 'brush', repeated: true }, {});
    reportTrail(IDS, { stage: 'read', words: 'some_pages' }, {});
    reportTrail(IDS, { stage: 'left', seen: 12.4, marks: '1' }, {});
    reportTrail(IDS, { stage: 'left', seen: 90_000, marks: '0' }, {});
    expect((await sent()).map(({ event, properties: { stage, kind, way, repeated, words, seen, marks } }) => ({ event, stage, kind, way, repeated, words, seen, marks }))).toEqual([
      { event: 'tool_document', stage: 'used', kind: 'whiteout', way: 'brush', repeated: true },
      { event: 'tool_document', stage: 'read', words: 'some_pages' },
      { event: 'tool_document', stage: 'left', seen: 12, marks: '1' },
      { event: 'tool_document', stage: 'left', seen: 3600, marks: '0' },
    ]);
  });

  it('a document left with every mark taken back says how', async () => {
    const back = { emptied: 'clear_page', had: '2_5', empty_for: 'le30s' } as const;
    reportTrail(IDS, { stage: 'left', seen: 5, marks: '0', back }, {});
    const [{ properties }] = await sent();
    expect(properties).toMatchObject({ stage: 'left', marks: '0', ...back });
    expect(properties).not.toHaveProperty('back');
  });

  const back = { emptied: 'undo', had: '1', empty_for: 'le10s' };
  it.each([
    ['marks taken back with some still on', { stage: 'left', seen: 1, marks: '1', back }],
    ['another way to take them back', { stage: 'left', seen: 1, marks: '0', back: { ...back, emptied: 'secret words' } }],
    ['an exact number of them', { stage: 'left', seen: 1, marks: '0', back: { ...back, had: '7' } }],
    ['an exact time since', { stage: 'left', seen: 1, marks: '0', back: { ...back, empty_for: '7s' } }],
    ['a kind off the list', { stage: 'used', kind: 'secret words' }],
    ['a way off the list', { stage: 'used', kind: 'blur', way: 'secret words' }],
    ['a time that is no number', { stage: 'finished', seen: NaN }],
    ['words off the list', { stage: 'read', words: 'secret words' }],
    ['marks off the list', { stage: 'left', seen: 1, marks: '37' }],
  ])('refuses %s', async (_what, step) => {
    expect(reportTrail(IDS, step as TrailStage, {})).toBe(false);
    expect(await sent()).toEqual([]);
  });

  it('refuses a source off the list', () => {
    expect(reportTrail(IDS, { stage: 'opened' }, { source: 'secret-name.pdf' as never })).toBe(false);
  });

  it('stops at the cap of a page load', () => {
    for (let i = 0; i < MAX_TRAIL_EVENTS; i += 1) expect(reportTrail(IDS, { stage: 'pressed' }, {})).toBe(true);
    expect(reportTrail(IDS, { stage: 'pressed' }, {})).toBe(false);
  });
});
