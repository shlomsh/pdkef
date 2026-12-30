import type { HistoryPlace } from '#editor/model/actionHistory.ts';
import { toBytes } from '#lib/output/toBytes.js';
import type { DetailEdits } from './detailEdits.js';
import type { SavedPlace } from './check/types.ts';
import type { PictureType } from './pictureType.ts';
import type { RedactElement } from './redactElements.ts';
import type { OnColours } from './unreadColour.ts';
import type { ExportTrace } from './exportTrace.ts';
import type { PictureStore } from './pictureStore.ts';
import type { OnSaveProgress } from './saveWork.ts';


/**
 * The redacted file for the open document: a picture in the same kind (RED-77), else a PDF.
 * `removedPlaces` is newest first.
 */
export async function buildRedactedFile(opts: {
  picture: PictureType | null;
  source: ArrayBuffer | File;
  elements: RedactElement[];
  removedPlaces: HistoryPlace[];
  details: DetailEdits;
  onProgress: OnSaveProgress;
  /** The source cannot be parsed by pdf-lib: every page becomes a picture and nothing else is kept. */
  pictures?: boolean;
  /** Where the export is, for a report of one that stalls. */
  trace?: ExportTrace;
  /** Told the page colours the export read for whiteouts that had none yet. */
  onColours?: OnColours;
  /** The pages' pictures from earlier saves (PDK-301). */
  store?: PictureStore;
}): Promise<Blob> {
  const { picture, source, elements, removedPlaces, details, onProgress, pictures, trace, onColours, store } = opts;
  trace?.phase('import');
  if (picture) {
    // One step, no page loop. Delete elements mean nothing on a picture; redactImage ignores them.
    const { redactImage } = await import('./redactImage.ts');
    // The source is what the session read at load, or the file itself read once more when it kept none.
    trace?.pages(1, 1);
    trace?.phase('pages');
    const blob = await redactImage({ bytes: await toBytes(source), type: picture }, elements, onColours, trace, onProgress);
    trace?.page(1);
    onProgress(1);
    return blob;
  }
  if (pictures) {
    // Picture-only export of a file pdf-lib cannot parse: removePlaces and details need a parsed document, so they are skipped.
    // DEBT-20: lazy for the same reason as below, so pdf-lib stays out of the first download.
    const { redactPdfAsPictures } = await import('./redact.js');
    const { blob } = await redactPdfAsPictures(source, elements, onProgress, { trace, onColours });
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
    trace,
    onColours,
    store,
  });
  return blob;
}
