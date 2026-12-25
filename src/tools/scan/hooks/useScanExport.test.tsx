import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { newPage } from '../lib/scanPages.ts';
import { ScanWork } from '../state/scanWork.ts';
import { useScanExport } from './useScanExport.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

describe('useScanExport', () => {
  afterEach(() => { vi.mocked(reportError).mockClear(); });

  it('a failed build names the page, with the photos total size and count in bands (PDK-168)', async () => {
    const pages = [
      { ...newPage(new File([new Uint8Array(600 * 1024)], 'a.jpg', { type: 'image/jpeg' }), 'document'), guessed: true },
      { ...newPage(new File([new Uint8Array(600 * 1024)], 'b.jpg', { type: 'image/jpeg' }), 'document'), guessed: true },
    ];
    const work = new ScanWork();
    function Probe() {
      useScanExport({
        pages, failedIds: [], pageSize: 'fit', limit: 'none', customName: null, defaultName: 'scan', work,
        processed: () => Promise.reject(new Error('decode failed')),
        unmountedRef: { current: false }, bumpBuilt: () => undefined, setAnnouncement: () => undefined,
        quietPolicy: { baseMs: 0, stepMs: 0, maxMs: 0, burstWindowMs: 1 }, navigate: undefined,
      });
      return null;
    }
    const host = document.createElement('div');
    act(() => { render(<Probe />, host); });
    await waitUntil(() => expect(vi.mocked(reportError)).toHaveBeenCalled());
    const [area, reported, step] = vi.mocked(reportError).mock.calls[0];
    expect([area, step]).toEqual(['pdf_tool_run', 'prepare_scan']);
    expect(reported).toMatchObject({ name: 'ScanExportPageFailed' });
    expect(diagnosisOf(reported)?.facts).toMatchObject({ bytes: 'under_10mb', pages: '2_10', files: '2_10', page: '1', photo_bytes: 'under_1mb' });
    act(() => { render(null, host); });
  });
});
