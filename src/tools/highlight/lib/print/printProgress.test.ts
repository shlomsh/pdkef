import { describe, expect, it } from 'vitest';
import { newPrintProgress } from './printProgress.ts';

describe('newPrintProgress', () => {
  it('starts each job at its first stage with nothing drawn, and shares nothing between jobs', () => {
    const first = newPrintProgress();
    first.drawn = 3;
    expect(newPrintProgress()).toEqual({ stage: 'page_sizes', drawn: 0, total: 0, loaded: 0 });
  });
});
