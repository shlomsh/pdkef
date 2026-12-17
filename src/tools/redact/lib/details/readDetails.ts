import type { DocumentTraces } from '../documentTraces.js';

/**
 * RED-59: what a file says about itself, read from its bytes on the device.
 * pdf-lib and the adapter load on demand so /redact/'s first paint carries
 * neither. Reads the bytes held since load, never the picked File, which Chromium
 * refuses to read twice once it has moved on disk.
 */
export async function readDetails(bytes: ArrayBuffer): Promise<DocumentTraces> {
  const [{ openPdfDoc }, { readDocumentTraces }] = await Promise.all([
    import('#lib/pdf/openPdfDoc.ts'),
    import('../documentTraces.js'),
  ]);
  // The one Redact read that reports a repaired page list (DEBT-55): it runs once per open, the other reads stay quiet.
  const { doc } = await openPdfDoc(bytes, { updateMetadata: false, fast: true, repair: true });
  return readDocumentTraces(doc);
}
