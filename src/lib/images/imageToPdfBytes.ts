import { imagesToPdf } from './imagesToPdf.js';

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
  } catch {
    // expected: a picture neither decoder can read; the session announces it
    throw new Error(`The picture ${file.name} could not be read.`);
  }
}
