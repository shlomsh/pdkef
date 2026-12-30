import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useGroupedWork, type GroupedWork } from './useGroupedWork.ts';

describe('useGroupedWork', () => {
  let host: HTMLElement;
  let grouped!: GroupedWork;
  const run: GroupedWork['run'] = (work) => grouped.run(work);
  const log: string[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    log.length = 0;
    host = document.createElement('div');
    function Host() { grouped = useGroupedWork(); return null; }
    act(() => render(<Host />, host));
  });
  afterEach(() => {
    act(() => render(null, host));
    vi.useRealTimers();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: restore jsdom's own value
    delete (document as { visibilityState?: unknown }).visibilityState;
  });
  const note = (name: string) => () => { log.push(name); };

  it('runs the first at once and the rest of a burst together, in order', () => {
    for (const name of ['a', 'b', 'c']) void run(note(name));
    expect(log).toEqual(['a']);
    vi.advanceTimersByTime(249);
    expect(log).toEqual(['a']);
    vi.advanceTimersByTime(1);
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('runs the same function once a group, and at once again after a quiet spell', () => {
    const same = note('same');
    for (let i = 0; i < 5; i += 1) void run(same);
    vi.advanceTimersByTime(250);
    expect(log).toEqual(['same', 'same']);
    vi.advanceTimersByTime(250);
    void run(same);
    expect(log).toHaveLength(3);
  });

  it('resolves only once the work has run, and rejects when it throws', async () => {
    void run(note('first'));
    let settled = false;
    const done = run(note('second')).then(() => { settled = true; });
    const failed = expect(run(() => { throw new Error('no'); })).rejects.toThrow('no');
    await Promise.resolve();
    expect(settled).toBe(false);
    vi.advanceTimersByTime(250);
    await done;
    await failed;
    expect(log).toEqual(['first', 'second']);
  });

  it('runs what waits as soon as the caller says the burst is over', () => {
    void run(note('a'));
    void run(note('b'));
    grouped.flush();
    expect(log).toEqual(['a', 'b']);
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(['a', 'b']);
  });

  it('waits for nothing in a hidden tab, and takes what was waiting along', () => {
    void run(note('a'));
    void run(note('b'));
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom cannot hide a page
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    void run(note('c'));
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('drops what is waiting when the component goes', () => {
    void run(note('a'));
    void run(note('b'));
    act(() => render(null, host));
    vi.advanceTimersByTime(1000);
    expect(log).toEqual(['a']);
  });
});
