import { recordAction } from '#lib/telemetry/actionTrail.ts';
import { reportError } from '#lib/telemetry/errorReport.ts';
import { codeFailed, known } from '#lib/telemetry/failed.ts';
import { englishRedactMessages, type RedactMessages } from '../messages.ts';

/** What the share sheet answered, said to the person. */
export function announceShareResult(result: { status: string; error?: unknown }, setAnnouncement: (text: string) => void, words: Pick<RedactMessages['picture'], 'shareCanceled'> = englishRedactMessages, t: Pick<RedactMessages, 'shared' | 'shareError'> = englishRedactMessages, bytes?: number) {
  if (result.status === 'shared') {
    setAnnouncement(t.shared);
    recordAction('share');
  } else if (result.status === 'canceled') {
    setAnnouncement(words.shareCanceled);
  } else if (result.status === 'error') {
    console.error(result.error);
    // A cancel is its own status; a refused permission is left out by name.
    reportError('redact', codeFailed('RedactShare', result.error, { asset: 'share', bytes: known(bytes) }), 'share');
    setAnnouncement(t.shareError);
  }
}
