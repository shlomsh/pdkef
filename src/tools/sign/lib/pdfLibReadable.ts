/**
 * Whether pdf-lib cannot parse a file that pdf.js may still open. True only when `openPdfDoc`
 * rejects with `PdfParseFailed`; any other error is the caller's to handle, so it is rethrown.
 */
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';
import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';

export async function isPdfLibUnreadable(bytes: Uint8Array): Promise<boolean> {
  try {
    await openPdfDoc(bytes, { updateMetadata: false, fast: true, encryption: 'ignore' });
    return false;
  } catch (error) {
    if (error instanceof PdfParseFailed) return true;
    throw error;
  }
}
