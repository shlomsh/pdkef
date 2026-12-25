// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './errorReport.ts';
import { withDeadline, watchStep } from './watchdog.ts';
import { CodeError } from './diagnosedError.ts';

class TestStalled extends CodeError {
  declare readonly limitMs: number;

  constructor(limitMs: number) {
    super('TestStalled', 'test step did not finish', { asset: 'test' }, { limitMs });
  }
}
class TestTimedOut extends CodeError {
  declare readonly limitMs: number;

  constructor(limitMs: number) {
    super('TestTimedOut', 'test work hit its time limit', { asset: 'test' }, { limitMs });
  }
}

vi.mock('./errorReport.ts', { spy: true });

function setVisibility(state: 'hidden' | 'visible') {
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(reportError).mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
  delete (document as { visibilityState?: unknown }).visibilityState;
});

describe('watchStep', () => {
  it('reports the caller\'s stall error with the area and step once the time is up', () => {
    watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000));
    vi.advanceTimersByTime(999);
    expect(reportError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    const [area, error, step] = vi.mocked(reportError).mock.calls[0];
    expect(area).toBe('sign_form_detection');
    expect(step).toBe('stall_fields');
    expect((error as Error).name).toBe('TestStalled');
    expect((error as Error).message).toBe('test step did not finish: limit_ms=1000 asset=test elapsed_ms=1000 away_ms=0');
    expect(error).toBeInstanceOf(CodeError);
  });

  it('reports nothing when done() comes first, and done() twice or after firing is fine', () => {
    const w = watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000));
    w.done();
    w.done();
    vi.advanceTimersByTime(5000);
    expect(reportError).not.toHaveBeenCalled();
    const late = watchStep('sign_form_detection', 'stall_fields', new TestStalled(10));
    vi.advanceTimersByTime(10);
    expect(() => late.done()).not.toThrow();
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('counts only visible time: nothing while hidden, a report once the limit of visible time has passed', () => {
    let t = 0;
    setVisibility('hidden');
    watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000), () => t);
    t = 10_000;
    vi.advanceTimersByTime(10_000);
    expect(reportError).not.toHaveBeenCalled();
    setVisibility('visible');
    t = 10_999;
    vi.advanceTimersByTime(999);
    expect(reportError).not.toHaveBeenCalled();
    t = 11_000;
    vi.advanceTimersByTime(1);
    expect(reportError).toHaveBeenCalledTimes(1);
    const error = vi.mocked(reportError).mock.calls[0][1] as CodeError;
    expect(error.facts).toMatchObject({ limit_ms: 1000, elapsed_ms: 11_000, away_ms: 10_000 });
  });

  it('treats a timer that fires 10 minutes late (a sleeping laptop) as time away, and waits another full span', () => {
    let t = 0;
    watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000), () => t);
    t = 600_000;
    vi.advanceTimersByTime(1000);
    expect(reportError).not.toHaveBeenCalled();
    t = 601_000;
    vi.advanceTimersByTime(1000);
    expect(reportError).toHaveBeenCalledTimes(1);
    const error = vi.mocked(reportError).mock.calls[0][1] as CodeError;
    expect(error.facts).toMatchObject({ limit_ms: 1000, away_ms: 599_000 });
  });

  it('done() while hidden: no report when the page shows again, and no listener left', () => {
    const removed = vi.spyOn(document, 'removeEventListener');
    setVisibility('hidden');
    const w = watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000));
    w.done();
    expect(removed.mock.calls.filter(([type]) => type === 'visibilitychange')).toHaveLength(1);
    setVisibility('visible');
    vi.advanceTimersByTime(5000);
    expect(reportError).not.toHaveBeenCalled();
    removed.mockRestore();
  });


  it('still reports when the timer is only slightly late', () => {
    let clock = 0;
    watchStep('sign_form_detection', 'stall_fields', new TestStalled(1000), () => clock);
    clock = 1000 + 5000;
    vi.advanceTimersByTime(1000);
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});

