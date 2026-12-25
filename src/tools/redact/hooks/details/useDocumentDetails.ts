import { useEffect, useRef, useState } from 'preact/hooks';
import type { DocumentTraces } from '../../lib/documentTraces.js';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';
import { readDetails } from '../../lib/details/readDetails.ts';

/**
 * The file's details, read when the file's bytes change. Null while reading, with no bytes, or when the read fails.
 * ENC-02: `opened` is "pdf.js opened the document and it is not protected"; until then nothing is read,
 * so a protected file (which pdf-lib refuses) never reaches PDFDocument.load.
 * `onPicturesOnly` is called when pdf-lib cannot parse the file (the failure is still reported).
 */
export function useDocumentDetails(bytes: ArrayBuffer | null, opened: boolean, onPicturesOnly?: () => void, pages?: number): DocumentTraces | null {
  const [traces, setTraces] = useState<DocumentTraces | null>(null);
  const onPicturesOnlyRef = useRef(onPicturesOnly);
  onPicturesOnlyRef.current = onPicturesOnly;
  useEffect(() => {
    setTraces(null);
    if (!bytes || !opened) return;
    let current = true;
    readDetails(bytes).then(
      (read) => { if (current) setTraces(read); },
      (err) => {
        reportError('redact', documentFailed('RedactReadDetails', err, { bytes: bytes.byteLength, pages: known(pages) }), 'details_read');
        if (!current) return;
        setTraces(null);
        if (err instanceof PdfParseFailed) onPicturesOnlyRef.current?.();
      },
    );
    return () => { current = false; };
  }, [bytes, opened]);
  return traces;
}
