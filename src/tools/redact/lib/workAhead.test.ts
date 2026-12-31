import { afterEach, expect, it } from 'vitest';
import { notePicturesKept, picturesKept, resetWorkAhead } from './workAhead.ts';

const MB = 1024 ** 2;
afterEach(resetWorkAhead);

it('tells whoever follows each time the pictures take more than ever before, until they stop', () => {
  const seen: number[] = [];
  const stop = picturesKept.follow(() => seen.push(picturesKept.most()));
  for (const bytes of [10 * MB, 30 * MB, 5 * MB, 30 * MB]) notePicturesKept(bytes);
  stop();
  notePicturesKept(40 * MB);
  expect(seen).toEqual([10 * MB, 30 * MB]);
  expect(picturesKept.most()).toBe(40 * MB);
});