describe('withDeadline (PDK-147)', () => {
  it('passes the result through when the work settles in time, and reports nothing', async () => {
    const out = withDeadline(Promise.resolve(7), new TestTimedOut(1000), 'drafts', 'deadline_open');
    await expect(out).resolves.toBe(7);
    vi.advanceTimersByTime(2000);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('passes a rejection through unchanged', async () => {
    const boom = new Error('boom');
    await expect(withDeadline(Promise.reject(boom), new TestTimedOut(1000), 'drafts', 'deadline_open')).rejects.toBe(boom);
    expect(reportError).not.toHaveBeenCalled();
  });

  it('rejects with the caller\'s time-limit error and reports it once when the work hangs', async () => {
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_render', 'deadline_get_document');
    const caught = out.catch((e: unknown) => e);
    vi.advanceTimersByTime(1000);
    const error = (await caught) as Error;
    expect(error.name).toBe('TestTimedOut');
    expect(reportError).toHaveBeenCalledTimes(1);
    expect(vi.mocked(reportError).mock.calls[0]).toEqual(['pdf_render', error, 'deadline_get_document']);
  });

  it('does not reject while hidden, and rejects after the limit of visible time', async () => {
    let t = 0;
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'drafts', 'deadline_open', { now: () => t, max: 3000 });
    const caught = out.catch((e: unknown) => e);
    setVisibility('hidden');
    t = 10_000;
    vi.advanceTimersByTime(10_000);
    expect(reportError).not.toHaveBeenCalled();
    setVisibility('visible');
    t = 10_999;
    vi.advanceTimersByTime(999);
    expect(reportError).not.toHaveBeenCalled();
    t = 11_000;
    vi.advanceTimersByTime(1);
    const error = (await caught) as CodeError;
    expect(error.name).toBe('TestTimedOut');
    expect(error.facts).toMatchObject({ by: 'silence', elapsed_ms: 11_000, away_ms: 10_000 });
  });

  it('waits another full span instead of failing when the timer fires long after its deadline (a sleeping laptop)', async () => {
    let t = 0;
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'drafts', 'deadline_open', { now: () => t });
    const caught = out.catch((e: unknown) => e);
    t = 60_000; // the machine slept through the deadline
    vi.advanceTimersByTime(1000);
    expect(reportError).not.toHaveBeenCalled();
    t = 61_000;
    vi.advanceTimersByTime(1000);
    expect(((await caught) as Error).name).toBe('TestTimedOut');
  });
});

