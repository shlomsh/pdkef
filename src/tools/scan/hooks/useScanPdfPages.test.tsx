import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushBeforeUpdateReload, setReloadPending } from '#lib/appUpdate/updateHolds.ts';
import { peekHandoff } from '#lib/drafts/draftStore.ts';
import { pdfSheets } from '../lib/pdfSheets.ts';
import { ScanWork } from '../state/scanWork.ts';
import { installToolHarness } from '../../../test/harness/toolHarness.ts';
import { CHUNK_FAILURE_EVENT } from '#lib/app/chunkFailureHandoff.ts';
import { useScanPdfPages } from './useScanPdfPages.ts';

vi.mock('../lib/pdfSheets.ts', { spy: true });

// MEM-44: the PDF engine chunk failing to load with no connection is not a damaged PDF.
/** A sheet reader that gives no sheet: it runs `start`, which may throw, when the first one is asked for. */
async function* noSheets(start: () => void): AsyncGenerator<never> {
  start();
  yield* [];
}

describe('useScanPdfPages: the PDF engine could not be fetched', () => {
  let host: HTMLElement | null = null;
  afterEach(() => {
    if (host) { act(() => render(null, host!)); host.remove(); host = null; }
    vi.mocked(pdfSheets).mockReset();
  });

  async function open(online: boolean, target?: EventTarget, failure: Error = new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js'), names = ['a.pdf']) {
    const harness = installToolHarness();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the engine chunk fails only when the network is gone, which jsdom cannot show.
    vi.mocked(pdfSheets).mockImplementation(() => noSheets(() => { throw failure; }));
    const skipped = vi.fn();
    let add!: (pdfs: File[]) => Promise<void>;
    const work = new ScanWork();
    function Host() {
      add = useScanPdfPages({ work, unmountedRef: { current: false }, setPages: vi.fn(), dispatch: vi.fn(), skipped, inspect: vi.fn(), isOnline: () => online, chunkFailureTarget: target });
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    await act(async () => { await add(names.map((n) => new File(['x'], n, { type: 'application/pdf' }))); });
    await harness.flush();
    const reports = harness.reports();
    harness.restore();
    return { skipped, reports, opened: vi.mocked(pdfSheets).mock.calls.length };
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

  describe('a stale-build chunk failure (PDK-134)', () => {
    const listening = (prevent: boolean) => {
      const target = new EventTarget();
      let heard = 0;
      target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { heard++; if (prevent) e.preventDefault(); });
      return { target, heard: () => heard };
    };
    const damaged = new Error('Invalid PDF structure');

    it('handed over and taken: no skipped notice, no report, the loop stops', async () => {
      const { target, heard } = listening(true);
      const { skipped, reports, opened } = await open(true, target, undefined, ['a.pdf', 'b.pdf']);
      expect(heard()).toBe(1);
      expect(skipped).not.toHaveBeenCalled();
      expect(reports).toEqual([]);
      expect(opened).toBe(1);
    });

    it('handed over and declined: the could-not-be-opened skip and a report, as before', async () => {
      const { target, heard } = listening(false);
      const { skipped, reports } = await open(true, target);
      expect(heard()).toBe(1);
      expect(skipped).toHaveBeenCalledWith([{ name: 'a.pdf', reason: 'pdf' }]);
      expect(reports).toMatchObject([{ area: 'pdf_tool_run', step: 'scan_open_pdf' }]);
    });

    it('a damaged file online: as before, the listener is not called', async () => {
      const { target, heard } = listening(true);
      const { skipped, reports } = await open(true, target, damaged);
      expect(heard()).toBe(0);
      expect(skipped).toHaveBeenCalledWith([{ name: 'a.pdf', reason: 'pdf' }]);
      expect(reports).toMatchObject([{ step: 'scan_open_pdf' }]);
    });

    it('offline: skipped as offline, the listener is not called', async () => {
      const { target, heard } = listening(true);
      const { skipped, reports } = await open(false, target);
      expect(heard()).toBe(0);
      expect(skipped).toHaveBeenCalledWith([{ name: 'a.pdf', reason: 'offline' }]);
      expect(reports).toEqual([]);
    });
  });
});

describe('useScanPdfPages: an abort stops the whole import', () => {
  it('does not open the second PDF after the first aborts', async () => {
    const harness = installToolHarness();
    const opened: string[] = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a sheet reader that aborts mid-import needs a real PDF engine otherwise.
    vi.mocked(pdfSheets).mockImplementation((pdf: File) => noSheets(() => {
      opened.push(pdf.name);
      throw new DOMException('aborted', 'AbortError');
    }));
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

// PDK-158: a picked PDF lives only in the import's argument until its sheets are pages.
describe('useScanPdfPages: a PDF carried through a chunk-failure reload (PDK-158)', () => {
  beforeEach(() => {
    setReloadPending(false);
    globalThis.indexedDB = new IDBFactory();
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(() => {
    setReloadPending(false);
    vi.mocked(pdfSheets).mockReset();
  });

  async function importPdf(fail: boolean) {
    const target = new EventTarget();
    // What chunkReload does: take the event and mark the reload pending.
    target.addEventListener(CHUNK_FAILURE_EVENT, (e) => { e.preventDefault(); setReloadPending(true); });
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: the sheet reader's chunk fails only on a stale build, which jsdom cannot show.
    vi.mocked(pdfSheets).mockImplementation(() => noSheets(() => {
      if (fail) throw new TypeError('Failed to fetch dynamically imported module: https://pdkef.com/_astro/pdf.js');
    }));
    let add!: (pdfs: File[]) => Promise<void>;
    const work = new ScanWork();
    const host = document.createElement('div');
    function Host() {
      add = useScanPdfPages({ work, unmountedRef: { current: false }, setPages: vi.fn(), dispatch: vi.fn(), skipped: vi.fn(), inspect: vi.fn(), isOnline: () => true, chunkFailureTarget: target });
      return null;
    }
    act(() => render(<Host />, host));
    await act(async () => { await add([new File(['%PDF-1.7 x'], 'notes.pdf', { type: 'application/pdf' })]); });
    await flushBeforeUpdateReload();
    act(() => render(null, host));
  }

  it('a chunk failure while a PDF imports carries it through the reload (PDK-158)', async () => {
    await importPdf(true);
    const record = await peekHandoff('scan-to-pdf');
    expect(record).toMatchObject({ unopened: true });
    expect((record as { files?: { fileName: string }[] }).files?.map((f) => f.fileName)).toEqual(['notes.pdf']);
  });

  it('a PDF whose import finished is not carried', async () => {
    await importPdf(false);
    expect(await peekHandoff('scan-to-pdf')).toBeNull();
  });
});
