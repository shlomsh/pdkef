import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pdfSheets } from '../lib/pdfSheets.ts';
import { ScanWork } from '../state/scanWork.ts';
import { installToolHarness } from '../../../test/harness/toolHarness.ts';
import { useScanPdfPages } from './useScanPdfPages.ts';

vi.mock('../lib/pdfSheets.ts', { spy: true });

// MEM-44: the PDF engine chunk failing to load with no connection is not a damaged PDF.
describe('useScanPdfPages: the PDF engine could not be fetched', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) { act(() => render(null, host!)); host.remove(); host = null; }
    vi.mocked(pdfSheets).mockReset();
  });

  async function open(online: boolean) {
    const harness = installToolHarness();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
    vi.mocked(pdfSheets).mockImplementation(() => (async function* () {
      throw new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    })());
    const skipped = vi.fn();
    let add!: (pdfs: File[]) => Promise<void>;
    const work = new ScanWork();
    function Host() {
      add = useScanPdfPages({ work, unmountedRef: { current: false }, setPages: vi.fn(), dispatch: vi.fn(), skipped, inspect: vi.fn(), isOnline: () => online });
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    await act(async () => { await add([new File(['x'], 'a.pdf', { type: 'application/pdf' })]); });
    await harness.flush();
    const reports = harness.reports();
    harness.restore();
    return { skipped, reports };
  }

  it('offline: skips it as offline and reports nothing', async () => {
    const { skipped, reports } = await open(false);
    expect(skipped).toHaveBeenCalledWith([{ name: 'a.pdf', reason: 'offline' }]);
    expect(reports).toEqual([]);
  });

  it('online: the same failure is the could-not-be-opened skip and is reported', async () => {
    const { skipped, reports } = await open(true);
    expect(skipped).toHaveBeenCalledWith([{ name: 'a.pdf', reason: 'pdf' }]);
    expect(reports).toMatchObject([{ area: 'pdf_tool_run', step: 'scan_open_pdf' }]);
  });
});

describe('useScanPdfPages: an abort stops the whole import', () => {
  it('does not open the second PDF after the first aborts', async () => {
    const harness = installToolHarness();
    const opened: string[] = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a sheet reader that aborts mid-import needs a real PDF engine otherwise.
    vi.mocked(pdfSheets).mockImplementation((pdf: File) => (async function* () {
      opened.push(pdf.name);
      throw new DOMException('aborted', 'AbortError');
    })());
    let add!: (pdfs: File[]) => Promise<void>;
    const work = new ScanWork();
    const host = document.createElement('div');
    function Host() {
      add = useScanPdfPages({ work, unmountedRef: { current: false }, setPages: vi.fn(), dispatch: vi.fn(), skipped: vi.fn(), inspect: vi.fn(), isOnline: () => true });
      return null;
    }
    act(() => render(<Host />, host));
    await act(async () => { await add([new File(['x'], 'a.pdf'), new File(['y'], 'b.pdf')]); });
    harness.restore();
    act(() => render(null, host));
    vi.mocked(pdfSheets).mockReset();
    expect(opened).toEqual(['a.pdf']);
  });
});
