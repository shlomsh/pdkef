import { expect, it } from 'vitest';
import { placeName } from './placeName.ts';

it.each([
  [{ region: 'Nakuru', country: 'KE' }, 'Nakuru, Kenya'],
  [{ country: 'IL' }, 'Israel'],
  [{ country: '??' }, '??'],
  [{}, ''],
])('%o reads "%s"', (place, text) => {
  expect(placeName(place)).toBe(text);
});
