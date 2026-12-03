import type { HistoryPlace } from '#editor/model/actionHistory.ts';
import type { DetailEdits } from './detailEdits.js';
import type { SavedPlace } from './check/types.ts';
import type { PictureType } from './pictureType.ts';
import type { RedactElement } from './redactElements.ts';

/** The source as bytes: what the session read at load, or the file itself read once more when it kept none. */
const toBuffer = (source: ArrayBuffer | File): Promise<ArrayBuffer> => (source instanceof ArrayBuffer ? Promise.resolve(source) : source.arrayBuffer());

/**
 * The redacted file for the open document: a picture in the same kind (RED-77), else a PDF.
 * `removedPlaces` is newest first; `onProgress` is only called for a PDF (a picture is one step).
 */
export async function buildRedactedFile(opts: {
  picture: PictureType | null;
  source: ArrayBuffer | File;
  elements: RedactElement[];
  removedPlaces: HistoryPlace[];
  details: DetailEdits;
  onProgress: (progress: number) => void;
}): Promise<Blob> {
  const { picture, source, elements, removedPlaces, details, onProgress } = opts;
  if (picture) {
    // One step, no page loop. Delete elements mean nothing on a picture; redactImage ignores them.
    const { redactImage } = await import('./redactImage.ts');
    const blob = await redactImage({ bytes: await toBuffer(source), type: picture }, elements);
    onProgress(1);
    return blob;
  }
  // DEBT-20: applyPageEdits pulls in @cantoo/pdf-lib, which is only needed
  // to write the export. Importing it here instead of at module scope keeps
  // it out of everything /redact/ downloads and compiles before a file is
  // even open. A failed chunk load lands in the same catch as a failed
  // export, which is the right outcome: the boxes stay, the message is
  // "try again". Repeat exports reuse the module registry's copy.
  const [{ applyPageEdits }, { removePlaces }] = await Promise.all([
    import('./applyPageEdits.js'),
    import('./check/removePlaces.ts'),
  ]);
  // RED-60: every removal replays, oldest first, onto the new document.
  const places = [...removedPlaces].reverse();
  const { blob } = await applyPageEdits(source, elements, onProgress, {
    finish: (doc) => removePlaces(doc, places as SavedPlace[]),
    details,
  });
  return blob;
}
