// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useQuiet from './useQuiet.ts';

describe('useQuiet: what a person left, once they stopped changing it', () => {
  let container: HTMLElement;
  let quiet: string;
  let settle: () => void;
  function Probe({ value, of, now }: { value: string; of: string; now: boolean }) {
    [quiet, settle] = useQuiet(value, { of, now: () => now });
    return null;
  }
  const show = (value: string, { of = 'file', now = false } = {}) => act(() => render(<Probe value={value} of={of} now={now} />, container));
  const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
  const pointer = (type: string) => act(() => { window.dispatchEvent(new Event(type)); });

  beforeEach(() => { vi.useFakeTimers(); container = document.createElement('div'); show('nothing'); });
  afterEach(() => { act(() => render(null, container)); vi.useRealTimers(); });

  it('takes only the last of a run of changes, a second after it', () => {
    const seen = new Set<string>();
    for (const value of ['drawn', 'stretched', 'moved', 'undone', 'redone']) {
      show(value);
      wait(900);
      seen.add(quiet);
    }
    expect([...seen]).toEqual(['nothing']);
    wait(100);
    expect(quiet).toBe('redone');
  });

  it('is not quiet while a press is held down, and waits its second from the release', () => {
    show('drawn');
    wait(500);
    pointer('pointerdown');
    wait(5000);
    expect(quiet).toBe('nothing');
    pointer('pointerup');
    wait(999);
    expect(quiet).toBe('nothing');
    wait(1);
    expect(quiet).toBe('drawn');
  });

  it('takes it at once when it is needed now, and keeps it after', () => {
    show('drawn', { now: true });
    expect(quiet).toBe('drawn');
    show('drawn');
    expect(quiet).toBe('drawn');
  });

  it('takes it when asked to, and waits again for the next change', () => {
    show('drawn');
    act(() => settle());
    expect(quiet).toBe('drawn');
    show('moved');
    wait(999);
    expect(quiet).toBe('drawn');
  });

  it('takes another file at once', () => {
    show('drawn');
    show('empty', { of: 'other file' });
    expect(quiet).toBe('empty');
  });

  it('a change taken back to what it was asks for nothing more', () => {
    show('drawn');
    show('nothing');
    expect(vi.getTimerCount()).toBe(0);
  });
});
