import { describe, expect, it } from 'vitest';
import { englishSignMessages } from '#editor/registry/signMessages.ts';
import { indonesianSignMessages } from './indonesianMessages';

const placeholders = (value: unknown) =>
  typeof value === 'string' ? [...value.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort() : [];

describe('indonesianSignMessages (LOC-19)', () => {
  it('has exactly the English keys', () => {
    expect(Object.keys(indonesianSignMessages).sort()).toEqual(Object.keys(englishSignMessages).sort());
  });

  it('keeps every placeholder of the English string', () => {
    const english = englishSignMessages as unknown as Record<string, unknown>;
    const indonesian = indonesianSignMessages as unknown as Record<string, unknown>;
    for (const key of Object.keys(english)) {
      expect([key, placeholders(indonesian[key])]).toEqual([key, placeholders(english[key])]);
    }
  });

  it('uses no em or en dashes', () => {
    const offenders = Object.entries(indonesianSignMessages).filter(
      ([, value]) => typeof value === 'string' && /[–—]/.test(value),
    );
    expect(offenders).toEqual([]);
  });
});
