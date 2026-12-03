import { hasChunkLoadFailure } from '../app/chunkLoadFailure.ts';

/**
 * MEM-44: the PDF engine is a lazy chunk. A first visit that goes offline before the service worker
 * finished installing fails that import with the browser's chunk-load error; that is not a bad file.
 * Pass `navigator.onLine` read at the catch. A tool that wraps the failure (Unlock's UnreadablePdfError,
 * Merge's MergeFileError) keeps it as `cause`, so the chain is followed.
 */
export function isOfflineEngineFailure(error: unknown, online: boolean): boolean {
  return !online && hasChunkLoadFailure(error);
}
