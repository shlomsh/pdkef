// @ts-check
import { redactPdf } from './redact.js';
import { deleteObjectsFromPdf } from './deleteObjects.js';
import { deleteWork, drawWork } from './saveWork.ts';

/**
 * Applies a Redact-tool session's elements to a PDF: `delete`-type elements
 * remove the underlying PDF object (vector-preserving), everything else
 * (blackout/blur/whiteout boxes and the blur and whiteout brush
 * strokes, which redactPdf counts as covering their page) redacts and flattens as `redactPdf` always has.
 *
 * The two run in sequence, deletions first, because they compose cleanly in
 * that order and not the reverse: `redactPdf` copies untouched pages
 * losslessly and only rasterizes a page that actually has a box on it, so a
 * page with nothing but deletions passes through the second step unchanged
 * and keeps its deletions' size and searchability win. Doing it the other way
 * would mean cutting an object out of a page `redactPdf` has already turned
 * into a JPEG, which is not a thing byte-offset splicing can do.
 *
 * @param {File|Blob|ArrayBuffer} file source PDF
 * @param {import('./redactElements.ts').RedactElement[]} elements Redact tool elements; `type: 'delete'` ones carry
 *   `start`/`end` from `pdfObjects.js`, everything else is a redaction box
 * @param {import('./saveWork.ts').OnSaveProgress} [onProgress]
 * @param {{ finish?: (doc: import('@cantoo/pdf-lib').PDFDocument) => void, details?: import('./documentTraces.js').DetailEdits, trace?: import('./exportTrace.ts').ExportTrace, onColours?: import('./unreadColour.ts').OnColours, store?: import('./pictureStore.ts').PictureStore }} [options]
 *   RED-59: `finish` edits the output document before the details edits are
 *   applied; `details` (DetailEdits, default none) is what the person altered
 *   or deleted. `finish` runs on the first pass only (Delete when there are
 *   deletions, else the flatten), so a replay never runs twice; `details`
 *   goes to both steps.
 * @returns {Promise<{ blob: Blob }>} The processed PDF.
 */
export async function applyPageEdits(file, elements, onProgress, options = {}) {
  const deletions = /** @type {import('#editor/registry/draftValidation.ts').DeleteElement[]} */ (elements.filter((el) => el.type === 'delete'));
  const boxes = elements.filter((el) => el.type !== 'delete');

  if (deletions.length === 0) {
    return redactPdf(file, boxes, onProgress, options);
  }

  // No `store` (PDK-301): the file the boxes are drawn from is made anew here each time, so no earlier picture is of it.
  const { finish: _finish, store: _store, ...secondPass } = options;
  const hasBoxes = boxes.length > 0;
  const [deleting, drawing] = [deleteWork(deletions), drawWork(boxes)];
  const share = deleting / (deleting + drawing);
  /** @type {import('./saveWork.ts').OnSaveProgress} */
  const firstPart = (p, detail) => onProgress?.(p * share, detail);
  /** @type {import('./saveWork.ts').OnSaveProgress} */
  const secondPart = (p, detail) => onProgress?.(share + p * (1 - share), detail);
  const deleted = await deleteObjectsFromPdf(
    file,
    deletions,
    hasBoxes ? firstPart : onProgress,
    options,
  );

  if (!hasBoxes) return { blob: deleted };

  return redactPdf(deleted, boxes, secondPart, secondPass);
}