describe('withDeadline with progress (PDK-147)', () => {
  it('restarts its clock on each progress signal, so slow work that keeps moving never fails', async () => {
    let restart = () => {};
    let finish: (v: string) => void = () => {};
    const out = withDeadline(new Promise<string>((r) => { finish = r; }), new TestTimedOut(1000), 'pdf_render', 'deadline_x', { progress: (r) => { restart = r; } });
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(900);
      restart();
    }
    finish('opened');
    await expect(out).resolves.toBe('opened');
    expect(reportError).not.toHaveBeenCalled();
  });

  it('still fails once the work goes silent for the whole span', async () => {
    let restart = () => {};
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_render', 'deadline_x', { progress: (r) => { restart = r; } });
    const caught = out.catch((e: unknown) => e);
    vi.advanceTimersByTime(900);
    restart();
    vi.advanceTimersByTime(1000);
    expect(((await caught) as Error).name).toBe('TestTimedOut');
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('ignores progress after the work settled', async () => {
    let restart = () => {};
    const out = withDeadline(Promise.resolve(1), new TestTimedOut(1000), 'pdf_render', 'deadline_x', { progress: (r) => { restart = r; } });
    await out;
    restart();
    vi.advanceTimersByTime(5000);
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe('withDeadline with a ceiling (PDK-147)', () => {
  it('fails at the ceiling even while progress keeps coming, so a busy-looking hang is still caught', async () => {
    let restart = () => {};
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_tool_run', 'deadline_x', { progress: (r) => { restart = r; }, max: 5000 });
    const caught = out.catch((e: unknown) => e);
    for (let i = 0; i < 5; i++) {
      vi.advanceTimersByTime(900);
      restart();
    }
    // 4.5 s in, the last signal 0 ms ago: the silence limit is nowhere near
    vi.advanceTimersByTime(499);
    expect(reportError).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1); // 5 s: the ceiling, with only 500 ms of silence
    expect(((await caught) as Error).name).toBe('TestTimedOut');
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('counts one hour of sleep once when the silence and the ceiling both fire an hour late in the same batch', async () => {
    let t = 0;
    const out = withDeadline(new Promise(() => {}), new TestTimedOut(30_000), 'pdf_tool_run', 'deadline_x', { now: () => t, max: 40_000 });
    const caught = out.catch((e: unknown) => e);
    t = 3_600_000;
    vi.advanceTimersByTime(40_000);
    expect(reportError).not.toHaveBeenCalled();
    t = 3_630_000; // 30 s of visible time after waking
    vi.advanceTimersByTime(30_000);
    expect(((await caught) as Error).name).toBe('TestTimedOut');
    const error = vi.mocked(reportError).mock.calls[0][1] as CodeError;
    expect(error.facts).toMatchObject({ by: 'silence' });
    expect(Math.abs((error.facts.away_ms as number) - 3_600_000)).toBeLessThan(60_000);
  });

  it('leaves work that finishes before the ceiling alone', async () => {
    let finish: (v: number) => void = () => {};
    const out = withDeadline(new Promise<number>((r) => { finish = r; }), new TestTimedOut(1000), 'pdf_tool_run', 'deadline_x', { max: 5000 });
    vi.advanceTimersByTime(500);
    finish(3);
    await expect(out).resolves.toBe(3);
    vi.advanceTimersByTime(10_000);
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe('the facts a time limit reports (launch)', () => {
  const clock = () => {
    let t = 0;
    return { now: () => t, set: (v: number) => { t = v; } };
  };

  it('watchStep adds the caller\'s facts, read when the time is up', () => {
    const c = clock();
    let pages = 1;
    watchStep('pdf_tool_run', 'stall_run', new TestStalled(1000), c.now, () => ({ pages }));
    pages = 7;
    c.set(1200);
    vi.advanceTimersByTime(1000);
    const error = vi.mocked(reportError).mock.calls[0][1] as CodeError;
    expect(error.facts).toEqual({ limit_ms: 1000, asset: 'test', elapsed_ms: 1200, away_ms: 0, pages: '2_10' });
  });

  it('withDeadline on silence: elapsed, silent time, restarts, the last progress and the caller\'s facts', async () => {
    const c = clock();
    let restart: (facts?: Record<string, number>) => void = () => {};
    const p = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_render', 'deadline_x', {
      now: c.now,
      progress: (r) => { restart = r; },
      facts: () => ({ bytes: 5000 }),
    });
    p.catch(() => {});
    c.set(500); vi.advanceTimersByTime(500); restart({ loaded_pct: 2 });
    c.set(900); vi.advanceTimersByTime(400); restart({ loaded_pct: 4 });
    c.set(1900); vi.advanceTimersByTime(1000);
    const error = await p.catch((e: unknown) => e) as CodeError;
    expect(error).toBeInstanceOf(CodeError);
    expect(error.facts).toEqual({ limit_ms: 1000, asset: 'test', by: 'silence', elapsed_ms: 1900, away_ms: 0, silent_ms: 1000, restarts: 2, loaded_pct: 4, bytes: 'under_1mb' });
    expect(error.message).toBe('test work hit its time limit: limit_ms=1000 asset=test by=silence elapsed_ms=1900 away_ms=0 silent_ms=1000 restarts=2 loaded_pct=4 bytes=under_1mb');
  });

  it('watchStep still reports, with elapsed_ms, when the caller\'s facts throw', () => {
    const c = clock();
    watchStep('pdf_tool_run', 'stall_run', new TestStalled(1000), c.now, () => { throw new Error('boom'); });
    c.set(1200);
    vi.advanceTimersByTime(1000);
    expect(reportError).toHaveBeenCalledTimes(1);
    expect((vi.mocked(reportError).mock.calls[0][1] as CodeError).facts).toEqual({ limit_ms: 1000, asset: 'test', elapsed_ms: 1200, away_ms: 0 });
  });

  it('withDeadline at the ceiling says so', async () => {
    const c = clock();
    let restart: () => void = () => {};
    const p = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_render', 'deadline_x', { now: c.now, progress: (r) => { restart = r; }, max: 2500 });
    p.catch(() => {});
    for (let t = 800; t <= 2400; t += 800) { c.set(t); vi.advanceTimersByTime(800); restart(); }
    c.set(2500); vi.advanceTimersByTime(100);
    const error = await p.catch((e: unknown) => e) as CodeError;
    expect(error.facts).toMatchObject({ limit_ms: 1000, ceiling_ms: 2500, by: 'ceiling', elapsed_ms: 2500, restarts: 3 });
  });

  it('still rejects and reports when the caller\'s facts throw', async () => {
    const p = withDeadline(new Promise(() => {}), new TestTimedOut(1000), 'pdf_render', 'deadline_x', { facts: () => { throw new Error('boom'); } });
    p.catch(() => {});
    vi.advanceTimersByTime(1000);
    await expect(p).rejects.toMatchObject({ name: 'TestTimedOut' });
    expect(reportError).toHaveBeenCalledTimes(1);
  });
});
