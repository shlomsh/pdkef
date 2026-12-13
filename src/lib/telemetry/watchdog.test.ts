import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './errorReport.ts';
import { watchStep } from './watchdog.ts';

vi.mock('./errorReport.ts', { spy: true });

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(reportError).mockClear();
});
afterEach(() => vi.useRealTimers());

describe('watchStep', () => {
  it('reports StepStalled with the area and step once the time is up', () => {
    watchStep('sign_form_detection', 'stall_fields', 1000);
    vi.advanceTimersByTime(999);
    expect(reportError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0];
    expect(area).toBe('sign_form_detection');
    expect(step).toBe('stall_fields');
    expect((error as Error).name).toBe('StepStalled');
    expect((error as Error).message).toBe('step did not finish in time');
  });

  it('reports nothing when done() comes first, and done() twice or after firing is fine', () => {
    const w = watchStep('sign_form_detection', 'stall_fields', 1000);
    w.done();
    w.done();
    vi.advanceTimersByTime(5000);
    expect(reportError).not.toHaveBeenCalled();
    const late = watchStep('sign_form_detection', 'stall_fields', 10);
    vi.advanceTimersByTime(10);
    expect(() => late.done()).not.toThrow();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('reports nothing when the timer fired more than 5 s late (page frozen)', () => {
    let clock = 0;
    watchStep('sign_form_detection', 'stall_fields', 1000, () => clock);
    clock = 1000 + 5001;
    vi.advanceTimersByTime(1000);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('still reports when the timer is only slightly late', () => {
    let clock = 0;
    watchStep('sign_form_detection', 'stall_fields', 1000, () => clock);
    clock = 1000 + 5000;
    vi.advanceTimersByTime(1000);
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});
