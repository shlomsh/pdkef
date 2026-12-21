import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { deviceLimits } from '#lib/telemetry/deviceLimits.ts';
import { resetEnvironmentForTest } from '#lib/telemetry/environmentSteps.ts';
import { recentSteps, resetStepsForTest } from '#lib/telemetry/stepDiary.ts';
import { EMPTY_MODEL, toEntry } from '../lib/mergeModel.ts';
import { useMergeFiles } from './useMergeFiles.ts';

describe('useMergeFiles', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) { act(() => render(null, host!)); host.remove(); host = null; }
  });

  it('keeps inspectEntry (and so onDraftRestore) the same function across renders when no isOnline is passed', () => {
    const seen: unknown[] = [];
    const props = { model: EMPTY_MODEL, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    function Host() {
      seen.push(useMergeFiles(props).inspectEntry);
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    act(() => render(<Host />, host!));
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(new Set(seen).size).toBe(1);
  });

  it('once a file is read, a later report knows the device and whether the connection dropped (PDK-169)', async () => {
    resetEnvironmentForTest();
    resetStepsForTest();
    const props = { model: EMPTY_MODEL, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    let api!: ReturnType<typeof useMergeFiles>;
    function Host() {
      api = useMergeFiles(props);
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's user agent names no browser version
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone) Version/27.1 Safari/604.1');
    await api.inspectEntry(toEntry(new File(['x'], 'a.pdf', { type: 'application/pdf' })));
    window.dispatchEvent(new Event('offline'));
    expect(deviceLimits.browser_version).toBe(27);
    expect(recentSteps()).toContain('net_off');
    vi.restoreAllMocks();
  });
});
