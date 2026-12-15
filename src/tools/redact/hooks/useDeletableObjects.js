import { useEffect, useRef, useState } from 'preact/hooks';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';

/**
 * Finds the images and text runs the Delete tool can offer to remove, for the
 * currently loaded file.
 *
 * Runs once per `file` identity, reusing the bytes already held in
 * `fileBytesRef` rather than re-reading the File a second time (the same
 * bytes `redactPdf`'s own pdf-lib pass would read). Any failure - a file this
 * lexer cannot parse at all, not just one odd page - yields an empty list
 * rather than throwing: Delete mode then simply has nothing to highlight,
 * which is the same "no highlight, no delete" fallback `listDeletableObjects`
 * already applies per page. The scanner itself arrives by dynamic import
 * (DEBT-20): it carries @cantoo/pdf-lib, and nothing here runs until a file is
 * open, so /redact/ has no reason to download it before then. A chunk that
 * fails to load is just another unreadable-PDF case and takes the same path.
 *
 * @param {File|null} file identity that triggers a re-scan
 * @param {ArrayBuffer|Uint8Array|null} fileBytes the loaded file's bytes
 * @param {() => void} [onPicturesOnly] called when pdf-lib cannot parse the file; that failure is
 *   reported once, by the details read, so it is neither reported nor logged here
 * @returns {Array} objects as reported by `listDeletableObjects`
 */
export default function useDeletableObjects(file, fileBytes, onPicturesOnly) {
  const [objects, setObjects] = useState([]);
  const onPicturesOnlyRef = useRef(onPicturesOnly);
  onPicturesOnlyRef.current = onPicturesOnly;

  useEffect(() => {
    let cancelled = false;

    if (!file || !fileBytes) {
      setObjects([]);
      return undefined;
    }

    import('../lib/deleteObjects.js')
      .then(({ listDeletableObjects }) => listDeletableObjects(fileBytes))
      .then((found) => {
        if (!cancelled) setObjects(found);
      })
      .catch((err) => {
        if (err instanceof PdfParseFailed) {
          if (!cancelled) {
            setObjects((prev) => (prev.length ? [] : prev));
            onPicturesOnlyRef.current?.();
          }
          return;
        }
        reportError('redact', err, 'list_objects');
        console.error('Could not read deletable objects from this PDF', err);
        if (!cancelled) setObjects((prev) => (prev.length ? [] : prev));
      });

    return () => {
      cancelled = true;
    };
  }, [file, fileBytes]);

  return objects;
}
