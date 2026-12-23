import type { DeletablePdfObject } from '../components/DeletableObjectOverlay.tsx';

const read = new WeakMap<File, Promise<DeletablePdfObject[]>>();

/**
 * Everything a file draws that Delete can take out, read once per open file: the Delete tool and the note about a picture
 * elsewhere (PDK-227) both ask, and a read loads the whole file a second time while it works. A failed one is forgotten.
 */
export function listedObjects(file: File, fileBytes: ArrayBuffer | Uint8Array): Promise<DeletablePdfObject[]> {
  const known = read.get(file);
  if (known) return known;
  const reading: Promise<DeletablePdfObject[]> = import('./deleteObjects.js').then(({ listDeletableObjects }) => listDeletableObjects(fileBytes));
  read.set(file, reading);
  // expected: whoever asked reports it; here it only makes room for another try.
  reading.catch(() => read.delete(file));
  return reading;
}
