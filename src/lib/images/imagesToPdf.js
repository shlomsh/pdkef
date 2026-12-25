import { getPdfLib } from '../pdf/pdfLib.js';
import { addImagePage, UnreadableImageError, UnsupportedImageError } from './imagePage.js';
import { mimeTypeOf } from '../handoff/fileKind.js';
import { throwIfAborted } from '../output/abort.js';
import { readPickedFile } from '../files/readPickedFile.ts';

/** @testSeam */
export { UnreadableImageError, UnsupportedImageError };

// Combines image files into a single PDF, one image per page. With the default
// pageSize 'fit', each page is
// sized to match its image's pixel dimensions exactly (1 image pixel = 1 PDF
// point), so the image fills the page edge-to-edge with no distortion or
// letterboxing. Runs entirely in-memory in the browser - no network I/O.
// With an `onSkip`, a picture nothing can decode is left out and handed to it; the PDF builds from the rest.
// When there is no rest, or no `onSkip` to say so, the UnreadableImageError travels: no page goes missing unsaid.
/**
 * @param {File[]} files
 * @param {((fraction: number) => void) | undefined} [onProgress]
 * @param {AbortSignal} [signal]
 * @param {{ pageSize?: string, pointsPerPixel?: number, onSkip?: (file: File) => void, tool?: string }} [options] `tool` starts a read error's name.
 * @returns {Promise<Blob>}
 */
export async function imagesToPdf(files, onProgress, signal, { pageSize = 'fit', pointsPerPixel = 1, onSkip, tool = 'ImageToPdf' } = {}) {
  const { PDFDocument } = await getPdfLib();
  const pdf = await PDFDocument.create();
  let unreadable = null;

  for (let i = 0; i < files.length; i += 1) {
    throwIfAborted(signal);
    const file = files[i];
    const bytes = await readPickedFile(file, tool, files);

    try {
      await addImagePage(pdf, bytes, mimeTypeOf(file), file.name, { pageSize, pointsPerPixel });
    } catch (err) {
      if (!(err instanceof UnreadableImageError) || !onSkip) throw err;
      unreadable = err;
      onSkip(file); // expected: the person's file, neither decoder can read it
    }
    onProgress?.((i + 1) / files.length);
  }

  throwIfAborted(signal);
  // Every picture was left out: a PDF with no pages is no PDF, so the last one's error travels.
  if (unreadable && pdf.getPageCount() === 0) throw unreadable;
  const pdfBytes = await pdf.save();
  return new Blob([pdfBytes], { type: 'application/pdf' });
}
