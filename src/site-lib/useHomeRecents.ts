import { useEffect, useState } from 'preact/hooks';
import { readRecentFiles, removeRecentEntry } from '#lib/drafts/draftStore.ts';
import type { RecentFileItem } from './RecentFiles.tsx';
import { SAVED_FILES_HINT, savedFilesRows } from './savedFilesHint.ts';

/* MEM-03: every entry in the recency index - Sign/Redact source PDFs and a
   Merge file set alike - is an ordinary row now that work lives on the entry
   rather than in a separate per-tool draft slot (draftStore.ts's one memory
   space). There is no longer a Merge-only row to read separately and dedupe
   against this list. readRecentFiles() already caps at six itself; the slice
   here is the same belt-and-suspenders this always had, not new capping
   logic. */
function readHomeRecents(): RecentFileItem[] {
  const files = readRecentFiles().map((entry: any) => ({ ...entry, cacheId: entry.id })).slice(0, 6);
  // The hint picks the launcher's layout, so it changes here, before the state does: both land in one paint,
  // including the first one after a back/forward restore.
  if (files.length) document.documentElement.setAttribute(SAVED_FILES_HINT, savedFilesRows(files.length));
  else document.documentElement.removeAttribute(SAVED_FILES_HINT);
  return files;
}

/**
 * The home page's recents: null until mounted (see the note on this state in
 * FileDropzone.tsx), kept current across tabs and back/forward restores, and
 * MEM-30's removal. The store resolves false rather than
 * throwing, so `settled` hears every outcome.
 */
export function useHomeRecents(settled: (ok: boolean) => void) {
  const [recents, setRecents] = useState<RecentFileItem[] | null>(null);
  useEffect(() => {
    const refresh = () => setRecents(readHomeRecents());
    refresh();
    window.addEventListener('pageshow', refresh);
    window.addEventListener('storage', refresh);
    return () => { window.removeEventListener('pageshow', refresh); window.removeEventListener('storage', refresh); };
  }, []);
  const finish = (ok: boolean) => {
    if (ok) {
      setRecents(readHomeRecents());
      try {
        sessionStorage.removeItem('pdkef:place'); // where it was read at (readingPlace.ts)
      } catch {
        // expected: blocked storage holds no place
      }
    }
    settled(ok);
  };
  return {
    recents,
    removeRecent: (file: RecentFileItem) => { if (file.cacheId) void removeRecentEntry(file.cacheId).then(finish); }, // reason: the store resolves false instead of rejecting
  };
}
