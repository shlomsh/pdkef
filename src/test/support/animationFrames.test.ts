// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { waitUntil } from './waitUntil.ts';

describe('requestAnimationFrame under jsdom', () => {
  it('runs while setTimeout is faked, and still after the fake clock is gone', async () => {
    const first = vi.fn();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    requestAnimationFrame(first);
    await waitUntil(() => expect(first).toHaveBeenCalledTimes(1));
    vi.useRealTimers();
    const second = vi.fn();
    requestAnimationFrame(second);
    await waitUntil(() => expect(second).toHaveBeenCalledTimes(1));
  });

  it('drops a cancelled frame', async () => {
    const cancelled = vi.fn();
    const kept = vi.fn();
    cancelAnimationFrame(requestAnimationFrame(cancelled));
    requestAnimationFrame(kept);
    await waitUntil(() => expect(kept).toHaveBeenCalled());
    expect(cancelled).not.toHaveBeenCalled();
  });
});
