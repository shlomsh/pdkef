import { render } from 'preact';
import { act } from 'preact/test-utils';
import { PDFDocument } from '@cantoo/pdf-lib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetEnvironmentForTest } from '#lib/telemetry/environmentSteps.ts';
import { recentSteps, resetStepsForTest } from '#lib/telemetry/stepDiary.ts';
import { EMPTY_MODEL, toEntry, type Model } from '../lib/mergeModel.ts';
import { useMergeFiles } from './useMergeFiles.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { drainPromises } from '../../../test/support/drainPromises.ts';
import { waitUntil } from '../../../test/support/waitUntil.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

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
    await api.inspectEntry(toEntry(new File(['x'], 'a.pdf', { type: 'application/pdf' })));
    window.dispatchEvent(new Event('offline'));
    expect(recentSteps()).toContain('net_off');
    vi.restoreAllMocks();
  });

  it('reports a file it cannot read when it is added once, however often it is inspected', async () => {
    vi.mocked(reportError).mockClear();
    const gone = new (class extends File {
      override arrayBuffer(): Promise<ArrayBuffer> { return Promise.reject(new DOMException('x', 'NotFoundError')); }
    })(['x'], 'gone.pdf', { type: 'application/pdf' });
    const entry = toEntry(gone);
    const props = { model: { ...EMPTY_MODEL, entries: [entry] }, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    let api!: ReturnType<typeof useMergeFiles>;
    function Host() {
      api = useMergeFiles(props);
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    await api.inspectEntry(entry);
    await api.inspectEntry(entry);
    await waitUntil(() => vi.mocked(reportError).mock.calls.length > 0);
    await drainPromises();
    expect(vi.mocked(reportError)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0][2]).toBe('merge_source_gone');
    expect(props.amendModel).toHaveBeenCalled();
  });

  it('lands the counts of files added together in one update, not one redraw a file (PDK-292)', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([100, 100]);
    const bytes = await doc.save();
    // Each read ends in a turn of its own, as files of different sizes do.
    const readAfter = (turns: number) => new (class extends File {
      override async arrayBuffer(): Promise<ArrayBuffer> {
        for (let i = 0; i < turns * 20; i += 1) await new Promise((resolve) => { setImmediate(resolve); });
        return super.arrayBuffer();
      }
    })([bytes as BlobPart], `${turns}.pdf`, { type: 'application/pdf' });
    const entries = Array.from({ length: 12 }, (_, i) => toEntry(readAfter(i)));
    let model: Model = { ...EMPTY_MODEL, entries };
    let api!: ReturnType<typeof useMergeFiles>;
    // Updates made in one turn draw once, so the turns are the redraws.
    let turns = 0;
    let inTurn = false;
    const amendModel = (update: (m: Model) => Model) => {
      model = update(model);
      if (inTurn) return;
      inTurn = true;
      turns += 1;
      queueMicrotask(() => { inTurn = false; });
    };
    const props = { commitModel: vi.fn(), amendModel, dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
    function Host() {
      api = useMergeFiles({ model, ...props });
      return null;
    }
    host = document.createElement('div');
    act(() => render(<Host />, host!));
    await Promise.all(entries.map((entry) => api.inspectEntry(entry)));
    expect(model.plan).toHaveLength(12); // the promise waits for the pages to land
    expect(turns).toBeLessThan(6);
  });

  describe('what a report says about an added file', () => {
    const mountWith = (entry: ReturnType<typeof toEntry>) => {
      const props = { model: { ...EMPTY_MODEL, entries: [entry] }, commitModel: vi.fn(), amendModel: vi.fn(), dispatch: vi.fn(), announce: vi.fn(), takeDropPosition: () => ({ fileIndex: 0, planIndex: 0 }), t: {} as never };
      let api!: ReturnType<typeof useMergeFiles>;
      function Host() {
        api = useMergeFiles(props);
        return null;
      }
      host = document.createElement('div');
      act(() => render(<Host />, host!));
      return api;
    };
    const reported = (step: string) => vi.mocked(reportError).mock.calls.find(([, , where]) => where === step)?.[1];

    it('names a file that cannot be parsed, with its size, place and kind', async () => {
      vi.mocked(reportError).mockClear();
      const entry = toEntry(new File(['%PDF-1.4 not really'], 'broken.pdf', { type: 'application/pdf' }));
      await mountWith(entry).inspectEntry(entry);
      expect(reported('inspect_pdf')?.name).toBe('PdfPageListLost');
      expect(diagnosisOf(reported('inspect_pdf'))?.facts).toMatchObject({ bytes: 'under_1mb', kind: 'pdf', file_index: 0, files: '1', job: 'MergeAddFile' });
    });

    it('reports a read that does not answer, saying it was still reading', async () => {
      vi.mocked(reportError).mockClear();
      vi.useFakeTimers();
      try {
        const stuck = new (class extends File {
          override arrayBuffer(): Promise<ArrayBuffer> { return new Promise(() => {}); }
        })(['x'], 'cloud.pdf', { type: 'application/pdf' });
        const entry = toEntry(stuck);
        void mountWith(entry).inspectEntry(entry);
        await vi.advanceTimersByTimeAsync(31_000);
        expect(reported('stall_add_file')?.name).toBe('MergeAddFileStalled');
        expect(diagnosisOf(reported('stall_add_file'))?.facts).toMatchObject({ stage: 'read' });
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
