import { describe, expect, it } from 'vitest';
import { clearOldDrafts } from './oldDrafts.ts';

describe('clearOldDrafts', () => {
  it('resolves immediately when IndexedDB is unavailable', async () => {
    // Live control: Node really has no IndexedDB.
    expect(typeof indexedDB).toBe('undefined');
    await expect(clearOldDrafts()).resolves.toBeUndefined();
  });
});
