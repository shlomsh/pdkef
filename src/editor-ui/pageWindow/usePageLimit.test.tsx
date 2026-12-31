import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { onReportedError, reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import usePageLimit from './usePageLimit.ts';

const MB = 1024 ** 2;

describe('usePageLimit', () => {
  let host: HTMLElement;
  let limit: number;
  beforeEach(() => {
    most = 0;
    localStorage.clear();
    sessionStorage.clear();
    host = document.createElement('div');
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    act(() => render(null, host));
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  let most = 0;
  let grew = () => {};
  const kept = { most: () => most, follow: (onMore: () => void) => { grew = onMore; return () => { grew = () => {}; }; } };
  function Probe({ working }: { working: boolean }) {
    ({ limit } = usePageLimit({ tool: 'redact', working, memoryGb: 8, kept }));
    return null;
  }
  const show = (working = true) => act(() => render(<Probe working={working} />, host));
  const visit = () => { act(() => render(null, host)); show(); };
  const trouble = () => act(() => reportError('redact', documentFailed('RedactExport', new RangeError('Array buffer allocation failed'), { bytes: 'unknown', pages: 'unknown' }), 'export'));
  const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const hide = (state: 'hidden' | 'visible') => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's tab is always visible.
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
    document.dispatchEvent(new Event('visibilitychange'));
  };

  it('starts a computer whose browser does not say its memory at 1 GB, and an iPad that says it is a Mac at half', () => {
    function Bare() {
      ({ limit } = usePageLimit({ tool: 'redact', working: true }));
      return null;
    }
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the browser and its touch screen are the device's, not the test's.
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    act(() => render(<Bare />, host));
    expect(limit).toBe(1024 * MB);
    act(() => render(null, host));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the browser and its touch screen are the device's, not the test's.
    vi.stubGlobal('navigator', { userAgent: navigator.userAgent, platform: 'MacIntel', maxTouchPoints: 5 });
    act(() => render(<Bare />, host));
    expect(limit).toBe(512 * MB);
  });

  it('is lowered at once by any failure that says the device is short of room, and a reload keeps it', () => {
    show();
    expect(limit).toBe(1024 * MB);
    trouble();
    expect(limit).toBe(512 * MB);
    visit();
    expect(limit).toBe(512 * MB);
  });

  it('stays for a failure that is the file\'s own', () => {
    show();
    act(() => reportError('redact', documentFailed('RedactExport', new Error('bad stream'), { bytes: 'unknown', pages: 'unknown' }), 'export'));
    expect(limit).toBe(1024 * MB);
  });

  it('counts failures that come together as one, and a later one again', () => {
    show();
    trouble();
    trouble();
    expect(limit).toBe(512 * MB);
    later(60_000);
    trouble();
    expect(limit).toBe(256 * MB);
  });

  it('is lowered for this visit even when storage is blocked', () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: blocked storage is a browser setting a test cannot turn on.
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: blocked storage is a browser setting a test cannot turn on.
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    show();
    trouble();
    expect(limit).toBe(512 * MB);
    later(60_000);
    trouble();
    expect(limit).toBe(256 * MB);
  });

  describe('a tab the browser killed while a file was open', () => {
    it.each([[true, 'RedactTabKilledWhileSaving'], [false, 'RedactTabKilled']])('is reported by name, saving %s', (saving, name) => {
      function Busy() {
        ({ limit } = usePageLimit({ tool: 'redact', working: true, saving, bytes: 5_000_000, pages: 12, memoryGb: 8 }));
        return null;
      }
      act(() => render(<Busy />, host));
      const left = { ...sessionStorage };
      act(() => render(null, host));
      for (const [key, value] of Object.entries(left)) sessionStorage.setItem(key, value as string);
      const reported: Error[] = [];
      const stop = onReportedError((error) => reported.push(error as Error));
      act(() => render(<Busy />, host));
      stop();
      expect(reported.map((error) => error.name)).toEqual([name]);
      expect(diagnosisOf(reported[0])?.facts).toMatchObject({ bytes: 'under_10mb', pages: '11_20', limit_mb: 512 });
    });

    it.each([
      ['redact', 'pdf-toolkit:redact-working:v1', 'RedactTabKilled'],
      ['highlight', 'pdf-toolkit:highlight-working:v1', 'HighlightTabKilled'],
    ] as const)('keeps the note for %s under its own key and name', (tool, key, name) => {
      function Tool() {
        ({ limit } = usePageLimit({ tool, working: true, memoryGb: 8 }));
        return null;
      }
      act(() => render(<Tool />, host));
      expect(Object.keys({ ...sessionStorage })).toEqual([key]);
      const left = sessionStorage.getItem(key)!;
      act(() => render(null, host));
      sessionStorage.setItem(key, left);
      const reported: Error[] = [];
      const stop = onReportedError((error) => reported.push(error as Error));
      act(() => render(<Tool />, host));
      stop();
      expect(reported.map((error) => error.name)).toEqual([name]);
    });

    /** The tab goes away with no event at all, as a killed one does: its notes stay as they are. */
    const killed = () => {
      const left = { ...sessionStorage };
      act(() => render(null, host));
      for (const [key, value] of Object.entries(left)) sessionStorage.setItem(key, value as string);
    };

    it('says how the page was loaded', () => {
      show();
      killed();
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom has no navigation entry.
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'back_forward' } as unknown as PerformanceEntry]);
      const reported: Error[] = [];
      const stop = onReportedError((error) => reported.push(error as Error));
      show();
      stop();
      expect(diagnosisOf(reported[0])?.facts).toMatchObject({ nav: 'back_forward' });
    });

    it('says how much room was taken beside the pages, however late', () => {
      show();
      most = 30 * MB;
      grew();
      killed();
      const reported: Error[] = [];
      const stop = onReportedError((error) => reported.push(error as Error));
      show();
      stop();
      expect(diagnosisOf(reported[0])?.facts).toMatchObject({ kept_bytes: 'under_50mb' });
    });

    it('counts once, on the next visit', () => {
      show();
      killed();
      show();
      expect(limit).toBe(512 * MB);
      visit();
      expect(limit).toBe(512 * MB);
    });

    it('takes trouble straight after as the same cause', () => {
      show();
      killed();
      show();
      trouble();
      expect(limit).toBe(512 * MB);
    });

    it('does not count a tab that was closed, reloaded, or killed in the background', () => {
      show();
      window.dispatchEvent(new Event('pagehide'));
      killed();
      show();
      expect(limit, 'closed or reloaded').toBe(1024 * MB);
      hide('hidden');
      killed();
      show();
      expect(limit, 'in the background').toBe(1024 * MB);
    });

    it('counts one killed after it came back to the front', () => {
      show();
      hide('hidden');
      hide('visible');
      killed();
      show();
      expect(limit).toBe(512 * MB);
    });

    describe('a copied tab, which starts with a copy of the note', () => {
      /** The person copies the tab: the copy has its notes as they are now, and the first goes behind it. */
      const copied = () => {
        const notes = { ...sessionStorage };
        hide('hidden');
        act(() => render(null, host));
        for (const [key, value] of Object.entries(notes)) sessionStorage.setItem(key, value as string);
        hide('visible');
      };
      const namesReported = (start: () => void) => {
        const names: string[] = [];
        const stop = onReportedError((error) => names.push((error as Error).name));
        start();
        stop();
        return names;
      };

      it('is no killed tab: nothing is reported and the limit stays', () => {
        show();
        copied();
        expect(namesReported(() => show())).toEqual([]);
        expect(limit).toBe(1024 * MB);
        expect(localStorage.getItem('pdf-toolkit:redact-page-limit:v1')).toBeNull();
      });

      it('is none either when the first one was closed since', () => {
        show();
        const notes = { ...sessionStorage };
        hide('hidden');
        window.dispatchEvent(new Event('pagehide'));
        act(() => render(null, host));
        for (const [key, value] of Object.entries(notes)) sessionStorage.setItem(key, value as string);
        hide('visible');
        expect(namesReported(() => show())).toEqual([]);
      });

      it('is still counted when it is killed itself', () => {
        show();
        copied();
        show();
        killed();
        expect(namesReported(() => show())).toEqual(['RedactTabKilled']);
        expect(limit).toBe(512 * MB);
      });

      it('leaves the first one counted when that is killed later, back in front', () => {
        show();
        hide('hidden');
        hide('visible');
        killed();
        expect(namesReported(() => show())).toEqual(['RedactTabKilled']);
      });
    });

    it('does not count a tab with no file open', () => {
      show(false);
      killed();
      show();
      expect(limit).toBe(1024 * MB);
    });
  });
});
