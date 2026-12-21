/**
 * Every file Merge takes is read once, when it is added, and everything after that (inspection, the merge, the
 * autosave, the locked-file probe) reads these bytes, never the disk again. A browser can lose a picked file in the
 * minutes before Merge is pressed (moved, saved over, re-synced from a cloud folder), and the merge must not depend
 * on it (PDK-170).
 *
 * One copy per file in memory: the autosave hashes and stores this same buffer (it held one per file before PDK-170
 * too). A restored file also has its blob, made from the stored buffer, which is kept here rather than read again.
 * Keyed by the File itself (weakly), so a file Merge no longer holds, in its list or its undo history, takes its
 * bytes with it. Readers only read the buffer: none hands it to pdf.js, which would move it to its worker.
 */
const bytesOf = new WeakMap<File, Promise<ArrayBuffer>>();

/** The bytes of `file`, read the first time it is asked for. A failed read is not kept, so asking again reads again. */
export function readSourceBytes(file: File): Promise<ArrayBuffer> {
  let read = bytesOf.get(file);
  if (!read) {
    read = file.arrayBuffer();
    bytesOf.set(file, read);
    read.catch(() => {
      // expected: the caller sees the failure; dropping it lets a later ask read the file again
      if (bytesOf.get(file) === read) bytesOf.delete(file);
    });
  }
  return read;
}

/** A file made from bytes already in hand (a restored draft): these are its bytes, nothing to read. */
export function keepSourceBytes(file: File, bytes: ArrayBuffer): void {
  bytesOf.set(file, Promise.resolve(bytes));
}
