// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { MAX_AGE_MS } from '#lib/drafts/draftPolicy.js';
import { RECENT_FILES_META_KEY } from '#lib/drafts/recentFilesKey.js';
import { SAVED_FILES_HINT, savedFilesHintScript } from './savedFilesHint.ts';

const saved = (count: number, savedAt = Date.now()) => JSON.stringify(Array.from({ length: count }, (_, i) => ({ id: `f${i}`, savedAt })));

/** The hint left on <html> by the text the page ships, for what this browser has stored. */
function hintFor(stored: string | null) {
  document.documentElement.removeAttribute(SAVED_FILES_HINT);
  if (stored === null) localStorage.removeItem(RECENT_FILES_META_KEY);
  else localStorage.setItem(RECENT_FILES_META_KEY, stored);
  new Function(savedFilesHintScript)();
  return document.documentElement.getAttribute(SAVED_FILES_HINT);
}

describe('the saved files hint, set before the home page is painted', () => {
  afterEach(() => { localStorage.clear(); document.documentElement.removeAttribute(SAVED_FILES_HINT); });

  it('says how many rows of three the files take', () => {
    expect([1, 3, 4, 6].map((count) => hintFor(saved(count)))).toEqual(['1', '1', '2', '2']);
  });

  it('says nothing without files, with only expired ones, or with an index it cannot read', () => {
    expect([null, '[]', saved(2, Date.now() - MAX_AGE_MS - 1000), 'not json', '{}', '[null]'].map(hintFor)).toEqual([null, null, null, null, null, null]);
  });
});
