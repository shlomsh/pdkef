/**
 * PDK-181: a saved copy our own export made wrong. That should never happen, so the check reports it. A word that
 * still appears elsewhere is the check helping, not a fault, and a surviving detail has its own report.
 */
import { DocumentError, type Facts } from '#lib/telemetry/diagnosedError.ts';
import { hasStructureFinding } from './check/checkCopy.ts';
import type { CheckOutcome } from './check/runCheck.ts';

class RedactExportWentWrong extends DocumentError {
  constructor(facts: Facts) {
    super('RedactExportWentWrong', 'the saved copy is not what the export should make', facts);
  }
}

/**
 * The error for a copy with a box not solid or a page structure finding; null when it has neither. Says which kinds
 * it found and the file's bands (`factBands.ts`): never a page, a count, or a name the structure check read.
 */
export function exportFault({ unsolidPages, structure, context }: CheckOutcome, { heldBytes, savedBytes, picturePages }: { heldBytes: number; savedBytes: number; picturePages: number }): RedactExportWentWrong | null {
  if (unsolidPages.length === 0 && !hasStructureFinding(structure)) return null;
  return new RedactExportWentWrong({
    box_not_solid: unsolidPages.length > 0,
    hidden_page: structure.hiddenPages > 0,
    more_than_picture: structure.notOnlyPicture.length > 0,
    undrawn_part: structure.undrawnParts.length > 0,
    form_part: structure.unshownFormParts.length > 0,
    pages: context.saved.pages.length,
    picture_pages: picturePages,
    held_bytes: heldBytes,
    saved_bytes: savedBytes,
  });
}
