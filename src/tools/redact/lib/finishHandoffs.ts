import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';

/**
 * RED-79: the next tools Redact's finish offers, chosen by what was saved. A picture keeps its kind (RED-77), so making it
 * a PDF is a hand-off to Image to PDF. A PDF keeps Compress and Sign: a third button (Save as images) did not fit one row
 * at 375px, and Shlomi chose to leave it out (2026-12-03). Both finish surfaces and `requestHandoff` read this one list.
 */
export function finishHandoffs(picture: boolean): readonly RedactHandoffTarget[] {
  return picture ? ['compress', 'image-to-pdf'] : ['compress', 'sign'];
}

/** Where a hand-off lands when it is not the target's own page: a picture's Compress is Compress Image, same key. */
export function finishHandoffHref(tool: RedactHandoffTarget, picture: boolean): string | undefined {
  return picture && tool === 'compress' ? '/compress-image/' : undefined;
}
