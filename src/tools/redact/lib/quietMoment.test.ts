// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchQuiet } from './quietMoment.ts';

describe('watchQuiet', () => {
  let quiet: ReturnType<typeof watchQuiet>;
  let stop: AbortController;
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] });
    quiet = watchQuiet(1000);
    stop = new AbortController();
  });
  afterEach(() => {
    quiet.stop();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /** Whether a wait begun now is over after this long. */
  const overAfter = async (ms: number) => {
    let over = false;
    const waiting = quiet.wait(stop.signal).then(() => { over = true; });
    await new Promise((resolve) => { setImmediate(resolve); });
    await new Promise((resolve) => { setImmediate(resolve); });
    await vi.advanceTimersByTimeAsync(ms);
    await new Promise((resolve) => { setImmediate(resolve); });
    const answer = over;
    stop.abort();
    await waiting;
    stop = new AbortController();
    return answer;
  };
  const touch = (type: string, init: PointerEventInit = {}) => window.dispatchEvent(new PointerEvent(type, init));

  it('begins as if the page was just touched, and settles once it was left alone for the whole time', async () => {
    expect(await overAfter(900)).toBe(false);
    expect(await overAfter(100)).toBe(true);
    expect(await overAfter(0)).toBe(true);
  });

  it.each(['pointerdown', 'pointerup', 'keydown', 'wheel', 'scroll', 'visibilitychange'])('starts over at a %s', async (type) => {
    vi.advanceTimersByTime(1000);
    touch(type);
    expect(await overAfter(900)).toBe(false);
  });

  it('never settles while something is held down, however long, until it is let go', async () => {
    touch('pointerdown');
    expect(await overAfter(10_000)).toBe(false);
    touch('pointerup');
    expect(await overAfter(1000)).toBe(true);
  });

  it('hears of a press let go outside the window from the next move, and takes no notice of a mouse only passing', async () => {
    touch('pointerdown');
    vi.advanceTimersByTime(5000);
    touch('pointermove', { buttons: 1 });
    expect(await overAfter(900)).toBe(false);
    touch('pointermove', { buttons: 0 });
    expect(await overAfter(100)).toBe(true);
    touch('pointermove', { buttons: 0 });
    expect(await overAfter(0)).toBe(true);
  });

  it('waits while the tab is out of view', async () => {
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: a real tab switch does not exist in jsdom
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    expect(await overAfter(10_000)).toBe(false);
    seen.mockRestore();
    expect(await overAfter(1000)).toBe(true);
  });

  it('settles at once when the work is called off', async () => {
    const waiting = quiet.wait(stop.signal);
    stop.abort();
    await expect(waiting).resolves.toBeUndefined();
  });
});
