import { afterEach, describe, expect, it, vi } from 'vitest';
import { idleMoment } from './idleMoment.ts';

describe('idleMoment', () => {
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('waits for the browser to have nothing to do, but not forever', async () => {
    const asked: [() => void, object][] = [];
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: Node has no idle callback, and the test has to choose the moment
    vi.stubGlobal('requestIdleCallback', (moment: () => void, options: object) => asked.push([moment, options]));
    let came = false;
    const moment = idleMoment().then(() => { came = true; });
    await Promise.resolve();
    expect(came).toBe(false);
    expect(asked[0]![1]).toEqual({ timeout: 2000 });
    asked[0]![0]();
    await moment;
    expect(came).toBe(true);
  });

  it('is a short pause where the browser has no such moment (Safari)', async () => {
    vi.useFakeTimers();
    const moment = idleMoment();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(50);
    await moment;
  });
});
