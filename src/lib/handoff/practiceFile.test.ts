import { expect, it } from 'vitest';
import { isPracticeFile } from './practiceFile.ts';

it.each([['PDkef practice letter.pdf', true], ['redacted_PDkef practice letter (1).pdf', true], ['practice.pdf', false]])('%s: %s', (name, practice) => {
  expect(isPracticeFile(new File([], name))).toBe(practice);
});
