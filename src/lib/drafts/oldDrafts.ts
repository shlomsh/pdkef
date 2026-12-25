import { hasIndexedDB, withStore } from './draftIdb.ts';

// Before 2026-09-15 a tool kept its one saved file under its own name. Saved work lasts 28 days
// (draftPolicy.js), so none of those can be opened again, but a row left behind still holds a
// person's PDF: it is deleted, never read.
const OLD_TOOLS = ['sign', 'redact', 'merge'];

let cleared: Promise<void> | null = null;

/** Delete the rows and hints of the old layout, once per page load. Never rejects. */
export function clearOldDrafts(): Promise<void> {
  if (!hasIndexedDB()) return Promise.resolve();
  cleared ??= withStore('readwrite', (store) => {
    for (const tool of OLD_TOOLS) store.delete(tool);
  }).then(() => {
    for (const tool of OLD_TOOLS) {
      localStorage.removeItem(`pdf-toolkit:workspace:has-draft:${tool}`);
      localStorage.removeItem(`pdf-toolkit:workspace:draft-meta:${tool}`);
    }
  }).catch((e) => {
    // expected: the next page load tries again, and the caller's own read or save reports a broken database
    console.error('draftStore.clearOldDrafts failed:', e);
  });
  return cleared;
}
