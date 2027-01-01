import { allowWrites, refuseWrites } from '#lib/drafts/draftRemovalWatch.ts';
import { removeRecentEntry, sourceIdForBytes } from '#lib/drafts/draftStore.ts';

/**
 * Remove the file this tab has open. The caller reloads once it is true: only that also empties the page's memory. False
 * when the store could not remove it; the file then stays open and goes on being saved.
 */
export async function removeOpenFile(bytes: unknown): Promise<boolean> {
  // expected: bytes that cannot be hashed were never stored either (reported in draftSourceId.ts)
  const id = await sourceIdForBytes(bytes).catch(() => null);
  if (!id) return true;
  refuseWrites(id);
  const removed = await removeRecentEntry(id);
  if (!removed) allowWrites(id);
  return removed;
}

/** Remove a file another one has just taken the place of. `same`: the same file was picked again, and it stays. */
export async function clearReplacedFile(old: unknown, opened: unknown): Promise<'cleared' | 'same' | 'failed'> {
  // expected: bytes that cannot be hashed were never stored (reported in draftSourceId.ts)
  const [left, now] = await Promise.all([old, opened].map((bytes) => sourceIdForBytes(bytes).catch(() => null)));
  if (left && left === now) return 'same';
  return await removeOpenFile(old) ? 'cleared' : 'failed';
}
