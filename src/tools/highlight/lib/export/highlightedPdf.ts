import { degrees } from '@cantoo/pdf-lib';
import { drawElements } from '#editor/export/drawElements.ts';
import { isComment, resolveCommentBoxes } from '#editor/comments/anchors.ts';
import type { ExportTrace } from './exportTrace.ts';
import type { EditorElement } from '#editor/model/editorModel.ts';
import type { PageTurns } from '#editor/geometry/pageTurn.ts';
import { applyRotation } from '#lib/pages/pageOps.js';
import { openPdfDoc } from '#lib/pdf/openPdfDoc.ts';

/** The name a highlighted copy is saved under: `highlighted_<the source's own name>`. */

/** The PDF with every highlight (and its comment) written in as a standard annotation. Highlight has no text, so no fonts load. */
export async function exportHighlighted(bytes: ArrayBuffer, elements: EditorElement[], pageTurns: PageTurns = {}, trace: ExportTrace = { stage: 'open' }): Promise<Uint8Array> {
  trace.stage = 'open';
  // A page list the latest revision lost is repaired (DEBT-55); the open's read-back already counted it.
  const { doc } = await openPdfDoc(bytes, { repair: true, report: false });
  trace.stage = 'turn';
  // Turn the pages before any geometry is read: marks are stored in percent of the turned page.
  for (const [index, turns] of Object.entries(pageTurns)) {
    if (!(Number(index) in doc.getPages())) continue;
    const page = doc.getPage(Number(index));
    applyRotation(page, 90 * turns);
    const angle = page.getRotation().angle;
    if (angle >= 360) page.setRotation(degrees(angle % 360));
  }
  trace.stage = 'draw';
  const order = drawOrder(elements);
  const reached = (done: number) => {
    const next = order[done];
    trace.progress_pct = Math.round((100 * done) / (order.length || 1));
    if (!next) return;
    trace.kind = next.type === 'highlight' && next.style ? `highlight.${next.style}` : next.type;
    trace.page = next.pageIndex + 1;
  };
  reached(0);
  await drawElements(doc, elements, { pageTurns, onProgress: (fraction) => reached(Math.round(fraction * order.length)) });
  trace.stage = 'save';
  return doc.save();
}

/** The marks in the order drawElements draws them (a highlight's comment goes inside its highlight), so a failure names its mark. */
function drawOrder(elements: EditorElement[]): EditorElement[] {
  const boxes = resolveCommentBoxes(elements);
  const highlights = new Set(boxes.filter((el) => el.type === 'highlight').map((el) => el.id));
  return boxes.filter((el) => !(isComment(el) && el.anchor.kind === 'element' && highlights.has(el.anchor.elementId)));
}
