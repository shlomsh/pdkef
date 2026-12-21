import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { diagnosisOf } from '#lib/telemetry/diagnosedError.ts';
import { HighlightExportStalled } from '../lib/export/highlightExportStalled.ts';
import { exportHighlighted } from '../lib/export/highlightedPdf.ts';
import { useHighlightOutput } from './useHighlightOutput.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });
vi.mock('../lib/export/highlightedPdf.ts', { spy: true });

const file = new File([new Uint8Array(10)], 'book.pdf', { type: 'application/pdf' });

describe('useHighlightOutput stall watch (PDK-168)', () => {
  let root: HTMLElement;
  let api: ReturnType<typeof useHighlightOutput>;
  function Probe() {
    api = useHighlightOutput(file, 0, { bytes: () => new ArrayBuffer(10), pages: 3, elements: [], pageTurns: {} }, () => {});
    return null;
  }
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(reportError).mockClear();
    root = document.createElement('div');
    act(() => render(<Probe />, root));
  });
  afterEach(() => { act(() => render(null, root)); vi.useRealTimers(); });

  const stalls = () => vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'stall_export_highlighted');
  function hang() {
    let settle: () => void = () => {};
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: an export that hangs until the test lets it go
    vi.mocked(exportHighlighted).mockImplementationOnce(() => new Promise((res) => { settle = () => res(new Uint8Array([1])); }));
    return () => settle();
  }
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it('reports a download that never finishes, once, after 60 s, with its facts', async () => {
    hang();
    act(() => { void api.download(); });
    await advance(59_999);
    expect(stalls()).toHaveLength(0);
    await advance(120_000);
    expect(stalls()).toHaveLength(1);
    expect(stalls()[0]![0]).toBe('pdf_tool_run');
    expect(stalls()[0]![1]).toBeInstanceOf(HighlightExportStalled);
    expect((stalls()[0]![1] as Error).name).toBe('HighlightExportStalled');
    expect(diagnosisOf(stalls()[0]![1] as Error)?.facts).toMatchObject({ limit_ms: 60_000, bytes: 'under_1mb', pages: '2_10', marks: 0 });
  });

  it('reports nothing for a download that finishes', async () => {
    const settle = hang();
    act(() => { void api.download(); });
    await advance(1000);
    settle();
    await advance(1000);
    await advance(120_000);
    expect(stalls()).toHaveLength(0);
  });
});
