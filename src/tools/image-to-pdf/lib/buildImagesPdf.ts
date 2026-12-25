import { imagesToPdf, UnreadableImageError } from '#lib/images/imagesToPdf.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';
import type { Reportable } from '#lib/telemetry/diagnosedError.ts';
import { getPdfLib } from '#lib/pdf/pdfLib.js';
import { mimeTypeOf } from '#lib/handoff/fileKind.js';

/**
 * The PDF for the pictures in their current order. A picture neither pdf-lib nor the browser can
 * decode is left out (DEBT-75): its name goes to `onUnreadable`, and `pageCount` counts what was kept.
 */
export async function buildImagesPdf(
  files: File[],
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
  onUnreadable: (names: string[]) => void,
): Promise<{ blob: Blob; pageCount: number }> {
  const unreadable: string[] = [];
  // Outside the try: the engine not loading is nobody's picture.
  await getPdfLib();
  // imagesToPdf reports progress once per picture, so this is also the index of the one in hand.
  let done = 0;
  let blob: Blob;
  try {
    blob = await imagesToPdf(files, (fraction: number) => { done += 1; onProgress(fraction); }, signal, { onSkip: (name: string) => unreadable.push(name) });
  } catch (err) {
    if (err instanceof UnreadableImageError) throw err;
    throw buildFailure(err, files, done);
  }
  if (!signal.aborted) onUnreadable(unreadable);
  return { blob, pageCount: files.length - unreadable.length };
}

/** The failure with where it happened: on one picture (read or embed), or saving the PDF once all were in. */
function buildFailure(err: unknown, files: File[], done: number) {
  const total = files.reduce((sum, file) => sum + file.size, 0);
  const file = files[done];
  if (!file) return documentFailed('ImagesToPdfSave', err, { bytes: total, pages: files.length, pictures: files.length });
  // The picture's size in pixels is not known here: it failed before anything read it.
  return documentFailed('ImagesToPdfAddPicture', err, {
    bytes: file.size, pages: 'unknown', picture_index: done, pictures: files.length, total_bytes: total,
    kind: (mimeTypeOf(file) ?? 'unknown').replace('/', '_'), width: 'unknown', height: 'unknown',
  });
}

/** Whether a failed build is ours to count: a picture nothing can decode is the person's file. Pure. */
export function isBuildFailure(err: unknown): boolean {
  return !(err instanceof UnreadableImageError);
}

/** Reports a build failure that is ours: the raw error decides, `reportable` (the error with its input facts, PDK-168) is what is sent. */
export function reportBuildError(err: unknown, reportable?: Reportable): void {
  if (!isBuildFailure(err)) return;
  reportError('pdf_tool_run', reportable ?? documentFailed('ImagesToPdfBuild', err, { bytes: 'unknown', pages: 'unknown' }), 'build_pdf_from_images');
}

/** What a failed build's report says about the pictures (PDK-168): their total size and how many. */
export function imagesFacts(entries: { file: { size: number } }[]): { bytes: number; files: number } {
  return { bytes: entries.reduce((sum, entry) => sum + entry.file.size, 0), files: entries.length };
}

/**
 * The names the "skipped" note speaks of: files refused at intake (not a JPG or PNG) and pictures
 * the build left out because nothing could decode them. A left-out picture the person has since
 * removed from the list is no longer named.
 */
export function skippedNames(rejected: string[], unreadable: string[], entries: { file: { name: string } }[]): string[] {
  return [...rejected, ...unreadable.filter((name) => entries.some((entry) => entry.file.name === name))];
}
