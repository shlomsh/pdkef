import { reportSavedFileChecks } from '#lib/telemetry/swFileCheckReport.ts';
import type { OpenFacts } from '#lib/telemetry/errorReportSchema.ts';
import { sizeBand } from '#lib/telemetry/factBands.ts';
import { recordEnvironment } from '#lib/telemetry/environmentSteps.ts';
import { recordStep, watchPageSignals } from '#lib/telemetry/stepDiary.ts';

/**
 * Watches one open for the facts a timeout report carries (PDK-144). Call `stop` when the open ends.
 * `bytesSent` is whether pdf.js was handed the file yet; `markReceived` is for its onProgress.
 */
export function watchOpen(byteLength: number, restored = false) {
  try {
    recordStep(restored ? 'open_saved' : 'open_new'); // the diary's first step of this open (PDK-146)
    recordEnvironment();
    watchPageSignals();
    void reportSavedFileChecks(); // reason: evidence only, it catches its own errors and never rejects
  } catch {
    // expected: the diary is evidence only and must never stop an open
  }
  const doc = globalThis.document;
  let hidden = doc.visibilityState === 'hidden';
  let received = false;
  const startedAt = performance.now();
  const onChange = () => {
    if (doc.visibilityState === 'hidden') hidden = true;
  };
  doc.addEventListener('visibilitychange', onChange);
  return {
    markReceived: () => {
      received = true;
      recordStep('doc_data');
    },
    received: () => received,
    /** How long since the open began (PDK-177). */
    waitedMs: () => performance.now() - startedAt,
    stop: () => doc.removeEventListener('visibilitychange', onChange),
    facts: (bytesSent: boolean, online: boolean): OpenFacts => ({
      size: sizeBand(byteLength),
      bytes: bytesSent ? (received ? 'received' : 'not_received') : 'not_sent',
      hidden: hidden ? 'yes' : 'no',
      online: online ? 'yes' : 'no',
    }),
  };
}
