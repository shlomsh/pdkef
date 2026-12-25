// MERGE-25: fetch an opened PDF from Drive by id. All network goes through the injected fetch; failures are reported.
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed } from '#lib/telemetry/failed.ts';
import { reportDriveFailure } from './driveFailures.ts';
import type { DriveFileError, DriveFileResult } from './types.ts';

const FILES = 'https://www.googleapis.com/drive/v3/files/';

function fail(error: DriveFileError): DriveFileResult {
  return { ok: false, error };
}

function refused(status: number, stage: 'meta' | 'media'): DriveFileResult {
  // 401 is a token that ran out: the person signs in again, nothing is broken.
  if (status !== 401) reportDriveFailure('DriveFetchRefused', 'Drive refused to hand over the file', stage, status);
  return fail(errorForStatus(status));
}

function errorForStatus(status: number): DriveFileError {
  if (status === 401 || status === 403) return 'unauthorized';
  if (status === 404) return 'not-found';
  return 'network';
}

export async function fetchDriveFile(
  fetchFn: typeof fetch,
  token: string,
  ref: { fileId: string; resourceKey?: string },
  options: { accept?: readonly string[] } = {},
): Promise<DriveFileResult> {
  const accept = options.accept ?? ['application/pdf'];
  const base = `${FILES}${encodeURIComponent(ref.fileId)}`;
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  if (ref.resourceKey) headers['X-Goog-Drive-Resource-Keys'] = `${ref.fileId}/${ref.resourceKey}`;

  let stage: 'meta' | 'media' = 'meta';
  try {
    const meta = await fetchFn(`${base}?fields=name,mimeType&supportsAllDrives=true`, { headers });
    if (!meta.ok) return refused(meta.status, 'meta');
    const info = (await meta.json()) as { name?: string; mimeType?: string };
    const mimeType = info.mimeType ?? '';
    if (!accept.includes(mimeType)) return fail('not-pdf');

    stage = 'media';
    const media = await fetchFn(`${base}?alt=media&supportsAllDrives=true`, { headers });
    if (!media.ok) return refused(media.status, 'media');
    return { ok: true, name: info.name ?? '', mimeType, bytes: await media.arrayBuffer() };
  } catch (err) {
    // A dropped connection or unreadable body becomes the 'network' result the page shows.
    reportError('handoff', codeFailed('DriveFetch', err, { asset: 'drive', stage, bytes: 'unknown' }), 'drive_fetch');
    return fail('network');
  }
}
