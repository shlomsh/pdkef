import { useEffect, useState } from 'preact/hooks';
import { documentFailed } from '#lib/telemetry/failed.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import type { Picture } from '../lib/find/picturePlaces.ts';
import { listedObjects } from '../lib/listedObjects.ts';

/**
 * The pictures the file draws, for the note about the same one elsewhere (PDK-227). Null until read, and read only when `wanted`.
 */
export default function usePictures(file: File | null, fileBytes: ArrayBuffer | null, wanted: boolean): readonly Picture[] | null {
  const [read, setRead] = useState<{ file: File; pictures: readonly Picture[] } | null>(null);
  const pictures = read && read.file === file ? read.pictures : null;
  const start = wanted && pictures === null;

  useEffect(() => {
    if (!start || !file || !fileBytes) return undefined;
    let cancelled = false;
    const done = (pictures: readonly Picture[]) => {
      if (!cancelled) setRead({ file, pictures });
    };
    listedObjects(file, fileBytes)
      .then((found) => done(found.flatMap(({ kind, imageRef, ...rest }) => (kind === 'image' && imageRef ? [{ ...rest, imageRef }] : []))))
      .catch((err) => {
        // expected: a file pdf-lib cannot parse is reported once, by the details read (useDocumentDetails).
        if (!(err instanceof PdfParseFailed)) reportError('redact', documentFailed('RedactListPictures', err, { bytes: fileBytes.byteLength, pages: 'unknown' }), 'list_pictures');
        done([]);
      });
    return () => { cancelled = true; };
  }, [start, file, fileBytes]);

  return pictures;
}
