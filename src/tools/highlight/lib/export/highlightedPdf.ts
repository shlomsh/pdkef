import { degrees } from '@cantoo/pdf-lib';
import { drawElements } from '#editor/export/drawElements.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageTurns } from '#editor/geometry/pageTurn.ts';
import { applyRotation } from '#lib/pages/pageOps.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';

/** The name a highlighted copy is saved under: `highlighted_<the source's own name>`. */

/** The PDF with every highlight (and its comment) written in as a standard annotation. Highlight has no text, so no fonts load. */
export async function exportHighlighted(bytes: ArrayBuffer, elements: EditorElement[], pageTurns: PageTurns = {}): Promise<Uint8Array> {
  // A page list the latest revision lost is repaired (DEBT-55); the open's read-back already counted it.
  const { doc } = await openPdfDoc(bytes, { repair: true, report: false });
  // Turn the pages before any geometry is read: marks are stored in percent of the turned page.
  for (const [index, turns] of Object.entries(pageTurns)) {
    if (!(Number(index) in doc.getPages())) continue;
    const page = doc.getPage(Number(index));
    applyRotation(page, 90 * turns);
    const angle = page.getRotation().angle;
    if (angle >= 360) page.setRotation(degrees(angle % 360));
  }
  await drawElements(doc, elements, { pageTurns });
  return doc.save();
}
