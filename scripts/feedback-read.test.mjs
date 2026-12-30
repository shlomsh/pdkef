import { expect, it } from 'vitest';
import { feedbackBlock } from './feedback-read.mjs';

it('prints the words, the device and the last steps, and says when there are no words', () => {
  const entry = { day: '2026-12-30', kind: 'problem', tool: 'sign', moment: 'error', facts: { build: 'abc1234', engine: 'webkit' }, steps: ['3s add_files', '9s export'] };
  expect(feedbackBlock(entry)).toBe('2026-12-30  sign  problem  (error)\n  (no words)\n  build=abc1234 engine=webkit\n  3s add_files, 9s export');
  expect(feedbackBlock({ ...entry, words: 'It never saved' })).toContain('\n  It never saved\n');
  expect(feedbackBlock({ ...entry, words: 'one\n\u001b[2Jtwo' })).toContain('\n  one [2Jtwo\n');
});
