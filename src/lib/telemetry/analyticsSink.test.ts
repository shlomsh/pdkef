// @vitest-environment jsdom
// @vitest-environment-options { "url": "https://pdkef.com/merge/", "referrer": "https://www.google.com/", "userAgent": "Mozilla/5.0 (iPhone) Safari/604" }
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setScreen } from '../../test/support/screen.ts';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';
import { setReportingEnabledForTests } from './errorReport.ts';
import { clientBuckets } from './clientBuckets.ts';
import { readSinkConfig, resetSinkForTests, sendTogether, sendToSink, toCapture } from './analyticsSink.ts';

const CLIENT = { device: 'phone', browser: 'safari', os: 'ios', ref: 'search' } as const;
const EVENT = { name: 'tool_page_viewed', properties: { tool: 'merge', visit: 'new', since: 'first' } };

// The real bucketing runs; the spy only counts how often the sink asks for it.
vi.mock('./clientBuckets.ts', { spy: true });

describe('readSinkConfig', () => {
  it('is null unless both values are set and the host is https', () => {
    expect(readSinkConfig(undefined, undefined)).toBeNull();
    expect(readSinkConfig('https://e.example.test', undefined)).toBeNull();
    expect(readSinkConfig(undefined, 'k')).toBeNull();
    expect(readSinkConfig('http://e.example.test', 'k')).toBeNull();
    expect(readSinkConfig('not a url', 'k')).toBeNull();
  });

  it('keeps only the origin of the host', () => {
    expect(readSinkConfig('https://e.example.test/some/path', 'k')).toEqual({ host: 'https://e.example.test', key: 'k' });
  });
});

describe('toCapture', () => {
  it('carries the event, a page-load id and the path, nothing else', () => {
    const now = new Date('2026-11-12T10:00:00.000Z');
    expect(toCapture(EVENT, { key: 'k', id: 'abc', now, origin: 'https://pdkef.com', pathname: '/merge/', client: CLIENT })).toEqual({
      api_key: 'k',
      event: 'tool_page_viewed',
      distinct_id: 'abc',
      timestamp: '2026-11-12T10:00:00.000Z',
      properties: {
        tool: 'merge',
        visit: 'new',
        since: 'first',
        ...CLIENT,
        $process_person_profile: false,
        $current_url: 'https://pdkef.com/merge/',
        $pathname: '/merge/',
      },
    });
  });
});

describe('toCapture client buckets', () => {
  it('lets the context win over event properties', () => {
    const now = new Date('2026-11-12T10:00:00.000Z');
    const ctx = { key: 'k', id: 'abc', now, origin: 'https://pdkef.com', pathname: '/merge/', client: CLIENT };
    const capture = toCapture({ name: 'x', properties: { device: 'desktop', ref: 'direct', tool: 'merge' } }, ctx) as {
      properties: Record<string, unknown>;
    };
    expect(capture.properties).toMatchObject({ ...CLIENT, tool: 'merge' });
  });
});

