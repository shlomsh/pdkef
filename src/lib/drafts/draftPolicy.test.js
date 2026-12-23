import { describe, expect, it } from 'vitest';
import { MAX_AGE_MS, createDraftRetention, getDraftExpiry, isDraftExpired, isFromNewerVersion } from './draftPolicy.js';

describe('workspace draft retention policy', () => {
  it('stamps only the saved timestamp', () => {
    expect(createDraftRetention(100)).toEqual({ savedAt: 100 });
  });

  it('derives expiry from the current retention policy', () => {
    expect(getDraftExpiry(100)).toBe(100 + MAX_AGE_MS);
  });

  it('expires drafts exactly at the derived expiry', () => {
    const savedAt = 100;
    expect(isDraftExpired(savedAt, savedAt + MAX_AGE_MS - 1)).toBe(false);
    expect(isDraftExpired(savedAt, savedAt + MAX_AGE_MS)).toBe(true);
  });

  it('keeps a draft for exactly 28 days', () => {
    const DAY = 24 * 60 * 60 * 1000;
    expect(isDraftExpired(0, 28 * DAY - 1)).toBe(false);
    expect(isDraftExpired(0, 28 * DAY)).toBe(true);
  });

  it('treats an invalid timestamp as expired', () => {
    expect(isDraftExpired(undefined, 100)).toBe(true);
  });
});

describe('isFromNewerVersion', () => {
  it('is true only for a finite schemaVersion above the current one', () => {
    expect(isFromNewerVersion({ schemaVersion: 4 }, 3)).toBe(true);
    for (const work of [{ schemaVersion: 3 }, { schemaVersion: 2 }, {}, { schemaVersion: '4' }, { schemaVersion: Infinity }, null, undefined]) {
      expect(isFromNewerVersion(work, 3)).toBe(false);
    }
  });
});
