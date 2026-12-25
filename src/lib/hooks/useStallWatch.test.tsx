import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStallWatch } from './useStallWatch.ts';
import { reportError } from '../telemetry/errorReport.ts';
import { CodeError } from '../telemetry/diagnosedError.ts';

class TestStalled extends CodeError {
  declare readonly limitMs: number;

  constructor() {
    super('TestStalled', 'test step did not finish', { asset: 'test' }, { limitMs: 1000 });
  }
}

vi.mock('../telemetry/errorReport.ts', { spy: true });

describe('useStallWatch (PDK-146)', () => {
  let container: HTMLElement;
  let watch: ReturnType<typeof useStallWatch>;
  let pages = 0;
  function Probe() {
    watch = useStallWatch('redact', 'stall_test', () => new TestStalled(), () => ({ pages }));
    return null;
  }
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(reportError).mockClear();
    container = document.createElement('div');
    act(() => render(<Probe />, container));
  });
  afterEach(() => {
    act(() => render(null, container));
    vi.useRealTimers();
  });
  const stalls = () => vi.mocked(reportError).mock.calls.filter(([, , step]) => step === 'stall_test');

  it('a release from a replaced arm leaves the newer watch running', () => {
    const releaseOld = watch.arm();
    watch.arm();
    releaseOld();
    vi.advanceTimersByTime(2000);
    expect(stalls()).toHaveLength(1);
  });

  it('a release ends its own watch', () => {
    watch.arm()();
    vi.advanceTimersByTime(2000);
    expect(stalls()).toHaveLength(0);
  });

  it('reports the facts the getter returns at the deadline', () => {
    watch.arm();
    pages = 7;
    vi.advanceTimersByTime(2000);
    expect((stalls()[0][1] as CodeError).facts).toMatchObject({ pages: '2_10' });
  });
});
