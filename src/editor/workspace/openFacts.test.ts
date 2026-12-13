import { describe, expect, it } from 'vitest';
import { bucketOpenSize } from './openFacts.ts';

const MiB = 1024 * 1024;

describe('bucketOpenSize', () => {
  it.each([
    [0, 'under_1mb'],
    [MiB - 1, 'under_1mb'],
    [MiB, 'under_10mb'],
    [10 * MiB - 1, 'under_10mb'],
    [10 * MiB, 'under_50mb'],
    [50 * MiB - 1, 'under_50mb'],
    [50 * MiB, 'over_50mb'],
    [500 * MiB, 'over_50mb'],
  ])('%i bytes is %s', (bytes, bucket) => {
    expect(bucketOpenSize(bytes)).toBe(bucket);
  });
});
