import type { OpenFacts } from '#lib/telemetry/errorReportSchema.ts';

const MiB = 1024 * 1024;

/** @testSeam A closed bucket for the size of the file being opened, never the exact byte count. */
export function bucketOpenSize(byteLength: number): OpenFacts['size'] {
  if (byteLength < MiB) return 'under_1mb';
  if (byteLength < 10 * MiB) return 'under_10mb';
  if (byteLength < 50 * MiB) return 'under_50mb';
  return 'over_50mb';
}

/**
 * Watches one open for the facts a timeout report carries (PDK-144). Call `stop` when the open ends.
 * `bytesSent` is whether pdf.js was handed the file yet; `markReceived` is for its onProgress.
 */
export function watchOpen(byteLength: number) {
  const doc = globalThis.document;
  let hidden = doc.visibilityState === 'hidden';
  let received = false;
  const onChange = () => {
    if (doc.visibilityState === 'hidden') hidden = true;
  };
  doc.addEventListener('visibilitychange', onChange);
  return {
    markReceived: () => {
      received = true;
    },
    stop: () => doc.removeEventListener('visibilitychange', onChange),
    facts: (bytesSent: boolean, online: boolean): OpenFacts => ({
      size: bucketOpenSize(byteLength),
      bytes: bytesSent ? (received ? 'received' : 'not_received') : 'not_sent',
      hidden: hidden ? 'yes' : 'no',
      online: online ? 'yes' : 'no',
    }),
  };
}
