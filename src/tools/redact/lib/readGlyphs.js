// @ts-check
import { readPageGlyphs } from './pageGlyphs.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed, known } from '#lib/telemetry/failed.ts';

/**
 * Reads a pdf.js page's glyphs, or null when the page can't be read (a broken
 * content stream). A null page is saved as its picture alone, which is the
 * safe outcome. Glyphs in a font pdf.js never resolved are left out, never
 * placed by guesswork.
 *
 * `isStale` says the caller has moved on (its document was replaced and
 * destroyed); pdf.js then throws a TypeError from inside, which is not ours to
 * report, so a stale read returns null quietly.
 *
 * @param {Awaited<ReturnType<typeof import('#lib/pdf/loadPdfjs.js').getPdfjs>>} pdfjs
 * @param {import('pdfjs-dist').PDFPageProxy} pdfjsPage
 * @param {{ invisibleText?: boolean }} [options]
 * @param {() => boolean} [isStale]
 * @param {{ job?: string, bytes?: number, pages?: number }} [report] names a look that was skipped, and the file it was on
 * @returns {Promise<import('./pageGlyphs.ts').PageGlyph[] | null>}
 */
export async function readGlyphs(pdfjs, pdfjsPage, options, isStale, { job = 'RedactReadPageGlyphs', bytes, pages } = {}) {
  try {
    const operatorList = await pdfjsPage.getOperatorList({ annotationMode: pdfjs.AnnotationMode.DISABLE });
    return readPageGlyphs(operatorList, pdfjs.OPS, (/** @type {string} */ name) => {
      try {
        return pdfjsPage.commonObjs.get(name);
      } catch {
        // expected: pdf.js throws for an unresolved font name, handled as no font
        return null;
      }
    }, options);
  } catch (error) {
    if (isStale?.()) return null;
    reportError('redact', documentFailed(job, error, { bytes: known(bytes), pages: known(pages), page: pdfjsPage.pageNumber }), 'read_glyphs');
    console.error('Redact could not read a page\'s text', error);
    return null;
  }
}
