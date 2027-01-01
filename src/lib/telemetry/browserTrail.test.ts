// @vitest-environment jsdom
// The ids are one-way and belong to one browser (the secret's own rules are tested with Redact's documentTrail.test.ts);
// here: who and what is counted in every tool, and what goes with it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { resetSinkForTests } from './analyticsSink.ts';
import { browserId, documentId, forgetDocuments, MAX_OPENED, reportBrowserSeen, reportDocumentOpened, resetBrowserTrailForTests } from './browserTrail.ts';
import { setReportingEnabledForTests } from './errorReport.ts';

let recorder: BeaconRecorder;
const sent = async () => (await recorder.bodies()) as { event: string; distinct_id: string; properties: Record<string, unknown> }[];
const opened = async () => (await sent()).map(({ properties: { tool, document } }) => `${tool} ${document}`);
const pdf = (contents: BlobPart, name = 'private-name.pdf') => new File([contents], name);
const nextPage = () => resetBrowserTrailForTests();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetBrowserTrailForTests();
  resetSinkForTests();
  recorder = installBeaconRecorder();
  setReportingEnabledForTests(true);
  vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
  vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
});
afterEach(() => {
  setReportingEnabledForTests(false);
  vi.unstubAllEnvs();
  recorder.restore();
});

describe('a browser that comes by', () => {
  it('has one id on every page and visit, and another after its data is cleared', async () => {
    await reportBrowserSeen('split');
    nextPage();
    await reportBrowserSeen('merge');
    localStorage.clear();
    await reportBrowserSeen('merge');
    const [split, merge, other] = await sent();
    expect(split).toMatchObject({ event: 'tool_visitor', properties: { tool: 'split', stage: 'viewed' } });
    expect(merge.distinct_id).toBe(split.distinct_id);
    expect(other.distinct_id).not.toBe(split.distinct_id);
  });

  it('sends the page, the device class, the system and how the visit began, and nothing else', async () => {
    await reportBrowserSeen('sign');
    expect((await sent())[0].properties).toEqual({
      tool: 'sign', stage: 'viewed', device: expect.any(String), os: expect.any(String), $geoip_disable: true,
      came_from: 'direct', first_page: '/', language: 'en',
      $process_person_profile: false, $current_url: expect.any(String), $pathname: expect.any(String),
    });
  });

  it('says which first screen it has, while two are compared', async () => {
    document.documentElement.setAttribute('data-first-screen', 'device');
    await reportBrowserSeen('redact');
    document.documentElement.removeAttribute('data-first-screen');
    expect((await sent())[0].properties).toMatchObject({ tool: 'redact', stage: 'viewed', first_screen: 'device' });
  });
});

describe('a file cleared from a tool', () => {
  it('gives every document a new id from then on, and the browser keeps its own', async () => {
    const before = [await documentId('fp'), await browserId()];
    expect(await documentId('fp')).toBe(before[0]);
    const old = localStorage.getItem('pdkef:trail')!;
    await forgetDocuments();
    // Nothing kept can make the old id again.
    expect(localStorage.getItem('pdkef:trail')).not.toContain(JSON.parse(old).secret);
    const after = await documentId('fp');
    expect(after).not.toBe(before[0]);
    expect(await documentId('fp')).toBe(after);
    expect(await browserId()).toBe(before[1]);
  });

  it('makes nothing where nothing was kept', async () => {
    await forgetDocuments();
    expect(localStorage.length).toBe(0);
  });
});

describe('a document opened in a tool', () => {
  it('is one document over many visits and under any name, and another in another tool', async () => {
    await reportDocumentOpened('merge', pdf('abc'), 'pick');
    nextPage();
    await reportDocumentOpened('merge', pdf('abc', 'renamed.pdf'), 'restore');
    await reportDocumentOpened('merge', pdf('abd'), 'pick');
    await reportDocumentOpened('split', pdf('abc'), 'pick');
    const [first, again, other, elsewhere] = await opened();
    expect(again).toBe(first);
    expect(other).not.toBe(first);
    expect(elsewhere).not.toBe(first);
  });

  it('is said once per page load', async () => {
    await reportDocumentOpened('merge', pdf('abc'));
    await reportDocumentOpened('merge', pdf('abc'));
    expect(await sent()).toHaveLength(1);
  });

  it('goes under the browser id, with no name, secret or fingerprint', async () => {
    await reportBrowserSeen('merge');
    await reportDocumentOpened('merge', pdf('abc'), 'pick');
    const [seen, open] = await sent();
    expect(open.distinct_id).toBe(seen.distinct_id);
    expect(open.properties).toMatchObject({ tool: 'merge', stage: 'opened', source: 'pick', document: expect.stringMatching(/^[0-9a-f]{32}$/) });
    const { secret } = JSON.parse(localStorage.getItem('pdkef:trail')!);
    expect(JSON.stringify(open)).not.toMatch(new RegExp(`private-name|ends:|${secret}`));
  });

  it('is told apart by its size and either end, reading no more than the two ends of a big file', async () => {
    const MB = 1024 * 1024;
    const big = (at?: number) => {
      const bytes = new Uint8Array(3 * MB);
      if (at !== undefined) bytes[at] = 1;
      return new File([bytes], 'big.pdf');
    };
    for (const file of [big(), big(0), big(3 * MB - 1), new File([new Uint8Array(3 * MB + 1)], 'big.pdf')]) await reportDocumentOpened('split', file);
    expect(new Set(await opened()).size).toBe(4);
    const whole = big();
    const slices: number[] = [];
    const slice = whole.slice.bind(whole);
    whole.slice = (from = 0, to = whole.size) => { slices.push(to - from); return slice(from, to); };
    await reportDocumentOpened('sign', whole);
    expect(slices.reduce((sum, size) => sum + size, 0)).toBe(128 * 1024);
  });

  it('refuses a source off the list', async () => {
    await reportDocumentOpened('merge', pdf('abc'), 'private-name.pdf' as never);
    expect(await sent()).toEqual([]);
  });

  it('counts nothing for a file that can no longer be read, and never throws', async () => {
    const gone = pdf('abc');
    gone.slice = () => { throw new DOMException('gone', 'NotReadableError'); };
    await expect(reportDocumentOpened('merge', gone)).resolves.toBeUndefined();
    expect(await sent()).toEqual([]);
  });

  it('stops at the cap of a page load', async () => {
    for (let i = 0; i <= MAX_OPENED; i += 1) await reportDocumentOpened('merge', pdf(String(i)));
    expect(await sent()).toHaveLength(MAX_OPENED);
  });
});