describe('sendToSink', () => {
  let recorder: BeaconRecorder;
  beforeEach(() => {
    // The environment's user agent is an iPhone, and a phone's pointer is coarse.
    setScreen({ width: 390, height: 844, pointer: 'coarse', hover: 'none' });
    recorder = installBeaconRecorder();
    setReportingEnabledForTests(true);
    resetSinkForTests();
  });
  afterEach(() => {
    setReportingEnabledForTests(false);
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    recorder.restore();
  });
  const configure = () => {
    vi.stubEnv('PUBLIC_ANALYTICS_HOST', 'https://e.example.test');
    vi.stubEnv('PUBLIC_ANALYTICS_KEY', 'k');
  };
  const body = async (call: number) => (await recorder.bodies())[call] as any;

  it('does nothing when the config is unset', () => {
    expect(sendToSink(EVENT)).toBe(false);
    expect(recorder.calls).toHaveLength(0);
  });

  it('sends one text/plain capture to the host, with one id per page load', async () => {
    configure();
    expect(sendToSink(EVENT)).toBe(true);
    expect(sendToSink(EVENT)).toBe(true);
    expect(recorder.calls).toHaveLength(2);
    expect(recorder.calls[0].url).toMatch(/^https:\/\/e\.example\.test\/i\/v0\/e\/\?_=\d+$/);
    expect(recorder.calls[0].blob.type).toBe('text/plain');
    const first = await body(0);
    expect(first).toMatchObject({ event: 'tool_page_viewed', api_key: 'k', properties: { $process_person_profile: false, device: 'phone', browser: 'safari', os: 'ios', ref: 'search' } });
    expect(first.distinct_id).toBeTruthy();
    expect((await body(1)).distinct_id).toBe(first.distinct_id);
    resetSinkForTests();
    sendToSink(EVENT);
    expect((await body(2)).distinct_id).not.toBe(first.distinct_id);
  });

  it('stamps the capture with the given time, else the send time', async () => {
    configure();
    const then = new Date(Date.now() - 60_000);
    sendToSink(EVENT, then);
    sendToSink(EVENT);
    expect((await body(0)).timestamp).toBe(then.toISOString());
    expect((await body(1)).timestamp).not.toBe(then.toISOString());
  });

  it('says when each capture was sent, live or kept', async () => {
    configure();
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-02T03:00:00.000Z'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    const offline = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    sendToSink(EVENT);
    offline.mockRestore();
    vi.setSystemTime(new Date('2026-01-03T03:00:00.000Z'));
    sendToSink(EVENT);
    vi.useRealTimers();
    // The host reads the send time from the address only, in milliseconds.
    const sentAt = recorder.calls.map((call) => new URL(call.url).searchParams.get('_'));
    const later = String(Date.parse('2026-01-03T03:00:00.000Z'));
    expect(sentAt).toEqual([later, later]);
    expect([(await body(0)).timestamp, (await body(1)).timestamp]).toEqual(['2026-01-03T03:00:00.000Z', '2026-01-02T03:00:00.000Z']);
    expect(await body(1)).not.toHaveProperty('sent_at');
  });

  it.each([
    ['in the future', 60_000],
    ['over a week old', -8 * 24 * 60 * 60 * 1000],
  ])('neither sends nor keeps an event dated %s', (_, offset) => {
    configure();
    localStorage.clear();
    expect(sendToSink(EVENT, new Date(Date.now() + offset))).toBe(false);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(sendToSink(EVENT, new Date(Date.now() + offset))).toBe(false);
    expect(recorder.calls).toHaveLength(0);
    expect(localStorage).toHaveLength(0);
  });

  it('sends what one moment reports in one request, each event under its own id', async () => {
    configure();
    sendTogether(() => {
      expect(sendToSink(EVENT)).toBe(true);
      expect(sendToSink({ name: 'tool_document', properties: { stage: 'left' } }, undefined, 'a document')).toBe(true);
    });
    expect(recorder.calls).toHaveLength(1);
    expect(recorder.calls[0].url).toMatch(/^https:\/\/e\.example\.test\/batch\/\?_=\d+$/);
    expect(recorder.calls[0].blob.type).toBe('text/plain');
    expect(await body(0)).toMatchObject({ api_key: 'k', batch: [{ event: 'tool_page_viewed' }, { event: 'tool_document', distinct_id: 'a document' }] });
    sendToSink(EVENT);
    expect(await body(1)).toMatchObject({ event: 'tool_page_viewed' });
  });

  it('sends a moment with one event as usual, and nothing for an empty one', async () => {
    configure();
    sendTogether(() => {});
    expect(recorder.calls).toHaveLength(0);
    sendTogether(() => { sendToSink(EVENT); });
    expect(recorder.calls).toHaveLength(1);
    expect(await body(0)).toMatchObject({ event: 'tool_page_viewed' });
  });

  it('sends what was reported before a report failed, and the next event at once', async () => {
    configure();
    expect(() => sendTogether(() => { sendToSink(EVENT); throw new Error('no'); })).not.toThrow();
    sendToSink(EVENT);
    expect(recorder.calls).toHaveLength(2);
  });

  it('does nothing while reporting is disabled', () => {
    configure();
    setReportingEnabledForTests(false);
    expect(sendToSink(EVENT)).toBe(false);
    expect(recorder.calls).toHaveLength(0);
  });

  it('never throws when the beacon does', () => {
    configure();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a sendBeacon that throws cannot be produced on cue
    vi.spyOn(navigator, 'sendBeacon').mockImplementation(() => {
      throw new Error('boom');
    });
    expect(sendToSink(EVENT)).toBe(false);
  });

  it('computes the buckets once per page load', async () => {
    vi.mocked(clientBuckets).mockClear();
    configure();
    sendToSink(EVENT);
    sendToSink(EVENT);
    expect(clientBuckets).toHaveBeenCalledTimes(1);
    expect((await body(1)).properties.browser).toBe('safari');
  });

  it('reads nothing from the browser while unconfigured', () => {
    const ua = vi.spyOn(Navigator.prototype, 'userAgent', 'get');
    expect(sendToSink(EVENT)).toBe(false);
    expect(ua).not.toHaveBeenCalled();
    configure();
    expect(sendToSink(EVENT)).toBe(true);
    expect(ua).toHaveBeenCalled();
  });

  describe('offline', () => {
    beforeEach(() => localStorage.clear());
    const goOffline = () => {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a browser that reports it is offline cannot be put in that state on cue
      const spy = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      return () => spy.mockRestore();
    };
    const names = async () => (await recorder.bodies()).map((sent: any) => [sent.event, sent.timestamp]);
    const THEN = new Date(Date.now() - 60_000);

    it('keeps the event and sends it, with the time it happened, when the connection is back', async () => {
      configure();
      const comeOnline = goOffline();
      expect(sendToSink(EVENT, THEN)).toBe(true);
      expect(recorder.calls).toHaveLength(0);
      comeOnline();
      window.dispatchEvent(new Event('online'));
      expect(await names()).toEqual([['tool_page_viewed', THEN.toISOString()]]);
      window.dispatchEvent(new Event('online'));
      expect(recorder.calls).toHaveLength(1);
    });

    it('sends what an earlier, closed page kept, right after the next page\'s own first event', async () => {
      configure();
      const comeOnline = goOffline();
      sendToSink({ name: 'tool_result_ready', properties: { tool: 'merge' } }, THEN);
      expect(localStorage).toHaveLength(1);
      resetSinkForTests();
      comeOnline();
      sendToSink(EVENT);
      expect((await names()).map(([name]) => name)).toEqual(['tool_page_viewed', 'tool_result_ready']);
      expect((await body(0)).distinct_id).not.toBe((await body(1)).distinct_id);
    });

    it('sends what was kept after a moment sent together, too', async () => {
      configure();
      sendToSink(EVENT);
      vi.restoreAllMocks();
      sendTogether(() => { sendToSink(EVENT); sendToSink(EVENT); });
      expect(recorder.calls.map(({ url }) => new URL(url).pathname)).toEqual(['/batch/', '/i/v0/e/']);
    });

    it('gives each kept event its own id, so two tabs sending it at once count it once', async () => {
      configure();
      const comeOnline = goOffline();
      sendToSink(EVENT, THEN);
      sendToSink(EVENT, THEN);
      comeOnline();
      window.dispatchEvent(new Event('online'));
      const [a, b] = [await body(0), await body(1)];
      expect(a.uuid).toBeTruthy();
      expect(a.uuid).not.toBe(b.uuid);
    });

    it('keeps what the browser refuses to take, for the next try', async () => {
      configure();
      const comeOnline = goOffline();
      sendToSink(EVENT, THEN);
      comeOnline();
      recorder.restore();
      const refusing = installBeaconRecorder({ returns: false });
      window.dispatchEvent(new Event('online'));
      expect(refusing.calls).toHaveLength(1);
      refusing.restore();
      recorder = installBeaconRecorder();
      window.dispatchEvent(new Event('online'));
      expect(await names()).toEqual([['tool_page_viewed', THEN.toISOString()]]);
    });

    it('keeps nothing while unconfigured or disabled', () => {
      const comeOnline = goOffline();
      expect(sendToSink(EVENT)).toBe(false);
      configure();
      setReportingEnabledForTests(false);
      expect(sendToSink(EVENT)).toBe(false);
      expect(localStorage).toHaveLength(0);
      comeOnline();
    });
  });
});
