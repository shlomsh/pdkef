import { render } from 'preact';
import { useReducer } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useRedactExport from './useRedactExport.ts';
import { redactImage } from '../lib/redactImage.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { redactReducer, type RedactAction } from '../state/redactState.ts';
import { initialRedactStateFromPreferences } from '../lib/initialRedactState.ts';

vi.mock('../lib/redactImage.ts', { spy: true });
vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });

const box = { id: 'b1', type: 'blackout' as const, pageIndex: 0, left: 10, top: 10, width: 20, height: 20 };
const bytes = new Uint8Array([137, 80, 78, 71]).buffer;

function setVisibility(state: 'hidden' | 'visible') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('useRedactExport stall watchdog (PDK-146)', () => {
  let container: HTMLElement;
  let api: ReturnType<typeof useRedactExport>;
  let dispatchAction: (action: RedactAction) => void = () => {};

  function Probe() {
    const [state, dispatch] = useReducer(redactReducer, undefined, initialRedactStateFromPreferences);
    dispatchAction = dispatch;
    api = useRedactExport({ pageLimit: 1024 ** 3, state, dispatch, setAnnouncement: () => {}, setNeedsUnlock: () => {}, getFileBytes: () => bytes });
    return null;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(reportError).mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
    act(() => render(<Probe />, container));
    act(() => dispatchAction({
      type: 'FILE_INITIALIZED',
      file: new File(['x'], 'photo.png', { type: 'image/png' }),
      restored: false,
      elements: [box],
      past: [],
      carried: undefined,
      brush: { mode: 'box', size: 12 },
      activeColor: '#ffffff',
      activeBlurStrength: 0.3,
    }));
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    vi.useRealTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
    delete (document as { visibilityState?: unknown }).visibilityState;
  });

  const stalls = () => vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'stall_export');
  const pastDeadline = () => act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
  /** A redactImage whose result the test releases by hand. */
  function hang() {
    let release: (blob: Blob) => void = () => {};
    let fail: (err: Error) => void = () => {};
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a run that hangs or fails on demand; jsdom cannot decode a picture
    vi.mocked(redactImage).mockImplementationOnce(() => new Promise<Blob>((res, rej) => { release = res; fail = rej; }));
    return { release: (b = new Blob(['p'])) => release(b), fail: (e = new Error('boom')) => fail(e) };
  }

  it('reports a run that never finishes, once, after 60 s, under redact', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(59_999); });
    expect(stalls()).toHaveLength(0);
    await pastDeadline();
    expect(stalls()).toHaveLength(1);
    expect(stalls()[0]![0]).toBe('redact');
    expect((stalls()[0]![1] as Error).name).toBe('RedactExportStalled');
  });

  it('says in the report where the run was, how far, and what it was working on', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await pastDeadline();
    const facts = diagnosisOf(stalls()[0]![1] as Error)?.facts;
    expect(Object.keys(facts ?? {})).toEqual(['limit_ms', 'bytes', 'pages', 'elapsed_ms', 'away_ms', 'phase', 'progress_pct', 'silent_ms', 'covered_pages', 'elements', 'pictures']);
    expect(facts).toMatchObject({ phase: 'pages', progress_pct: 0, pages: '1', covered_pages: '1', bytes: 'under_1mb', elements: 1, away_ms: 0, pictures: false });
  });

  it('reports nothing while the tab is hidden, and only after 60 s of visible time', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    setVisibility('hidden');
    await act(async () => { await vi.advanceTimersByTimeAsync(190_000); });
    expect(stalls()).toHaveLength(0);
    setVisibility('visible');
    await act(async () => { await vi.advanceTimersByTimeAsync(49_999); });
    expect(stalls()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(stalls()).toHaveLength(1);
    const facts = diagnosisOf(stalls()[0]![1] as Error)?.facts;
    expect(Number(facts?.away_ms)).toBeGreaterThan(189_000);
    expect(Number(facts?.away_ms)).toBeLessThan(191_000);
  });

  it('reports nothing for a run that finishes', async () => {
    const h = hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(redactImage).toHaveBeenCalled();
    await act(async () => { h.release(); await vi.advanceTimersByTimeAsync(1000); });
    await pastDeadline();
    expect(stalls()).toHaveLength(0);
  });

  it('reports nothing for a run that fails', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: silences the export's own console.error of the failure under test
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const h = hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(redactImage).toHaveBeenCalled();
    await act(async () => { h.fail(); await vi.advanceTimersByTimeAsync(1000); });
    await pastDeadline();
    expect(stalls()).toHaveLength(0);
  });

  it('reports nothing for a run the document moved on from', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    act(() => dispatchAction({ type: 'FILE_INITIALIZED', file: new File(['y'], 'other.png', { type: 'image/png' }), restored: false, elements: [box], past: [], carried: undefined, brush: { mode: 'box', size: 12 }, activeColor: '#ffffff', activeBlurStrength: 0.3 }));
    await pastDeadline();
    expect(stalls()).toHaveLength(0);
  });

  it('lets only the newest of two runs report', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    expect(stalls(), 'the first run was superseded 30 s in').toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(stalls()).toHaveLength(1);
  });

  it('keeps the newest run watched when a superseded run settles first', async () => {
    const a = hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    await act(async () => { a.release(); await vi.advanceTimersByTimeAsync(1000); });
    await pastDeadline();
    expect(stalls(), 'the second run never settled').toHaveLength(1);
  });

  it('reports nothing when the component unmounts mid-run', async () => {
    hang();
    act(() => { void api.handleSavePdf('handoff' as 'download'); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    act(() => render(null, container));
    await pastDeadline();
    expect(stalls()).toHaveLength(0);
  });
});
