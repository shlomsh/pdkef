import { describe, expect, it } from 'vitest';
import { watchOpen } from './openFacts.ts';

const MiB = 1024 * 1024;

describe('watchOpen facts', () => {
  it('carries a size band, never the byte count', () => {
    const open = watchOpen(5 * MiB);
    expect(open.facts(true, true).size).toBe('under_10mb');
    open.stop();
  });
});
