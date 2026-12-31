// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBeaconRecorder, type BeaconRecorder } from '../../test/support/beaconRecorder.ts';

import { setReportingEnabledForTests } from './errorReport.ts';
import { clearWordsKept, hasRated, markAsked, markRated, markWordsKept, MY_STARS_KEY, ownStars, ownVote, reportRatingChange, voteKey, ratedKey, RATING_ASK_GAP_MS, reportRating, reportRatingComment, shouldAsk } from './ratingReport.ts';
import { ASKED_AT_KEY } from './success.ts';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}
const blocked = {
  getItem: () => { throw new Error('blocked'); },
  setItem: () => { throw new Error('blocked'); },
  removeItem: () => { throw new Error('blocked'); },
};

const NOW = 1_800_000_000_000;

/** A browser whose beacon throws (sendBeacon refuses a payload it cannot queue); the recorder's restore puts the original back. */
function breakBeacon() {
  // Forced: jsdom has no sendBeacon and the recorder's never refuses; a beacon that throws is a state only a real browser's queue reaches.
  Object.defineProperty(navigator, 'sendBeacon', { configurable: true, writable: true, value: () => { throw new Error('x'); } });
}

let recorder: BeaconRecorder;
beforeEach(() => {
  setReportingEnabledForTests(true);
  recorder = installBeaconRecorder();
});
afterEach(() => {
  setReportingEnabledForTests(false);
  recorder.restore();
});

describe('shouldAsk / markRated', () => {
  it('asks on a fresh device, and never again once rated anywhere', () => {
    const s = memoryStorage();
    expect(shouldAsk(s, 'compress', NOW)).toBe(true);
    markRated(s, 'compress', 4);
    expect(shouldAsk(s, 'compress', NOW)).toBe(false);
    expect(shouldAsk(s, 'split', NOW)).toBe(false);
    expect(ratedKey('compress')).toBe('pdkef:rated:compress');
  });
  it('markRated writes the legacy marker and the stars', () => {
    const s = memoryStorage();
    markRated(s, 'merge', 3);
    expect(s.getItem(ratedKey('merge'))).toBe('1');
    expect(s.getItem(MY_STARS_KEY)).toBe('3');
    expect(MY_STARS_KEY).toBe('pdkef:my-stars');
  });
  it('treats blocked or missing storage as already rated', () => {
    expect(shouldAsk(blocked, 'compress', NOW)).toBe(false);
    expect(shouldAsk(null, 'compress', NOW)).toBe(false);
    expect(() => markRated(blocked, 'compress', 5)).not.toThrow();
    expect(() => markRated(null, 'compress', 5)).not.toThrow();
  });
});

describe('hasRated / ownStars', () => {
  it('sees the new key, a legacy marker of any tool, and nothing on an empty device', () => {
    expect(hasRated(memoryStorage({ [MY_STARS_KEY]: '5' }))).toBe(true);
    expect(hasRated(memoryStorage({ [ratedKey('split')]: '1' }))).toBe(true);
    expect(hasRated(memoryStorage())).toBe(false);
  });
  it('is false for blocked or missing storage', () => {
    expect(hasRated(blocked)).toBe(false);
    expect(hasRated(null)).toBe(false);
  });
  it('ownStars parses 1 to 5 and nothing else', () => {
    expect(ownStars(memoryStorage({ [MY_STARS_KEY]: '4' }))).toBe(4);
    expect(ownStars(memoryStorage({ [MY_STARS_KEY]: 'banana' }))).toBeNull();
    expect(ownStars(memoryStorage({ [MY_STARS_KEY]: '0' }))).toBeNull();
    expect(ownStars(memoryStorage({ [MY_STARS_KEY]: '6' }))).toBeNull();
    expect(ownStars(memoryStorage())).toBeNull();
    expect(ownStars(blocked)).toBeNull();
    expect(ownStars(null)).toBeNull();
  });
});

describe('ask cadence', () => {
  it('asks a fresh device', () => {
    expect(shouldAsk(memoryStorage(), 'merge', NOW)).toBe(true);
  });
  it('never asks a rated tool, even after the gap', () => {
    const s = memoryStorage({ [ratedKey('merge')]: '1', [ASKED_AT_KEY]: String(NOW - 99 * RATING_ASK_GAP_MS) });
    expect(shouldAsk(s, 'merge', NOW)).toBe(false);
  });
  it('waits 14 days device-wide after any ask', () => {
    const s = memoryStorage();
    markAsked(s, NOW);
    expect(s.getItem(ASKED_AT_KEY)).toBe(String(NOW));
    expect(RATING_ASK_GAP_MS).toBe(14 * 24 * 60 * 60 * 1000);
    expect(shouldAsk(s, 'split', NOW + RATING_ASK_GAP_MS - 1)).toBe(false);
    expect(shouldAsk(s, 'split', NOW + RATING_ASK_GAP_MS)).toBe(true);
  });
  it('treats a garbage asked-at as absent', () => {
    expect(shouldAsk(memoryStorage({ [ASKED_AT_KEY]: 'banana' }), 'split', NOW)).toBe(true);
  });
  it('markAsked never throws on blocked storage', () => {
    expect(() => markAsked(blocked, NOW)).not.toThrow();
    expect(() => markAsked(null, NOW)).not.toThrow();
  });
});

