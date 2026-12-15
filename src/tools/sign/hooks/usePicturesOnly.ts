import { useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';

export type PdfLibReading = 'checking' | 'readable' | 'unreadable';

interface Rebuild { promise: Promise<ArrayBuffer>; controller: AbortController }

/**
 * A PDF pdf.js shows but pdf-lib cannot parse can still be filled and signed: once, right after open,
 * it is rebuilt as a picture-only PDF that pdf-lib reads, and only the export uses that copy. The
 * working bytes (`sourceBytes`, the draft and recents identity) are never replaced.
 *
 * - `reading`: whether pdf-lib reads the opened file, asked once per load (a restore asks again).
 * - `accepted`: the person has seen the notice this session (Escape, X and Continue all count).
 * - `exportBytes()`: what the export signs, or null for the file's own bytes. Awaits the rebuild
 *   `accept` started; a failed rebuild rejects, so the export shows its own generic failure.
 * A newer file or an unmount aborts the rebuild.
 */
export function usePicturesOnly(sourceBytes: ArrayBuffer | null, pdfDocument: PDFDocumentProxy | null) {
  const [checked, setChecked] = useState<{ bytes: ArrayBuffer; unreadable: boolean } | null>(null);
  const [acceptedBytes, setAcceptedBytes] = useState<ArrayBuffer | null>(null);
  const checkRef = useRef<{ bytes: ArrayBuffer; promise: Promise<boolean> } | null>(null);
  const rebuildRef = useRef<{ bytes: ArrayBuffer; rebuild: Rebuild } | null>(null);
  const bytesRef = useRef(sourceBytes);
  bytesRef.current = sourceBytes;

  const startRebuild = (bytes: ArrayBuffer): Rebuild => {
    const held = rebuildRef.current;
    if (held && held.bytes === bytes) return held.rebuild;
    held?.rebuild.controller.abort();
    const controller = new AbortController();
    // Loaded on demand: only a file pdf-lib cannot read ever needs the rebuild's code.
    const promise = import('../lib/rebuildAsPicturePdf.js')
      .then(({ rebuildAsPicturePdf }) => rebuildAsPicturePdf(new Uint8Array(bytes.slice(0)), { signal: controller.signal }))
      .then((rebuilt: Uint8Array) => rebuilt.slice().buffer as ArrayBuffer);
    const rebuild = { promise, controller };
    rebuildRef.current = { bytes, rebuild };
    // A failure is the export's to show; one that nobody awaited (or an abort) is not an unhandled rejection.
    promise.catch(() => { if (rebuildRef.current?.rebuild === rebuild) rebuildRef.current = null; });
    return rebuild;
  };

  useEffect(() => {
    if (!sourceBytes || !pdfDocument) return undefined;
    if (checkRef.current?.bytes === sourceBytes) return undefined;
    let current = true;
    const promise = import('../lib/pdfLibReadable.ts').then(({ isPdfLibUnreadable }) => isPdfLibUnreadable(new Uint8Array(sourceBytes.slice(0))));
    checkRef.current = { bytes: sourceBytes, promise };
    promise.then((unreadable) => { if (current) setChecked({ bytes: sourceBytes, unreadable }); }).catch(() => {
      // expected: a check that could not run leaves the file as readable, as before this notice existed
      if (current) setChecked({ bytes: sourceBytes, unreadable: false });
    });
    return () => { current = false; };
  }, [sourceBytes, pdfDocument]);

  // A newer file, or leaving the tree, retires the rebuild.
  useEffect(() => () => { rebuildRef.current?.rebuild.controller.abort(); }, [sourceBytes]);

  const reading: PdfLibReading = !sourceBytes || checked?.bytes !== sourceBytes ? 'checking' : checked.unreadable ? 'unreadable' : 'readable';
  const accepted = !!sourceBytes && acceptedBytes === sourceBytes;

  const accept = () => {
    if (!sourceBytes) return;
    setAcceptedBytes(sourceBytes);
    if (reading === 'unreadable') startRebuild(sourceBytes);
  };

  const exportBytes = async (): Promise<ArrayBuffer | null> => {
    const bytes = bytesRef.current;
    if (!bytes) return null;
    const unreadable = reading !== 'readable' && checkRef.current?.bytes === bytes ? await checkRef.current.promise.catch(() => false) : false;
    if (!unreadable) return null;
    return startRebuild(bytes).promise;
  };

  return { reading, accepted, accept, exportBytes };
}
