import { isChunkLoadFailure } from '../app/chunkLoadFailure.ts';

/**
 * MEM-44: the PDF engine is a lazy chunk. A first visit that goes offline before the service worker
 * finished installing fails that import with the browser's chunk-load error; that is not a bad file.
 * Pass `navigator.onLine` read at the catch. A tool that wraps the failure (Unlock's UnreadablePdfError,
 * Merge's MergeFileError) keeps it as `cause`, so the chain is followed.
 */
export function isOfflineEngineFailure(error: unknown, online: boolean): boolean {
  if (online) return false;
  const seen = new Set<unknown>();
  for (let e: unknown = error; e && !seen.has(e); e = (e as { cause?: unknown }).cause) {
    seen.add(e);
    if (isChunkLoadFailure(e)) return true;
  }
  return false;
}
