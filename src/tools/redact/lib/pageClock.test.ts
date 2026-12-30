// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { drawnPageMs, notePageDrawn, resetPageClockForTests } from './pageClock.ts';
import { PRE_WARM_POLICY } from './preWarmPolicy.ts';

describe('the clock on pages drawn on screen', () => {
  beforeEach(resetPageClockForTests);

  it('forgets the oldest pages, so another file soon speaks for itself', () => {
    notePageDrawn({ startedAt: 0, endedAt: 9000 });
    for (let i = 1; i <= PRE_WARM_POLICY.speed.pagesKept; i += 1) notePageDrawn({ startedAt: i * 10_000, endedAt: i * 10_000 + 40 });
    expect(drawnPageMs()).toBe(40);
  });

  it('leaves out a page begun while the tab was out of view, though it was finished in view', () => {
    const startedAt = performance.now();
    // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's page is always in view
    const state = vi.spyOn(document, 'visibilityState', 'get');
    for (const now of ['hidden', 'visible'] as const) {
      // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's page is always in view
      state.mockReturnValue(now);
      document.dispatchEvent(new Event('visibilitychange'));
    }
    notePageDrawn({ startedAt, endedAt: performance.now() });
    expect(drawnPageMs()).toBeNull();
    state.mockRestore();
  });
});
