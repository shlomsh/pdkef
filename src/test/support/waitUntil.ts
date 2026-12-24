import { act } from 'preact/test-utils';
import { vi } from 'vitest';

// Captured at import, before any test installs fake timers: the wait runs on the real event loop
// and leaves a fake clock where the test put it, but for the few ms `dueFakeTimers` may add.
const realSetTimeout = globalThis.setTimeout;
const realNow = Date.now;
// About 100 ms of real time.
const STUCK_AFTER = 20;
// The most a wait may move the fake clock, however slow the machine: no timer this far off or further ever fires.
const MAX_CLOCK_MS = 50;

/**
 * Waits until `check` holds: it returns anything but `false` and does not throw (an `expect` works).
 * Use it after an action whose result comes from real work (IndexedDB, pdf-lib, a lazy chunk) instead
 * of a fixed sleep, which is too short on a loaded CI runner. To prove something does NOT happen, wait
 * for the work that could do it to finish, then drainPromises() (`.claude/rules/tests.md`). On timeout it
 * rethrows the check's last error.
 * `dueFakeTimers`: under fake timers, also run the timers already due (a 0 ms yield, as pdf-lib makes)
 * on each tick without moving the clock, so later timers keep their windows. A wait still false after
 * STUCK_AFTER ticks then steps 1 ms a tick, MAX_CLOCK_MS at most: a 0 ms timer set while the fake clock is running timers
 * lands 1 ms ahead, so a second yield in a row never comes due by advancing 0.
 */
export async function waitUntil(
  check: () => unknown,
  { timeout = 5000, dueFakeTimers = false }: { timeout?: number; dueFakeTimers?: boolean } = {},
): Promise<void> {
  const until = realNow() + timeout;
  for (let tick = 0; ; tick += 1) {
    let failure: unknown = null;
    try {
      if (check() !== false) return;
    } catch (error) {
      failure = error;
    }
    if (realNow() >= until) throw failure ?? new Error(`waitUntil: condition still false after ${timeout} ms`);
    await act(async () => {
      await new Promise((resolve) => { realSetTimeout(resolve, 5); });
      if (dueFakeTimers && vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(tick >= STUCK_AFTER && tick < STUCK_AFTER + MAX_CLOCK_MS ? 1 : 0);
    });
  }
}