describe('reportRating', () => {
  it('sends the validated event and returns true', async () => {
    expect(reportRating('compress', 5)).toBe(true);
    expect(await recorder.bodies()).toEqual([{ name: 'tool_rating', properties: { tool: 'compress', stars: 5 } }]);
  });
  it('refuses an invalid rating without sending', () => {
    expect(reportRating('compress', 6 as never)).toBe(false);
    expect(reportRating('nope' as never, 3)).toBe(false);
    expect(recorder.calls).toHaveLength(0);
  });
  it('never throws', () => {
    breakBeacon();
    expect(reportRating('compress', 4)).toBe(false);
  });
});

describe('reportRatingComment', () => {
  it('sends the OK to show the words only when it was given', async () => {
    reportRatingComment('compress', 5, 'lovely', true);
    reportRatingComment('compress', 5, 'lovely');
    const [shared, plain] = await recorder.bodies();
    expect(shared).toMatchObject({ properties: { share: true } });
    expect(plain).not.toHaveProperty('properties.share');
  });

  it('sends the trimmed comment and returns true', async () => {
    expect(reportRatingComment('compress', 4, '  nice and fast  ')).toBe(true);
    expect(await recorder.bodies()).toEqual([{ name: 'tool_rating_comment', properties: { tool: 'compress', stars: 4, comment: 'nice and fast' } }]);
  });
  it('refuses an empty or over-long comment without sending', () => {
    expect(reportRatingComment('compress', 4, '   ')).toBe(false);
    expect(reportRatingComment('compress', 4, 'x'.repeat(501))).toBe(false);
    expect(recorder.calls).toHaveLength(0);
  });
  it('never throws', () => {
    breakBeacon();
    expect(reportRatingComment('compress', 4, 'hi')).toBe(false);
  });
});

describe('vote key (PDK-143)', () => {
  const KEY = 'ab'.repeat(16);

  it('makes a 32-hex key once, stores it, and returns the same one after', () => {
    const s = memoryStorage();
    const key = voteKey(s)!;
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(s.getItem('pdkef:my-vote-key')).toBe(key);
    expect(voteKey(s)).toBe(key);
  });

  it('is undefined with no storage or blocked storage', () => {
    expect(voteKey(null)).toBeUndefined();
    expect(voteKey(blocked)).toBeUndefined();
  });

  it('markRated writes the vote tool only when a key is given', () => {
    const s = memoryStorage();
    markRated(s, 'merge', 3);
    expect(s.getItem('pdkef:my-vote-tool')).toBeNull();
    markRated(s, 'merge', 3, KEY);
    expect(s.getItem('pdkef:my-vote-tool')).toBe('merge');
  });

  it('keeps words private until cleared', () => {
    const s = memoryStorage();
    markWordsKept(s, 'redact');
    expect(s.getItem('pdkef:my-words-kept')).toBe('redact');
    clearWordsKept(s);
    expect(s.getItem('pdkef:my-words-kept')).toBeNull();
    expect(() => clearWordsKept(blocked)).not.toThrow();
  });

  it('ownVote needs key, a valid tool and stars', () => {
    const full: Record<string, string> = { 'pdkef:my-vote-key': KEY, 'pdkef:my-vote-tool': 'merge', 'pdkef:my-stars': '5', 'pdkef:my-words-kept': '1' };
    expect(ownVote(memoryStorage(full))).toEqual({ tool: 'merge', key: KEY, stars: 5, wordsKept: 'merge' });
    const { 'pdkef:my-words-kept': _kept, ...noWords } = full;
    expect(ownVote(memoryStorage(noWords))?.wordsKept).toBeNull();
    for (const missing of Object.keys(full).filter((k) => k !== 'pdkef:my-words-kept')) {
      const { [missing]: _drop, ...rest } = full;
      expect(ownVote(memoryStorage(rest))).toBeNull();
    }
    expect(ownVote(memoryStorage({ ...full, 'pdkef:my-vote-tool': 'nope' }))).toBeNull();
    expect(ownVote(memoryStorage({ ...full, 'pdkef:my-vote-key': 'xyz' }))).toBeNull();
    expect(ownVote(null)).toBeNull();
    expect(ownVote(blocked)).toBeNull();
  });

  it('puts the key on the rating, comment and change beacons', async () => {
    expect(reportRating('merge', 4, KEY)).toBe(true);
    expect(reportRatingComment('merge', 4, 'hello there', true, KEY)).toBe(true);
    expect(reportRatingChange('merge', KEY, { stars: 5 })).toBe(true);
    expect(reportRatingChange('merge', KEY, { share: true })).toBe(true);
    expect(await recorder.bodies()).toEqual([
      { name: 'tool_rating', properties: { tool: 'merge', stars: 4, key: KEY } },
      { name: 'tool_rating_comment', properties: { tool: 'merge', stars: 4, comment: 'hello there', share: true, key: KEY } },
      { name: 'tool_rating_change', properties: { tool: 'merge', key: KEY, stars: 5 } },
      { name: 'tool_rating_change', properties: { tool: 'merge', key: KEY, share: true } },
    ]);
  });

  it('rejects an empty change and a bad key', () => {
    expect(reportRatingChange('merge', KEY, {})).toBe(false);
    expect(reportRatingChange('merge', 'bad', { stars: 5 })).toBe(false);
  });
});

