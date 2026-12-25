import { describe, expect, it } from 'vitest';
import { isOutOfMemory, outOfMemoryLine } from './outOfMemory.ts';

describe('isOutOfMemory (PDK-163)', () => {
  it.each([
    new RangeError('Array buffer allocation failed'),
    new Error('Data cannot be cloned, out of memory.'),
    new Error('could not save', { cause: new RangeError('Out of memory') }),
  ])('knows a shortage the browser names, wrapped or not: %s', (error) => {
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
