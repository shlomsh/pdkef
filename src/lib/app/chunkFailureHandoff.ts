import { hasChunkLoadFailure } from './chunkLoadFailure.ts';

/**
 * PDK-134: a tool that catches a failed file open itself hides a stale-build chunk failure from MEM-38's
 * reload path (src/site-lib/chunkReload.ts listens for this event). Online, a chunk-load failure is handed
 * over; the listener calls preventDefault when the page will reload (drafts flushed first, once per window).
 * `onlyThisFileOpen`: the file that just failed is all the tool has open, so a reload loses nothing and may go
 * past an 'open' update hold (an export in flight still holds it). Leave it false when other work sits in memory.
 */
export const CHUNK_FAILURE_EVENT = 'pdkef:chunk-failure';

export interface ChunkFailureDetail {
  error: unknown;
  onlyThisFileOpen: boolean;
}

/**
 * Call at a file-open catch, before showing an error. True: the page is reloading onto the current build,
 * so show no error, report nothing and go back to the empty state. False: not a stale-build failure, or the
 * reload path declined it (a repeat inside the window, a hold, no storage); handle the error as before.
 * Offline is MEM-44's case and is never handed over.
 */
export function handOffChunkFailure(error: unknown, deps: { online: boolean; target?: EventTarget; onlyThisFileOpen?: boolean }): boolean {
  if (!deps.online || !hasChunkLoadFailure(error)) return false;
  const target = deps.target ?? (typeof window === 'undefined' ? null : window);
  if (!target) return false;
  return !target.dispatchEvent(new CustomEvent(CHUNK_FAILURE_EVENT, { detail: { error, onlyThisFileOpen: deps.onlyThisFileOpen === true } satisfies ChunkFailureDetail, cancelable: true }));
}
