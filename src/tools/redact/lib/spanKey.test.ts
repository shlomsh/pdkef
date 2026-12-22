import { expect, it } from 'vitest';
import { spanKey } from './spanKey.ts';

it('names the same bytes the same way, with or without an empty form path', () => {
  expect(spanKey({ start: 3, end: 9 })).toBe(spanKey({ start: 3, end: 9, formPath: [] }));
});

it('tells the same offsets in the page and in a Form apart', () => {
  const inForm = spanKey({ start: 3, end: 9, formPath: ['5 0 R'] });
  expect(inForm).not.toBe(spanKey({ start: 3, end: 9 }));
  expect(inForm).not.toBe(spanKey({ start: 3, end: 9, formPath: ['5 0 R', '6 0 R'] }));
});
