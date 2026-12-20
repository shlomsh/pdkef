/**
 * Why an open is taking long (PDK-144): the reader is not ready (still downloading, or stuck), or it has the file and
 * is working on it. `not-kept`: the person pressed Reload and the picked file could not be stored for it.
 */
export type SlowOpen = 'reader' | 'file' | 'large-file' | 'not-kept';

/** From here the size is named as the reason. A starting number, not a measured one (docs/error-context.md). */
const LARGE_FILE_BYTES = 50 * 1024 * 1024;

/** Pure. `received`: the reader said it has the file. */
export function slowOpenReason(received: boolean, byteLength: number): SlowOpen {
  if (!received) return 'reader';
  return byteLength >= LARGE_FILE_BYTES ? 'large-file' : 'file';
}
