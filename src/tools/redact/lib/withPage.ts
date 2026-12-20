import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

/**
 * PDK-165: a page read for its text is let go at once, so reading a long file
 * never holds every page's parsed content. pdf.js defers the cleanup while the
 * page is also being drawn, and a later draw reads it again.
 */
export async function withPage<T>(doc: PDFDocumentProxy, pageNumber: number, read: (page: PDFPageProxy) => Promise<T>): Promise<T> {
  const page = await doc.getPage(pageNumber);
  try {
    return await read(page);
  } finally {
    try {
      page.cleanup();
    } catch {
      // expected: cleanup is best effort and must never hide what the read returned or threw
    }
  }
}
