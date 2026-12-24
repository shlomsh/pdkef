import { imagesToPdf, UnreadableImageError } from './imagesToPdf.js';
import { markReported, reportError } from '../telemetry/errorReport.ts';
import { documentFailed } from '../telemetry/failed.ts';

/**
 * RED-77: Redact opens a PNG or JPG as a one-page PDF exactly the picture's size, built by the shared
 * images-to-PDF path (JPEG EXIF orientation becomes the page's rotation there). The session keeps the
 * picture's own bytes as the source; only pdf.js reads this PDF.
 */
export async function imageToPdfBytes(file: File, bytes: ArrayBuffer): Promise<ArrayBuffer> {
  try {
    // The session already read the picture: hand the shared path a File over those same bytes.
    const source = new File([bytes], file.name, { type: file.type });
    const pdf = await imagesToPdf([source], undefined, undefined, { pageSize: 'fit' });
    return await pdf.arrayBuffer();
  } catch (error) {
    // expected: a picture neither decoder can read is the person's file; the session announces it, nothing is reported
    if (error instanceof UnreadableImageError) {
      markReported(error);
      throw error;
    }
    const named = documentFailed('PictureOpen', error, { bytes: bytes.byteLength, pages: 1 });
    reportError('pdf_tool_run', named, 'image_to_pdf');
    markReported(named);
    throw named;
  }
}
