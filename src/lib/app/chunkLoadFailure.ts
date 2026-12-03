// Each browser's own wording of a failed dynamic import, then (MEM-51) the guard's own error and the link errors
// of a shared chunk that has no guard export yet; scripts/chunkInterfaceGuard.mjs owns both names.
const IMPORT_FAILURE = /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|pdkef:chunk-interface-mismatch|\bpdkefIface\b/i;

export function isChunkLoadFailure(reason: unknown): boolean {
  return reason instanceof Error && IMPORT_FAILURE.test(reason.message);
}
