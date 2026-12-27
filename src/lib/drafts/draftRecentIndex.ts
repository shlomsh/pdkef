import { isDraftExpired } from './draftPolicy.js';
import { RECENT_FILES_META_KEY } from './recentFilesKey.js';
import { isObject } from './draftRecords.ts';
import type { DraftEntry } from './draftRecords.ts';
import { reportStoreError, reqToPromise, withStore } from './draftIdb.ts';

// Which entry a tool currently considers "the one it's on", by id. Replaces
// the old has-draft/draft-meta pair: those said "a draft exists for this
// tool"; this says "here is the entry (if any) this tool is on", and every
// other synchronous read below (hasDraftHint, readDraftMeta) resolves through
// it against the recents index. Reading and writing the pointer never touches
// IndexedDB, for the same pre-paint reason the old hint didn't: a tool page
// needs this synchronously, before the async IndexedDB read and Preact
// hydration would otherwise decide it and cost a real, input-less layout
// shift. See ToolPageLayout.astro's blocking head script for the other half.
const CURRENT_ENTRY_PREFIX = 'pdf-toolkit:workspace:current:';

/** Point `tool` at entry `id`. Exported for MEM-02/03: the home page sets this
 * when it opens a recent tile, and saveDraft/cacheRecentFile set it here too. */
export function setCurrentEntry(tool: string, id: string) {
  try {
    localStorage.setItem(CURRENT_ENTRY_PREFIX + tool, id);
  } catch {
    // expected: Best-effort, like every other localStorage write in this file.
  }
}

/** Drop `tool`'s pointer, e.g. once its work on that entry has been cleared. */
export function clearCurrentEntry(tool: string) {
  try {
    localStorage.removeItem(CURRENT_ENTRY_PREFIX + tool);
  } catch {
    // expected: best-effort like every other localStorage write in this file
  }
}

/** The entry id `tool` currently points at, or null. Synchronous, best-effort -
 * the id may point at an entry that has since expired or been evicted; callers
 * that care use hasDraftHint/loadDraft, which check against the live index. */
export function readCurrentEntryId(tool: string): string | null {
  try {
    return localStorage.getItem(CURRENT_ENTRY_PREFIX + tool) || null;
  } catch {
    // expected: blocked storage, no current-entry pointer
    return null;
  }
}

// The bounded recency cache: up to six entries' display metadata, readable
// without opening IndexedDB, which is what makes the home page's launcher
// cheap to render and makes hasDraftHint/readDraftMeta possible before first
// paint. The actual PDF bytes and `work` live only in IndexedDB; this index
// never carries them. Its key, RECENT_FILES_META_KEY, lives in recentFilesKey.js.
const RECENT_FILE_PREFIX = 'recent:';
const WORK_PREFIX = 'work:';
export const MAX_RECENT_FILES = 6;

export const recentFileKey = (id: string) => `${RECENT_FILE_PREFIX}${id}`;
/** IndexedDB key for what the tools did to entry `id` (draftWork.ts). */
export const workRecordKey = (id: string) => `${WORK_PREFIX}${id}`;

export function writeRecentFiles(entries: DraftEntry[]) {
  let json = '';
  try {
    json = JSON.stringify(entries);
    localStorage.setItem(RECENT_FILES_META_KEY, json);
  } catch (error) {
    // expected: blocked storage is quiet, and no failure here may stop a PDF from opening. A full one loses
    // the recent tiles, so it is reported.
    if ((error as Error).name === 'QuotaExceededError') {
      reportStoreError('drafts', error, 'write_recent_index', 'RecentIndexWrite', { op: 'write', bytes: json.length });
    }
  }
}

function validIndexEntry(entry: unknown): entry is DraftEntry {
  return isObject(entry)
    && typeof entry.id === 'string' && entry.id.length > 0
    && typeof entry.tool === 'string' && entry.tool.length > 0
    && typeof entry.fileName === 'string'
    && Number.isFinite(entry.savedAt)
    && !isDraftExpired(entry.savedAt);
}

