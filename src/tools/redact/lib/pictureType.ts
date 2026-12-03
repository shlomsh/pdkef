import { mimeTypeOf } from '#lib/handoff/fileKind.js';

export type PictureType = 'image/png' | 'image/jpeg';

/**
 * RED-77: the kind of picture Redact opened, or null for a PDF. The saved file is the same kind, so every exit
 * (Download, Share, Drive, a hand-off) and the toolbar ask this one question.
 */
export function pictureTypeOf(file: File | null): PictureType | null {
  // The same reading imagesToPdf made when it built the page that was shown: the type, and the name only without one.
  const type = file ? mimeTypeOf(file) : null;
  return type === 'image/png' || type === 'image/jpeg' ? type : null;
}

/** The extension a saved picture carries: `.png` or `.jpg`; `.pdf` for a PDF. */
export function savedExtension(picture: PictureType | null): string {
  if (!picture) return '.pdf';
  return picture === 'image/png' ? '.png' : '.jpg';
}
