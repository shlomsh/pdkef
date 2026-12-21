import { describe, expect, it, vi } from 'vitest';
import { createExportProgress } from './exportProgress.ts';

describe('createExportProgress', () => {
  it('notifies at most once per whole percent over 300 pages', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.subscribe(listener);
    for (let i = 0; i < 300; i++) p.set((i + 1) / 300);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(101);
    expect(listener.mock.calls.length).toBeGreaterThan(90);
    expect(p.get()).toBe(1);
  });

  it('does not notify for a repeated or same-percent value', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.subscribe(listener);
    p.set(0.5);
    p.set(0.5);
    p.set(0.501);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('reset notifies and returns to 0, and is silent when already 0', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    p.set(0.4);
    p.subscribe(listener);
    p.reset();
    expect(p.get()).toBe(0);
    expect(listener).toHaveBeenCalledTimes(1);
    p.reset();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('stops notifying after unsubscribe', () => {
    const p = createExportProgress();
    const listener = vi.fn();
    const off = p.subscribe(listener);
    off();
    p.set(0.9);
    expect(listener).not.toHaveBeenCalled();
  });

  it('clamps to 0..1', () => {
    const p = createExportProgress();
    p.set(2);
    expect(p.get()).toBe(1);
    p.set(-3);
    expect(p.get()).toBe(0);
  });
});
