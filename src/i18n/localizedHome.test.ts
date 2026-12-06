import { describe, expect, it } from 'vitest';
import { homeHrefFor } from './localizedHome';

// The shape getLocalizedHomeVariants returns: English always, plus one row per
// localizedHome entry. Indonesian has tool pages but no home entry (LOC-19).
const variants = [
  { locale: 'en' as const, path: '/' },
  { locale: 'he' as const, path: '/he/' },
];

describe('homeHrefFor', () => {
  it('links a locale with a built home to it', () => {
    expect(homeHrefFor('he', variants)).toBe('/he/');
    expect(homeHrefFor('en', variants)).toBe('/');
  });
  it('links a locale with no home to the English home, never a 404', () => {
    expect(homeHrefFor('id', variants)).toBe('/');
  });
});
