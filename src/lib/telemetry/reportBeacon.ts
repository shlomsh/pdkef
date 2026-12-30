import { reportingOn } from './errorReport.ts';
import { ERROR_REPORT_PATH } from './errorReportSchema.ts';

/**
 * Hands one JSON payload to `ERROR_REPORT_PATH` with `navigator.sendBeacon`: production builds only, nothing when
 * offline. Never throws. Returns whether the browser accepted it. Only what a person chose to send uses it, star
 * ratings and private feedback; everything else goes to the analytics sink.
 */
export function sendBeacon(payload: object): boolean {
  try {
    if (!reportingOn() || navigator.onLine === false) return false;
    return navigator.sendBeacon(ERROR_REPORT_PATH, new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  } catch {
    // expected: reporting code must never throw, a failed beacon is simply not sent
    return false;
  }
}