describe('a star tapped offline (PDK-288)', () => {
  const UNSENT = 'pdkef:unsent-ratings';
  const DAY = 24 * 60 * 60 * 1000;
  const EVENT = { name: 'tool_rating', properties: { tool: 'merge', stars: 4 } };
  // oxlint-disable-next-line landmines/no-test-doubles -- Forced: jsdom's navigator.onLine is always true, and offline is what is under test.
  const offline = () => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const kept = () => JSON.parse(localStorage.getItem(UNSENT) ?? '[]') as { at: number; event: unknown }[];
  const keep = (...ages: number[]) => localStorage.setItem(UNSENT, JSON.stringify(ages.map((age) => ({ at: Date.now() - age, event: EVENT }))));
  const goOnline = () => window.dispatchEvent(new Event('online'));

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('keeps it with the time and sends the same payload once, when the connection is back', async () => {
    const net = offline();
    const before = Date.now();
    expect(reportRating('merge', 4)).toBe(false);
    expect(recorder.calls).toHaveLength(0);
    expect(kept()).toEqual([{ at: expect.any(Number), event: EVENT }]);
    expect(kept()[0].at).toBeGreaterThanOrEqual(before);
    net.mockRestore();
    goOnline();
    goOnline();
    expect(await recorder.bodies()).toEqual([EVENT]);
    expect(localStorage.getItem(UNSENT)).toBeNull();
  });

  it('keeps nothing for an invalid rating, or a beacon refused while online', () => {
    breakBeacon();
    reportRating('merge', 4);
    offline();
    reportRating('merge', 9 as never);
    expect(localStorage.getItem(UNSENT)).toBeNull();
  });

  it('drops one from the future or over a week old, and anything damaged', async () => {
    keep(-60_000, 7 * DAY + 60_000, 7 * DAY - 60_000);
    goOnline();
    expect(await recorder.bodies()).toEqual([EVENT]);
    localStorage.setItem(UNSENT, JSON.stringify([null, { at: Date.now(), event: { name: 'tool_rating', properties: { tool: 'nope', stars: 4 } } }]));
    goOnline();
    localStorage.setItem(UNSENT, 'banana');
    expect(goOnline).not.toThrow();
    expect(recorder.calls).toHaveLength(1);
  });

  it('stays kept while still offline', () => {
    keep(DAY);
    offline();
    goOnline();
    expect(recorder.calls).toHaveLength(0);
    expect(kept()).toHaveLength(1);
  });

  it('stays kept when the browser refuses the beacon', () => {
    keep(DAY);
    breakBeacon();
    goOnline();
    expect(kept()).toHaveLength(1);
  });

  it('keeps only the newest ten', () => {
    offline();
    for (let i = 0; i < 12; i++) reportRating('merge', ((i % 5) + 1) as 1);
    expect(kept()).toHaveLength(10);
    expect(kept()[9].event).toEqual({ name: 'tool_rating', properties: { tool: 'merge', stars: 2 } });
  });

  it('clears a damaged list, so a later star is still kept', () => {
    localStorage.setItem(UNSENT, 'banana');
    goOnline();
    expect(localStorage.getItem(UNSENT)).toBeNull();
    localStorage.setItem(UNSENT, 'banana');
    offline();
    reportRating('merge', 4);
    expect(kept()).toHaveLength(1);
  });

  // Last: the fresh module leaves a second `online` listener behind.
  it('sends it on a later page load', async () => {
    keep(DAY);
    vi.resetModules();
    (await import('./errorReport.ts')).setReportingEnabledForTests(true);
    await import('./ratingReport.ts');
    expect(await recorder.bodies()).toEqual([EVENT]);
    expect(localStorage.getItem(UNSENT)).toBeNull();
  });
});
