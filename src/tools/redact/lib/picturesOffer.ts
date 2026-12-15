import { PdfParseFailed } from '#lib/pdf/pdfErrors.ts';

type ExportAction = 'download' | 'share' | 'handoff';
type Marked = { type: string };

/**
 * Whether this run saves pictures: asked for after an offer, or known at open (a file found unparseable then is saved
 * as pictures from the first try; one found only now gets the offer).
 * A picture export cannot apply a deletion: it paints boxes and nothing else, and skipping a
 * deletion would leave visible what the person asked to remove. With any delete the run goes the
 * normal way, so it fails as it always did.
 */
export function exportsAsPictures({ asked, picturesOnly, elements }: { asked?: boolean; picturesOnly: boolean; elements: Marked[] }): boolean {
  return Boolean(asked || picturesOnly) && !elements.some((el) => el.type === 'delete');
}

/**
 * Which export to redo as pictures once the person agrees, or null when the failure gets no offer.
 * A PDF pdf-lib cannot parse fails the same way on every retry, so it is said once. No offer when
 * the run already was pictures, when a deletion is present, or for a hand-off, which has no dialog to answer.
 */
export function picturesOfferFor({ error, action, pictures, elements }: { error: unknown; action: ExportAction; pictures: boolean; elements: Marked[] }): 'download' | 'share' | null {
  if (!(error instanceof PdfParseFailed) || pictures || elements.some((el) => el.type === 'delete')) return null;
  return action === 'download' || action === 'share' ? action : null;
}
