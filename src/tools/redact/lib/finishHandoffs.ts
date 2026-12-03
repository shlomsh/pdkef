import type { RedactHandoffTarget } from '#lib/app/toolIds.ts';

/**
 * RED-79: the next tools Redact's finish offers, chosen by what was saved. The result keeps its input's kind (RED-77),
 * so the other kind is a hand-off to the tool whose job it is. Both finish surfaces and `requestHandoff` read this one list.
 */
export function finishHandoffs(picture: boolean): readonly RedactHandoffTarget[] {
  return picture ? ['compress', 'image-to-pdf'] : ['compress', 'sign', 'pdf-to-image'];
}

/** Where a hand-off lands when it is not the target's own page: a picture's Compress is Compress Image, same key. */
export function finishHandoffHref(tool: RedactHandoffTarget, picture: boolean): string | undefined {
  return picture && tool === 'compress' ? '/compress-image/' : undefined;
}
