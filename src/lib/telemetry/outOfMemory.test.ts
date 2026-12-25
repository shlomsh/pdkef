import { describe, expect, it } from 'vitest';
import { documentFailed } from './failed.ts';
import { isOutOfMemory, outOfMemoryLine } from './outOfMemory.ts';

describe('isOutOfMemory (PDK-163)', () => {
  it.each([
    new RangeError('Array buffer allocation failed'),
    new Error('Data cannot be cloned, out of memory.'),
    documentFailed('SignFileRead', new RangeError('Array buffer allocation failed'), { bytes: 9, pages: 'unknown' }),
  ])('knows a shortage the browser names, and our own report of it: %s', (error) => {
    expect(isOutOfMemory(error)).toBe(true);
  });

  it.each([new Error('Invalid PDF structure.'), new RangeError('Maximum call stack size exceeded'), 'out of memory', null])(
    'leaves every other failure alone: %s', (error) => {
      expect(isOutOfMemory(error)).toBe(false);
    });
});

it("outOfMemoryLine puts the file's size in the line (PDK-163)", () => {
  expect(outOfMemoryLine('No memory for {size}.', 53_000_000)).toBe('No memory for 53 MB.');
});
