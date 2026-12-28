/**
 * PDK-181: a saved copy our own export made wrong. That should never happen, so the check reports it. A word that
 * still appears elsewhere is the check helping, not a fault, and a surviving detail has its own report.
 */
import { DocumentError, type DocumentFacts } from '#lib/telemetry/diagnosedError.ts';
import type { CheckOutcome } from './check/runCheck.ts';
import type { DocumentTraces } from './documentTraces.js';

class RedactExportWentWrong extends DocumentError {
  constructor(facts: DocumentFacts) {
    super('RedactExportWentWrong', 'the saved copy is not what the export should make', facts);
  }
}

/** Whether a covered page still carries a file detail (its thumbnail, an attachment, app data), which makes it more than its picture. */
const carriesDetail = (saved: DocumentTraces, pageIndex: number) =>
  saved.thumbnails.includes(pageIndex) || saved.pageDetails.includes(pageIndex) || saved.attachments.some((file) => file.pageIndex === pageIndex);

/**
 * The error for a copy with a box not solid or a page structure finding; null when neither is our doing. Says which
 * kinds it found and the file's bands (`factBands.ts`): never a page, a count, or a name the structure check read.
 */
export function exportFault({ unsolidPages, structure, traces, context }: CheckOutcome, { heldBytes, savedBytes, picturePages, detailsSurvived }: { heldBytes: number; savedBytes: number; picturePages: number; detailsSurvived: number }): RedactExportWentWrong | null {
  const kinds = {
    box_not_solid: unsolidPages.length > 0,
    hidden_page: structure.hiddenPages > 0,
    // With a surviving detail already reported, a page that carries one is not reported again.
    more_than_picture: structure.notOnlyPicture.some((pageIndex) => detailsSurvived === 0 || !carriesDetail(traces.saved, pageIndex)),
    undrawn_part: structure.undrawnParts.length > 0,
    form_part: structure.unshownFormParts.length > 0,
  };
  if (!Object.values(kinds).includes(true)) return null;
  // What an undrawn part is: a picture left behind is a leak, a font is not, and unread content says nothing either way.
  // Only the first list found on each page is read, so a missing kind proves nothing.
  const undrawn = Object.fromEntries((structure.undrawnKinds ?? []).map((kind) => [`undrawn_${kind}`, true]));
  return new RedactExportWentWrong({ ...kinds, ...undrawn, bytes: savedBytes, pages: context.saved.pages.length, picture_pages: picturePages, held_bytes: heldBytes, saved_bytes: savedBytes });
}
