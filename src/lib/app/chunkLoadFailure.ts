// Each browser's own wording of a failed dynamic import, then (MEM-51) the guard's own error and the link errors
// of a shared chunk that has no guard export yet; scripts/chunkInterfaceGuard.mjs owns both names.
const IMPORT_FAILURE = /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|pdkef:chunk-interface-mismatch|\bpdkefIface\b/i;

// Set on a failed import the page is already reloading for, whatever its wording (a cut-off file is a SyntaxError).
const RELOADING_FOR = Symbol.for('pdkef:chunk-load-failure');

export function markChunkLoadFailure(reason: unknown): void {
  if (reason instanceof Error) Object.assign(reason, { [RELOADING_FOR]: true });
}

export function isChunkLoadFailure(reason: unknown): boolean {
  return reason instanceof Error && (RELOADING_FOR in reason || IMPORT_FAILURE.test(reason.message));
}

/** Whether the error, or any error in its `cause` chain, is a chunk-load failure; a tool that wraps one keeps it as `cause`. */
export function hasChunkLoadFailure(error: unknown): boolean {
  const seen = new Set<unknown>();
  for (let e: unknown = error; e && !seen.has(e); e = (e as { cause?: unknown }).cause) {
    seen.add(e);
    if (isChunkLoadFailure(e)) return true;
  }
  return false;
}
