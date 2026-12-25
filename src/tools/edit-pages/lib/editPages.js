import { applyRotation, embedPageNumberFont, stampPageNumber } from '#lib/pages/pageOps.js';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { loadPdfWithPages } from '#lib/pdf/loadPdfPages.ts';
import { throwIfAborted } from '#lib/output/abort.js';
import { toBytes } from '#lib/output/toBytes.js';

/**
 * Edits pages in a PDF: reorders, removes, rotates, and/or adds page numbers.
 *
 * @param {File} file The original PDF file.
 * @param {Object} options
 * @param {number[]} options.pageOrder Final page order as 1-indexed original page numbers.
 *   e.g. [3,1,2] means output page 1 = original page 3, etc.
 *   If omitted defaults to original order.
 * @param {Set<number>} options.removedPageNums Set of 1-indexed original page numbers to remove.
 * @param {Object} options.rotations Map of { [1-indexed pageNumber]: degrees } to add to each page's rotation.
 * @param {boolean} options.addPageNumbers Whether to stamp sequential page numbers at the bottom centre.
 * @param {function} [onProgress] Progress callback (0–1).
 * @param {AbortSignal} [signal] Stops the run with an AbortError between pages and before saving.
 * @returns {Promise<Blob>} The modified PDF as a Blob.
 */
export async function editPages(
  file,
  { pageOrder = null, removedPageNums = new Set(), rotations = {}, addPageNumbers = false },
  onProgress,
  signal,
) {
  throwIfAborted(signal);
  const { PDFDocument } = await getPdfLib();
  const bytes = await toBytes(file);
  const srcDoc = (await loadPdfWithPages(bytes)).doc;
  // An owner-only file loads without a password, but its page streams are still
  // encrypted: copying them out would save a valid PDF of blank pages.
  if (srcDoc.isEncrypted) throw new Error('This PDF is password protected.');
  const originalCount = srcDoc.getPageCount();

  // Build the ordered list of 1-indexed page numbers to keep, in final output order.
  const orderedPageNums = (pageOrder ?? Array.from({ length: originalCount }, (_, i) => i + 1))
    .filter((pageNum) => !removedPageNums.has(pageNum));

  const totalOps = orderedPageNums.length;
  let opsDone = 0;

  // Copy the kept pages (in final order) into a new document.
  const outDoc = await PDFDocument.create();

  // One batch, 0-indexed. Never pdf-lib's copyPages: it brings removed pages along (PDK-258).
  const { copyPagesInto } = await import('#editor/adapters/pdf/keptPages.ts');
  const zeroIndexed = orderedPageNums.map((n) => n - 1);
  const copiedPages = await copyPagesInto(srcDoc, outDoc, zeroIndexed);

  let font = null;
  if (addPageNumbers) {
    font = await embedPageNumberFont(outDoc);
  }

  for (let i = 0; i < copiedPages.length; i++) {
    throwIfAborted(signal);
    const page = outDoc.addPage(copiedPages[i]);
    const originalPageNum = orderedPageNums[i];

    // Apply rotation delta (additive on top of any existing page rotation).
    applyRotation(page, rotations[originalPageNum]);

    // Stamp page number at bottom-centre.
    if (addPageNumbers) {
      stampPageNumber(page, `${i + 1}`, font);
    }

    opsDone++;
    onProgress?.(opsDone / totalOps);
  }

  throwIfAborted(signal);
  const modifiedBytes = await outDoc.save();
  return new Blob([modifiedBytes], { type: 'application/pdf' });
}
