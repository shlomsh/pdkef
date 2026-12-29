import { describe, expect, it, vi } from 'vitest';
import { createExportProgress } from './exportProgress.ts';

describe('createExportProgress', () => {
  it('notifies at most once per whole percent over 300 pages with nothing else to say', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.subscribe(listener);
    for (let i = 0; i < 300; i++) p.set((i + 1) / 300);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(101);
    expect(listener.mock.calls.length).toBeGreaterThan(90);
    expect(p.get().fraction).toBe(1);
  });

  it('notifies for the next box within the same percent, and not for the same one', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.subscribe(listener);
    p.set(0.5, { step: 'cover', page: 1, box: 1, boxes: 900 });
    p.set(0.501, { step: 'cover', page: 1, box: 2, boxes: 900 });
    p.set(0.502, { step: 'cover', page: 1, box: 2, boxes: 900 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('never goes back within a save, and keeps what it was on when only the share is given', () => {
    const p = createExportProgress();
    p.set(0.6, { step: 'write' });
    p.set(0.2);
    p.set(Number.NaN);
    expect(p.get()).toEqual({ fraction: 0.6, detail: { step: 'write' }, again: false });
    p.set(2);
    expect(p.get().fraction).toBe(1);
  });

  it('reset starts over, and is silent when nothing had happened', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.set(0.4, { step: 'write' });
    p.subscribe(listener);
    p.reset();
    expect(p.get()).toEqual({ fraction: 0, detail: null, again: false });
    p.reset();
    expect(listener).toHaveBeenCalledTimes(1);
    p.reset(true);
    expect(p.get().again).toBe(true);
  });

  it('stops notifying after unsubscribe', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.subscribe(listener)();
    p.set(0.9);
    expect(listener).not.toHaveBeenCalled();
  });
});
