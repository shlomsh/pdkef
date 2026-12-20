import { expect, it } from 'vitest';
import { slowOpenReason } from './slowOpen.ts';

const MB = 1024 * 1024;

it.each([
  [false, 1, 'reader'],
  [false, 500 * MB, 'reader'],
  [true, 50 * MB - 1, 'file'],
  [true, 50 * MB, 'large-file'],
] as const)('reader has the file: %s, %i bytes is %s', (received, bytes, why) => {
  expect(slowOpenReason(received, bytes)).toBe(why);
});
