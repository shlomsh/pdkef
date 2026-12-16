import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useFormFieldRegions from './useFormFieldRegions.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';

vi.mock('#lib/telemetry/errorReport.ts', { spy: true });

describe('useFormFieldRegions not-started report', () => {
  let container: HTMLDivElement;
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    vi.mocked(reportError).mockClear();
    vi.spyOn(console, 'warn');
    vi.useFakeTimers();
  });
  afterEach(() => {
    act(() => render(null, container));
    container.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function Probe(props: { inputs: [ArrayBuffer | null, number, unknown] }) {
    useFormFieldRegions(props.inputs[0], props.inputs[1], props.inputs[2] as never);
    return null;
  }

  it('reports once, with the closed missing value, when the inputs are still missing after 1.5 s', async () => {
    await act(async () => { render(<Probe inputs={[new ArrayBuffer(4096), 3, null]} />, container); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_501); });
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0];
    expect(area).toBe('sign_form_detection');
    expect(step).toBe('not_started_document');
    expect((error as Error).name).toBe('SignFieldCheckNotStarted');
    expect((error as Error).message).toBe('form field check did not start: bytes=under_1mb pages=2_10 has_document=false missing=document');
  });

  it('reports nothing when the inputs arrive before 1.5 s', async () => {
    await act(async () => { render(<Probe inputs={[new ArrayBuffer(4096), 3, null]} />, container); });
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000); });
    await act(async () => { render(<Probe inputs={[new ArrayBuffer(4096), 3, {}]} />, container); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000); });
    // The bytes here are not a PDF, so detection itself may report its parse error; only a not-started report is wrong.
    const notStarted = vi.mocked(reportError).mock.calls.filter(([, , step]) => String(step).startsWith('not_started'));
    expect(notStarted).toEqual([]);
  });
});
