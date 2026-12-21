/**
 * PDK-181: a saved copy our own export made wrong. That should never happen, so the check reports it. A word that
 * still appears elsewhere is the check helping, not a fault, and a surviving detail has its own report.
 */
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckBox } from './check/types.ts';
import { touches } from './checkHold.ts';
import type { DocumentTraces } from './documentTraces.js';

class RedactExportWentWrong extends DocumentError {
  constructor(facts: Facts) {
    super('RedactExportWentWrong', 'the saved copy is not what the export should make', facts);
  }
}

/** The solid paint a mark leaves; none for a blur, since the export paints every solid box again after the blurs (`redact.js`). */
const paintOf = (box: CheckBox) => (box.type === 'blur' ? box.strokeColor : box.color);

/** Whether the person later drew solid paint of another colour over this box, so it cannot read as one flat colour (PDK-182). */
const drawnOver = (box: CheckBox, boxes: readonly CheckBox[]) => boxes.slice(boxes.indexOf(box) + 1).some((later) =>
  later.pageIndex === box.pageIndex && paintOf(later) !== undefined && paintOf(later) !== paintOf(box) && touches(box, later));

/** Whether a covered page still carries a file detail (its thumbnail, an attachment, app data), which makes it more than its picture. */
const carriesDetail = (saved: DocumentTraces, pageIndex: number) =>
  saved.thumbnails.includes(pageIndex) || saved.pageDetails.includes(pageIndex) || saved.attachments.some((file) => file.pageIndex === pageIndex);

/**
 * The error for a copy with a box not solid or a page structure finding; null when neither is our doing. Says which
 * kinds it found and the file's bands (`factBands.ts`): never a page, a count, or a name the structure check read.
 */
export function exportFault({ unsolidBoxes, structure, traces, context }: CheckOutcome, { heldBytes, savedBytes, picturePages, detailsSurvived }: { heldBytes: number; savedBytes: number; picturePages: number; detailsSurvived: number }): RedactExportWentWrong | null {
  const kinds = {
    box_not_solid: unsolidBoxes.some((box) => !drawnOver(box, context.boxes)),
    hidden_page: structure.hiddenPages > 0,
    // With a surviving detail already reported, a page that carries one is not reported again.
    more_than_picture: structure.notOnlyPicture.some((pageIndex) => detailsSurvived === 0 || !carriesDetail(traces.saved, pageIndex)),
    undrawn_part: structure.undrawnParts.length > 0,
    form_part: structure.unshownFormParts.length > 0,
  };
  if (!Object.values(kinds).includes(true)) return null;
  return new RedactExportWentWrong({ ...kinds, pages: context.saved.pages.length, picture_pages: picturePages, held_bytes: heldBytes, saved_bytes: savedBytes });
}
