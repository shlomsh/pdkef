import { expect, it } from 'vitest';
import { FEEDBACK_ENTRIES_KEY, feedbackEntryCommands, feedbackTotalKey } from './feedbackStore.ts';

it('keeps feedback in a list of its own, apart from the ratings (PDK-299)', () => {
  const properties = { kind: 'idea', tool: 'merge', moment: 'error', words: 'Sort by date', facts: {}, steps: [] } as const;
  expect(feedbackEntryCommands({ name: 'feedback', properties }, '2026-12-30')).toEqual([
    ['RPUSH', FEEDBACK_ENTRIES_KEY, JSON.stringify({ day: '2026-12-30', ...properties })],
    ['LTRIM', FEEDBACK_ENTRIES_KEY, -10000, -1],
  ]);
  expect(FEEDBACK_ENTRIES_KEY).toBe('feedback:entries');
  expect(feedbackTotalKey('2026-12-30')).toBe('feedback:total:2026-12-30');
});
