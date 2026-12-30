import { describe, expect, it } from 'vitest';
import { documentFailed } from './failed.ts';
import { englishOutOfMemory, isOutOfMemory, outOfMemoryLine } from './outOfMemory.ts';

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

describe('outOfMemoryLine (PDK-163)', () => {
  const line = (options: Parameters<typeof outOfMemoryLine>[2]) => outOfMemoryLine(englishOutOfMemory, 138_000_000, options);

  it("gives the file's size and the device's memory where the browser says it", () => {
    expect(line({ memoryGb: 4 })).toBe('This device ran out of memory. Your file is 138 MB, and working on it takes several times that. The device has about 4 GB of memory, shared by everything open on it. Closing other tabs and apps frees some of it.');
  });

  it.each([undefined, 0, 8, 32])('names no number the browser did not give, or may have rounded down (%s)', (memoryGb) => {
    // `undefined` falls back to the test browser's own navigator, which says nothing.
    expect(line({ memoryGb })).toBe("This device ran out of memory. Your file is 138 MB, and working on it takes several times that. The device's memory is shared by everything open on it. Closing other tabs and apps frees some of it.");
  });

  it('gives the size of all the files together when several are merged', () => {
    expect(line({ several: true, memoryGb: 2 })).toContain('Your files are 138 MB together, and merging them takes more memory than that. The device has about 2 GB');
  });
});
