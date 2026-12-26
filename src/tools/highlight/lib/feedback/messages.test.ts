import { expect, it } from 'vitest';
import { getHighlightMessages } from '../../messages.ts';
import { feedbackIssue } from './messages.ts';

it('opens the same English issue from every edition, under a button in its own words', () => {
  const english = getHighlightMessages('en').feedback;
  const hebrew = getHighlightMessages('he').feedback;
  for (const words of [english, hebrew]) expect(words).toMatchObject(feedbackIssue);
  expect(hebrew.label).not.toBe(english.label);
});
