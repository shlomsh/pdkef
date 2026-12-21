import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { englishSignMessages } from '../messages';
import { useLatestRun } from '#lib/hooks/useLatestRun.ts';
import { usePdfShare } from '#lib/output/usePdfShare.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { SignExportStalled } from '../lib/signExportStalled.ts';
import { runSignExport } from '../lib/runSignExport.ts';
import { useSignExport } from './useSignExport.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });
vi.mock('../lib/runSignExport.ts', { spy: true });

const file = new File([new Uint8Array(10)], 'form.pdf', { type: 'application/pdf' });

describe('useSignExport stall watch (PDK-168)', () => {
  let root: HTMLElement;
  let api: ReturnType<typeof useSignExport>;
  function Probe() {
    const exportRun = useLatestRun(() => [file]);
    api = useSignExport({
      file, fileBytesRef: { current: new ArrayBuffer(10) }, elements: [], numPages: 3, exportRun,
      activeExportSpeculativeRef: { current: false }, documentRevisionRef: { current: 0 }, preparedExportRef: { current: null },
      signedExport: null, share: usePdfShare(), lifecycleDispatch: vi.fn(), setAnnouncement: vi.fn(), messages: englishSignMessages,
    });
    return null;
  }
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(reportError).mockClear();
    root = document.createElement('div');
    act(() => render(<Probe />, root));
  });
  afterEach(() => { act(() => render(null, root)); vi.useRealTimers(); });

  const stalls = () => vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'stall_export');
  /** A run the test settles by hand. */
  function hang() {
    let settle: () => void = () => {};
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a signing run that hangs until the test lets it go
    vi.mocked(runSignExport).mockImplementationOnce(() => new Promise<void>((res) => { settle = res; }));
    return () => settle();
  }
  const past = () => act(async () => { await vi.advanceTimersByTimeAsync(120_000); });

  it('reports an export that never settles, once, after 60 s, with its facts', async () => {
    hang();
    act(() => { void api.runExport(() => {}); });
    await act(async () => { await vi.advanceTimersByTimeAsync(59_999); });
    expect(stalls()).toHaveLength(0);
    await past();
    expect(stalls()).toHaveLength(1);
    expect(stalls()[0]![0]).toBe('sign_export');
    expect(stalls()[0]![1]).toBeInstanceOf(SignExportStalled);
    expect((stalls()[0]![1] as Error).name).toBe('SignExportStalled');
    expect(diagnosisOf(stalls()[0]![1] as Error)?.facts).toMatchObject({ limit_ms: 60_000, bytes: 'under_1mb', pages: '2_10', marks: 0 });
  });

  it('reports nothing for a background export', async () => {
    hang();
    act(() => { void api.runExport(() => {}, { speculative: true }); });
    await past();
    expect(stalls()).toHaveLength(0);
  });

  it('reports nothing for an export that settles', async () => {
    const settle = hang();
    act(() => { void api.runExport(() => {}); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); settle(); await vi.advanceTimersByTimeAsync(1000); });
    await past();
    expect(stalls()).toHaveLength(0);
  });

  it('reports a hand-off whose file cannot be read back, and shows the failed state', async () => {
    const lifecycleDispatch = vi.fn();
    const unreadable = new Blob(['pdf']);
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's Blob always reads; a failing read needs a stand-in
    unreadable.arrayBuffer = () => Promise.reject(new Error('read failed'));
    function Handoff() {
      const exportRun = useLatestRun(() => [file]);
      api = useSignExport({
        file, fileBytesRef: { current: new ArrayBuffer(10) }, elements: [], numPages: 1, exportRun,
        activeExportSpeculativeRef: { current: false }, documentRevisionRef: { current: 0 },
        preparedExportRef: { current: { blob: unreadable, name: 'signed_form.pdf', revision: 0 } },
        signedExport: null, share: usePdfShare(), lifecycleDispatch, setAnnouncement: vi.fn(), messages: englishSignMessages,
      });
      return null;
    }
    act(() => render(<Handoff />, root));
    await act(async () => { await api.requestHandoff('compress'); });
    const read = vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'read_handoff_bytes');
    expect(read).toHaveLength(1);
    expect(read[0]![0]).toBe('sign_export');
    expect(lifecycleDispatch).toHaveBeenCalledWith({ type: 'HANDOFF_FAILED' });
  });
});