export function readIndexEntries(): DraftEntry[] {
  try {
    const raw = localStorage.getItem(RECENT_FILES_META_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const entries = parsed
      .filter(validIndexEntry)
      .sort((a, b) => b.savedAt - a.savedAt)
      .filter((entry) => {
        if (seen.has(entry.id)) return false;
        seen.add(entry.id);
        return true;
      })
      .slice(0, MAX_RECENT_FILES);
    // Expired or malformed entries must not leave an ever-growing stale index.
    if (entries.length !== parsed.length) writeRecentFiles(entries);
    return entries;
  } catch {
    // expected: unparseable stored index falls back to []
    return [];
  }
}

export function removeRecentMeta(id: string) {
  writeRecentFiles(readIndexEntries().filter((entry) => entry.id !== id));
}

/**
 * Upsert one entry's row in the recency index and cap it at MAX_RECENT_FILES,
 * ordered by `savedAt` alone - no ranking by whether an entry carries work
 * (see this file's header comment). Returns the kept rows so
 * callers can prune IndexedDB records that fell out of them.
 */
export function upsertIndexEntry({ id, tool, fileName, fileType, savedAt, preview, pageCount, fileCount, hasWork }: DraftEntry): DraftEntry[] {
  const existing = readIndexEntries();
  const previous = existing.find((entry) => entry.id === id);
  const resolvedPreview = preview ?? previous?.preview;
  const resolvedPageCount = pageCount ?? previous?.pageCount;
  const resolvedFileCount = fileCount ?? previous?.fileCount;
  const row = {
    id,
    tool,
    fileName,
    fileType,
    savedAt,
    ...(resolvedPreview ? { preview: resolvedPreview } : {}),
    ...(resolvedPageCount !== undefined ? { pageCount: resolvedPageCount } : {}),
    ...(resolvedFileCount !== undefined ? { fileCount: resolvedFileCount } : {}),
    ...(hasWork && hasWork.length > 0 ? { hasWork } : {}),
  };
  const kept = [row, ...existing.filter((entry) => entry.id !== id)]
    .sort((a, b) => b.savedAt - a.savedAt)
    .slice(0, MAX_RECENT_FILES);
  writeRecentFiles(kept);
  return kept;
}

/** Patch just the `hasWork` field of an existing index row, e.g. after
 * deleteDraft clears one tool's work but the entry itself stays in recents.
 * A no-op if the row already fell out of the index (nothing to patch). */
export function updateIndexHasWork(id: string, hasWorkKeys: string[]) {
  const entries = readIndexEntries();
  const index = entries.findIndex((entry) => entry.id === id);
  if (index === -1) return;
  const { hasWork: _hasWork, ...rest } = entries[index];
  const next = [...entries];
  next[index] = hasWorkKeys.length > 0 ? { ...rest, hasWork: hasWorkKeys } : rest;
  writeRecentFiles(next);
}

/** How long a stored file may go unlisted before it counts as left behind. */
const UNLISTED_GRACE_MS = 5 * 60 * 1000;

/**
 * Delete stored entries the recency index no longer names, so binary storage stays bounded to the same six PDFs.
 * Runs in its own transaction, after the save's, so another save (here or in another tab) may have stored a file
 * whose row is not written yet (PDK-275). An entry therefore goes only when this save pushed its row off `before`
 * and it was not stored again since, or when it has stayed unlisted for UNLISTED_GRACE_MS.
 */
export async function pruneOrphans(before: DraftEntry[]) {
  try {
    // Keys, then the small work records of unlisted entries only: never a stored PDF (PDK-167).
    await withStore('readwrite', (store) => reqToPromise(store.getAllKeys()).then((keys) => {
      // A row that could not be written leaves its file unlisted: the grace keeps it.
      const keep = new Set(readIndexEntries().map((row) => row.id));
      for (const key of keys) {
        const [, id] = /^(?:recent|work):(.*)/.exec(String(key)) ?? [];
        if (!id || keep.has(id)) continue;
        // A callback per key, so the deletes stay in this transaction.
        const request = store.get(workRecordKey(id));
        request.onsuccess = () => {
          // Kept when stored after its row was listed, or, never listed here, within the grace. No work record (a tab
          // still on the version before PDK-167 wrote it) compares false, so it gets no grace, as before PDK-275.
          const since = before.find((row) => row.id === id)?.savedAt ?? Date.now() - UNLISTED_GRACE_MS;
          if (request.result?.savedAt > since) return;
          store.delete(key);
        };
      }
    }));
  } catch (e) {
    // expected: the next save prunes again; reported so a store that only grows is seen
    reportStoreError('drafts', e, 'prune_orphans', 'DraftPrune', { op: 'remove', bytes: 'unknown' });
  }
}

/** Every `[tool, entry id]` pointer in storage. Removal needs the pointers that
 * name an entry, including ones the recents index no longer lists. */
function readCurrentPointers(): [tool: string, id: string][] {
  try {
    const pointers: [string, string][] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key?.startsWith(CURRENT_ENTRY_PREFIX)) continue;
      const id = localStorage.getItem(key);
      if (id) pointers.push([key.slice(CURRENT_ENTRY_PREFIX.length), id]);
    }
    return pointers;
  } catch {
    // expected: blocked storage, no pointers
    return [];
  }
}

/**
 * The tools whose current-entry pointer is one of `ids`.
 * @testSeam
 */
export function toolsPointingAt(ids: Set<string>, pointers: [string, string][]): string[] {
  return pointers.filter(([, id]) => ids.has(id)).map(([tool]) => tool);
}

/** Drop everything the index and the pointers say about a removed entry. */
export function forgetIndexEntry(id: string) {
  removeRecentMeta(id);
  toolsPointingAt(new Set([id]), readCurrentPointers()).forEach(clearCurrentEntry);
}
