import { expect, it } from 'vitest';
import { feedbackPath } from './feedbackPageMessages';

it('sends each language to its own feedback page, and the rest to the English one', () => {
  expect(['en', 'he', 'id', 'ar'].map(feedbackPath)).toEqual(['/feedback/', '/he/feedback/', '/id/feedback/', '/feedback/']);
});
