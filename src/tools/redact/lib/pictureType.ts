import { deriveFileKind } from '#lib/handoff/fileKind.js';

export type PictureType = 'image/png' | 'image/jpeg';

/**
 * RED-77: the kind of picture Redact opened, or null for a PDF. The saved file is the same kind, so every exit
 * (Download, Share, Drive, a hand-off) and the toolbar ask this one question.
 */
export function pictureTypeOf(file: File | null): PictureType | null {
  if (!file || deriveFileKind(file) !== 'image') return null;
  return file.type === 'image/png' || /\.png$/i.test(file.name) ? 'image/png' : 'image/jpeg';
}

/** The extension a saved picture carries: `.png` or `.jpg`; `.pdf` for a PDF. */
export function savedExtension(picture: PictureType | null): string {
  if (!picture) return '.pdf';
  return picture === 'image/png' ? '.png' : '.jpg';
}
