import { useEffect, useState } from 'preact/hooks';
import { readFailed } from '#lib/pdf/fileFailed.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { DeletablePdfObject } from '../components/DeletableObjectOverlay.tsx';
import type { Picture } from '../lib/find/picturePlaces.ts';

/**
 * The pictures the file draws, for the note about the same one elsewhere (PDK-227). Null until read, once per file and only when
 * `wanted`: it takes the reader Delete uses, which loads the whole file a second time while it works.
 */
export default function usePictures(file: File | null, fileBytes: ArrayBuffer | null, wanted: boolean): readonly Picture[] | null {
  const [read, setRead] = useState<{ file: File; pictures: readonly Picture[] } | null>(null);
  const pictures = read && read.file === file ? read.pictures : null;
  const start = wanted && pictures === null;

  useEffect(() => {
    if (!start || !file || !fileBytes) return undefined;
    let cancelled = false;
    const done = (found: readonly DeletablePdfObject[]) => {
      if (!cancelled) setRead({ file, pictures: found.flatMap(({ kind, id, pageIndex, rect, imageRef }) => (kind === 'image' && imageRef ? [{ id, pageIndex, rect, imageRef }] : [])) });
    };
    import('../lib/deleteObjects.js')
      .then(({ listDeletableObjects }) => listDeletableObjects(fileBytes))
      .then(done)
      .catch((err) => {
        // expected: a file pdf-lib cannot parse is reported once, by the details read (useDeletableObjects).
        if (!(err instanceof PdfParseFailed)) reportError('redact', readFailed(err, { bytes: fileBytes.byteLength }), 'list_pictures');
        done([]);
      });
    return () => { cancelled = true; };
  }, [start, file, fileBytes]);

  return pictures;
}
