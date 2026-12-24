import { useEffect, useState } from 'preact/hooks';
import type { OutputPart } from '#lib/output/usePreparedOutput.ts';
import { zipParts } from '#lib/output/zipParts.ts';
import { isAbortError } from '#lib/output/abort.js';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { documentFailed } from '#lib/telemetry/failed.ts';

/**
 * The one file a finished set saves: a zip of its photos, or the photo itself when only one worked.
 * `undefined` while it is being made, `null` when it could not be.
 */
export function useBatchFile(parts: OutputPart[], run: number, finished: boolean): Blob | null | undefined {
  const [zip, setZip] = useState<{ run: number; blob: Blob | null } | null>(null);
  const needsZip = finished && parts.length > 1;
  useEffect(() => {
    if (!needsZip) return undefined;
    const controller = new AbortController();
    zipParts(parts, controller.signal).then((blob) => setZip({ run, blob }), (error) => {
      if (isAbortError(error)) return; // expected: the set changed while its zip was being made
      reportError('pdf_tool_run', documentFailed('CompressPhotoZip', error, {
        bytes: parts.reduce((sum, part) => sum + part.blob.size, 0), pages: 'unknown', pictures: parts.length,
      }), 'compress_batch_zip');
      setZip({ run, blob: null });
    });
    return () => {
      controller.abort();
      setZip(null);
    };
  }, [needsZip, run]);
  if (!finished) return undefined;
  if (!needsZip) return parts[0]?.blob ?? null;
  return zip?.run === run ? zip.blob : undefined;
}
