import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { homeHrefFor } from './localizedHome';
import { homeContent } from '../data/homeContent.js';
import { TOOL_PAGES } from '../lib/app/toolIds.ts';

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

// The word the sentence uses for each tool; a new tool that restores a draft needs one here.
const WORDS: Record<string, string> = {
  sign: 'Sign &amp; Fill',
  'highlight-pdf': 'Highlight',
  redact: 'Redact &amp; Blur',
  merge: 'Merge',
  'scan-to-pdf': 'Scan',
};

describe('the home page saved-progress sentence', () => {
  it('names every tool that restores a draft', () => {
    const restoring = TOOL_PAGES.filter((page) => 'restoresDraft' in page
      && existsSync(new URL(`../pages/${page.slug}.astro`, import.meta.url)));
    expect(restoring.length).toBeGreaterThan(0);
    const missing = restoring.filter(({ slug }) =>
      !WORDS[slug] || !homeContent.draftPersistence.availability.includes(`<strong>${WORDS[slug]}</strong>`));
    expect(missing.map(({ slug }) => slug)).toEqual([]);
  });
});
