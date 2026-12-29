import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BasePdfTool from './BasePdfTool.tsx';
import { reportError } from '#lib/telemetry/errorReport.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });
vi.mock('#lib/telemetry/productAnalytics.ts', { spy: true });

describe('BasePdfTool run watchdog (PDK-146)', () => {
  let container: HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(reportError).mockClear();
    container = document.createElement('div');
    document.body.appendChild(container);
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    vi.useRealTimers();
  });

  const show = (status: string | undefined) => act(() => render(
    <BasePdfTool hasFiles onFilesAdded={vi.fn()} analytics={{ tool: 'merge', status }} />, container));

  it('reports a run stuck in processing once, after 60 s', () => {
    show('processing');
    act(() => { vi.advanceTimersByTime(59_999); });
    expect(reportError).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(1); });
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0]!;
    expect(area).toBe('pdf_tool_run');
    expect(step).toBe('stall_run');
    expect((error as Error).name).toBe('ToolRunStalled');
  });

  it('says how big the job was when the tool knows', () => {
    act(() => render(
      <BasePdfTool hasFiles onFilesAdded={vi.fn()} analytics={{ tool: 'merge', status: 'processing', size: { bytes: 5_000_000, pages: 120, files: 12 } }} />, container));
    act(() => { vi.advanceTimersByTime(60_000); });
    const error = vi.mocked(reportError).mock.calls[0]![1] as unknown as { facts: Record<string, unknown> };
    expect(error.facts).toMatchObject({ bytes: 'under_10mb', pages: '51_200', files: '11_20' });
  });

  it('reports a run stuck in converting', () => {
    show('converting');
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it.each(['done', 'error', 'idle'])('reports nothing when the run ends as %s', (end) => {
    show('processing');
    act(() => { vi.advanceTimersByTime(30_000); });
    show(end);
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(reportError).not.toHaveBeenCalled();
  });

  it('reports nothing when the tool unmounts mid-run', () => {
    show('processing');
    act(() => { vi.advanceTimersByTime(30_000); });
    act(() => render(null, container));
    act(() => { vi.advanceTimersByTime(120_000); });
    expect(reportError).not.toHaveBeenCalled();
  });
});
