import { useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from 'pdfjs-dist';

type PdfLibReading = 'checking' | 'readable' | 'unreadable';

interface Rebuild { promise: Promise<ArrayBuffer>; controller: AbortController }

/**
 * A PDF pdf.js shows but pdf-lib cannot parse can still be filled and signed: once, right after open,
 * it is rebuilt as a picture-only PDF that pdf-lib reads, and only the export uses that copy. The
 * working bytes (`sourceBytes`, the draft and recents identity) are never replaced.
 *
 * - `reading`: whether pdf-lib reads the opened file, asked once per load (a restore asks again).
 * - `accepted`: the person has seen the notice this session (Escape, X and Continue all count).
 * - `exportBytes(bytes)`: what the export signs for those bytes, or null for the file's own. It never starts a
 *   rebuild before the person has accepted (null then; a speculative run fails quietly on the original), and
 *   reads only refs keyed on `bytes`, so a closure held from an older render answers correctly. A failed
 *   rebuild rejects, so the export shows its own generic failure.
 * A newer file or an unmount aborts the rebuild.
 */
export function usePicturesOnly(sourceBytes: ArrayBuffer | null, pdfDocument: PDFDocumentProxy | null) {
  const [checked, setChecked] = useState<{ bytes: ArrayBuffer; unreadable: boolean } | null>(null);
  const [acceptedBytes, setAcceptedBytes] = useState<ArrayBuffer | null>(null);
  // The probe in flight (or done) for one file; its promise records the answer itself, whoever started it.
  const checkRef = useRef<{ bytes: ArrayBuffer; promise: Promise<boolean> } | null>(null);
  const resultRef = useRef<{ bytes: ArrayBuffer; unreadable: boolean } | null>(null);
  const acceptedRef = useRef<ArrayBuffer | null>(null);
  const rebuildRef = useRef<{ bytes: ArrayBuffer; rebuild: Rebuild } | null>(null);
  const loaded = !!pdfDocument;

  const startRebuild = (bytes: ArrayBuffer): Rebuild => {
    const held = rebuildRef.current;
    if (held && held.bytes === bytes) return held.rebuild;
    held?.rebuild.controller.abort();
    const controller = new AbortController();
    // Loaded on demand: only a file pdf-lib cannot read ever needs the rebuild's code.
    const promise = import('../lib/rebuildAsPicturePdf.ts')
      .then(({ rebuildAsPicturePdf }) => rebuildAsPicturePdf(new Uint8Array(bytes), { signal: controller.signal })) // it copies for pdf.js itself
      .then((rebuilt: Uint8Array) => (rebuilt.byteOffset === 0 && rebuilt.byteLength === rebuilt.buffer.byteLength ? rebuilt.buffer : rebuilt.slice().buffer) as ArrayBuffer);
    const rebuild = { promise, controller };
    rebuildRef.current = { bytes, rebuild };
    promise.catch(() => {
      // expected: the export that awaits this rebuild reports and shows its failure; this only clears it so the next export retries (an abort is not a failure)
      if (rebuildRef.current?.rebuild === rebuild) rebuildRef.current = null;
    });
    return rebuild;
  };

  useEffect(() => {
    if (!sourceBytes || !loaded) return;
    if (checkRef.current?.bytes === sourceBytes) return;
    const record = (unreadable: boolean) => {
      resultRef.current = { bytes: sourceBytes, unreadable };
      setChecked({ bytes: sourceBytes, unreadable });
      return unreadable;
    };
    const promise = import('../lib/pdfLibReadable.ts')
      .then(({ isPdfLibUnreadable }) => isPdfLibUnreadable(new Uint8Array(sourceBytes)))
      // expected: a check that could not run leaves the file as readable, as before this notice existed
      .catch(() => false)
      .then(record);
    checkRef.current = { bytes: sourceBytes, promise };
  }, [sourceBytes, loaded]);

  // A newer file, or leaving the tree, retires the rebuild.
  useEffect(() => () => { rebuildRef.current?.rebuild.controller.abort(); }, [sourceBytes]);

  const reading: PdfLibReading = !sourceBytes || checked?.bytes !== sourceBytes ? 'checking' : checked.unreadable ? 'unreadable' : 'readable';
  const accepted = !!sourceBytes && acceptedBytes === sourceBytes;

  const accept = () => {
    if (!sourceBytes) return;
    acceptedRef.current = sourceBytes;
    setAcceptedBytes(sourceBytes);
    if (resultRef.current?.bytes === sourceBytes && resultRef.current.unreadable) startRebuild(sourceBytes);
  };

  const exportBytes = async (bytes: ArrayBuffer): Promise<ArrayBuffer | null> => {
    const check = checkRef.current;
    if (check?.bytes !== bytes || !(await check.promise)) return null;
    return acceptedRef.current === bytes ? startRebuild(bytes).promise : null;
  };

  return { reading, accepted, accept, exportBytes };
}
