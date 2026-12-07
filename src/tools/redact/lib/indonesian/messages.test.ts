import { describe, expect, it } from 'vitest';
import { englishRedactMessages } from '../../messages.ts';
import { indonesianRedactMessages } from './messages';

const placeholders = (value: string) => [...value.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort();

const flatten = (value: unknown, path = ''): Array<[string, string]> => {
  if (typeof value === 'string') return [[path, value]];
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) =>
    flatten(child, path ? `${path}.${key}` : key),
  );
};

const english = new Map(flatten(englishRedactMessages));
const indonesian = new Map(flatten(indonesianRedactMessages));

// Product names and loanwords kept on purpose.
const KEPT = new Set(['blur', 'unlock', '. {reading}']);

describe('indonesianRedactMessages (LOC-20)', () => {
  it('has exactly the English keys, recursively', () => {
    expect([...indonesian.keys()].sort()).toEqual([...english.keys()].sort());
  });

  it('keeps every placeholder of the English string', () => {
    for (const [key, value] of english) {
      expect([key, placeholders(indonesian.get(key) ?? '')]).toEqual([key, placeholders(value)]);
    }
  });

  it('uses no em or en dashes', () => {
    expect([...indonesian].filter(([, value]) => /[–—]/.test(value))).toEqual([]);
  });

  it('translates every string except the kept names', () => {
    const same = [...indonesian].filter(
      ([key, value]) => value === english.get(key) && !KEPT.has(value.toLowerCase()),
    );
    expect(same).toEqual([]);
  });
});
