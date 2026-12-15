import { describe, expect, it, vi } from 'vitest';
import { pdfjsProgress } from './pdfjsProgress.ts';

describe('pdfjsProgress', () => {
  it('restarts a time limit on each pdf.js progress call, with how far it got, and keeps an earlier handler', () => {
    const earlier = vi.fn();
    const task: { onProgress?: (p: { loaded: number; total: number }) => void } = { onProgress: earlier };
    const restart = vi.fn();
    pdfjsProgress(task)(restart);
    task.onProgress?.({ loaded: 10, total: 100 });
    expect(earlier).toHaveBeenCalledWith({ loaded: 10, total: 100 });
    expect(restart).toHaveBeenCalledWith({ loaded: 10, total: 100 });
  });

  it('works with no earlier handler', () => {
    const task: { onProgress?: (p: { loaded: number; total: number }) => void } = {};
    const restart = vi.fn();
    pdfjsProgress(task)(restart);
    task.onProgress?.({ loaded: 1, total: 2 });
    expect(restart).toHaveBeenCalledWith({ loaded: 1, total: 2 });
  });

  it('still restarts when pdf.js calls it with nothing', () => {
    const task: { onProgress?: unknown } = {};
    const restart = vi.fn();
    pdfjsProgress(task)(restart);
    (task.onProgress as (p?: unknown) => void)();
    expect(restart).toHaveBeenCalledWith({});
  });
});
