/**
 * PDK-181: a saved copy our own export made wrong. That should never happen, so the check reports it. A word that
 * still appears elsewhere is the check helping, not a fault, and a surviving detail has its own report.
 */
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { CheckBox } from './check/types.ts';
import { touches } from './checkHold.ts';

class RedactExportWentWrong extends DocumentError {
  constructor(facts: Facts) {
    super('RedactExportWentWrong', 'the saved copy is not what the export should make', facts);
  }
}

const sameLook = (a: CheckBox, b: CheckBox) => a.type === b.type && a.color === b.color;

/** Whether the person drew marks of different looks over each other on a page: the lower box then never reads as one flat colour. */
const drawnOver = (boxes: readonly CheckBox[], pageIndex: number) => {
  const onPage = boxes.filter((box) => box.pageIndex === pageIndex);
  return onPage.some((box, index) => onPage.slice(index + 1).some((later) => !sameLook(box, later) && touches(box, later)));
};

/**
 * The error for a copy with a box not solid or a page structure finding; null when neither is our doing. Says which
 * kinds it found and the file's bands (`factBands.ts`): never a page, a count, or a name the structure check read.
 */
export function exportFault({ unsolidPages, structure, context }: CheckOutcome, { heldBytes, savedBytes, picturePages, detailsSurvived }: { heldBytes: number; savedBytes: number; picturePages: number; detailsSurvived: number }): RedactExportWentWrong | null {
  const kinds = {
    box_not_solid: unsolidPages.some((pageIndex) => !drawnOver(context.boxes, pageIndex)),
    hidden_page: structure.hiddenPages > 0,
    // A detail left on a covered page (its thumbnail, an attachment) also makes the page more than its picture.
    more_than_picture: structure.notOnlyPicture.length > 0 && detailsSurvived === 0,
    undrawn_part: structure.undrawnParts.length > 0,
    form_part: structure.unshownFormParts.length > 0,
  };
  if (!Object.values(kinds).includes(true)) return null;
  return new RedactExportWentWrong({ ...kinds, pages: context.saved.pages.length, picture_pages: picturePages, held_bytes: heldBytes, saved_bytes: savedBytes });
}
